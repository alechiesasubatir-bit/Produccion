-- 041: los pallets no se siguen hasta el retiro. Al declararlo queda retirado en el mismo momento (por quien
-- lo declara); se manda el push «Pallet disponible», pero no queda alerta pendiente en Alertas.
-- Los pendientes de antes se dan por retirados al declararlos y se borran sus alertas.
create or replace function produccion.declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_o      record;
  v_numero int;
  v_id     uuid;
  v_suma   int;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  select * into v_o from produccion._orden_pallet(p_entidad, p_id, true);
  if v_o.estado is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_o.estado, '_', ' ')));
  end if;
  if p_unidades is null or p_unidades <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  select coalesce(max(numero), 0) + 1 into v_numero from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  -- sin seguimiento del retiro: queda retirado al declararlo (041)
  insert into produccion.pallets (entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado,
    retirado_at, retirado_por, retirado_empleado)
  values (p_entidad, p_id, v_numero, p_unidades, auth.uid(), case when produccion.es_panel() then null else p_registra end,
    now(), auth.uid(), case when produccion.es_panel() then null else p_registra end)
  returning id into v_id;
  select coalesce(sum(unidades), 0) into v_suma from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  -- solo el aviso push, sin alerta pendiente
  perform produccion._push('Pallet disponible',
    format('%s · lote %s · pallet Nº %s (%s u).', coalesce(v_o.titulo, 'orden'), coalesce(v_o.lote, 'sin número'), v_numero, p_unidades),
    'pallet-' || v_id, null);
  return jsonb_build_object('ok', true, 'id', v_id, 'numero', v_numero, 'suma', v_suma, 'cantidad_orden', v_o.cantidad,
    'declarado_at', (select declarado_at from produccion.pallets where id = v_id));
end $$;

-- pendientes de antes: retirados cuando se declararon; sin alertas «pallet»
update produccion.pallets
set retirado_at = declarado_at, retirado_por = declarado_por, retirado_empleado = declarado_empleado
where retirado_at is null;
delete from produccion.alertas where tipo = 'pallet';
