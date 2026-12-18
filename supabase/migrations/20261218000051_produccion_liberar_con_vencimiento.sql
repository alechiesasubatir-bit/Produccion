-- ProdControl · 051 — no se aprueba la liberación sin fecha de vencimiento.
-- registrar_control suma p_vencimiento: si la fabricación no tiene fecha, quien firma la carga en la misma
-- ventana y se guarda junto con la aprobación (evento «editar», como set_vencimiento_orden). Sin fecha
-- previa ni p_vencimiento, aprobar devuelve VENCIMIENTO_FALTA. Rechazar no la pide. Si la fabricación ya
-- tiene fecha, p_vencimiento se ignora (la fecha se corrige por set_vencimiento_orden, no al liberar).

drop function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean, uuid);
create function produccion.registrar_control(
  p_fab_id uuid, p_ph numeric, p_densidad numeric, p_perfume_ok boolean, p_perfume_comentario text,
  p_visual_ok boolean, p_visual_comentario text, p_observaciones text, p_resultado text,
  p_firmante uuid default null, p_viscosidad numeric default null, p_con_parametros boolean default true,
  p_registra uuid default null, p_vencimiento date default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_panel   boolean := produccion.es_panel();
  v_enc     boolean := produccion.es_encargada();
  v_con     boolean := coalesce(p_con_parametros, true);
  v_usuario uuid;   -- firma del panel (auth.users)
  v_emp     uuid;   -- firma de la encargada (core.funcionarios)
  v_firma   record;
  v_disp    text;
  v_fab     record;
  v_ph      numeric := p_ph;
  v_dens    numeric := p_densidad;
  v_visc    numeric := p_viscosidad;
  v_pok     boolean := p_perfume_ok;
  v_vok     boolean := p_visual_ok;
  v_perf    text := nullif(trim(p_perfume_comentario), '');
  v_vis     text := nullif(trim(p_visual_comentario), '');
  v_obs     text := nullif(trim(p_observaciones), '');
  v_intento int;
  v_id      uuid;
  v_motivo  text;
begin
  if not (v_panel or v_enc) then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;

  if v_panel then
    v_usuario := auth.uid();
    select f.nombre, f.archivo into v_firma from produccion.firmas f where f.perfil_id = v_usuario and f.activo;
  else
    if p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    v_emp := p_registra;
    select f.nombre, f.archivo into v_firma from produccion.firmas f where f.empleado_id = v_emp and f.activo;
  end if;
  if v_firma.archivo is null then
    return jsonb_build_object('ok', false, 'codigo', 'SIN_FIRMA', 'detalle', null);
  end if;
  select email into v_disp from public.perfiles where id = auth.uid();

  select f.id, f.estado, f.vencimiento into v_fab
  from produccion.fabricaciones f where f.id = p_fab_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'en_control' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  if not v_con then
    v_ph := null; v_dens := null; v_visc := null; v_pok := null; v_vok := null;
  end if;
  if v_pok is distinct from false then v_perf := null; end if;
  if v_vok is distinct from false then v_vis := null; end if;

  if p_resultado is null or p_resultado not in ('aprobado', 'rechazado')
     or (v_pok is false and v_perf is null)
     or (v_vok is false and v_vis is null)
     or (p_resultado = 'rechazado' and v_pok is not false and v_vok is not false and v_obs is null)
     or v_ph < 0 or v_ph > 14 or v_dens <= 0 or v_visc <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  -- 051: aprobar exige fecha de vencimiento (la que ya tenía o la que se carga ahora)
  if p_resultado = 'aprobado' and v_fab.vencimiento is null then
    if p_vencimiento is null then
      return jsonb_build_object('ok', false, 'codigo', 'VENCIMIENTO_FALTA', 'detalle', null);
    end if;
    perform set_config('produccion.evento_manual', '1', true);
    update produccion.fabricaciones set vencimiento = p_vencimiento where id = p_fab_id;
    perform set_config('produccion.evento_manual', '', true);
    insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
    values (v_emp, 'fabricacion', p_fab_id, 'editar', v_emp, auth.uid(), v_disp,
      jsonb_build_object('vencimiento', jsonb_build_object('antes', null, 'despues', p_vencimiento)));
  end if;

  select coalesce(max(c.intento), 0) + 1 into v_intento
  from produccion.controles c where c.fabricacion_id = p_fab_id;

  insert into produccion.controles (fabricacion_id, intento, con_parametros, ph, densidad, viscosidad,
    perfume_ok, perfume_comentario, visual_ok, visual_comentario, observaciones, resultado,
    firmado_por, firmado_empleado, firmado_nombre, origen, firma_archivo)
  values (p_fab_id, v_intento, v_con, v_ph, v_dens, v_visc, v_pok, v_perf, v_vok, v_vis, v_obs, p_resultado,
    v_usuario, v_emp, v_firma.nombre, case when v_panel then 'panel' else 'tablet' end, v_firma.archivo)
  returning id into v_id;

  if p_resultado = 'aprobado' then
    update produccion.fabricaciones set estado = 'para_envasar' where id = p_fab_id;
  else
    update produccion.fabricaciones set estado = 'fabricando', fin = null where id = p_fab_id;
  end if;

  select coalesce(string_agg(x.t, '; ' order by x.o), '') into v_motivo from (
    select 1 as o, format('perfume No OK (%s)', v_perf) as t where v_pok is false
    union all
    select 2, format('visual No OK (%s)', v_vis) where v_vok is false
    union all
    select 3, v_obs where v_obs is not null
  ) x;

  insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values (v_emp, 'fabricacion', p_fab_id, case when p_resultado = 'aprobado' then 'aprobar' else 'rechazar' end,
    v_emp, auth.uid(), v_disp, jsonb_build_object('control_id', v_id, 'intento', v_intento, 'motivo', v_motivo));

  return jsonb_build_object('ok', true, 'intento', v_intento);
end $$;
revoke execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean, uuid, date) from public, anon;
grant execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean, uuid, date) to authenticated;
