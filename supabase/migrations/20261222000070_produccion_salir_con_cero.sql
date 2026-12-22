-- ProdControl · 070 — sacar a una operaria de un envasado/fraccionado/etiquetado que no llegó a hacer nada:
-- al salir se acepta cantidad 0 si viene el motivo (p_motivo), como en la Pausa General (021). Queda la
-- participación con 0 u y el motivo (check participaciones_cero_con_motivo). Finalizar sigue pidiendo > 0.
-- Se parchea la definición vigente de accion() con un ancla, como en 026.

do $mig$
declare
  v_firma text := 'produccion.accion(text,uuid,text,uuid,text,jsonb,uuid,text)';
  v_def   text := pg_get_functiondef(v_firma::regprocedure);
  v_ancla text := $a$then (v_item->>'cantidad')::numeric > 0 else false end)$a$;
  v_nuevo text := $a$then (v_item->>'cantidad')::numeric > 0
                               -- 070: al salir, 0 con motivo (no llegó a hacer nada)
                               or (p_accion = 'salir' and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)
                          else false end)$a$;
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '070: ancla encontrada % veces (se esperaba 1)', (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla);
  end if;
  execute replace(v_def, v_ancla, v_nuevo);
end $mig$;
