-- ProdControl · 078 — pallet abierto (spec 2026-12-30-pallet-abierto-design.md, decisión del usuario)
-- Las cantidades de envasado y fraccionado se cargan solo en pallets: cerrados (los de siempre, 039/075) o
-- abiertos, que juntan lo que agrega cada operaria («aporte») hasta que se cierran y pasan a ser un pallet más,
-- con número, etiqueta y aviso. Cada aporte es un tramo de participaciones, como el pallet desde la 075: por eso
-- nivel de tanque, Historial y Productividad no cambian. accion() y pausa_general() no se tocan.
-- Al finalizar la orden, un trigger cierra los que sigan abiertos.

-- 1. tablas -----------------------------------------------------------------------------------------------
create table produccion.pallets_abiertos (
  id         uuid primary key,
  entidad    text not null check (entidad in ('envasado', 'fraccionado')),
  entidad_id uuid not null,
  abierto_at timestamptz not null default now(),
  -- null mientras está abierto; al cerrarlo, el pallet que se creó
  pallet_id  uuid unique references produccion.pallets (id) on delete cascade
);
create index pallets_abiertos_orden_idx on produccion.pallets_abiertos (entidad, entidad_id);

create table produccion.pallet_aportes (
  -- lo genera el navegador: reintentar el mismo envío no duplica
  id                uuid primary key,
  pallet_abierto_id uuid not null references produccion.pallets_abiertos (id) on delete cascade,
  empleado_id       uuid not null references produccion.operarias (empleado_id),
  participacion_id  uuid references produccion.participaciones (id) on delete set null,
  unidades          int not null check (unidades > 0),
  creado_at         timestamptz not null default now(),
  creado_por        uuid references auth.users (id),
  creado_empleado   uuid references core.funcionarios (id)
);
create index pallet_aportes_abierto_idx on produccion.pallet_aportes (pallet_abierto_id);
create index pallet_aportes_participacion_idx on produccion.pallet_aportes (participacion_id);

alter table produccion.pallets_abiertos enable row level security;
alter table produccion.pallet_aportes enable row level security;
create policy pallets_abiertos_leer on produccion.pallets_abiertos for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
create policy pallet_aportes_leer on produccion.pallet_aportes for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.pallets_abiertos, produccion.pallet_aportes to authenticated;
alter publication supabase_realtime add table produccion.pallets_abiertos, produccion.pallet_aportes;

-- 2. ayudas internas ----------------------------------------------------------------------------------------
-- Las unidades son lo declarado por ella: un tramo cerrado hasta ahora, y el que tenía abierto sigue desde ahora;
-- sin tramo abierto, uno instantáneo (075). El abierto no se cierra ni un instante: si no, el trigger de la 047
-- avisaría «quedó libre» en cada carga.
create function produccion._tramo_pallet(p_entidad text, p_id uuid, p_empleado uuid, p_unidades int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_abierto record;
  v_tramo   uuid;
begin
  select id, desde into v_abierto from produccion.participaciones
  where entidad = p_entidad and entidad_id = p_id and empleado_id = p_empleado and hasta is null for update;
  insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad)
  values (p_entidad, p_id, p_empleado, coalesce(v_abierto.desde, now()), now(), p_unidades, 'u')
  returning id into v_tramo;
  update produccion.participaciones set desde = now() where id = v_abierto.id;
  return v_tramo;
end $$;

