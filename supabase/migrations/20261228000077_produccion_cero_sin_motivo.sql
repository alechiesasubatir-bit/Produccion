-- ProdControl · 077 — ni declarar 0 ni pausar una fabricación exigen motivo (decisión del usuario, 2026-12-28).
-- El 0 vale para sacar, pausar y finalizar (070, 072, 074) y para la Pausa General (021); la fabricación se
-- pausa o se deja sin explicar por qué (064). Si viene un motivo se sigue guardando.
-- Se parchean las definiciones vigentes con anclas.

create function pg_temp.r077(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
begin
  p_def   := replace(p_def, E'\r', '');
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 then
    raise exception '077: ancla encontrada % veces (se esperaba 1): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end $$;

alter table produccion.participaciones drop constraint participaciones_cero_con_motivo;

do $mig$
begin
  execute pg_temp.r077(pg_temp.r077(
    pg_get_functiondef('produccion.accion(text,uuid,text,uuid,text,jsonb,uuid,text)'::regprocedure),
    $a$or (p_accion in ('salir', 'pausar', 'finalizar') and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)$a$,
    $a$or (p_accion in ('salir', 'pausar', 'finalizar') and (v_item->>'cantidad')::numeric = 0)$a$),
    $a$    if p_entidad = 'fabricacion' and p_accion in ('pausar', 'salir') and p_motivo is null then
      raise exception using errcode = 'PC001', message = 'MOTIVO_REQUERIDO', detail = 'fabricacion';
    end if;
$a$, '');

  execute pg_temp.r077(
    pg_get_functiondef('produccion.pausa_general(jsonb,uuid[])'::regprocedure),
    $a$          elsif v_mot is null then
            raise exception using errcode = 'PC001', message = 'MOTIVO_REQUERIDO',
              detail = format('%s en %s', v_quien, v_orden);
$a$, '');
end $mig$;
