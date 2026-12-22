-- ProdControl · 072 — pausar un envasado o un fraccionado pide la cantidad de cada operaria que está en la
-- orden (también desde el panel). Su tramo se cierra con lo declarado y se le abre otro en el mismo momento:
-- siguen en la orden y al reanudar vuelven solas. Como al salir (070), se acepta 0 u con motivo. El evento
-- «pausar» lleva las cantidades. El etiquetado y la Pausa General (con su tilde de 069) no cambian.
-- Se parchea la definición vigente de accion() con anclas, como en 026/070.

create function pg_temp.r072(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 then
    raise exception '072: ancla encontrada % veces (se esperaba 1): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end $$;

do $mig$
declare
  v_def text := pg_get_functiondef('produccion.accion(text,uuid,text,uuid,text,jsonb,uuid,text)'::regprocedure);
begin
  -- 1. pausar un envasado/fraccionado recorre las participaciones abiertas, como salir/finalizar
  v_def := pg_temp.r072(v_def, $a$    elsif p_accion in ('salir', 'finalizar', 'cancelar') then
      if p_cantidades is not null$a$, $a$    elsif p_accion in ('salir', 'finalizar', 'cancelar')
          -- 072: al pausar un envasado/fraccionado cada una declara lo hecho
          or (p_accion = 'pausar' and p_entidad in ('envasado', 'fraccionado')) then
      if p_cantidades is not null$a$);
  -- 2. al pausar la cantidad es obligatoria también desde el panel
  v_def := pg_temp.r072(v_def, $a$          if v_item is null then
            if not v_panel then$a$, $a$          if v_item is null then
            if not v_panel or p_accion = 'pausar' then$a$);
  -- 3. 0 u con motivo, como al salir (070)
  v_def := pg_temp.r072(v_def, $a$or (p_accion = 'salir' and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)$a$,
    $a$or (p_accion in ('salir', 'pausar') and p_motivo is not null and (v_item->>'cantidad')::numeric = 0)$a$);
  -- 4. el motivo queda en el tramo; al pausar se abre otro tramo para la misma operaria
  v_def := pg_temp.r072(v_def, $a$               motivo = case when p_accion = 'salir' and p_motivo is not null then p_motivo else motivo end
        where id = v_p.id;$a$, $a$               motivo = case when p_accion in ('salir', 'pausar') and p_motivo is not null then p_motivo else motivo end
        where id = v_p.id;
        -- 072: sigue en la orden (pausada): al reanudar vuelve sola
        if p_accion = 'pausar' then
          insert into produccion.participaciones (entidad, entidad_id, empleado_id)
          values (p_entidad, p_id, v_p.empleado_id);
        end if;$a$);
  -- 5. el evento pausar lleva las cantidades
  v_def := pg_temp.r072(v_def, $a$      when p_accion = 'finalizar' and jsonb_array_length(v_lista) > 0 then$a$,
    $a$      when p_accion in ('finalizar', 'pausar') and jsonb_array_length(v_lista) > 0 then$a$);
  execute v_def;
end $mig$;
