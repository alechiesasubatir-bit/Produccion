-- ProdControl · 029 — fabricaciones en cola sin tanque: el administrador las deja encoladas (con sus
-- envasados ligados) y elige el tanque después. La tablet no las ve hasta que tienen tanque (v_tareas
-- sigue con join a tanques) y no se inician sin él (SIN_TANQUE).
-- Secciones: 1. fabricaciones · 2. accion() · 3. asignar_tanque · 4. v_flujo y v_historial

-- 1. fabricaciones: tanque opcional solo mientras está en cola (o si se canceló así) -------------
alter table produccion.fabricaciones alter column tanque_id drop not null;
alter table produccion.fabricaciones
  add constraint fabricaciones_tanque_al_arrancar_ck check (tanque_id is not null or estado in ('cola', 'cancelada'));

-- 2. accion(): una fabricación sin tanque no se inicia ------------------------------------------
-- Parche por ancla sobre la definición vigente (como 022–024).
do $mig$
declare
  v_def   text := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure);
  v_ancla text := E'    -- 3b. Un envasado en cola que espera fabricación';
  v_nuevo text := E'    -- 3a. Una fabricación en cola sin tanque no se inicia: primero se le asigna uno (029)\n'
               || E'    if p_entidad = ''fabricacion'' and p_accion = ''iniciar''\n'
               || E'       and (select f.tanque_id from produccion.fabricaciones f where f.id = p_id) is null then\n'
               || E'      raise exception using errcode = ''PC001'', message = ''SIN_TANQUE'';\n'
               || E'    end if;\n\n';
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '029: ancla de accion() no encontrada una sola vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);
end
$mig$;

-- 3. asignar_tanque: el panel le pone, cambia o saca el tanque a una fabricación en cola ---------
-- Mismo contrato que accion(): errores de negocio como {ok:false, codigo, detalle}.
create function produccion.asignar_tanque(p_fab_id uuid, p_tanque_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_fab    record;
  v_tanque record;
  v_antes  text;
  v_despues text;
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;

  select f.id, f.estado, f.litros, f.tanque_id into v_fab
  from produccion.fabricaciones f where f.id = p_fab_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'cola' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  if p_tanque_id is not null then
    select t.id, t.codigo, t.capacidad_l, t.activo into v_tanque from produccion.tanques t where t.id = p_tanque_id;
    if not found or not v_tanque.activo then
      return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', 'tanque inexistente o inactivo');
    end if;
    if v_fab.litros > v_tanque.capacidad_l then
      return jsonb_build_object('ok', false, 'codigo', 'CAPACIDAD_EXCEDIDA', 'detalle', v_tanque.capacidad_l::text);
    end if;
    v_despues := v_tanque.codigo;
  end if;
  if p_tanque_id is not distinct from v_fab.tanque_id then
    return jsonb_build_object('ok', true);
  end if;

  select codigo into v_antes from produccion.tanques where id = v_fab.tanque_id;
  -- el evento lo escribe esta función (con los códigos de tanque), no el trigger genérico
  perform set_config('produccion.evento_manual', '1', true);
  begin
    update produccion.fabricaciones set tanque_id = p_tanque_id where id = p_fab_id;
  exception when unique_violation then
    perform set_config('produccion.evento_manual', '', true);
    return jsonb_build_object('ok', false, 'codigo', 'TANQUE_OCUPADO', 'detalle', v_despues);
  end;
  perform set_config('produccion.evento_manual', '', true);

  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, datos)
  values ('fabricacion', p_fab_id, 'editar', auth.uid(),
    jsonb_build_object('tanque', jsonb_build_object('antes', v_antes, 'despues', v_despues)));

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function produccion.asignar_tanque(uuid, uuid) from public, anon;
grant execute on function produccion.asignar_tanque(uuid, uuid) to authenticated;

-- 4. v_flujo y v_historial: la fabricación sin tanque aparece igual (left join) ------------------
-- v_tareas NO se toca: su join a tanques es lo que la oculta de la tablet.
do $mig$
declare
  v       text;
  d       text;
  viejo   text := E'     JOIN produccion.tanques t ON ((t.id = f.tanque_id)))';
  n       int;
begin
  foreach v in array array['v_flujo', 'v_historial'] loop
    d := rtrim(pg_get_viewdef(format('produccion.%I', v)::regclass), E'; \n');
    n := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
    if n <> 1 then
      raise exception '029: %: esperaba 1 join interno a tanques, hay %', v, n;
    end if;
    execute format('create or replace view produccion.%I with (security_invoker = true) as ', v)
      || replace(d, viejo, E'     LEFT JOIN produccion.tanques t ON ((t.id = f.tanque_id)))');
  end loop;
end
$mig$;