-- Deshace un tramo de pallet: el instantáneo se borra; uno con tiempo queda en 0 con motivo (075).
create function produccion._anular_tramo_pallet(p_participacion uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from produccion.participaciones where id = p_participacion and desde = hasta;
  if not found then
    update produccion.participaciones
    set cantidad = 0, motivo = 'Pallet borrado', cantidad_corregida = null, corregida_por = null, corregida_at = null
    where id = p_participacion;
  end if;
end $$;

-- De quién es: la elegida, si pasó por la orden (aunque ya haya salido); sin elegir, la única candidata. O null.
create function produccion._duena_pallet(p_entidad text, p_id uuid, p_empleado uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_cand uuid[];
begin
  if p_empleado is not null then
    return (select pa.empleado_id from produccion.participaciones pa
      where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.empleado_id = p_empleado limit 1);
  end if;
  v_cand := produccion._candidatas_pallet(p_entidad, p_id);
  return case when cardinality(v_cand) = 1 then v_cand[1] end;
end $$;

-- Cierra un pallet abierto (la orden ya está bloqueada por quien llama): crea el pallet con la suma de sus
-- aportes. empleado_id solo si todo es de una; el tramo lo lleva cada aporte, no el pallet.
create function produccion._cerrar_abierto(p_id uuid, p_registra uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_a      record;
  v_o      record;
  v_s      record;
  v_numero int;
  v_firma  uuid := case when produccion.es_panel() then null else p_registra end;
  v_pallet uuid;
begin
  select * into v_a from produccion.pallets_abiertos where id = p_id for update;
  if v_a.pallet_id is not null then return v_a.pallet_id; end if;
  select sum(unidades)::int as unidades,
         case when count(distinct empleado_id) = 1 then min(empleado_id::text)::uuid end as empleado_id
    into v_s from produccion.pallet_aportes where pallet_abierto_id = p_id;
  if v_s.unidades is null then return null; end if;
  select * into v_o from produccion._orden_pallet(v_a.entidad, v_a.entidad_id);
  select coalesce(max(numero), 0) + 1 into v_numero
  from produccion.pallets where entidad = v_a.entidad and entidad_id = v_a.entidad_id;
  insert into produccion.pallets (entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado,
    retirado_at, retirado_por, retirado_empleado, empleado_id)
  values (v_a.entidad, v_a.entidad_id, v_numero, v_s.unidades, auth.uid(), v_firma, now(), auth.uid(), v_firma, v_s.empleado_id)
  returning id into v_pallet;
  update produccion.pallets_abiertos set pallet_id = v_pallet where id = p_id;
  perform produccion._push('Pallet disponible',
    format('%s · lote %s · pallet Nº %s (%s u).', coalesce(v_o.titulo, 'orden'), coalesce(v_o.lote, 'sin número'), v_numero, v_s.unidades),
    'pallet-' || v_pallet, null);
  return v_pallet;
end $$;

-- Un pallet cerrado de aportes lleva siempre la suma de lo que queda (la etiqueta se vuelve a subir sola, 052).
create function produccion._recalcular_pallet(p_abierto uuid)
returns void language sql security definer set search_path = '' as $$
  update produccion.pallets pl set unidades = s.unidades, empleado_id = s.empleado_id
  from (select sum(ap.unidades)::int as unidades,
               case when count(distinct ap.empleado_id) = 1 then min(ap.empleado_id::text)::uuid end as empleado_id
        from produccion.pallet_aportes ap where ap.pallet_abierto_id = p_abierto) s
  where pl.id = (select pallet_id from produccion.pallets_abiertos where id = p_abierto) and s.unidades is not null
$$;

revoke all on function produccion._tramo_pallet(text, uuid, uuid, int) from public, anon, authenticated;
revoke all on function produccion._anular_tramo_pallet(uuid) from public, anon, authenticated;
revoke all on function produccion._duena_pallet(text, uuid, uuid) from public, anon, authenticated;
revoke all on function produccion._cerrar_abierto(uuid, uuid) from public, anon, authenticated;
revoke all on function produccion._recalcular_pallet(uuid) from public, anon, authenticated;

-- 3. cargar un aporte ------------------------------------------------------------------------------------------
create function produccion.cargar_aporte(p_id uuid, p_abierto uuid, p_entidad text, p_entidad_id uuid, p_unidades int,
  p_empleado uuid default null, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no  text := produccion._permiso_pallet(p_registra);
  v_o   record;
  v_a   record;
  v_emp uuid;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_entidad is null or p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if p_id is null or p_abierto is null then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  -- el lock va antes de mirar p_id: dos envíos iguales a la vez quedan en fila
  select * into v_o from produccion._orden_pallet(p_entidad, p_entidad_id, true);
  if v_o.estado is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;

  select ap.empleado_id, ap.unidades, ap.pallet_abierto_id, ab.entidad, ab.entidad_id into v_a
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id where ap.id = p_id;
  if found then
    if v_a.entidad <> p_entidad or v_a.entidad_id <> p_entidad_id then
      return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
    end if;
    return jsonb_build_object('ok', true, 'id', p_id, 'abierto', v_a.pallet_abierto_id, 'empleado_id', v_a.empleado_id,
      'unidades', v_a.unidades, 'total', (select sum(unidades) from produccion.pallet_aportes where pallet_abierto_id = v_a.pallet_abierto_id));
  end if;

  if v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_o.estado, '_', ' ')));
  end if;
  if p_unidades is null or p_unidades <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  select entidad, entidad_id, pallet_id into v_a from produccion.pallets_abiertos where id = p_abierto;
  if found then
    if v_a.entidad <> p_entidad or v_a.entidad_id <> p_entidad_id then
      return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
    end if;
    if v_a.pallet_id is not null then return jsonb_build_object('ok', false, 'codigo', 'PALLET_CERRADO', 'detalle', null); end if;
  end if;
  v_emp := produccion._duena_pallet(p_entidad, p_entidad_id, p_empleado);
  if v_emp is null then
    return jsonb_build_object('ok', false, 'codigo', 'PALLET_SIN_OPERARIA',
      'detalle', to_jsonb(produccion._candidatas_pallet(p_entidad, p_entidad_id))::text);
  end if;

  insert into produccion.pallets_abiertos (id, entidad, entidad_id) values (p_abierto, p_entidad, p_entidad_id)
  on conflict (id) do nothing;
  insert into produccion.pallet_aportes (id, pallet_abierto_id, empleado_id, participacion_id, unidades, creado_por, creado_empleado)
  values (p_id, p_abierto, v_emp, produccion._tramo_pallet(p_entidad, p_entidad_id, v_emp, p_unidades), p_unidades, auth.uid(),
    case when produccion.es_panel() then null else p_registra end);
  -- la orden ya terminó: no va a haber otro cierre, así que queda cerrado con su etiqueta
  if v_o.estado = 'finalizado' then perform produccion._cerrar_abierto(p_abierto, p_registra); end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'abierto', p_abierto, 'empleado_id', v_emp,
    'unidades', p_unidades, 'total', (select sum(unidades) from produccion.pallet_aportes where pallet_abierto_id = p_abierto));
