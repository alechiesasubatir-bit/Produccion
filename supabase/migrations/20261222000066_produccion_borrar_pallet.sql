-- ProdControl · 066 — el admin puede borrar un pallet declarado (además de editar sus unidades, 039).
-- Desde la ficha del Flujo y desde la ficha del Historial. Solo el panel (como editar_pallet). Queda en el
-- historial de la orden como evento «editar» con pallet {numero, antes, despues: null}. Los demás pallets
-- conservan su número. Su envío a Drive (052) se borra en cascada; el PDF ya subido queda en ETIQUETAS.

create function produccion.borrar_pallet(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p    record;
  v_disp text;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- el mismo lock de la orden que toman declarar/editar: los cambios de pallets de una orden van de a uno
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  delete from produccion.pallets where id = p_id returning entidad, entidad_id, numero, unidades into v_p;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', null)));
  perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.borrar_pallet(uuid) from public, anon;
grant execute on function produccion.borrar_pallet(uuid) to authenticated;
