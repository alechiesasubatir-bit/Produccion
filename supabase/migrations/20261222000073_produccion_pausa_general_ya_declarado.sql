-- ProdControl · 073 — la Pausa General no pide cantidad a quien ya la declaró al pausar su orden.
-- Desde 072, pausar un envasado/fraccionado cierra el tramo de cada operaria con lo declarado y le abre otro
-- en ese momento. En una orden ya pausada, el tramo que empezó en (o después de) su última pausa no tiene
-- producción: esa operaria sale sin cantidad (null) y el evento «salir» lo dice (ya_pausada). Las que
-- estaban desde antes de la pausa (pausas viejas, etiquetados) siguen declarando, como hasta ahora.
-- Se parchea la definición vigente (de 069) con anclas, como en 069/072.

create function pg_temp.r073(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> 1 then
    raise exception '073: ancla encontrada % veces (se esperaba 1): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end $$;

do $mig$
declare
  v_def text := pg_get_functiondef('produccion.pausa_general(jsonb,uuid[])'::regprocedure);
begin
  -- 1. variables: cuándo se pausó la orden y si la operaria ya declaró
  v_def := pg_temp.r073(v_def, $a$  v_det     text;
begin$a$, $a$  v_det     text;
  v_pausada timestamptz;
  v_ya      boolean;
begin$a$);
  -- 2. última pausa de la orden que ya estaba pausada
  v_def := pg_temp.r073(v_def, $a$      v_n := v_n + 1;$a$, $a$      v_n := v_n + 1;

      -- 073: en una orden ya pausada, quien entró en (o después de) su última pausa ya declaró
      v_pausada := null;
      if not v_o.en_curso then
        select max(e.at) into v_pausada from produccion.eventos e
        where e.entidad = v_o.entidad and e.entidad_id = v_o.id and e.accion = 'pausar';
      end if;$a$);
  -- 3. el tramo trae su inicio
  v_def := pg_temp.r073(v_def, $a$        select pa.id, pa.empleado_id from produccion.participaciones pa$a$,
    $a$        select pa.id, pa.empleado_id, pa.desde from produccion.participaciones pa$a$);
  -- 4. quien ya declaró sale sin cantidad
  v_def := pg_temp.r073(v_def, $a$        v_mot  := null;
        -- 069$a$, $a$        v_mot  := null;
        v_ya   := coalesce(v_p.desde >= v_pausada, false);
        -- 069$a$);
  v_def := pg_temp.r073(v_def, $a$           and not (v_o.entidad = 'fraccionado' and v_o.id = any(coalesce(p_sin_cantidad, '{}'::uuid[]))) then$a$,
    $a$           and not (v_o.entidad = 'fraccionado' and v_o.id = any(coalesce(p_sin_cantidad, '{}'::uuid[])))
           and not v_ya then$a$);
  -- 5. el evento lo dice
  v_def := pg_temp.r073(v_def, $a$          || case when v_o.entidad = 'fraccionado' and v_cant is null then jsonb_build_object('sin_cantidad', true)
                  else '{}'::jsonb end$a$, $a$          || case when v_ya and v_o.entidad <> 'fabricacion' then jsonb_build_object('ya_pausada', true)
                  when v_o.entidad = 'fraccionado' and v_cant is null then jsonb_build_object('sin_cantidad', true)
                  else '{}'::jsonb end$a$);
  execute v_def;
end $mig$;
