-- ProdControl · 047 — asignar operarias en espera (spec 2026-12-11-asignar-en-espera-design.md)
-- Admin o encargada eligen operarias ocupadas para un envasado/fraccionado: la orden queda en espera de
-- ellas. Una sola espera por operaria (asignarla a otra orden la mueve). En cola con asignadas, solo una
-- asignada la inicia (NO_ASIGNADA); al iniciar o sumarse, la asignación de esa persona se borra.
-- Cuando una asignada queda libre sale la alerta operaria_libre en su orden; v_flujo trae las asignadas.

-- 1. tabla ------------------------------------------------------------------------------------------------
create table produccion.asignaciones (
  id                uuid primary key default gen_random_uuid(),
  entidad           text not null check (entidad in ('envasado', 'fraccionado')),
  entidad_id        uuid not null,
  empleado_id       uuid not null unique references produccion.operarias (empleado_id) on delete cascade,
  asignada_por      uuid references auth.users (id) on delete set null,
  registra_empleado uuid,
  created_at        timestamptz not null default now()
);
create index asignaciones_orden_idx on produccion.asignaciones (entidad, entidad_id);
alter table produccion.asignaciones enable row level security;
create policy asignaciones_leer on produccion.asignaciones for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.asignaciones to authenticated;
alter publication supabase_realtime add table produccion.asignaciones;

