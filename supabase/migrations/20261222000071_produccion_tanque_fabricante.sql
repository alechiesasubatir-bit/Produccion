-- ProdControl · 071 — la fabricante asigna (o cambia) el tanque de una fabricación en cola desde la tablet.
-- Solo lo asigna: la orden sigue en cola y la inicia ella misma o el admin. Desde la tablet va por una
-- fabricante activa (p_empleado_id) y no se puede dejar sin tanque (eso sigue siendo del admin). La pausa
-- general bloquea a la planta, como en accion(). Mismas reglas de tanque que el panel (029, 061).

drop function produccion.asignar_tanque(uuid, uuid);

create function produccion.asignar_tanque(p_fab_id uuid, p_tanque_id uuid, p_empleado_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_panel  boolean := produccion.es_panel();
  v_fab    record;
  v_tanque record;
  v_antes  text;
  v_despues text;
  v_pausa_ini timestamptz;
begin
  if not v_panel then
    if not produccion.es_planta() or p_empleado_id is null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    if not exists (
      select 1 from produccion.operarias o
      join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_empleado_id and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
    end if;
    if not exists (select 1 from produccion.operarias o where o.empleado_id = p_empleado_id and o.rol = 'fabricante') then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
    -- desde la tablet no se saca el tanque
    if p_tanque_id is null then
      return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', 'elegí un tanque');
    end if;
    lock table produccion.pausas_generales in row exclusive mode;
    v_pausa_ini := (produccion._pausa_general_abierta()).inicio;
    if v_pausa_ini is not null then
      return jsonb_build_object('ok', false, 'codigo', 'PAUSA_GENERAL',
        'detalle', to_char(v_pausa_ini at time zone 'America/Montevideo', 'HH24:MI'));
    end if;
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

  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, empleado_id, datos)
  values ('fabricacion', p_fab_id, 'editar', auth.uid(), case when v_panel then null else p_empleado_id end,
    jsonb_build_object('tanque', jsonb_build_object('antes', v_antes, 'despues', v_despues)));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function produccion.asignar_tanque(uuid, uuid, uuid) from public, anon;
grant execute on function produccion.asignar_tanque(uuid, uuid, uuid) to authenticated;
