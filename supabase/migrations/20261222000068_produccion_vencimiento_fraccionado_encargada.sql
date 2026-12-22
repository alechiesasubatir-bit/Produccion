-- ProdControl · 068 — el vencimiento del fraccionado lo cargan admin o encargada desde el panel, en cola o
-- durante (además de al crearlo, que hace el admin en Nueva orden). set_vencimiento_orden suma p_registra:
-- la encargada (rol encargada, sin panel) firma con una encargada activa y solo en fraccionados; el evento
-- guarda quién firmó (registra_empleado). Panel y tablet de planta no cambian.

drop function produccion.set_vencimiento_orden(text, uuid, date, uuid);

create function produccion.set_vencimiento_orden(
  p_entidad text, p_id uuid, p_fecha date, p_empleado_id uuid default null, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_panel  boolean := produccion.es_panel();
  v_planta boolean := produccion.es_planta();
  v_enc    boolean := produccion.es_encargada() and not produccion.es_panel();
  v_disp   text;
  v_estado text;
  v_antes  date;
  v_fab_v  date;
begin
  if not (v_panel or v_planta or v_enc) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  if p_fecha is null or p_entidad is null or p_entidad not in ('fabricacion', 'envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  if v_planta and not v_panel and p_entidad <> 'fabricacion' then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
  -- 068: la encargada firma ella (encargada activa) y solo el vencimiento de un fraccionado
  if v_enc then
    if produccion._permiso_pallet(p_registra) is not null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    if p_entidad <> 'fraccionado' then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
    select email into v_disp from public.perfiles where id = auth.uid();
  elsif not v_panel then
    if p_empleado_id is null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    if not exists (
      select 1 from produccion.operarias o
      join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_empleado_id and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
    end if;
    select email into v_disp from public.perfiles where id = auth.uid();
  end if;

  if p_entidad = 'fabricacion' then
    select f.estado, f.vencimiento into v_estado, v_antes
    from produccion.fabricaciones f where f.id = p_id for update;
  elsif p_entidad = 'envasado' then
    select v.estado, v.vencimiento, f.vencimiento into v_estado, v_antes, v_fab_v
    from produccion.envasados v
    left join produccion.fabricaciones f on f.id = v.fabricacion_id
    where v.id = p_id for update of v;
  else
    select x.estado, x.vencimiento into v_estado, v_antes
    from produccion.fraccionados x where x.id = p_id for update;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado in ('finalizada', 'cancelada', 'finalizado', 'cancelado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', v_estado));
  end if;
  if p_entidad = 'envasado' and v_fab_v is not null then
    return jsonb_build_object('ok', false, 'codigo', 'NO_EDITABLE', 'detalle', null);
  end if;
  -- la tablet: solo quien participa (la encargada y el panel cargan por cualquiera)
  if not v_panel and not v_enc
     and exists (select 1 from produccion.participaciones pa
                 where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null)
     and not exists (select 1 from produccion.participaciones pa
                     where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null
                       and pa.empleado_id = p_empleado_id) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_PARTICIPA', 'detalle', null);
  end if;

  perform set_config('produccion.evento_manual', '1', true);
  if p_entidad = 'fabricacion' then
    update produccion.fabricaciones set vencimiento = p_fecha where id = p_id;
  elsif p_entidad = 'envasado' then
    update produccion.envasados set vencimiento = p_fecha where id = p_id;
  else
    update produccion.fraccionados set vencimiento = p_fecha where id = p_id;
  end if;
  perform set_config('produccion.evento_manual', '', true);

  insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, registra_empleado, datos)
  values (p_entidad, p_id, 'editar', case when v_enc then null else p_empleado_id end, auth.uid(), v_disp,
    case when v_enc then p_registra end,
    jsonb_build_object('vencimiento', jsonb_build_object('antes', v_antes, 'despues', p_fecha)));

  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.set_vencimiento_orden(text, uuid, date, uuid, uuid) from public, anon;
grant execute on function produccion.set_vencimiento_orden(text, uuid, date, uuid, uuid) to authenticated;
