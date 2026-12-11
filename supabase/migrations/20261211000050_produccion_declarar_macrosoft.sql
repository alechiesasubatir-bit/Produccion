-- ProdControl · 050 — Merma y sobrante declarados a Macrosoft (spec 2026-12-11-merma-sobrante-macrosoft-design.md)
-- Historial › «Merma / Sobrante» baja el TXT de egreso (merma) o ingreso (sobrante) que se importa en Macrosoft.
-- El TXT se arma acá (una sola fuente del formato) y los renglones quedan declarados en la misma transacción.
-- Lo declarado no vuelve a pendiente, ni se corrige ni se borra.

-- 1. declaraciones y marca en los renglones ---------------------------------------------------------------
create table produccion.declaraciones_macrosoft (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null check (tipo in ('merma', 'sobrante')),
  declarado_at    timestamptz not null default now(),
  declarado_por   uuid references auth.users (id),
  declarado_email text,
  archivo         text not null,
  contenido       text not null,
  renglones       int not null check (renglones > 0)
);
create index declaraciones_macrosoft_fecha_idx on produccion.declaraciones_macrosoft (declarado_at);
alter table produccion.declaraciones_macrosoft enable row level security;
create policy declaraciones_macrosoft_leer on produccion.declaraciones_macrosoft for select to authenticated
  using ((select produccion.es_panel()));
grant select on produccion.declaraciones_macrosoft to authenticated;

alter table produccion.sobrantes_mermas add column declaracion_id uuid references produccion.declaraciones_macrosoft (id);
create index sobrantes_mermas_sin_declarar_idx on produccion.sobrantes_mermas (tipo, cargado_at) where declaracion_id is null;
create index sobrantes_mermas_declaracion_idx on produccion.sobrantes_mermas (declaracion_id) where declaracion_id is not null;

-- 2. declarar: solo el panel, todo o nada ------------------------------------------------------------------
-- Egreso (merma): «código,-unidades». Ingreso (sobrante): «código, unidades». Una línea por renglón, CRLF,
-- sin fin de línea después de la última. Nombre STOCK_dd-mm-aaaa_EGRESO.txt / _INGRESO.txt (Montevideo).
create function produccion.declarar_macrosoft(p_tipo text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_n         int := coalesce(cardinality(p_ids), 0);
  v_ok        int;
  v_id        uuid;
  v_archivo   text;
  v_contenido text;
  v_email     text;
  r           record;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  if p_tipo is null or p_tipo not in ('merma', 'sobrante') or v_n = 0
     or (select count(distinct x) from unnest(p_ids) x) <> v_n or array_position(p_ids, null) is not null then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  perform 1 from produccion.sobrantes_mermas where id = any (p_ids) order by id for update;
  select count(*) into v_ok
  from produccion.sobrantes_mermas s
    left join produccion.envasados v on s.entidad = 'envasado' and v.id = s.entidad_id
    left join produccion.fraccionados x on s.entidad = 'fraccionado' and x.id = s.entidad_id
  where s.id = any (p_ids) and s.tipo = p_tipo and s.declaracion_id is null
    and coalesce(v.estado, x.estado) is distinct from 'cancelado';
  if v_ok <> v_n then return jsonb_build_object('ok', false, 'codigo', 'NO_DISPONIBLE', 'detalle', null); end if;

  select string_agg(s.articulo_codigo || case when p_tipo = 'merma' then ',-' else ', ' end || s.unidades, E'\r\n'
                    order by s.cargado_at, s.id)
    into v_contenido
  from produccion.sobrantes_mermas s where s.id = any (p_ids);
  v_archivo := 'STOCK_' || to_char(now() at time zone 'America/Montevideo', 'DD-MM-YYYY')
               || case when p_tipo = 'merma' then '_EGRESO.txt' else '_INGRESO.txt' end;
  select email into v_email from public.perfiles where id = auth.uid();

  insert into produccion.declaraciones_macrosoft (tipo, declarado_por, declarado_email, archivo, contenido, renglones)
  values (p_tipo, auth.uid(), v_email, v_archivo, v_contenido, v_n)
  returning id into v_id;
  update produccion.sobrantes_mermas set declaracion_id = v_id where id = any (p_ids);

  for r in select s.entidad, s.entidad_id, count(*)::int as n from produccion.sobrantes_mermas s
           where s.declaracion_id = v_id group by s.entidad, s.entidad_id loop
    insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
    values (r.entidad, r.entidad_id, 'editar', auth.uid(), v_email,
      jsonb_build_object('declarado_macrosoft', jsonb_build_object('tipo', p_tipo, 'id', v_id, 'renglones', r.n)));
  end loop;

  return jsonb_build_object('ok', true, 'id', v_id, 'archivo', v_archivo, 'contenido', v_contenido);
end $$;
revoke execute on function produccion.declarar_macrosoft(text, uuid[]) from public, anon;
grant execute on function produccion.declarar_macrosoft(text, uuid[]) to authenticated;

-- 3. lo declarado no se corrige ni se borra (042 + YA_DECLARADO) ------------------------------------------
create or replace function produccion.editar_sobrante_merma(p_id uuid, p_unidades int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_s    record;
  v_disp text;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  if p_unidades is null or p_unidades <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  select * into v_s from produccion.sobrantes_mermas where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_s.declaracion_id is not null then return jsonb_build_object('ok', false, 'codigo', 'YA_DECLARADO', 'detalle', null); end if;
  update produccion.sobrantes_mermas set unidades = p_unidades,
    consumibles = (select jsonb_agg(e || jsonb_build_object('total', (e->>'por_unidad')::numeric * p_unidades) order by i)
                   from jsonb_array_elements(v_s.consumibles) with ordinality as x(e, i))
  where id = p_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values (v_s.entidad, v_s.entidad_id, 'editar', auth.uid(), v_disp, jsonb_build_object('sobrante_merma',
    jsonb_build_object('id', p_id, 'tipo', v_s.tipo, 'articulo', v_s.articulo_codigo, 'antes', v_s.unidades, 'despues', p_unidades)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function produccion.borrar_sobrante_merma(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_s    record;
  v_disp text;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  select * into v_s from produccion.sobrantes_mermas where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_s.declaracion_id is not null then return jsonb_build_object('ok', false, 'codigo', 'YA_DECLARADO', 'detalle', null); end if;
  delete from produccion.sobrantes_mermas where id = p_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values (v_s.entidad, v_s.entidad_id, 'editar', auth.uid(), v_disp, jsonb_build_object('sobrante_merma',
    jsonb_build_object('id', p_id, 'tipo', v_s.tipo, 'articulo', v_s.articulo_codigo, 'antes', v_s.unidades, 'despues', null)));
  return jsonb_build_object('ok', true);
end $$;

-- 4. Drive (048): declarar no cambia el comprobante, no lo vuelve a subir --------------------------------
drop trigger drive_final_cambio on produccion.sobrantes_mermas;
create trigger drive_final_cambio after update on produccion.sobrantes_mermas
  for each row when ((to_jsonb(old) - 'declaracion_id') is distinct from (to_jsonb(new) - 'declaracion_id'))
  execute function produccion._drive_final_hija();
