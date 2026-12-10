-- ProdControl · 042 — sobrante y merma en envasado y fraccionado (spec 2026-12-10-sobrante-merma-design.md)
-- Artículos del sistema de stock (código, descripción, presentación deducida) con sus consumibles, y los
-- renglones de sobrante/merma de cada orden con la copia de los consumibles al cargarlos.

-- 1. deducción de la presentación desde la descripción ----------------------------------------------------
-- La primera medida «número + unidad» (con «x» opcional delante): «x 1 L ( Rinde 30 L)» → 1 L.
-- Contenido en L o kg (ml, cc y g se dividen por 1000; «Unidades» no tiene contenido).
-- Producto base: la descripción sin esa medida ni «( Rinde …)», en minúsculas (para agrupar presentaciones).
create function produccion._deducir_presentacion(p_desc text)
returns table (presentacion text, contenido numeric, producto_base text)
language plpgsql immutable set search_path = '' as $$
declare
  v_patron constant text := '(?:\mx\s*)?(\d+(?:[.,]\d+)?)\s*(ml|cc|lts?|l|kgs?|k|grs?|g|unidades)\M';
  v_d   text := btrim(regexp_replace(coalesce(p_desc, ''), '\s+', ' ', 'g'));
  v_m   text[] := regexp_match(v_d, v_patron, 'i');
  v_n   numeric;
  v_u   text;
  v_b   text := v_d;
begin
  if v_m is not null then
    v_n := replace(v_m[1], ',', '.')::numeric;
    v_u := lower(v_m[2]);
    presentacion := v_m[1] || ' ' || v_m[2];
    contenido := case
      when v_u = 'unidades' then null
      when v_u in ('ml', 'cc', 'g', 'gr', 'grs') then trim_scale(round(v_n / 1000, 6))
      else trim_scale(v_n)
    end;
    v_b := regexp_replace(v_d, v_patron, '', 'i');
  end if;
  v_b := regexp_replace(v_b, '\(\s*Rinde[^)]*\)', '', 'gi');
  producto_base := lower(btrim(regexp_replace(v_b, '\s+', ' ', 'g')));
  return next;
end $$;
revoke execute on function produccion._deducir_presentacion(text) from public, anon, authenticated;

-- 2. tablas ---------------------------------------------------------------------------------------------
create table produccion.articulos (
  codigo         text primary key,
  descripcion    text not null,
  producto_base  text,
  presentacion   text,
  contenido      numeric,
  activo         boolean not null default true,
  actualizado_at timestamptz not null default now()
);
create index articulos_producto_base_idx on produccion.articulos (producto_base);

-- un alta sin producto base (la carga del Excel) completa lo deducido
create function produccion._trg_articulo_deducir() returns trigger
language plpgsql set search_path = '' as $$
declare v record;
begin
  if new.producto_base is null then
    select * into v from produccion._deducir_presentacion(new.descripcion);
    new.presentacion := coalesce(new.presentacion, v.presentacion);
    new.contenido := coalesce(new.contenido, v.contenido);
    new.producto_base := v.producto_base;
  end if;
  return new;
end $$;
create trigger articulos_deducir before insert on produccion.articulos
  for each row execute function produccion._trg_articulo_deducir();

create table produccion.articulo_consumibles (
  id              uuid primary key default gen_random_uuid(),
  articulo_codigo text not null references produccion.articulos (codigo) on delete cascade,
  codigo          text not null,
  descripcion     text not null,
  cantidad        numeric not null check (cantidad > 0),
  orden           int not null default 0,
  unique (articulo_codigo, codigo)
);

create table produccion.sobrantes_mermas (
  id               uuid primary key default gen_random_uuid(),
  entidad          text not null check (entidad in ('envasado', 'fraccionado')),
  entidad_id       uuid not null,
  tipo             text not null check (tipo in ('sobrante', 'merma')),
  articulo_codigo  text not null references produccion.articulos (codigo),
  descripcion      text not null,
  unidades         int not null check (unidades > 0),
  consumibles      jsonb,
  cargado_por      uuid references auth.users (id),
  cargado_empleado uuid references core.funcionarios (id),
  cargado_at       timestamptz not null default now()
);
create index sobrantes_mermas_orden_idx on produccion.sobrantes_mermas (entidad, entidad_id);
create index sobrantes_mermas_pendientes_idx on produccion.sobrantes_mermas (articulo_codigo) where consumibles is null;

