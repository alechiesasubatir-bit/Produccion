-- 040: los parámetros de liberación se pueden enviar a firma también desde el panel y el modo encargada.
-- Antes solo la tablet de planta podía enviarlos: quien los cargaba en el panel sin tener firma no tenía
-- cómo guardarlos (solo Cancelar) y quien firmaba los tenía que cargar de nuevo.
-- Desde la tablet de planta sigue exigiendo una fabricante activa; aprobar/rechazar sigue en registrar_control.
-- La alerta «liberar» dice ahora que falta la firma: «Falta firma de liberación».
create or replace function produccion.enviar_parametros(
  p_fab_id uuid, p_ph numeric, p_densidad numeric, p_perfume_ok boolean, p_perfume_comentario text,
  p_visual_ok boolean, p_visual_comentario text, p_observaciones text, p_viscosidad numeric,
  p_con_parametros boolean, p_empleado uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_con   boolean := coalesce(p_con_parametros, true);
  v_ph    numeric := p_ph;
  v_dens  numeric := p_densidad;
  v_visc  numeric := p_viscosidad;
  v_pok   boolean := p_perfume_ok;
  v_vok   boolean := p_visual_ok;
  v_perf  text := nullif(trim(p_perfume_comentario), '');
  v_vis   text := nullif(trim(p_visual_comentario), '');
  v_obs   text := nullif(trim(p_observaciones), '');
  v_rol   text;
  v_fab   record;
  v_disp  text;
  v_planta boolean := produccion.es_planta() and not produccion.es_panel();
begin
  -- tablet de planta: la fabricante que envía (p_empleado) es obligatoria.
  -- panel / encargada sin firma: envía con su usuario; p_empleado es opcional (fabricante o encargada).
  if not (v_planta or produccion.es_panel() or produccion.es_encargada()) then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
  if v_planta or p_empleado is not null then
    select o.rol into v_rol from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
    where o.empleado_id = p_empleado and o.activo and f.estado <> 'baja';
    if v_rol is null then
      return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
    end if;
    if v_rol <> 'fabricante' and (v_planta or v_rol <> 'encargada') then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
  end if;

  select f.id, f.estado, f.lote, p.nombre as producto, t.codigo as tanque into v_fab
  from produccion.fabricaciones f
  join produccion.productos p on p.id = f.producto_id
  left join produccion.tanques t on t.id = f.tanque_id
  where f.id = p_fab_id for update of f;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'en_control' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  -- mismas reglas que registrar_control: sin «lleva parámetros» no se guarda ningún valor
  if not v_con then
    v_ph := null; v_dens := null; v_visc := null; v_pok := null; v_vok := null;
  end if;
  if v_pok is distinct from false then v_perf := null; end if;
  if v_vok is distinct from false then v_vis := null; end if;
  if (v_pok is false and v_perf is null) or (v_vok is false and v_vis is null)
     or v_ph < 0 or v_ph > 14 or v_dens <= 0 or v_visc <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  insert into produccion.parametros_enviados (fabricacion_id, con_parametros, ph, densidad, viscosidad, perfume_ok,
    perfume_comentario, visual_ok, visual_comentario, observaciones, cargado_empleado, cargado_at)
  values (p_fab_id, v_con, v_ph, v_dens, v_visc, v_pok, v_perf, v_vok, v_vis, v_obs, p_empleado, now())
  on conflict (fabricacion_id) do update set con_parametros = excluded.con_parametros, ph = excluded.ph,
    densidad = excluded.densidad, viscosidad = excluded.viscosidad, perfume_ok = excluded.perfume_ok,
    perfume_comentario = excluded.perfume_comentario, visual_ok = excluded.visual_ok,
    visual_comentario = excluded.visual_comentario, observaciones = excluded.observaciones,
    cargado_empleado = excluded.cargado_empleado, cargado_at = excluded.cargado_at;

  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  values ('liberar', 'fabricacion', p_fab_id,
    format('%s · lote %s · tanque %s: parámetros cargados, falta la firma de liberación.', v_fab.producto, coalesce(v_fab.lote, 'sin número'), coalesce(v_fab.tanque, '—')))
  -- un reenvío vuelve a avisar: la alerta queda sin leer y sin posponer
  on conflict (tipo, entidad_id) do update set texto = excluded.texto, leida = false, pospuesta_hasta = null;

  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values ('fabricacion', p_fab_id, 'editar', p_empleado, auth.uid(), v_disp, '{"parametros_enviados": true}');

  return jsonb_build_object('ok', true);
end $$;

-- push: título de la alerta «liberar»
create or replace function produccion._push_alerta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._push(
    case new.tipo
      when 'exceso_9h' then 'Más de 9 horas'
      when 'desvio_estandar' then 'Desvío del estándar'
      when 'pausa_larga' then 'Pausa larga'
      when 'falta_envasado' then 'Falta envasado'
      when 'sin_operaria' then 'Sin operaria'
      when 'sin_control' then 'Sin liberación'
      when 'granel_excedido' then 'No coincide con el granel'
      when 'liberar' then 'Falta firma de liberación'
      when 'pallet' then 'Pallet disponible'
      else 'Alerta'
    end,
    new.texto, 'alerta-' || new.id, 'alertas');
  return null;
end $$;

-- alertas «liberar» abiertas: mismo texto nuevo
update produccion.alertas set texto = regexp_replace(texto, ': lista para liberar\.$', ': parámetros cargados, falta la firma de liberación.')
where tipo = 'liberar';
