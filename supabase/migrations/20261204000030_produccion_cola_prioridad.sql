-- ProdControl · 030 — cola con prioridad y orden manual. Al crear una fabricación el administrador
-- puede marcarla «Prioridad alta»: entra primera en la cola. Después el orden de la cola lo decide
-- solo el arrastre del administrador (ordenar_cola). La tablet ve las disponibles en ese orden.
-- Secciones: 1. fabricaciones · 2. posición al crear · 3. crear_fabricacion_formula · 4. ordenar_cola
--            5. v_flujo y v_tareas

-- 1. fabricaciones: marca de prioridad y posición en la cola -------------------------------------
alter table produccion.fabricaciones
  add column prioritaria boolean not null default false,
  add column orden_cola integer;
-- el panel marca la prioridad al crear; la posición solo la tocan el trigger y ordenar_cola
grant select (prioritaria, orden_cola) on produccion.fabricaciones to authenticated;
grant insert (prioritaria) on produccion.fabricaciones to authenticated;

-- las que ya esperan quedan por antigüedad
update produccion.fabricaciones f set orden_cola = o.n
from (select id, row_number() over (order by created_at, id)::int as n from produccion.fabricaciones where estado = 'cola') o
where o.id = f.id;

-- 2. posición al crear: la prioritaria va primera, el resto al final -----------------------------
-- La pone siempre la base (cubre el insert directo del panel y crear_fabricacion_formula).
create function produccion._trg_orden_cola() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado <> 'cola' then
    new.orden_cola := null;
  elsif new.prioritaria then
    new.orden_cola := coalesce((select min(f.orden_cola) from produccion.fabricaciones f where f.estado = 'cola'), 1) - 1;
  else
    new.orden_cola := coalesce((select max(f.orden_cola) from produccion.fabricaciones f where f.estado = 'cola'), 0) + 1;
  end if;
  return new;
end;
$$;

create trigger orden_cola_al_crear before insert on produccion.fabricaciones
  for each row execute function produccion._trg_orden_cola();

-- 3. crear_fabricacion_formula acepta prioritaria (parche por ancla, como 022–024) -----------------
do $mig$
declare
  v_def   text := pg_get_functiondef('produccion.crear_fabricacion_formula(jsonb, jsonb)'::regprocedure);
  v_cols  text := 'insert into produccion.fabricaciones (tanque_id, producto_id, litros, lote, vencimiento, fecha_formula, operaria_id)';
  v_vals  text := E'(p_fab->>''fecha_formula'')::date, (p_fab->>''operaria_id'')::uuid\n';
begin
  if (length(v_def) - length(replace(v_def, v_cols, ''))) / length(v_cols) <> 1
     or (length(v_def) - length(replace(v_def, v_vals, ''))) / length(v_vals) <> 1 then
    raise exception '030: anclas de crear_fabricacion_formula() no encontradas una sola vez';
  end if;
  v_def := replace(v_def, v_cols, replace(v_cols, 'operaria_id)', 'operaria_id, prioritaria)'));
  v_def := replace(v_def, v_vals,
    E'(p_fab->>''fecha_formula'')::date, (p_fab->>''operaria_id'')::uuid,\n'
    || E'      coalesce((p_fab->>''prioritaria'')::boolean, false)\n');
  execute v_def;
end
$mig$;

-- 4. ordenar_cola: el administrador deja la cola en el orden que arrastró --------------------------
-- Recibe TODAS las fabricaciones en cola, en el orden nuevo. Si la cola cambió mientras arrastraba
-- (alguien creó, inició o canceló una), COLA_CAMBIO: el panel recarga y vuelve a intentar.
create function produccion.ordenar_cola(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cola uuid[];
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;

  -- bloquea la cola: dos reordenamientos simultáneos se serializan
  select coalesce(array_agg(f.id order by f.id), '{}') into v_cola
  from (select id from produccion.fabricaciones where estado = 'cola' for update) f;

  if coalesce(array_length(p_ids, 1), 0) <> coalesce(array_length(v_cola, 1), 0)
     or (select array_agg(distinct i order by i) from unnest(p_ids) i) is distinct from nullif(v_cola, '{}') then
    return jsonb_build_object('ok', false, 'codigo', 'COLA_CAMBIO', 'detalle', null);
  end if;

  -- reordenar no es una edición de la orden: sin evento por fila
  perform set_config('produccion.evento_manual', '1', true);
  update produccion.fabricaciones f set orden_cola = o.n
  from unnest(p_ids) with ordinality as o(id, n)
  where f.id = o.id and f.orden_cola is distinct from o.n::int;
  perform set_config('produccion.evento_manual', '', true);

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function produccion.ordenar_cola(uuid[]) from public, anon;
grant execute on function produccion.ordenar_cola(uuid[]) to authenticated;

-- 5. v_flujo y v_tareas: prioritaria y orden_cola al final (las fabricaciones los llevan) ----------
do $mig$
declare
  v     text;
  d     text;
  fab   text := E'\n   FROM (((((produccion.fabricaciones f\n';
  n     int;
begin
  foreach v in array array['v_flujo', 'v_tareas'] loop
    d := rtrim(pg_get_viewdef(format('produccion.%I', v)::regclass), E'; \n');
    n := (length(d) - length(replace(d, fab, ''))) / length(fab);
    if n <> 1 then
      raise exception '030: %: esperaba 1 rama de fabricaciones, hay %', v, n;
    end if;
    d := replace(d, fab, E',\n    f.orden_cola,\n    f.prioritaria' || fab);
    -- envasados y fraccionados: sin posición ni prioridad
    d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.(envasados v|fraccionados x)\n)',
      E',\n    NULL::integer AS orden_cola,\n    false AS prioritaria\\1', 'g');
    if (length(d) - length(replace(d, 'AS orden_cola', ''))) / length('AS orden_cola') <> 2 then
      raise exception '030: %: no encontré las ramas de envasados y fraccionados', v;
    end if;
    execute format('create or replace view produccion.%I with (security_invoker = true) as ', v) || d;
  end loop;
end
$mig$;
