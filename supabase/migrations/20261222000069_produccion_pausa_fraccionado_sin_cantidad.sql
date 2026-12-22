-- ProdControl · 069 — en la Pausa General, un fraccionado se puede pausar sin declarar cantidad (tilde en el
-- diálogo). pausa_general suma p_sin_cantidad (ids de fraccionados): sus operarias salen con cantidad null,
-- como en fabricación, y el evento «salir» lo dice (sin_cantidad). Envasado y etiquetado siguen pidiendo
-- cantidad. Se parchea la definición vigente (de 054) con anclas, como en 026; cambia la firma: drop + create.

create function pg_temp.r069(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 then
    raise exception '069: ancla encontrada % veces (se esperaba 1): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end $$;

do $mig$
declare
  v_def text := pg_get_functiondef('produccion.pausa_general(jsonb)'::regprocedure);
begin
  v_def := pg_temp.r069(v_def, $a$produccion.pausa_general(p_cantidades jsonb)$a$,
    $a$produccion.pausa_general(p_cantidades jsonb, p_sin_cantidad uuid[] DEFAULT NULL::uuid[])$a$);
  v_def := pg_temp.r069(v_def, $a$        if v_o.entidad <> 'fabricacion' then
          v_item := null;$a$, $a$        -- 069: el fraccionado tildado «sin declarar cantidad» sale sin cantidad, como la fabricación
        if v_o.entidad <> 'fabricacion'
           and not (v_o.entidad = 'fraccionado' and v_o.id = any(coalesce(p_sin_cantidad, '{}'::uuid[]))) then
          v_item := null;$a$);
  v_def := pg_temp.r069(v_def, $a$          jsonb_build_object('pausa_general', v_pausa)
          || case when v_cant is null then '{}'::jsonb$a$, $a$          jsonb_build_object('pausa_general', v_pausa)
          || case when v_o.entidad = 'fraccionado' and v_cant is null then jsonb_build_object('sin_cantidad', true)
                  else '{}'::jsonb end
          || case when v_cant is null then '{}'::jsonb$a$);
  drop function produccion.pausa_general(jsonb);
  execute v_def;
end $mig$;

revoke execute on function produccion.pausa_general(jsonb, uuid[]) from public, anon;
grant execute on function produccion.pausa_general(jsonb, uuid[]) to authenticated;
