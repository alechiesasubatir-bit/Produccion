-- ProdControl · 048 — PDF a Google Drive (spec 2026-12-11-pdf-a-drive-design.md)
-- Lista de pendientes para subir a Drive: una fila por archivo (el PDF original de cada carpeta y el comprobante
-- final). La llenan triggers; el panel de admin o encargada la despacha (drive_tomar con lease de 5 minutos →
-- arma el PDF → Edge Function subir-drive → drive_listo / drive_fallo). Nadie escribe directo en la tabla.
-- · Original: al crear una orden con documento, `original:<documento>:<CARPETA>` (un PDF mixto da dos filas).
-- · Final: cuando terminan todas las órdenes no canceladas del documento (o la orden suelta), `final:doc:<id>` o
--   `final:<entidad>:<id>` en TERMINADAS; cada cambio posterior en lo que alimenta el comprobante la vuelve a marcar
--   (version + 1) y la subida reemplaza el mismo archivo. Reabrir no marca.
-- Solo de ahora en adelante: no se siembran filas para lo existente.
-- Secciones: 1. tabla · 2. nombres · 3. originales · 4. finales · 5. triggers · 6. RPC

-- 1. tabla ------------------------------------------------------------------------------------------------
create table produccion.drive_envios (
  id              uuid primary key default gen_random_uuid(),
  clave           text not null unique,
  clase           text not null check (clase in ('original', 'final')),
  carpeta         text not null check (carpeta in ('FABRICACION', 'ENVASADO', 'FRACCIONADO', 'TERMINADAS')),
  documento_id    uuid references produccion.documentos on delete cascade,
  entidad         text check (entidad in ('fabricacion', 'envasado', 'fraccionado')),
  entidad_id      uuid,
  nombre          text not null,
  pendiente       boolean not null default true,
  version         int not null default 1,
  tomado_hasta    timestamptz,
  drive_id        text,
  drive_url       text,
  subido_at       timestamptz,
  intentos        int not null default 0,
  ultimo_error    text,
  proximo_intento timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index drive_envios_pendientes_idx on produccion.drive_envios (created_at) where pendiente;
create index drive_envios_documento_idx on produccion.drive_envios (documento_id);
-- Los triggers buscan las órdenes de un documento: índice en documento_id (si no lo había).
create index if not exists fabricaciones_documento_idx on produccion.fabricaciones (documento_id);
create index if not exists envasados_documento_idx on produccion.envasados (documento_id);
create index if not exists fraccionados_documento_idx on produccion.fraccionados (documento_id);
alter table produccion.drive_envios enable row level security;
create policy drive_envios_leer on produccion.drive_envios for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.drive_envios to authenticated;
alter publication supabase_realtime add table produccion.drive_envios;

-- 2. nombres ----------------------------------------------------------------------------------------------
-- Une los segmentos no nulos con «-», limpios como nombreArchivo (sin tildes; lo que no es letra, número o guion
-- pasa a «-»). Un segmento nulo o vacío se omite.
create function produccion._drive_nombre(p_partes text[]) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(s, '-' order by i), 'Documento') || '.pdf'
  from (
    select i, nullif(regexp_replace(translate(p, 'áéíóúàèìòùäëïöüâêîôûñçÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÑÇ',
                                                 'aeiouaeiouaeiouaeiounc' || 'AEIOUAEIOUAEIOUAEIOUNC'),
                                     '[^A-Za-z0-9-]+', '-', 'g'), '') as s
    from unnest(p_partes) with ordinality as u(p, i)
  ) x
  where s is not null
$$;

-- Fecha del documento: la del PDF, si no la de carga, si no el inicio de su primera orden, si no hoy.
create function produccion._drive_fecha_doc(p_documento uuid) returns date
language sql stable set search_path = '' as $$
  select coalesce(
    (select d.fecha from produccion.documentos d where d.id = p_documento),
    (select (d.created_at at time zone 'America/Montevideo')::date from produccion.documentos d where d.id = p_documento),
    (select (min(o.inicio) at time zone 'America/Montevideo')::date from (
       select f.inicio from produccion.fabricaciones f where f.documento_id = p_documento
       union all select v.inicio from produccion.envasados v where v.documento_id = p_documento
       union all select x.inicio from produccion.fraccionados x where x.documento_id = p_documento) o),
    current_date)
$$;

-- 3. originales ---------------------------------------------------------------------------------------------
create function produccion._drive_original() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_carpeta text := case tg_table_name when 'fabricaciones' then 'FABRICACION'
                                       when 'envasados' then 'ENVASADO' else 'FRACCIONADO' end;
  v_doc     record;
