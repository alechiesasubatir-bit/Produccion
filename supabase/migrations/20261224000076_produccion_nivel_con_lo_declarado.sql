-- ProdControl · 076 — el nivel del tanque acompaña lo declarado (pedido del usuario, 2026-12-24)
-- Hasta acá litros_restantes de una fabricación (v_flujo y v_tanque_estado) solo bajaba al FINALIZAR un
-- envasado, por su cantidad entera. Desde la 075 los pallets también son declaraciones, así que el tanque
-- baja a medida que se declara: un envasado abierto (activo o pausado) descuenta lo ya declarado por sus
-- operarias (tramos en unidades, pallets incluidos, con la corrección si la hay); uno finalizado sigue
-- descontando su cantidad (como antes). Se parchea solo esa expresión de las dos vistas (anclas únicas).

do $mig$
declare
  v_vista text;
  v_def   text;
  v_a1    text := 'sum(((v.cantidad)::numeric * pe.litros_equiv))';
  v_n1    text := $a$sum((
            CASE
                WHEN (v.estado = 'finalizado'::text) THEN (v.cantidad)::numeric
                ELSE COALESCE(( SELECT sum(COALESCE(pa.cantidad_corregida, pa.cantidad)) AS sum
                   FROM produccion.participaciones pa
                  WHERE ((pa.entidad = 'envasado'::text) AND (pa.entidad_id = v.id) AND (pa.unidad = 'u'::text))), (0)::numeric)
            END * pe.litros_equiv))$a$;
  v_a2    text := $a$(v.estado = 'finalizado'::text))), (0)::numeric))) AS litros_restantes$a$;
  v_n2    text := $a$(v.estado = ANY (ARRAY['finalizado'::text, 'activo'::text, 'pausado'::text])))), (0)::numeric))) AS litros_restantes$a$;
begin
  foreach v_vista in array array['v_flujo', 'v_tanque_estado'] loop
    v_def := pg_get_viewdef(('produccion.' || v_vista)::regclass);
    if (length(v_def) - length(replace(v_def, v_a1, ''))) / length(v_a1) <> 1
       or (length(v_def) - length(replace(v_def, v_a2, ''))) / length(v_a2) <> 1 then
      raise exception '076: las anclas de % no aparecen exactamente una vez', v_vista;
    end if;
    v_def := replace(replace(v_def, v_a1, v_n1), v_a2, v_n2);
    execute format('create or replace view produccion.%I with (security_invoker = true) as %s', v_vista, v_def);
  end loop;
end $mig$;