end $$;

-- 4. cerrar -------------------------------------------------------------------------------------------------------
create function produccion.cerrar_pallet_abierto(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_a      record;
  v_o      record;
  v_pallet uuid;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_a from produccion.pallets_abiertos where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  select * into v_o from produccion._orden_pallet(v_a.entidad, v_a.entidad_id, true);
  if v_o.estado is null or v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(coalesce(v_o.estado, 'borrada'), '_', ' ')));
  end if;
  v_pallet := produccion._cerrar_abierto(p_id, p_registra);
  if v_pallet is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  return (select jsonb_build_object('ok', true, 'id', pl.id, 'numero', pl.numero, 'unidades', pl.unidades)
          from produccion.pallets pl where pl.id = v_pallet);
end $$;

-- 5. corregir un aporte, abierto o ya cerrado -------------------------------------------------------------------
create function produccion.editar_aporte(p_id uuid, p_unidades int, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no text := produccion._permiso_pallet(p_registra);
  v_a  record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_unidades is null or p_unidades <= 0 then return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null); end if;
  select ab.entidad, ab.entidad_id into v_a
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id where ap.id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_a.entidad, v_a.entidad_id, true);
  select ab.entidad, ab.entidad_id, ap.pallet_abierto_id, ap.participacion_id, ap.empleado_id, ap.unidades into v_a
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id where ap.id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_a.unidades = p_unidades then return jsonb_build_object('ok', true); end if;
  update produccion.pallet_aportes set unidades = p_unidades where id = p_id;
  update produccion.participaciones set cantidad = p_unidades, cantidad_corregida = null, corregida_por = null, corregida_at = null
  where id = v_a.participacion_id;
  perform produccion._recalcular_pallet(v_a.pallet_abierto_id);
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_a.entidad, v_a.entidad_id, 'editar', auth.uid(), (select email from public.perfiles where id = auth.uid()),
    case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('aporte', jsonb_build_object('empleado_id', v_a.empleado_id, 'antes', v_a.unidades, 'despues', p_unidades)));
  return jsonb_build_object('ok', true);
end $$;