-- 2. asignar_en_espera: reemplaza el conjunto de asignadas de la orden (lista vacía = quitar todas) ------
-- Las que estaban en espera de otra orden se mueven y vuelven en «movidas» (con la orden de donde venían).
create function produccion.asignar_en_espera(p_entidad text, p_id uuid, p_empleados uuid[], p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_panel   boolean := produccion.es_panel();
  v_estado  text;
  v_emps    uuid[];
  v_malo    uuid;
  v_nombre  text;
  v_movidas jsonb;
begin
  if not v_panel then
    if not produccion.es_encargada() or p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  else
    p_registra := null;
  end if;

  if p_entidad is null or p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  -- Lock de la orden: serializa con accion() (que también bloquea la orden antes que las operarias).
  if p_entidad = 'envasado' then
    select v.estado into v_estado from produccion.envasados v where v.id = p_id for update;
  else
    select x.estado into v_estado from produccion.fraccionados x where x.id = p_id for update;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado not in ('cola', 'activo', 'pausado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_estado, '_', ' ')));
  end if;

  select coalesce(array_agg(distinct e order by e), '{}') into v_emps
  from unnest(coalesce(p_empleados, '{}')) e where e is not null;

  -- Cada una: operaria activa con rol operaria
  select e into v_malo from unnest(v_emps) e
  where not exists (
    select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
    where o.empleado_id = e and o.rol = 'operaria' and o.activo and f.estado <> 'baja'
  )
  limit 1;
  if found then
    select n.nombre into v_nombre from produccion.v_nombres_operarias n where n.empleado_id = v_malo;
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', v_nombre);
  end if;

  -- Locks por operaria en orden de empleado_id, como accion()
  perform 1 from produccion.operarias o where o.empleado_id = any (v_emps) order by o.empleado_id for update;

  -- Las que esperaban otra orden se mueven
  select jsonb_agg(jsonb_build_object('empleado_id', a.empleado_id, 'entidad', a.entidad, 'entidad_id', a.entidad_id)
                   order by a.empleado_id)
    into v_movidas
  from produccion.asignaciones a
  where a.empleado_id = any (v_emps) and a.entidad_id <> p_id;
  delete from produccion.asignaciones a where a.empleado_id = any (v_emps) and a.entidad_id <> p_id;

  -- Las de esta orden que no vienen se quitan; las que ya estaban se quedan como están
  delete from produccion.asignaciones a
  where a.entidad = p_entidad and a.entidad_id = p_id and not (a.empleado_id = any (v_emps));
  insert into produccion.asignaciones (entidad, entidad_id, empleado_id, asignada_por, registra_empleado)
  select p_entidad, p_id, e, auth.uid(), p_registra from unnest(v_emps) e
  on conflict (empleado_id) do nothing;

  return jsonb_build_object('ok', true, 'movidas', coalesce(v_movidas, '[]'::jsonb));
end $$;
revoke execute on function produccion.asignar_en_espera(text, uuid, uuid[], uuid) from public, anon;
grant execute on function produccion.asignar_en_espera(text, uuid, uuid[], uuid) to authenticated;

-- 3. quitar_asignacion: saca a una operaria de su espera (si no tenía, igual ok) -------------------------
create function produccion.quitar_asignacion(p_empleado uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.es_panel() then
    if not produccion.es_encargada() or p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  end if;
  delete from produccion.asignaciones a where a.empleado_id = p_empleado;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.quitar_asignacion(uuid, uuid) from public, anon;
grant execute on function produccion.quitar_asignacion(uuid, uuid) to authenticated;

-- 4. accion(): NO_ASIGNADA al iniciar y borrado de la asignación al iniciar/sumarse ----------------------
do $do$
declare
  v_def    text;
  v_ancla1 text := '    -- una operaria en un solo envasado activo a la vez (los pausados no bloquean, como en 013).';
  v_nuevo1 text := $a$    -- (047) Orden en cola con operarias asignadas en espera: solo la inicia una de ellas
    if p_entidad in ('envasado', 'fraccionado') and p_accion = 'iniciar'
       and exists (select 1 from produccion.asignaciones a where a.entidad = p_entidad and a.entidad_id = p_id)
       and not exists (select 1 from produccion.asignaciones a where a.entidad = p_entidad and a.entidad_id = p_id
                         and a.empleado_id = coalesce(p_empleado_id, v_op)) then
      select string_agg(n.nombre, ', ' order by n.nombre) into v_det
      from produccion.asignaciones a join produccion.v_nombres_operarias n on n.empleado_id = a.empleado_id
      where a.entidad = p_entidad and a.entidad_id = p_id;
      raise exception using errcode = 'PC001', message = 'NO_ASIGNADA', detail = v_det;
    end if;

$a$;
  v_ancla2 text := '    -- (033) alguien la retoma, o se cierra: se va el aviso de «quedó sin terminar»';
  v_nuevo2 text := $a$    -- (047) quien entra deja de estar en espera de esta orden
    if p_entidad in ('envasado', 'fraccionado') and p_accion in ('iniciar', 'sumarse') then
      delete from produccion.asignaciones
      where empleado_id = coalesce(p_empleado_id, v_op) and entidad_id = p_id;
    end if;

$a$;
begin
  select pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure) into v_def;
  if (length(v_def) - length(replace(v_def, v_ancla1, ''))) / length(v_ancla1) <> 1 then
    raise exception '047: la ancla 1 de accion() no aparece exactamente una vez';
  end if;
  if (length(v_def) - length(replace(v_def, v_ancla2, ''))) / length(v_ancla2) <> 1 then
    raise exception '047: la ancla 2 de accion() no aparece exactamente una vez';
  end if;
  v_def := replace(v_def, v_ancla1, v_nuevo1 || v_ancla1);
  v_def := replace(v_def, v_ancla2, v_nuevo2 || v_ancla2);
  execute v_def;
end $do$;

-- 5. alerta operaria_libre ----------------------------------------------------------------------------------
-- Una sola por orden (alertas_tipo_entidad_uk): nombra a todas sus asignadas que están libres. Se vuelve a
-- crear (sin leer, con aviso push) cuando una asignada pasa de ocupada a libre; si no, solo cambia el texto.
alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido', 'liberar', 'pallet', 'operaria_libre'));

-- Título de la orden activa donde la operaria tiene participación abierta; null = libre (regla de OPERARIA_OCUPADA).
-- La usa v_flujo (security invoker), por eso authenticated la puede ejecutar.
create function produccion._ocupada_en(p_empleado uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(o.titulo, 'otra orden')
  from (
    select p.entidad, p.entidad_id from produccion.participaciones p
    where p.empleado_id = p_empleado and p.hasta is null
      and ((p.entidad = 'envasado' and exists (
              select 1 from produccion.envasados v where v.id = p.entidad_id and v.estado = 'activo'))
        or (p.entidad = 'fraccionado' and exists (
              select 1 from produccion.fraccionados x where x.id = p.entidad_id and x.estado = 'activo')))
    order by p.desde desc, p.id
    limit 1
  ) q
  left join lateral produccion._orden_pallet(q.entidad, q.entidad_id) o on true
$$;
revoke execute on function produccion._ocupada_en(uuid) from public, anon;
grant execute on function produccion._ocupada_en(uuid) to authenticated;

-- La alerta de la orden según sus asignadas libres (orden en cola/activo/pausado). Ninguna → se borra.
-- p_reabrir: borrar y volver a crear (sale el push); si no, solo se actualiza el texto de la que haya.
create function produccion._revisar_alerta_libre(p_entidad text, p_id uuid, p_reabrir boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_titulo  text;
  v_estado  text;
  v_nombres text[];
  v_n       int;
  v_texto   text;
begin
  select o.titulo, o.estado into v_titulo, v_estado from produccion._orden_pallet(p_entidad, p_id) o;
  if v_estado in ('cola', 'activo', 'pausado') then
    select array_agg(n.nombre order by a.created_at, a.empleado_id) into v_nombres
    from produccion.asignaciones a join produccion.v_nombres_operarias n on n.empleado_id = a.empleado_id
    where a.entidad = p_entidad and a.entidad_id = p_id and produccion._ocupada_en(a.empleado_id) is null;
  end if;
  v_n := coalesce(cardinality(v_nombres), 0);
  if v_n = 0 then
    delete from produccion.alertas where tipo = 'operaria_libre' and entidad_id = p_id;
    return;
  end if;

  v_texto := case when v_n = 1 then v_nombres[1] || ' quedó libre: puede '
                  else array_to_string(v_nombres[1:v_n - 1], ', ') || ' y ' || v_nombres[v_n] || ' quedaron libres: pueden '
             end
             || case when v_estado = 'cola' then 'iniciar ' else 'sumarse a ' end
             || coalesce(v_titulo, 'la orden') || '.';
  if p_reabrir then
    delete from produccion.alertas where tipo = 'operaria_libre' and entidad_id = p_id;
    insert into produccion.alertas (tipo, entidad, entidad_id, texto) values ('operaria_libre', p_entidad, p_id, v_texto);
  else
    update produccion.alertas set texto = v_texto
    where tipo = 'operaria_libre' and entidad_id = p_id and texto is distinct from v_texto;
  end if;
end $$;

-- Revisa las órdenes donde esperan estas operarias. p_reabrir solo vale para la orden de alguna que esté libre,
-- y nunca con una Pausa General abierta (quedan todas libres a la vez: sin push, solo texto).
create function produccion._revisar_libres(p_empleados uuid[], p_reabrir boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  p_reabrir := p_reabrir and (produccion._pausa_general_abierta()).id is null;
  for r in
    select a.entidad, a.entidad_id, bool_or(produccion._ocupada_en(a.empleado_id) is null) as alguna_libre
    from produccion.asignaciones a
    where a.empleado_id = any (p_empleados)
    group by a.entidad, a.entidad_id
  loop
    perform produccion._revisar_alerta_libre(r.entidad, r.entidad_id, p_reabrir and r.alguna_libre);
  end loop;
end $$;
revoke execute on function produccion._revisar_alerta_libre(text, uuid, boolean) from public, anon, authenticated;
revoke execute on function produccion._revisar_libres(uuid[], boolean) from public, anon, authenticated;

-- 6. triggers -----------------------------------------------------------------------------------------------
-- Participaciones: al cerrarse una en una orden activa, la operaria puede quedar libre (push); al abrirse una,
-- puede dejar de estarlo (solo texto) y deja de estar en espera de esa orden (entre como entre: iniciar,
-- sumarse, reanudar o arranque_general).
create function produccion._libres_participacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    delete from produccion.asignaciones where empleado_id = new.empleado_id and entidad_id = new.entidad_id;
    perform produccion._revisar_libres(array[new.empleado_id], false);
  elsif (new.entidad = 'envasado' and exists (
           select 1 from produccion.envasados v where v.id = new.entidad_id and v.estado = 'activo'))
     or (new.entidad = 'fraccionado' and exists (
           select 1 from produccion.fraccionados x where x.id = new.entidad_id and x.estado = 'activo')) then
    perform produccion._revisar_libres(array[new.empleado_id], true);
  end if;
  return null;
end $$;
create trigger libres_participacion_cierra after update of hasta on produccion.participaciones
  for each row when (old.hasta is null and new.hasta is not null and new.entidad in ('envasado', 'fraccionado'))
  execute function produccion._libres_participacion();
create trigger libres_participacion_abre after insert on produccion.participaciones
  for each row when (new.hasta is null and new.entidad in ('envasado', 'fraccionado'))
  execute function produccion._libres_participacion();

-- Envasados/fraccionados: al cerrarse o cancelarse se van sus asignaciones; al salir de activo, quienes
-- trabajaban ahí pueden quedar libres (push); al entrar en activo dejan de estarlo (solo texto).
create function produccion._libres_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_entidad text := case tg_table_name when 'envasados' then 'envasado' else 'fraccionado' end;
  v_emps    uuid[];
begin
  if tg_op = 'DELETE' then
    delete from produccion.asignaciones where entidad = v_entidad and entidad_id = old.id;
    return null;
  end if;

  if new.estado in ('finalizado', 'cancelado') then
    delete from produccion.asignaciones where entidad = v_entidad and entidad_id = new.id;
  else
    -- cola → activo cambia «puede iniciar» por «pueden sumarse a»
    perform produccion._revisar_alerta_libre(v_entidad, new.id, false);
  end if;

  if old.estado = 'activo' or new.estado = 'activo' then
    select array_agg(p.empleado_id) into v_emps from produccion.participaciones p
    where p.entidad = v_entidad and p.entidad_id = new.id and p.hasta is null;
    if v_emps is not null then
      perform produccion._revisar_libres(v_emps, old.estado = 'activo');
    end if;
  end if;
  return null;
end $$;
create trigger libres_estado after update of estado on produccion.envasados
  for each row when (old.estado is distinct from new.estado) execute function produccion._libres_orden();
create trigger libres_estado after update of estado on produccion.fraccionados
  for each row when (old.estado is distinct from new.estado) execute function produccion._libres_orden();
create trigger libres_borrado after delete on produccion.envasados
  for each row execute function produccion._libres_orden();
create trigger libres_borrado after delete on produccion.fraccionados
  for each row execute function produccion._libres_orden();

-- Asignaciones: al irse una (inició, se sumó, se movió, se quitó o se cerró la orden) el texto se achica o
-- la alerta se borra, sin aviso nuevo.
create function produccion._libres_asignacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._revisar_alerta_libre(old.entidad, old.entidad_id, false);
  return null;
end $$;
create trigger libres_asignacion after delete on produccion.asignaciones
  for each row execute function produccion._libres_asignacion();

-- 7. push: título de la alerta nueva (parche por ancla) --------------------------------------------------------
do $do$
declare
  v_def   text;
  v_ancla text := E'      when ''pallet'' then ''Pallet disponible''\n';
begin
  select pg_get_functiondef('produccion._push_alerta()'::regprocedure) into v_def;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '047: la ancla de _push_alerta() no aparece exactamente una vez';
  end if;
  v_def := replace(v_def, v_ancla, v_ancla || E'      when ''operaria_libre'' then ''Operaria libre''\n');
  execute v_def;
end $do$;

-- 8. v_flujo.asignadas: [{empleado_id, nombre, ocupada_en}] por orden de asignación (columna al final) -------
do $mig$
declare
  d text;
  n int;
begin
  d := rtrim(pg_get_viewdef('produccion.v_flujo'::regclass), E'; \n');

  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.fabricaciones f\n)', E',\n    ''[]''::jsonb AS asignadas\\1');
  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.envasados v\n)',
    E',\n    ( SELECT COALESCE(jsonb_agg(jsonb_build_object(''empleado_id'', a.empleado_id, ''nombre'', fu.nombre, '
    || E'''ocupada_en'', produccion._ocupada_en(a.empleado_id)) ORDER BY a.created_at, a.empleado_id), ''[]''::jsonb)\n'
    || E'           FROM produccion.asignaciones a JOIN core.funcionarios fu ON fu.id = a.empleado_id\n'
    || E'          WHERE a.entidad = ''envasado'' AND a.entidad_id = v.id) AS asignadas\\1');
  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.fraccionados x\n)',
    E',\n    ( SELECT COALESCE(jsonb_agg(jsonb_build_object(''empleado_id'', a.empleado_id, ''nombre'', fu.nombre, '
    || E'''ocupada_en'', produccion._ocupada_en(a.empleado_id)) ORDER BY a.created_at, a.empleado_id), ''[]''::jsonb)\n'
    || E'           FROM produccion.asignaciones a JOIN core.funcionarios fu ON fu.id = a.empleado_id\n'
    || E'          WHERE a.entidad = ''fraccionado'' AND a.entidad_id = x.id) AS asignadas\\1');

  n := (length(d) - length(replace(d, 'AS asignadas' || E'\n   FROM (', ''))) / length('AS asignadas' || E'\n   FROM (');
  if n <> 3 then
    raise exception '047: v_flujo: esperaba 3 ramas (fabricaciones, envasados, fraccionados), encontré %', n;
  end if;

  execute 'create or replace view produccion.v_flujo with (security_invoker = true) as ' || d;
end
$mig$;
