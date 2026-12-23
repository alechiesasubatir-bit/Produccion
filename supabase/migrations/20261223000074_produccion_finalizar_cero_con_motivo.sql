-- ProdControl · 074 — finalizar un envasado/fraccionado/etiquetado acepta 0 con motivo.
-- Caso real (2026-12-23): una orden ya completa (lo declarado = el PDF) no se podía cerrar si la última
-- operaria que entró no hizo unidades: finalizar pedía > 0 (y declararlo la pasaba del PDF → sobrante),
-- sacarla con 0 dejaba la orden pausada (finalizar solo sale de activo) y reanudar abría otro tramo.
-- Ahora finalizar admite 0 con motivo, como salir/pausar (070, 072). La diferencia contra el PDF (045)
-- se sigue controlando igual. El motivo queda en la participación y en el evento.
-- Se parchea la definición vigente de accion() (de 072) con anclas.

create function pg_temp.r074(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 then
    raise exception '074: ancla encontrada % veces (se esperaba 1): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end $$;

do $mig$
declare
  v_def text := pg_get_functiondef('produccion.accion(text,uuid,text,uuid,text,jsonb,uuid,text)'::regprocedure);
begin
  -- 1. 0 con motivo también al finalizar
  v_def := pg_temp.r074(v_def,
    $a$or (p_accion in ('salir', 'pausar') and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)$a$,
    $a$or (p_accion in ('salir', 'pausar', 'finalizar') and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)$a$);
  -- 2. el motivo queda en la participación
  v_def := pg_temp.r074(v_def,
    $a$motivo = case when p_accion in ('salir', 'pausar') and p_motivo is not null then p_motivo else motivo end$a$,
    $a$motivo = case when p_accion in ('salir', 'pausar', 'finalizar') and p_motivo is not null then p_motivo else motivo end$a$);
  -- 3. y en el evento
  v_def := pg_temp.r074(v_def,
    $a$|| case when p_accion in ('pausar', 'salir') and p_motivo is not null$a$,
    $a$|| case when p_accion in ('pausar', 'salir', 'finalizar') and p_motivo is not null$a$);
  execute v_def;
end $mig$;