create function produccion.borrar_aporte(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no text := produccion._permiso_pallet(p_registra);
  v_a  record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select ab.entidad, ab.entidad_id into v_a
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id where ap.id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_a.entidad, v_a.entidad_id, true);
  select ab.entidad, ab.entidad_id, ab.pallet_id, ap.pallet_abierto_id, ap.participacion_id, ap.empleado_id, ap.unidades into v_a
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id where ap.id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  delete from produccion.pallet_aportes where id = p_id;
  perform produccion._anular_tramo_pallet(v_a.participacion_id);
  if exists (select 1 from produccion.pallet_aportes where pallet_abierto_id = v_a.pallet_abierto_id) then
    perform produccion._recalcular_pallet(v_a.pallet_abierto_id);
  else
    -- era el último: el pallet no existe más (cerrado o abierto)
    delete from produccion.pallets where id = v_a.pallet_id;
    delete from produccion.pallets_abiertos where id = v_a.pallet_abierto_id;
  end if;
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_a.entidad, v_a.entidad_id, 'editar', auth.uid(), (select email from public.perfiles where id = auth.uid()),
    case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('aporte', jsonb_build_object('empleado_id', v_a.empleado_id, 'antes', v_a.unidades, 'despues', null)));
  return jsonb_build_object('ok', true);
end $$;

-- 6. al finalizar la orden (desde donde sea) se cierran los pallets que sigan abiertos -------------------------
create function produccion._cerrar_abiertos_al_finalizar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  for v_id in select id from produccion.pallets_abiertos
    where entidad = tg_argv[0] and entidad_id = new.id and pallet_id is null order by abierto_at, id
  loop
    perform produccion._cerrar_abierto(v_id, null);
  end loop;
  return null;
end $$;
revoke all on function produccion._cerrar_abiertos_al_finalizar() from public, anon, authenticated;
create trigger cerrar_abiertos after update of estado on produccion.envasados
  for each row when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')
  execute function produccion._cerrar_abiertos_al_finalizar('envasado');
create trigger cerrar_abiertos after update of estado on produccion.fraccionados
  for each row when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')
  execute function produccion._cerrar_abiertos_al_finalizar('fraccionado');

-- 7. las de 075, con las ayudas de arriba --------------------------------------------------------------------------
-- p_pallet: el id lo genera el navegador, como en los aportes: reintentar tras un corte no duplica. Sin él (la
-- pantalla anterior) sigue como antes. Se borra la de 075 para que no queden dos con el mismo nombre.
drop function produccion.declarar_pallet(text, uuid, int, uuid, uuid);
create function produccion.declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null,
  p_empleado uuid default null, p_pallet uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_o      record;
  v_numero int;
  v_id     uuid;
  v_suma   int;
  v_emp    uuid;
  v_ya     record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  select * into v_o from produccion._orden_pallet(p_entidad, p_id, true);
  if v_o.estado is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- (078) ya había llegado: se devuelve el que quedó
  select id, entidad, entidad_id, numero, unidades, declarado_at, empleado_id into v_ya from produccion.pallets where id = p_pallet;
  if found then
    if v_ya.entidad <> p_entidad or v_ya.entidad_id <> p_id then
      return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
    end if;
    return jsonb_build_object('ok', true, 'id', v_ya.id, 'numero', v_ya.numero, 'unidades', v_ya.unidades,
      'suma', (select sum(unidades) from produccion.pallets where entidad = p_entidad and entidad_id = p_id),
      'cantidad_orden', v_o.cantidad, 'declarado_at', v_ya.declarado_at, 'empleado_id', v_ya.empleado_id);
  end if;
  if v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_o.estado, '_', ' ')));
  end if;
  if p_unidades is null or p_unidades <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  -- (078) puede ser de una que ya salió de la orden
  v_emp := produccion._duena_pallet(p_entidad, p_id, p_empleado);
  if v_emp is null then
    return jsonb_build_object('ok', false, 'codigo', 'PALLET_SIN_OPERARIA',
      'detalle', to_jsonb(produccion._candidatas_pallet(p_entidad, p_id))::text);
  end if;
  select coalesce(max(numero), 0) + 1 into v_numero from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  -- sin seguimiento del retiro: queda retirado al declararlo (041)
  insert into produccion.pallets (id, entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado,
    retirado_at, retirado_por, retirado_empleado, empleado_id, participacion_id)
  values (coalesce(p_pallet, gen_random_uuid()), p_entidad, p_id, v_numero, p_unidades, auth.uid(), case when produccion.es_panel() then null else p_registra end,
    now(), auth.uid(), case when produccion.es_panel() then null else p_registra end, v_emp,
    produccion._tramo_pallet(p_entidad, p_id, v_emp, p_unidades))
  returning id into v_id;
  select coalesce(sum(unidades), 0) into v_suma from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  -- solo el aviso push, sin alerta pendiente
  perform produccion._push('Pallet disponible',
    format('%s · lote %s · pallet Nº %s (%s u).', coalesce(v_o.titulo, 'orden'), coalesce(v_o.lote, 'sin número'), v_numero, p_unidades),
    'pallet-' || v_id, null);
  return jsonb_build_object('ok', true, 'id', v_id, 'numero', v_numero, 'unidades', p_unidades, 'suma', v_suma, 'cantidad_orden', v_o.cantidad,
    'declarado_at', (select declarado_at from produccion.pallets where id = v_id), 'empleado_id', v_emp);