alter table produccion.articulos enable row level security;
alter table produccion.articulo_consumibles enable row level security;
alter table produccion.sobrantes_mermas enable row level security;
create policy articulos_leer on produccion.articulos for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()) or (select produccion.es_planta()));
create policy articulo_consumibles_leer on produccion.articulo_consumibles for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()) or (select produccion.es_planta()));
create policy sobrantes_mermas_leer on produccion.sobrantes_mermas for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.articulos, produccion.articulo_consumibles, produccion.sobrantes_mermas to authenticated;
alter publication supabase_realtime add table produccion.sobrantes_mermas;

-- 3. ayudas internas --------------------------------------------------------------------------------------
-- Copia de los consumibles de un artículo para n unidades (null si no tiene).
create function produccion._copia_consumibles(p_articulo text, p_unidades int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('codigo', c.codigo, 'descripcion', c.descripcion, 'por_unidad', c.cantidad,
                                      'total', c.cantidad * p_unidades) order by c.orden, c.codigo)
  from produccion.articulo_consumibles c where c.articulo_codigo = p_articulo
$$;
revoke execute on function produccion._copia_consumibles(text, int) from public, anon, authenticated;

-- 4. artículos y consumibles: panel o encargada (mismo permiso que los pallets) ----------------------------
create function produccion.guardar_articulo(
  p_codigo text, p_descripcion text, p_presentacion text, p_contenido numeric, p_producto_base text,
  p_activo boolean, p_registra uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no   text := produccion._permiso_pallet(p_registra);
  v_cod  text := nullif(btrim(p_codigo), '');
  v_desc text := nullif(btrim(regexp_replace(coalesce(p_descripcion, ''), '\s+', ' ', 'g')), '');
  v      record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if v_cod is null or v_desc is null or p_contenido <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  select * into v from produccion._deducir_presentacion(v_desc);
  -- sin presentación ni producto base: se deducen de la descripción
  if nullif(btrim(p_presentacion), '') is not null or nullif(btrim(p_producto_base), '') is not null then
    v.presentacion := nullif(btrim(p_presentacion), '');
    v.contenido := p_contenido;
    v.producto_base := coalesce(lower(nullif(btrim(p_producto_base), '')), v.producto_base);
  end if;
  insert into produccion.articulos (codigo, descripcion, producto_base, presentacion, contenido, activo, actualizado_at)
  values (v_cod, v_desc, v.producto_base, v.presentacion, v.contenido, coalesce(p_activo, true), now())
  on conflict (codigo) do update set descripcion = excluded.descripcion, producto_base = excluded.producto_base,
    presentacion = excluded.presentacion, contenido = excluded.contenido, activo = excluded.activo,
    actualizado_at = excluded.actualizado_at;
  return jsonb_build_object('ok', true);
end $$;

-- Reemplaza la lista entera; después completa los renglones de ese artículo que estaban sin consumibles.
create function produccion.guardar_consumibles(p_articulo text, p_consumibles jsonb, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no  text := produccion._permiso_pallet(p_registra);
  v_n   int;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if not exists (select 1 from produccion.articulos where codigo = p_articulo)
     or jsonb_typeof(p_consumibles) is distinct from 'array'
     or exists (
       select 1 from jsonb_array_elements(p_consumibles) e
       where nullif(btrim(e->>'codigo'), '') is null or nullif(btrim(e->>'descripcion'), '') is null
          or jsonb_typeof(e->'cantidad') is distinct from 'number' or (e->>'cantidad')::numeric <= 0)
     or (select count(*) <> count(distinct btrim(e->>'codigo')) from jsonb_array_elements(p_consumibles) e) then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  delete from produccion.articulo_consumibles where articulo_codigo = p_articulo;
  insert into produccion.articulo_consumibles (articulo_codigo, codigo, descripcion, cantidad, orden)
  select p_articulo, btrim(e->>'codigo'), btrim(e->>'descripcion'), (e->>'cantidad')::numeric, (i - 1)::int
  from jsonb_array_elements(p_consumibles) with ordinality as x(e, i);
  update produccion.articulos set actualizado_at = now() where codigo = p_articulo;

  update produccion.sobrantes_mermas s set consumibles = produccion._copia_consumibles(p_articulo, s.unidades)
  where s.articulo_codigo = p_articulo and s.consumibles is null and jsonb_array_length(p_consumibles) > 0;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'completados', v_n);
end $$;

-- 5. renglones de sobrante y merma ----------------------------------------------------------------------
-- Panel; encargada con p_registra; tablet de planta con p_registra = operaria activa que participó de la orden.
create function produccion.registrar_sobrante_merma(
  p_entidad text, p_id uuid, p_tipo text, p_renglones jsonb, p_registra uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_planta boolean := produccion.es_planta() and not produccion.es_panel();
  v_no     text;
  v_o      record;
  v_r      jsonb;
  v_u      int;
  v_id     uuid;
  v_ids    uuid[] := '{}';
  v_disp   text;
begin
  if p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  if v_planta then
    if p_registra is null
       or not exists (select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
                      where o.empleado_id = p_registra and o.activo and f.estado <> 'baja')
       or not exists (select 1 from produccion.participaciones pa
                      where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.empleado_id = p_registra) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  else
    v_no := produccion._permiso_pallet(p_registra);
    if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  end if;

  select * into v_o from produccion._orden_pallet(p_entidad, p_id, true);
  if v_o.estado is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_o.estado, '_', ' ')));
  end if;

  if p_tipo is null or p_tipo not in ('sobrante', 'merma')
     or jsonb_typeof(p_renglones) is distinct from 'array' or jsonb_array_length(p_renglones) = 0
     or exists (
       select 1 from jsonb_array_elements(p_renglones) e
       where jsonb_typeof(e->'unidades') is distinct from 'number'
          or (e->>'unidades')::numeric <= 0 or (e->>'unidades')::numeric <> trunc((e->>'unidades')::numeric)
          or (e->>'unidades')::numeric > 2147483647
          or not exists (select 1 from produccion.articulos a where a.codigo = e->>'articulo')) then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  for v_r in select e from jsonb_array_elements(p_renglones) e loop
    v_u := (v_r->>'unidades')::int;
    insert into produccion.sobrantes_mermas (entidad, entidad_id, tipo, articulo_codigo, descripcion, unidades, consumibles,
      cargado_por, cargado_empleado)
    select p_entidad, p_id, p_tipo, a.codigo, a.descripcion, v_u, produccion._copia_consumibles(a.codigo, v_u),
      auth.uid(), case when produccion.es_panel() then null else p_registra end
    from produccion.articulos a where a.codigo = v_r->>'articulo'
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (p_entidad, p_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('sobrante_merma', jsonb_build_object('tipo', p_tipo, 'renglones', jsonb_array_length(p_renglones))));
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids));
end $$;

