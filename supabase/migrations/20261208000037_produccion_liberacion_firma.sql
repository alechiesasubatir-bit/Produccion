-- ProdControl · 037 — liberación aprobada por personas habilitadas, con firma
-- (spec 2026-12-08-liberacion-con-firma-design.md)
-- La fabricante envía los parámetros desde la tablet (enviar_parametros → parametros_enviados + alerta
-- «liberar»). Solo aprueban o rechazan quienes tienen firma cargada en Configuración → Firmas: algunos
-- usuarios del panel y las encargadas (registrar_control). La firma (imagen) queda en el control.

-- 1. firmas ------------------------------------------------------------------------------------------
create table produccion.firmas (
  id             uuid primary key default gen_random_uuid(),
  perfil_id      uuid references auth.users (id) on delete cascade,
  empleado_id    uuid references produccion.operarias (empleado_id),
  nombre         text not null check (btrim(nombre) <> ''),
  archivo        text not null,
  activo         boolean not null default true,
  actualizada_at timestamptz not null default now(),
  constraint firmas_una_persona check (num_nonnulls(perfil_id, empleado_id) = 1)
);
create unique index firmas_perfil_uk on produccion.firmas (perfil_id) where perfil_id is not null;
create unique index firmas_empleado_uk on produccion.firmas (empleado_id) where empleado_id is not null;
alter table produccion.firmas enable row level security;
create policy firmas_leer on produccion.firmas for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.firmas to authenticated;

-- Imágenes: privadas. Cada carga es un archivo nuevo (<persona>/<epoch>.<ext>) y no se borra: las
-- liberaciones ya firmadas apuntan a su archivo.
-- límites también en el servidor: solo JPG o PNG de hasta 1 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('firmas', 'firmas', false, 1048576, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
create policy firmas_leer on storage.objects for select to authenticated
  using (bucket_id = 'firmas' and ((select produccion.es_panel()) or (select produccion.es_encargada())));
create policy firmas_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'firmas' and (select produccion.es_panel()));

create function produccion.guardar_firma(p_perfil uuid, p_empleado uuid, p_nombre text, p_archivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  if num_nonnulls(p_perfil, p_empleado) <> 1 or nullif(btrim(p_nombre), '') is null or nullif(btrim(p_archivo), '') is null
     or (p_perfil is not null and not exists (
       select 1 from public.perfiles p where p.id = p_perfil and p.activo and (p.rol = 'admin' or p.rol_produccion = 'panel')))
     or (p_empleado is not null and not exists (
       select 1 from produccion.operarias o where o.empleado_id = p_empleado and o.rol = 'encargada' and o.activo)) then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  select f.id into v_id from produccion.firmas f
  where (p_perfil is not null and f.perfil_id = p_perfil) or (p_empleado is not null and f.empleado_id = p_empleado);
  if v_id is null then
    insert into produccion.firmas (perfil_id, empleado_id, nombre, archivo)
    values (p_perfil, p_empleado, btrim(p_nombre), p_archivo) returning id into v_id;
  else
    update produccion.firmas set nombre = btrim(p_nombre), archivo = p_archivo, activo = true, actualizada_at = now()
    where id = v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function produccion.quitar_firma(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  update produccion.firmas set activo = false, actualizada_at = now() where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.guardar_firma(uuid, uuid, text, text) from public, anon;
revoke execute on function produccion.quitar_firma(uuid) from public, anon;
grant execute on function produccion.guardar_firma(uuid, uuid, text, text) to authenticated;
grant execute on function produccion.quitar_firma(uuid) to authenticated;

-- 2. parámetros enviados por la fabricante (uno por fabricación, hasta que se resuelve) --------------
create table produccion.parametros_enviados (
  fabricacion_id     uuid primary key references produccion.fabricaciones (id) on delete cascade,
  con_parametros     boolean not null,
  ph                 numeric check (ph >= 0 and ph <= 14),
  densidad           numeric check (densidad > 0),
  viscosidad         numeric check (viscosidad > 0),
  perfume_ok         boolean,
  perfume_comentario text,
  visual_ok          boolean,
  visual_comentario  text,
  observaciones      text,
  cargado_empleado   uuid references core.funcionarios (id),
  cargado_at         timestamptz not null default now()
);
alter table produccion.parametros_enviados enable row level security;
create policy parametros_enviados_leer on produccion.parametros_enviados for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()) or (select produccion.es_planta()));
grant select on produccion.parametros_enviados to authenticated;
alter publication supabase_realtime add table produccion.parametros_enviados;

alter table produccion.controles add column firma_archivo text;
grant select (firma_archivo) on produccion.controles to authenticated;

-- 3. alerta «liberar» ---------------------------------------------------------------------------------
alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido', 'liberar'));

