-- ProdControl · 067 — la encargada también edita las unidades de un pallet y lo borra (039 y 066 eran solo
-- del panel). Mismo permiso que declarar: panel, o encargada con p_registra encargada activa
-- (_permiso_pallet). El evento guarda quién firmó (registra_empleado).

drop function produccion.editar_pallet(uuid, int);
drop function produccion.borrar_pallet(uuid);

create function produccion.editar_pallet(p_id uuid, p_unidades int, p_registra uuid default null)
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
  select entidad, entidad_id, numero, unidades, retirado_at into v_p from produccion.pallets where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_p.unidades = p_unidades then return jsonb_build_object('ok', true); end if;
  update produccion.pallets set unidades = p_unidades where id = p_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', p_unidades)));
  if v_p.retirado_at is null then perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false); end if;
  return jsonb_build_object('ok', true);
end $$;

create function produccion.borrar_pallet(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no   text := produccion._permiso_pallet(p_registra);
  v_p    record;
  v_disp text;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- el mismo lock de la orden que toman declarar/editar: los cambios de pallets de una orden van de a uno
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  delete from produccion.pallets where id = p_id returning entidad, entidad_id, numero, unidades into v_p;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', null)));
  perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false);
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function produccion.editar_pallet(uuid, int, uuid) from public, anon;
revoke execute on function produccion.borrar_pallet(uuid, uuid) from public, anon;
grant execute on function produccion.editar_pallet(uuid, int, uuid) to authenticated;
grant execute on function produccion.borrar_pallet(uuid, uuid) to authenticated;
