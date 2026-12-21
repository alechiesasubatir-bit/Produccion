-- ProdControl · 061 — una fabricación en cola puede tener un tanque ocupado.
--   1. Índice: varias en cola pueden compartir tanque (al crearla o con asignar_tanque); nunca dos en
--      fabricando/pausada/en_control/para_envasar en el mismo tanque (fabricaciones_tanque_abierta_uk sin 'cola').
--   2. _ocupante_tanque: la fabricación que ocupa de verdad el tanque (no en cola). «Tanque libre» = ninguna.
--   3. accion(fabricacion, iniciar) y verificar_tanque_limpio: con el tanque ocupado, TANQUE_OCUPADO (detalle =
--      código del tanque). La verificación también, porque se hace justo antes de iniciar (no sirve con el
--      tanque lleno). El tanque se bloquea al iniciar: dos en cola del mismo tanque no arrancan a la vez.
--   4. crear_granel_stock bloquea el tanque antes de insertar (choca con un iniciar simultáneo) y sigue
--      rechazando un tanque ocupado (el índice).
--   5. Alerta tanque_libre: cuando el tanque queda libre (lo que lo ocupaba se finalizó, canceló o borró) y tiene
--      fabricaciones en cola, avisa en la primera (orden_cola, created_at). Se va cuando esa se inicia, se
--      cancela o se va a otro tanque; si queda otra en cola en el tanque libre, pasa a la siguiente. Asignar una
--      en cola a un tanque ya libre no avisa (el flujo la muestra lista para iniciar).
--   6. Vistas: v_flujo y v_tareas traen tanque_ocupado (fabricación en cola con su tanque ocupado). v_tanque_estado
--      muestra al ocupante real y, si no hay, la primera en cola (no duplica tanques). v_historial no cambia (cada
--      fabricación trae su tanque, no hay duplicados).
-- Parche por ancla sobre pg_get_functiondef/pg_get_viewdef (como 059): cada ancla debe aparecer exactamente una vez.

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '061: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 1. índice ----------------------------------------------------------------------------------------------------
drop index produccion.fabricaciones_tanque_abierta_uk;
create unique index fabricaciones_tanque_abierta_uk on produccion.fabricaciones (tanque_id)
  where estado in ('fabricando', 'pausada', 'en_control', 'para_envasar');
create index fabricaciones_tanque_cola_idx on produccion.fabricaciones (tanque_id) where estado = 'cola';

-- 2. ocupante ---------------------------------------------------------------------------------------------------
-- La usan v_flujo y v_tareas (security invoker), por eso authenticated la puede ejecutar.
create function produccion._ocupante_tanque(p_tanque uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select f.id from produccion.fabricaciones f
  where f.tanque_id = p_tanque and f.estado in ('fabricando', 'pausada', 'en_control', 'para_envasar')
  limit 1
$$;
revoke execute on function produccion._ocupante_tanque(uuid) from public, anon;
grant execute on function produccion._ocupante_tanque(uuid) to authenticated;

-- 3. iniciar y verificar el tanque limpio ----------------------------------------------------------------------
do $mig$
declare
  f text := 'accion';
  d text := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$    -- 3b. Un envasado en cola que espera fabricación no se inicia ni admite operarias$a$,
    $a$    -- (061) Varias en cola comparten tanque: se inicia solo con el tanque libre. El tanque se bloquea:
    -- dos en cola del mismo tanque que arrancan a la vez se serializan y la segunda ve el tanque ocupado.
    if p_entidad = 'fabricacion' and p_accion = 'iniciar' and v_estado = 'cola' then
      select t.codigo into v_det
      from produccion.tanques t join produccion.fabricaciones fa on fa.tanque_id = t.id
      where fa.id = p_id
      for update of t;
      if produccion._ocupante_tanque((select fa.tanque_id from produccion.fabricaciones fa where fa.id = p_id)) is not null then
        raise exception using errcode = 'PC001', message = 'TANQUE_OCUPADO', detail = v_det;
      end if;
      v_det := null;
    end if;

    -- 3b. Un envasado en cola que espera fabricación no se inicia ni admite operarias$a$);
  execute d;

  f := 'verificar_tanque_limpio';
  d := pg_get_functiondef('produccion.verificar_tanque_limpio(uuid, uuid)'::regprocedure);
  d := pg_temp._parche(f, d,
    $a$  update produccion.fabricaciones set tanque_limpio_por = p_empleado, tanque_limpio_at = now() where id = p_fab;$a$,
    $a$  -- (061) con el tanque todavía ocupado no hay nada que verificar: se inicia cuando quede libre
  if produccion._ocupante_tanque((select fa.tanque_id from produccion.fabricaciones fa where fa.id = p_fab)) is not null then
    return jsonb_build_object('ok', false, 'codigo', 'TANQUE_OCUPADO', 'detalle',
      (select t.codigo from produccion.tanques t join produccion.fabricaciones fa on fa.tanque_id = t.id where fa.id = p_fab));
  end if;
  update produccion.fabricaciones set tanque_limpio_por = p_empleado, tanque_limpio_at = now() where id = p_fab;$a$);
  execute d;

  -- 4. granel de stock: bloquea el tanque (como iniciar); el índice sigue rechazando uno ocupado
  f := 'crear_granel_stock';
  d := pg_get_functiondef('produccion.crear_granel_stock(uuid, uuid, numeric, text)'::regprocedure);
  d := pg_temp._parche(f, d,
    $a$  begin
    insert into produccion.fabricaciones (tanque_id, producto_id, litros, lote, estado, origen, inicio, fin)$a$,
    $a$  perform 1 from produccion.tanques t where t.id = p_tanque_id for update;
  begin
    insert into produccion.fabricaciones (tanque_id, producto_id, litros, lote, estado, origen, inicio, fin)$a$);
  execute d;