-- Corregir o borrar un renglón: solo el panel (como «Editar unidades» de los pallets).
create function produccion.editar_sobrante_merma(p_id uuid, p_unidades int)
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

create function produccion.borrar_sobrante_merma(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_s    record;
  v_disp text;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  delete from produccion.sobrantes_mermas where id = p_id returning * into v_s;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values (v_s.entidad, v_s.entidad_id, 'editar', auth.uid(), v_disp, jsonb_build_object('sobrante_merma',
    jsonb_build_object('id', p_id, 'tipo', v_s.tipo, 'articulo', v_s.articulo_codigo, 'antes', v_s.unidades, 'despues', null)));
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function produccion.guardar_articulo(text, text, text, numeric, text, boolean, uuid) from public, anon;
revoke execute on function produccion.guardar_consumibles(text, jsonb, uuid) from public, anon;
revoke execute on function produccion.registrar_sobrante_merma(text, uuid, text, jsonb, uuid) from public, anon;
revoke execute on function produccion.editar_sobrante_merma(uuid, int) from public, anon;
revoke execute on function produccion.borrar_sobrante_merma(uuid) from public, anon;
grant execute on function produccion.guardar_articulo(text, text, text, numeric, text, boolean, uuid) to authenticated;
grant execute on function produccion.guardar_consumibles(text, jsonb, uuid) to authenticated;
grant execute on function produccion.registrar_sobrante_merma(text, uuid, text, jsonb, uuid) to authenticated;
grant execute on function produccion.editar_sobrante_merma(uuid, int) to authenticated;
grant execute on function produccion.borrar_sobrante_merma(uuid) to authenticated;
