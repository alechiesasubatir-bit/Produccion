-- ProdControl · 022 — el vencimiento se puede dejar vacío al cargar la fabricación; desde la tablet
-- es obligatorio para iniciarla (la operaria lo carga con set_vencimiento antes de iniciar).
-- El panel puede iniciar sin vencimiento (no tiene dónde cargarlo); la operaria lo carga después.
-- Además: un envasado o fraccionado no se inicia sin operaria (OPERARIA_REQUERIDA).
--
-- Se parchean las definiciones vigentes (accion() viene de 021, crear_fabricacion_formula de 011)
-- en vez de copiarlas enteras: cada reemplazo tiene que aplicar exactamente una vez.

do $mig$
declare
  v_def   text;
  v_ancla text;
  v_nuevo text;
begin
  -- 1. accion(): VENCIMIENTO_FALTA al iniciar una fabricación desde planta sin vencimiento
  v_def := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb)'::regprocedure);
  v_ancla := E'    -- 4b. Fórmula: no se finaliza la fabricación';
  v_nuevo := E'    -- 4a. Vencimiento: desde la tablet no se inicia una fabricación sin fecha de vencimiento\n'
          || E'    if p_entidad = ''fabricacion'' and p_accion = ''iniciar'' and not v_panel\n'
          || E'       and (select f.vencimiento from produccion.fabricaciones f where f.id = p_id) is null then\n'
          || E'      raise exception using errcode = ''PC001'', message = ''VENCIMIENTO_FALTA'';\n'
          || E'    end if;\n\n';
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '022: ancla de accion() no encontrada una sola vez';
  end if;
  v_def := replace(v_def, v_ancla, v_nuevo || v_ancla);

  -- 1b. accion(): un envasado/fraccionado no se inicia sin operaria (quien acciona desde la tablet o,
  -- desde el panel, la asignada): sin ella no queda nadie para declarar la cantidad envasada.
  v_ancla := E'    -- 6. Reglas de envasado';
  v_nuevo := E'    -- 5b. Envasado/fraccionado: iniciar requiere operaria\n'
          || E'    if p_entidad in (''envasado'', ''fraccionado'') and p_accion = ''iniciar''\n'
          || E'       and coalesce(p_empleado_id, v_op) is null then\n'
          || E'      raise exception using errcode = ''PC001'', message = ''OPERARIA_REQUERIDA'';\n'
          || E'    end if;\n\n';
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '022: ancla de reglas de envasado no encontrada una sola vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);

  -- 2. crear_fabricacion_formula(): vencimiento vacío ('' o ausente) = null
  v_def := pg_get_functiondef('produccion.crear_fabricacion_formula(jsonb, jsonb)'::regprocedure);
  v_ancla := $a$(p_fab->>'vencimiento')::date$a$;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '022: ancla de crear_fabricacion_formula() no encontrada una sola vez';
  end if;
  execute replace(v_def, v_ancla, $a$nullif(trim(p_fab->>'vencimiento'), '')::date$a$);
end
$mig$;