-- Si la fabricación sale de en_control por otro camino (cancelada…), se limpia lo enviado.
create function produccion._trg_limpiar_liberacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from produccion.parametros_enviados where fabricacion_id = new.id;
  delete from produccion.alertas where tipo = 'liberar' and entidad_id = new.id;
  return null;
end $$;
create trigger fabricaciones_limpiar_liberacion after update of estado on produccion.fabricaciones
  for each row when (old.estado = 'en_control' and new.estado <> 'en_control')
  execute function produccion._trg_limpiar_liberacion();

-- 4. enviar_parametros: la fabricante, desde la tablet --------------------------------------------
create function produccion.enviar_parametros(
  p_fab_id uuid, p_ph numeric, p_densidad numeric, p_perfume_ok boolean, p_perfume_comentario text,
  p_visual_ok boolean, p_visual_comentario text, p_observaciones text, p_viscosidad numeric,
  p_con_parametros boolean, p_empleado uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_con   boolean := coalesce(p_con_parametros, true);
  v_ph    numeric := p_ph;
  v_dens  numeric := p_densidad;
  v_visc  numeric := p_viscosidad;
  v_pok   boolean := p_perfume_ok;
  v_vok   boolean := p_visual_ok;
  v_perf  text := nullif(trim(p_perfume_comentario), '');
  v_vis   text := nullif(trim(p_visual_comentario), '');
  v_obs   text := nullif(trim(p_observaciones), '');
  v_rol   text;
  v_fab   record;
  v_disp  text;
begin
  if not produccion.es_planta() or produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
  select o.rol into v_rol from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
  where o.empleado_id = p_empleado and o.activo and f.estado <> 'baja';
  if v_rol is null then
    return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
  end if;
  if v_rol <> 'fabricante' then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;

  select f.id, f.estado, f.lote, p.nombre as producto, t.codigo as tanque into v_fab
  from produccion.fabricaciones f
  join produccion.productos p on p.id = f.producto_id
  left join produccion.tanques t on t.id = f.tanque_id
  where f.id = p_fab_id for update of f;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'en_control' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  -- mismas reglas que registrar_control: sin «lleva parámetros» no se guarda ningún valor
  if not v_con then
    v_ph := null; v_dens := null; v_visc := null; v_pok := null; v_vok := null;
  end if;
  if v_pok is distinct from false then v_perf := null; end if;
  if v_vok is distinct from false then v_vis := null; end if;
  if (v_pok is false and v_perf is null) or (v_vok is false and v_vis is null)
     or v_ph < 0 or v_ph > 14 or v_dens <= 0 or v_visc <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  insert into produccion.parametros_enviados (fabricacion_id, con_parametros, ph, densidad, viscosidad, perfume_ok,
    perfume_comentario, visual_ok, visual_comentario, observaciones, cargado_empleado, cargado_at)
  values (p_fab_id, v_con, v_ph, v_dens, v_visc, v_pok, v_perf, v_vok, v_vis, v_obs, p_empleado, now())
  on conflict (fabricacion_id) do update set con_parametros = excluded.con_parametros, ph = excluded.ph,
    densidad = excluded.densidad, viscosidad = excluded.viscosidad, perfume_ok = excluded.perfume_ok,
    perfume_comentario = excluded.perfume_comentario, visual_ok = excluded.visual_ok,
    visual_comentario = excluded.visual_comentario, observaciones = excluded.observaciones,
    cargado_empleado = excluded.cargado_empleado, cargado_at = excluded.cargado_at;

  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  values ('liberar', 'fabricacion', p_fab_id,
    format('%s · lote %s · tanque %s: lista para liberar.', v_fab.producto, coalesce(v_fab.lote, 'sin número'), coalesce(v_fab.tanque, '—')))
  -- un reenvío vuelve a avisar: la alerta queda sin leer y sin posponer
  on conflict (tipo, entidad_id) do update set texto = excluded.texto, leida = false, pospuesta_hasta = null;

  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values ('fabricacion', p_fab_id, 'editar', p_empleado, auth.uid(), v_disp, '{"parametros_enviados": true}');

  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.enviar_parametros(uuid, numeric, numeric, boolean, text, boolean, text, text, numeric, boolean, uuid) from public, anon;
grant execute on function produccion.enviar_parametros(uuid, numeric, numeric, boolean, text, boolean, text, text, numeric, boolean, uuid) to authenticated;

-- 5. registrar_control: solo personas habilitadas (con firma activa) ---------------------------------
drop function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean);
create function produccion.registrar_control(
  p_fab_id uuid, p_ph numeric, p_densidad numeric, p_perfume_ok boolean, p_perfume_comentario text,
  p_visual_ok boolean, p_visual_comentario text, p_observaciones text, p_resultado text,
  p_firmante uuid default null, p_viscosidad numeric default null, p_con_parametros boolean default true,
  p_registra uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_panel   boolean := produccion.es_panel();
  v_enc     boolean := produccion.es_encargada();
  v_con     boolean := coalesce(p_con_parametros, true);
  v_usuario uuid;   -- firma del panel (auth.users)
  v_emp     uuid;   -- firma de la encargada (core.funcionarios)
  v_firma   record;
  v_disp    text;
  v_fab     record;
  v_ph      numeric := p_ph;
  v_dens    numeric := p_densidad;
  v_visc    numeric := p_viscosidad;
  v_pok     boolean := p_perfume_ok;
  v_vok     boolean := p_visual_ok;
  v_perf    text := nullif(trim(p_perfume_comentario), '');
  v_vis     text := nullif(trim(p_visual_comentario), '');
  v_obs     text := nullif(trim(p_observaciones), '');
  v_intento int;
  v_id      uuid;
  v_motivo  text;
begin
  if not (v_panel or v_enc) then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;

  -- Firmante: el panel con su usuario; la encargada con quien eligió en «¿Quién sos?». Tiene que
  -- tener firma activa (Configuración → Firmas).
  if v_panel then
    v_usuario := auth.uid();
    select f.nombre, f.archivo into v_firma from produccion.firmas f where f.perfil_id = v_usuario and f.activo;
  else
    if p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    v_emp := p_registra;
    select f.nombre, f.archivo into v_firma from produccion.firmas f where f.empleado_id = v_emp and f.activo;
  end if;
  if v_firma.archivo is null then
    return jsonb_build_object('ok', false, 'codigo', 'SIN_FIRMA', 'detalle', null);
  end if;
  select email into v_disp from public.perfiles where id = auth.uid();

  select f.id, f.estado into v_fab
  from produccion.fabricaciones f where f.id = p_fab_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'en_control' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  if not v_con then
    v_ph := null; v_dens := null; v_visc := null; v_pok := null; v_vok := null;
  end if;
  if v_pok is distinct from false then v_perf := null; end if;
  if v_vok is distinct from false then v_vis := null; end if;

  if p_resultado is null or p_resultado not in ('aprobado', 'rechazado')
     or (v_pok is false and v_perf is null)
     or (v_vok is false and v_vis is null)
     -- rechazar exige un motivo: algo No OK o una observación
     or (p_resultado = 'rechazado' and v_pok is not false and v_vok is not false and v_obs is null)
     or v_ph < 0 or v_ph > 14 or v_dens <= 0 or v_visc <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  select coalesce(max(c.intento), 0) + 1 into v_intento
  from produccion.controles c where c.fabricacion_id = p_fab_id;

  insert into produccion.controles (fabricacion_id, intento, con_parametros, ph, densidad, viscosidad,
    perfume_ok, perfume_comentario, visual_ok, visual_comentario, observaciones, resultado,
    firmado_por, firmado_empleado, firmado_nombre, origen, firma_archivo)
  values (p_fab_id, v_intento, v_con, v_ph, v_dens, v_visc, v_pok, v_perf, v_vok, v_vis, v_obs, p_resultado,
    v_usuario, v_emp, v_firma.nombre, case when v_panel then 'panel' else 'tablet' end, v_firma.archivo)
  returning id into v_id;

  -- el cambio de estado limpia parametros_enviados y la alerta «liberar» (trigger)
  if p_resultado = 'aprobado' then
    update produccion.fabricaciones set estado = 'para_envasar' where id = p_fab_id;
  else
    update produccion.fabricaciones set estado = 'fabricando', fin = null where id = p_fab_id;
  end if;

  select coalesce(string_agg(x.t, '; ' order by x.o), '') into v_motivo from (
    select 1 as o, format('perfume No OK (%s)', v_perf) as t where v_pok is false
    union all
    select 2, format('visual No OK (%s)', v_vis) where v_vok is false
    union all
    select 3, v_obs where v_obs is not null
  ) x;

  insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values (v_emp, 'fabricacion', p_fab_id, case when p_resultado = 'aprobado' then 'aprobar' else 'rechazar' end,
    v_emp, auth.uid(), v_disp, jsonb_build_object('control_id', v_id, 'intento', v_intento, 'motivo', v_motivo));

  return jsonb_build_object('ok', true, 'intento', v_intento);
end $$;
revoke execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean, uuid) from public, anon;
grant execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean, uuid) to authenticated;

-- 6. push: etiqueta de la alerta nueva -----------------------------------------------------------------
create or replace function produccion._push_alerta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._push(
    case new.tipo
      when 'exceso_9h' then 'Más de 9 horas'
      when 'desvio_estandar' then 'Desvío del estándar'
      when 'pausa_larga' then 'Pausa larga'
      when 'falta_envasado' then 'Falta envasado'
      when 'sin_operaria' then 'Sin operaria'
      when 'sin_control' then 'Sin liberación'
      when 'granel_excedido' then 'No coincide con el granel'
      when 'liberar' then 'Lista para liberar'
      else 'Alerta'
    end,
    new.texto, 'alerta-' || new.id, 'alertas');
  return null;
end $$;