begin
  select d.tipo, d.lote into v_doc from produccion.documentos d where d.id = new.documento_id;
  insert into produccion.drive_envios (clave, clase, carpeta, documento_id, nombre)
  values ('original:' || new.documento_id || ':' || v_carpeta, 'original', v_carpeta, new.documento_id,
          produccion._drive_nombre(array[case when v_doc.tipo = 'formula' then 'Fabricacion' else 'Envasado' end,
                                         v_doc.lote, produccion._drive_fecha_doc(new.documento_id)::text]))
  on conflict (clave) do nothing;
  return null;
end $$;

-- 4. finales ------------------------------------------------------------------------------------------------
-- Con documento mira todas sus órdenes; sin documento, la orden sola. Si hay al menos una no cancelada y todas
-- las no canceladas están terminadas (fabricación para envasar o finalizada; envasado/fraccionado finalizado),
-- marca la fila final pendiente (version + 1, reintento ya). Si no, no toca nada.
create function produccion._drive_revisar_final(p_documento uuid, p_entidad text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_vivas  int;
  v_listas int;
  v_clave  text;
  v_nombre text;
  v_tipo   text;
  v_lote   text;
  v_fecha  date;
  v_doc    record;
begin
  select count(*) filter (where not o.cancelada), count(*) filter (where not o.cancelada and o.terminada)
    into v_vivas, v_listas
  from (
    select f.estado = 'cancelada' as cancelada, f.estado in ('para_envasar', 'finalizada') as terminada
    from produccion.fabricaciones f
    where (p_documento is not null and f.documento_id = p_documento)
       or (p_documento is null and p_entidad = 'fabricacion' and f.id = p_id)
    union all
    select v.estado = 'cancelado', v.estado = 'finalizado' from produccion.envasados v
    where (p_documento is not null and v.documento_id = p_documento)
       or (p_documento is null and p_entidad = 'envasado' and v.id = p_id)
    union all
    select x.estado = 'cancelado', x.estado = 'finalizado' from produccion.fraccionados x
    where (p_documento is not null and x.documento_id = p_documento)
       or (p_documento is null and p_entidad = 'fraccionado' and x.id = p_id)
  ) o;
  if v_vivas = 0 or v_listas < v_vivas then
    return;
  end if;

  if p_documento is not null then
    v_clave := 'final:doc:' || p_documento;
    select d.tipo, d.lote into v_doc from produccion.documentos d where d.id = p_documento;
    v_tipo := case
      when v_doc.tipo = 'formula' then 'Fabricacion'
      when exists (select 1 from produccion.envasados v where v.documento_id = p_documento) then 'Envasado'
      when exists (select 1 from produccion.fraccionados x where x.documento_id = p_documento) then 'Fraccionado'
      else 'Envasado' end;
    v_lote := v_doc.lote;
    v_fecha := produccion._drive_fecha_doc(p_documento);
  else
    v_clave := 'final:' || p_entidad || ':' || p_id;
    if p_entidad = 'fabricacion' then
      select 'Fabricacion', f.lote, (f.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.fabricaciones f where f.id = p_id;
    elsif p_entidad = 'envasado' then
      select 'Envasado', coalesce(v.lote, f.lote), (v.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.envasados v left join produccion.fabricaciones f on f.id = v.fabricacion_id where v.id = p_id;
    else
      select 'Fraccionado', x.lote, (x.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.fraccionados x where x.id = p_id;
    end if;
    v_fecha := coalesce(v_fecha, current_date);
  end if;
  v_nombre := produccion._drive_nombre(array['Comprobante', v_tipo, v_lote, v_fecha::text]);

  insert into produccion.drive_envios (clave, clase, carpeta, documento_id, entidad, entidad_id, nombre)
  values (v_clave, 'final', 'TERMINADAS', p_documento,
          case when p_documento is null then p_entidad end, case when p_documento is null then p_id end, v_nombre)
  on conflict (clave) do update
    set pendiente = true, version = produccion.drive_envios.version + 1, proximo_intento = now(), intentos = 0;
end $$;

-- La orden (entidad + id) con su documento, si tiene.
create function produccion._drive_revisar_orden(p_entidad text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_doc uuid;
begin
  if p_id is null then
    return;
  end if;
  v_doc := case p_entidad
    when 'fabricacion' then (select f.documento_id from produccion.fabricaciones f where f.id = p_id)
    when 'envasado'    then (select v.documento_id from produccion.envasados v where v.id = p_id)
    when 'fraccionado' then (select x.documento_id from produccion.fraccionados x where x.id = p_id)
  end;
  perform produccion._drive_revisar_final(v_doc, p_entidad, p_id);
end $$;

-- 5. triggers -----------------------------------------------------------------------------------------------
create trigger drive_original after insert on produccion.fabricaciones
  for each row when (new.documento_id is not null) execute function produccion._drive_original();
create trigger drive_original after insert on produccion.envasados
  for each row when (new.documento_id is not null) execute function produccion._drive_original();
create trigger drive_original after insert on produccion.fraccionados
  for each row when (new.documento_id is not null) execute function produccion._drive_original();

-- Órdenes: la orden (y su documento; si cambió de documento, también el de antes). El comprobante del envasado
-- lleva vencimiento y tanque limpio de su fabricación de origen: si cambian, se revisan sus envasados.
create function produccion._drive_final_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_entidad text := case tg_table_name when 'fabricaciones' then 'fabricacion'
                                       when 'envasados' then 'envasado' else 'fraccionado' end;
  r record;
begin
  if tg_op = 'DELETE' then
    perform produccion._drive_revisar_final(old.documento_id, v_entidad, old.id);
    return null;
  end if;
  perform produccion._drive_revisar_final(new.documento_id, v_entidad, new.id);
  if tg_op = 'UPDATE' and old.documento_id is distinct from new.documento_id and old.documento_id is not null then
    perform produccion._drive_revisar_final(old.documento_id, v_entidad, old.id);
  end if;
  -- (por jsonb: la misma función sirve a las tres tablas y solo fabricaciones tiene tanque_limpio_*)
  if tg_op = 'UPDATE' and v_entidad = 'fabricacion'
     and (to_jsonb(old) -> 'vencimiento', to_jsonb(old) -> 'tanque_limpio_por', to_jsonb(old) -> 'tanque_limpio_at')
         is distinct from (to_jsonb(new) -> 'vencimiento', to_jsonb(new) -> 'tanque_limpio_por', to_jsonb(new) -> 'tanque_limpio_at') then
    for r in select v.id, v.documento_id from produccion.envasados v where v.fabricacion_id = new.id loop
      perform produccion._drive_revisar_final(r.documento_id, 'envasado', r.id);
    end loop;
  end if;
  return null;
end $$;
create trigger drive_final after insert or delete on produccion.fabricaciones
  for each row execute function produccion._drive_final_orden();
create trigger drive_final_cambio after update on produccion.fabricaciones
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_orden();
create trigger drive_final after insert or delete on produccion.envasados
  for each row execute function produccion._drive_final_orden();
create trigger drive_final_cambio after update on produccion.envasados
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_orden();
create trigger drive_final after insert or delete on produccion.fraccionados
  for each row execute function produccion._drive_final_orden();
create trigger drive_final_cambio after update on produccion.fraccionados
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_orden();

-- Tablas hijas con entidad + entidad_id (participaciones, sobrantes_mermas) o fabricacion_id (controles,
-- fabricacion_mp). En un update que cambia de orden se revisan las dos.
create function produccion._drive_final_hija() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nueva jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_vieja jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  if tg_table_name in ('controles', 'fabricacion_mp') then
    if v_nueva is not null then
      perform produccion._drive_revisar_orden('fabricacion', (v_nueva->>'fabricacion_id')::uuid);
    end if;
    if v_vieja is not null and v_vieja->'fabricacion_id' is distinct from v_nueva->'fabricacion_id' then
      perform produccion._drive_revisar_orden('fabricacion', (v_vieja->>'fabricacion_id')::uuid);
    end if;
  else
    if v_nueva is not null then
      perform produccion._drive_revisar_orden(v_nueva->>'entidad', (v_nueva->>'entidad_id')::uuid);
    end if;
    if v_vieja is not null and (v_vieja->'entidad', v_vieja->'entidad_id') is distinct from (v_nueva->'entidad', v_nueva->'entidad_id') then
      perform produccion._drive_revisar_orden(v_vieja->>'entidad', (v_vieja->>'entidad_id')::uuid);
    end if;
  end if;
  return null;
end $$;
create trigger drive_final after insert or delete on produccion.participaciones
  for each row execute function produccion._drive_final_hija();
create trigger drive_final_cambio after update on produccion.participaciones
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_hija();
create trigger drive_final after insert or delete on produccion.controles
  for each row execute function produccion._drive_final_hija();
create trigger drive_final_cambio after update on produccion.controles
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_hija();
create trigger drive_final after insert or delete on produccion.fabricacion_mp
  for each row execute function produccion._drive_final_hija();
create trigger drive_final_cambio after update on produccion.fabricacion_mp
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_hija();
create trigger drive_final after insert or delete on produccion.sobrantes_mermas
  for each row execute function produccion._drive_final_hija();
create trigger drive_final_cambio after update on produccion.sobrantes_mermas
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_hija();

-- mp_sin_lote (catálogo de códigos): cambia la marca «sin lote» en el comprobante de cada fabricación que usa el
-- código. Solo se re-marcan los finales que ya existen: si no, un alta en el catálogo subiría de golpe los
-- comprobantes de toda la historia (que no se suben: «de ahora en adelante»).
create function produccion._drive_final_sin_lote() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select distinct f.id, f.documento_id
    from produccion.fabricacion_mp m join produccion.fabricaciones f on f.id = m.fabricacion_id
    where m.codigo in (case when tg_op <> 'DELETE' then new.codigo end, case when tg_op <> 'INSERT' then old.codigo end)
      and exists (select 1 from produccion.drive_envios e
                  where e.clave = coalesce('final:doc:' || f.documento_id, 'final:fabricacion:' || f.id))
  loop
    perform produccion._drive_revisar_final(r.documento_id, 'fabricacion', r.id);
  end loop;
  return null;
end $$;
create trigger drive_final after insert or delete on produccion.mp_sin_lote
  for each row execute function produccion._drive_final_sin_lote();
create trigger drive_final_cambio after update on produccion.mp_sin_lote
  for each row when (old.* is distinct from new.*) execute function produccion._drive_final_sin_lote();

revoke execute on function produccion._drive_nombre(text[]) from public, anon, authenticated;
revoke execute on function produccion._drive_fecha_doc(uuid) from public, anon, authenticated;
revoke execute on function produccion._drive_original() from public, anon, authenticated;
revoke execute on function produccion._drive_revisar_final(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function produccion._drive_revisar_orden(text, uuid) from public, anon, authenticated;
revoke execute on function produccion._drive_final_orden() from public, anon, authenticated;
revoke execute on function produccion._drive_final_hija() from public, anon, authenticated;
revoke execute on function produccion._drive_final_sin_lote() from public, anon, authenticated;

-- 6. RPC (panel o encargada) ----------------------------------------------------------------------------------
-- drive_puede: la usa la Edge Function subir-drive para validar a quien llama.
create function produccion.drive_puede() returns boolean
language sql stable security definer set search_path = '' as $$
  select produccion.es_panel() or produccion.es_encargada()
$$;

-- drive_tomar: la próxima pendiente sin lease vigente y con el reintento vencido; la toma por 5 minutos.
-- skip locked: dos paneles a la vez nunca toman la misma.
create function produccion.drive_tomar() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r produccion.drive_envios;
begin
  if not produccion.drive_puede() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  select * into r from produccion.drive_envios e
  where e.pendiente and coalesce(e.tomado_hasta, '-infinity') < now() and e.proximo_intento <= now()
  order by e.created_at, e.id
  limit 1
  for update skip locked;
  if not found then
    return jsonb_build_object('ok', true, 'envio', null);
  end if;
  update produccion.drive_envios set tomado_hasta = now() + interval '5 minutes' where id = r.id;
  return jsonb_build_object('ok', true, 'envio', jsonb_build_object(
    'id', r.id, 'clase', r.clase, 'carpeta', r.carpeta, 'documento_id', r.documento_id, 'entidad', r.entidad,
    'entidad_id', r.entidad_id, 'nombre', r.nombre, 'drive_id', r.drive_id, 'version', r.version));
end $$;

-- drive_listo: subida hecha. Si mientras tanto se volvió a marcar (otra versión), queda pendiente.
-- La url se muestra como link en Historial: solo https.
create function produccion.drive_listo(p_id uuid, p_version int, p_drive_id text, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.drive_puede() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  if p_url is null or p_url not like 'https://%' then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', 'url inválida');
  end if;
  update produccion.drive_envios
  set drive_id = p_drive_id, drive_url = p_url, subido_at = now(), tomado_hasta = null, ultimo_error = null,
      intentos = 0, pendiente = case when version = p_version then false else pendiente end
  where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- drive_fallo: libera el lease y espera 2^intentos minutos (máximo 60) antes de reintentar.
create function produccion.drive_fallo(p_id uuid, p_error text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.drive_puede() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  update produccion.drive_envios
  set intentos = intentos + 1, ultimo_error = left(p_error, 500), tomado_hasta = null,
      proximo_intento = now() + least(power(2, intentos + 1), 60) * interval '1 minute'
  where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- drive_reintentar: «Reintentar» de Historial › Comprobantes: se puede tomar ya.
create function produccion.drive_reintentar(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.drive_puede() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  update produccion.drive_envios set proximo_intento = now(), intentos = 0 where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function produccion.drive_puede() from public, anon;
revoke execute on function produccion.drive_tomar() from public, anon;
revoke execute on function produccion.drive_listo(uuid, int, text, text) from public, anon;
revoke execute on function produccion.drive_fallo(uuid, text) from public, anon;
revoke execute on function produccion.drive_reintentar(uuid) from public, anon;
grant execute on function produccion.drive_puede() to authenticated;
grant execute on function produccion.drive_tomar() to authenticated;
grant execute on function produccion.drive_listo(uuid, int, text, text) to authenticated;
grant execute on function produccion.drive_fallo(uuid, text) to authenticated;
grant execute on function produccion.drive_reintentar(uuid) to authenticated;