end $$;

create or replace function produccion.editar_pallet(p_id uuid, p_unidades int, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no   text := produccion._permiso_pallet(p_registra);
  v_p    record;
  v_disp text;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_unidades is null or p_unidades <= 0 then return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, numero, unidades, retirado_at, participacion_id into v_p from produccion.pallets where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- (078) es la suma de lo que agregó cada una: se corrige cada aporte
  if exists (select 1 from produccion.pallets_abiertos where pallet_id = p_id) then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA', 'detalle', 'se corrige lo que agregó cada operaria');
  end if;
  if v_p.unidades = p_unidades then return jsonb_build_object('ok', true); end if;
  update produccion.pallets set unidades = p_unidades where id = p_id;
  -- (075)
  if v_p.participacion_id is not null then
    update produccion.participaciones set cantidad = p_unidades, cantidad_corregida = null, corregida_por = null, corregida_at = null
    where id = v_p.participacion_id;
  end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', p_unidades)));
  if v_p.retirado_at is null then perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function produccion.borrar_pallet(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_p      record;
  v_disp   text;
  v_tramos uuid[];
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- el mismo lock de la orden que toman declarar/editar: los cambios de pallets de una orden van de a uno
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  -- (078) los tramos de sus aportes: al borrar el pallet, el abierto y los aportes se van en cascada
  select array_agg(ap.participacion_id) into v_tramos
  from produccion.pallet_aportes ap join produccion.pallets_abiertos ab on ab.id = ap.pallet_abierto_id
  where ab.pallet_id = p_id and ap.participacion_id is not null;
  delete from produccion.pallets where id = p_id returning entidad, entidad_id, numero, unidades, participacion_id into v_p;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- (075)
  perform produccion._anular_tramo_pallet(t) from unnest(v_tramos || v_p.participacion_id) t where t is not null;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', null)));
  perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false);
  return jsonb_build_object('ok', true);
end $$;

create or replace function produccion.adjudicar_pallet(p_id uuid, p_empleado uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no text := produccion._permiso_pallet(p_registra);
  v_p  record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, participacion_id into v_p from produccion.pallets where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- los nuevos ya nacen con dueña y su tramo (075), o con los de cada aporte (078)
  if v_p.participacion_id is not null or exists (select 1 from produccion.pallets_abiertos where pallet_id = p_id) then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA', 'detalle', 'el pallet ya es de una operaria');
  end if;
  if p_empleado is null or not exists (select 1 from produccion.participaciones pa
      where pa.entidad = v_p.entidad and pa.entidad_id = v_p.entidad_id and pa.empleado_id = p_empleado) then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  update produccion.pallets set empleado_id = p_empleado where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function produccion.declarar_pallet(text, uuid, int, uuid, uuid, uuid) from public, anon;
grant execute on function produccion.declarar_pallet(text, uuid, int, uuid, uuid, uuid) to authenticated;
revoke execute on function produccion.cargar_aporte(uuid, uuid, text, uuid, int, uuid, uuid) from public, anon;
revoke execute on function produccion.cerrar_pallet_abierto(uuid, uuid) from public, anon;
revoke execute on function produccion.editar_aporte(uuid, int, uuid) from public, anon;
revoke execute on function produccion.borrar_aporte(uuid, uuid) from public, anon;
grant execute on function produccion.cargar_aporte(uuid, uuid, text, uuid, int, uuid, uuid) to authenticated;
grant execute on function produccion.cerrar_pallet_abierto(uuid, uuid) to authenticated;
grant execute on function produccion.editar_aporte(uuid, int, uuid) to authenticated;
grant execute on function produccion.borrar_aporte(uuid, uuid) to authenticated;
