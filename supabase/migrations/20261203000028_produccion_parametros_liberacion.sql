-- ProdControl · 028 — «Control» pasa a llamarse «Parámetros de liberación» y suma viscosidad.
-- Cada liberación lleva un tilde general «lleva parámetros»: sin tilde no se guarda ningún valor;
-- con tilde se cargan los valores que se tengan (pH, densidad, viscosidad, perfume, visual) y
-- ninguno es obligatorio, para cualquier tipo de producto (también polvos). Provisorio: más adelante
-- se definirán obligatorios. Rechazar sigue exigiendo un motivo (algo No OK o una observación).
-- Secciones: 1. controles · 2. registrar_control · 3. v_historial · 4. texto de la alerta sin_control

-- 1. controles ----------------------------------------------------------------------------------
alter table produccion.controles
  add column viscosidad numeric check (viscosidad > 0),
  add column con_parametros boolean not null default true,
  alter column perfume_ok drop not null,
  alter column visual_ok drop not null;

-- 2. registrar_control (de 025): viscosidad, tilde general y todo opcional ---------------------
drop function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid);

create function produccion.registrar_control(
  p_fab_id uuid,
  p_ph numeric,
  p_densidad numeric,
  p_perfume_ok boolean,
  p_perfume_comentario text,
  p_visual_ok boolean,
  p_visual_comentario text,
  p_observaciones text,
  p_resultado text,
  p_firmante uuid default null,
  p_viscosidad numeric default null,
  p_con_parametros boolean default true
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_panel   boolean := produccion.es_panel();
  v_planta  boolean := produccion.es_planta();
  v_con     boolean := coalesce(p_con_parametros, true);
  v_usuario uuid;   -- firma del panel (auth.users)
  v_emp     uuid;   -- firma de la tablet (core.funcionarios)
  v_nombre  text;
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
  if not (v_panel or v_planta) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;

  -- Firmante: el panel firma con su usuario; la tablet, con la operaria de la sesión
  if v_panel then
    v_usuario := auth.uid();
    select coalesce(nullif(trim(p.nombre), ''), p.email) into v_nombre
    from public.perfiles p where p.id = v_usuario;
  else
    if p_firmante is null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    select f.nombre into v_nombre
    from produccion.operarias o
    join core.funcionarios f on f.id = o.empleado_id
    where o.empleado_id = p_firmante and o.activo and f.estado <> 'baja';
    if v_nombre is null then
      return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
    end if;
    v_emp := p_firmante;
    select email into v_disp from public.perfiles where id = auth.uid();
  end if;

  select f.id, f.estado into v_fab
  from produccion.fabricaciones f where f.id = p_fab_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_fab.estado <> 'en_control' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_fab.estado, '_', ' ')));
  end if;

  -- Sin tilde «lleva parámetros»: no se guarda ningún valor
  if not v_con then
    v_ph := null; v_dens := null; v_visc := null; v_pok := null; v_vok := null;
  end if;
  if v_pok is distinct from false then v_perf := null; end if;
  if v_vok is distinct from false then v_vis := null; end if;

  if p_resultado is null or p_resultado not in ('aprobado', 'rechazado')
     or (v_pok is false and v_perf is null)
     or (v_vok is false and v_vis is null)
     -- rechazar exige un motivo: algo No OK o una observación
     or (p_resultado = 'rechazado' and v_pok is not false and v_vok is not false and v_obs is null)
     or v_ph < 0 or v_ph > 14 or v_dens <= 0 or v_visc <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  select coalesce(max(c.intento), 0) + 1 into v_intento
  from produccion.controles c where c.fabricacion_id = p_fab_id;

  insert into produccion.controles (fabricacion_id, intento, con_parametros, ph, densidad, viscosidad,
    perfume_ok, perfume_comentario, visual_ok, visual_comentario, observaciones, resultado,
    firmado_por, firmado_empleado, firmado_nombre, origen)
  values (p_fab_id, v_intento, v_con, v_ph, v_dens, v_visc, v_pok, v_perf, v_vok, v_vis, v_obs, p_resultado,
    v_usuario, v_emp, v_nombre, case when v_panel then 'panel' else 'tablet' end)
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

  -- evento: en la tablet lo hizo la operaria (empleado_id) desde el usuario de la tablet
  insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values ('fabricacion', p_fab_id, case when p_resultado = 'aprobado' then 'aprobar' else 'rechazar' end,
    v_emp, auth.uid(), v_disp, jsonb_build_object('control_id', v_id, 'intento', v_intento, 'motivo', v_motivo));

  return jsonb_build_object('ok', true, 'intento', v_intento);
end;
$$;

revoke execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean) from public, anon;
grant execute on function produccion.registrar_control(uuid, numeric, numeric, boolean, text, boolean, text, text, text, uuid, numeric, boolean) to authenticated;

-- 3. v_historial: viscosidad y el tilde viajan en el jsonb de controles --------------------------
do $$
declare
  d text := rtrim(pg_get_viewdef('produccion.v_historial'::regclass), E'; \n');
  viejo text := '''densidad'', c.densidad,';
  n int := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
begin
  if n <> 1 then
    raise exception '028: v_historial cambió: esperaba 1 bloque de controles, hay %', n;
  end if;
  execute 'create or replace view produccion.v_historial with (security_invoker = true) as '
    || replace(d, viejo, viejo || ' ''viscosidad'', c.viscosidad, ''con_parametros'', c.con_parametros,');
end $$;

-- 4. revisar_alertas: el texto de sin_control habla de liberación -------------------------------
do $$
declare
  d text := pg_get_functiondef('produccion.revisar_alertas'::regproc);
  viejo text := 'lleva más de 1 h esperando el control.';
  n int := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
begin
  if n <> 1 then
    raise exception '028: revisar_alertas cambió: esperaba 1 texto de sin_control, hay %', n;
  end if;
  execute replace(d, viejo, 'lleva más de 1 h esperando los parámetros de liberación.');
end $$;