end
$mig$;

-- 5. alerta tanque_libre ----------------------------------------------------------------------------------------
alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido', 'liberar', 'pallet', 'operaria_libre', 'tanque_libre'));

-- La alerta del tanque: con el tanque libre, en la primera en cola; si no, ninguna. p_crear: el tanque recién
-- quedó libre o la que tenía la alerta se fue (si no, solo se mueve o se corrige la que ya hay).
create function produccion._revisar_tanque_libre(p_tanque uuid, p_crear boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_primera uuid;
  v_texto   text;
  v_hay     boolean;
begin
  if p_tanque is null then
    return;
  end if;
  if produccion._ocupante_tanque(p_tanque) is null then
    select f.id, format('%s quedó libre: podés iniciar %s%s.', t.codigo, coalesce(p.nombre, 'la fabricación'),
                        case when nullif(trim(f.lote), '') is not null then format(' (lote %s)', trim(f.lote)) else '' end)
      into v_primera, v_texto
    from produccion.fabricaciones f
    join produccion.tanques t on t.id = f.tanque_id
    left join produccion.productos p on p.id = f.producto_id
    where f.tanque_id = p_tanque and f.estado = 'cola'
    order by f.orden_cola nulls last, f.created_at, f.id
    limit 1;
  end if;

  select exists (
    select 1 from produccion.alertas a join produccion.fabricaciones f on f.id = a.entidad_id
    where a.tipo = 'tanque_libre' and f.tanque_id = p_tanque and f.estado = 'cola'
  ) into v_hay;

  if v_primera is null or not (p_crear or v_hay) then
    delete from produccion.alertas a using produccion.fabricaciones f
    where a.tipo = 'tanque_libre' and f.id = a.entidad_id and f.tanque_id = p_tanque and f.estado = 'cola';
    return;
  end if;

  delete from produccion.alertas a using produccion.fabricaciones f
  where a.tipo = 'tanque_libre' and f.id = a.entidad_id and f.tanque_id = p_tanque and f.estado = 'cola'
    and f.id <> v_primera;
  update produccion.alertas set texto = v_texto
  where tipo = 'tanque_libre' and entidad_id = v_primera and texto is distinct from v_texto;
  if not found and not exists (select 1 from produccion.alertas where tipo = 'tanque_libre' and entidad_id = v_primera) then
    insert into produccion.alertas (tipo, entidad, entidad_id, texto) values ('tanque_libre', 'fabricacion', v_primera, v_texto)
      on conflict (tipo, entidad_id) do nothing;
  end if;
end $$;
revoke execute on function produccion._revisar_tanque_libre(uuid, boolean) from public, anon, authenticated;

-- Cambios de fabricaciones: el tanque que deja (o cuyo ocupante termina) y el que recibe.
create function produccion._trg_tanque_libre() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c_ocupa constant text[] := array['fabricando', 'pausada', 'en_control', 'para_envasar'];
  v_tenia boolean := false;
begin
  if tg_op = 'INSERT' then
    -- un granel de stock ocupa el tanque: se va la alerta de las que esperaban
    if new.estado = any (c_ocupa) then
      perform produccion._revisar_tanque_libre(new.tanque_id, false);
    end if;
    return null;
  end if;

  if tg_op = 'DELETE' then
    delete from produccion.alertas where tipo = 'tanque_libre' and entidad_id = old.id;
    v_tenia := found;
    perform produccion._revisar_tanque_libre(old.tanque_id, v_tenia or old.estado = any (c_ocupa));
    return null;
  end if;

  -- la que tenía la alerta salió de la cola de este tanque (se inició, se canceló o cambió de tanque)
  if new.estado <> 'cola' or new.tanque_id is distinct from old.tanque_id then
    delete from produccion.alertas where tipo = 'tanque_libre' and entidad_id = new.id;
    v_tenia := found;
  end if;

  perform produccion._revisar_tanque_libre(old.tanque_id,
    v_tenia or (old.estado = any (c_ocupa)
                and (not new.estado = any (c_ocupa) or new.tanque_id is distinct from old.tanque_id)));
  if new.tanque_id is distinct from old.tanque_id then
    perform produccion._revisar_tanque_libre(new.tanque_id, false);
  end if;
  return null;
end $$;
revoke execute on function produccion._trg_tanque_libre() from public, anon, authenticated;

create trigger tanque_libre after update of estado, tanque_id, orden_cola on produccion.fabricaciones
  for each row when (old.estado is distinct from new.estado or old.tanque_id is distinct from new.tanque_id
                     or old.orden_cola is distinct from new.orden_cola)
  execute function produccion._trg_tanque_libre();
create trigger tanque_libre_alta after insert on produccion.fabricaciones
  for each row execute function produccion._trg_tanque_libre();
create trigger tanque_libre_borrado after delete on produccion.fabricaciones
  for each row execute function produccion._trg_tanque_libre();

-- push: título de la alerta nueva
do $mig$
declare
  d text := pg_get_functiondef('produccion._push_alerta()'::regprocedure);
begin
  d := pg_temp._parche('_push_alerta', d,
    E'      when ''operaria_libre'' then ''Operaria libre''\n',
    E'      when ''operaria_libre'' then ''Operaria libre''\n      when ''tanque_libre'' then ''Tanque libre''\n');
  execute d;
end
$mig$;

-- 6. vistas ----------------------------------------------------------------------------------------------------
-- v_flujo y v_tareas: tanque_ocupado al final (solo la fabricación en cola con su tanque ocupado).
do $mig$
declare
  v text;
  d text;
  n int;
begin
  foreach v in array array['v_flujo', 'v_tareas'] loop
    d := rtrim(pg_get_viewdef(format('produccion.%I', v)::regclass), E'; \n');
    d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.fabricaciones f\n)',
      E',\n    ((f.estado = ''cola''::text) AND (produccion._ocupante_tanque(f.tanque_id) IS NOT NULL)) AS tanque_ocupado\\1');
    d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.(envasados v|fraccionados x)\n)',
      E',\n    false AS tanque_ocupado\\1', 'g');
    n := (length(d) - length(replace(d, 'AS tanque_ocupado' || E'\n   FROM (', ''))) / length('AS tanque_ocupado' || E'\n   FROM (');
    if n <> 3 then
      raise exception '061: %: esperaba 3 ramas (fabricaciones, envasados, fraccionados), encontré %', v, n;
    end if;
    execute format('create or replace view produccion.%I with (security_invoker = true) as ', v) || d;
  end loop;
end
$mig$;

-- v_tanque_estado: una fila por tanque. El contenido es el ocupante real; sin ocupante, la primera en cola
-- (estado 'cola', como hasta ahora con una sola en cola).
do $mig$
declare
  d text := rtrim(pg_get_viewdef('produccion.v_tanque_estado'::regclass), E'; \n');
begin
  d := pg_temp._parche('v_tanque_estado', d,
    E'            f.fecha_formula,\n',
    E'            f.fecha_formula,\n            f.orden_cola,\n');
  d := pg_temp._parche('v_tanque_estado', d,
    E'     LEFT JOIN abierta a ON ((a.tanque_id = t.id)))',
    E'     LEFT JOIN LATERAL ( SELECT ab.* FROM abierta ab WHERE ab.tanque_id = t.id\n'
    || E'          ORDER BY (ab.estado = ''cola''::text), ab.orden_cola NULLS LAST, ab.created_at, ab.id\n'
    || E'         LIMIT 1) a ON (true))');
  execute 'create or replace view produccion.v_tanque_estado with (security_invoker = true) as ' || d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);
