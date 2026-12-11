-- ProdControl · 046 — v_flujo trae el vencimiento de cada orden (para el detalle del lote en el Flujo).
-- Mismo criterio que v_tareas (023): fabricación y fraccionado, el suyo; envasado, el del granel del
-- tanque o, si la fabricación no tiene fecha, el propio. Columna nueva al final de las tres ramas.

do $mig$
declare
  d text;
  n int;
begin
  d := rtrim(pg_get_viewdef('produccion.v_flujo'::regclass), E'; \n');

  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.fabricaciones f\n)', E',\n    f.vencimiento\\1');
  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.envasados v\n)', E',\n    COALESCE(f.vencimiento, v.vencimiento) AS vencimiento\\1');
  d := regexp_replace(d, E'(\n   FROM \\(+produccion\\.fraccionados x\n)', E',\n    x.vencimiento\\1');

  n := (length(d) - length(replace(d, 'vencimiento' || E'\n   FROM (', ''))) / length('vencimiento' || E'\n   FROM (');
  if n <> 3 then
    raise exception '046: v_flujo: esperaba 3 ramas (fabricaciones, envasados, fraccionados), encontré %', n;
  end if;

  execute 'create or replace view produccion.v_flujo with (security_invoker = true) as ' || d;
end
$mig$;
