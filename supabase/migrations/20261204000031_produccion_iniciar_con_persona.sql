-- ProdControl · 031 — nada se inicia sin quien lo haga. Una fabricación no arranca sin fabricante
-- (antes el panel podía iniciarla sin nadie) y envasado/fraccionado ya exigían operaria (022).
-- Quien inicia —la elegida en la llamada o, desde el panel, la asignada en la orden— tiene que
-- estar activa y tener el rol de la orden: fabricante en fabricación, operaria en envasado/fraccionado.
-- Parche por ancla sobre la definición vigente de accion() (como 022–024 y 029).

do $mig$
declare
  v_def   text := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure);
  v_ancla text := E'    -- 5b. Envasado/fraccionado: iniciar requiere operaria\n';
  v_nuevo text :=
       E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n'
    || E'    if p_entidad = ''fabricacion'' and p_accion = ''iniciar''\n'
    || E'       and coalesce(p_empleado_id, v_op) is null then\n'
    || E'      raise exception using errcode = ''PC001'', message = ''FABRICANTE_REQUERIDA'';\n'
    || E'    end if;\n'
    || E'    -- (031) Quien inicia (la elegida o la asignada en la orden) está activa y tiene el rol de la orden\n'
    || E'    if p_accion = ''iniciar'' and coalesce(p_empleado_id, v_op) is not null then\n'
    || E'      if not exists (\n'
    || E'        select 1 from produccion.operarias o\n'
    || E'        join core.funcionarios f on f.id = o.empleado_id\n'
    || E'        where o.empleado_id = coalesce(p_empleado_id, v_op) and o.activo and f.estado <> ''baja''\n'
    || E'      ) then\n'
    || E'        raise exception using errcode = ''PC001'', message = ''OPERARIA_INACTIVA'';\n'
    || E'      end if;\n'
    || E'      if exists (\n'
    || E'        select 1 from produccion.operarias o\n'
    || E'        where o.empleado_id = coalesce(p_empleado_id, v_op)\n'
    || E'          and o.rol <> case when p_entidad = ''fabricacion'' then ''fabricante'' else ''operaria'' end\n'
    || E'      ) then\n'
    || E'        raise exception using errcode = ''PC001'', message = ''ROL_NO_PERMITIDO'';\n'
    || E'      end if;\n'
    || E'    end if;\n\n';
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '031: ancla de accion() no encontrada una sola vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);
end
$mig$;
