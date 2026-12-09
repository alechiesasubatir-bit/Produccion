-- ProdControl · 038 — materias primas obligatorias también en fabricaciones a mano
-- (spec 2026-12-09-mp-en-ordenes-a-mano-design.md)
-- Una fabricación sin filas en fabricacion_mp no se finaliza (SIN_MP). El administrador carga o corrige
-- la lista con agregar_mp / quitar_mp mientras la orden no terminó.

-- 1. accion(): sin materias primas no se finaliza ------------------------------------------------------
do $do$
declare
  v_def   text;
  v_ancla text := '    -- 5. Participación';
  v_nuevo text := $a$    -- (038) Sin materias primas cargadas (orden a mano sin lista) tampoco se finaliza
    if p_entidad = 'fabricacion' and p_accion = 'finalizar' and v_estado = 'fabricando'
       and not exists (select 1 from produccion.fabricacion_mp m where m.fabricacion_id = p_id) then
      raise exception using errcode = 'PC001', message = 'SIN_MP';
    end if;

$a$;
begin
  select pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure) into v_def;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '038: la ancla de accion() no aparece exactamente una vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);
end $do$;

-- 2. agregar_mp / quitar_mp: solo el administrador, con la orden sin terminar ------------------------
create function produccion.agregar_mp(p_fab uuid, p_codigo text, p_descripcion text, p_cantidad numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_estado text;
  v_id     uuid;
  v_disp   text;
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  select f.estado into v_estado from produccion.fabricaciones f where f.id = p_fab for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado not in ('cola', 'fabricando', 'pausada') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_estado, '_', ' ')));
  end if;
  if nullif(btrim(p_codigo), '') is null or nullif(btrim(p_descripcion), '') is null or p_cantidad is null or p_cantidad <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  insert into produccion.fabricacion_mp (fabricacion_id, orden, codigo, descripcion, cantidad)
  select p_fab, coalesce(max(m.orden), 0) + 1, btrim(p_codigo), btrim(p_descripcion), p_cantidad
  from produccion.fabricacion_mp m where m.fabricacion_id = p_fab
  returning id into v_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values ('fabricacion', p_fab, 'editar', auth.uid(), v_disp,
    jsonb_build_object('mp_agregada', jsonb_build_object('codigo', btrim(p_codigo), 'cantidad', p_cantidad)));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function produccion.quitar_mp(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_mp     record;
  v_estado text;
  v_disp   text;
begin
  if not produccion.es_panel() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  select m.fabricacion_id into v_mp from produccion.fabricacion_mp m where m.id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  -- primero el lock de la fabricación (el mismo que toma cargar_mp) y después se relee la MP: así no se
  -- borra una que la tablet cargó mientras esto esperaba
  select f.estado into v_estado from produccion.fabricaciones f where f.id = v_mp.fabricacion_id for update;
  select m.fabricacion_id, m.codigo, m.lote, m.pesado into v_mp from produccion.fabricacion_mp m where m.id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado not in ('cola', 'fabricando', 'pausada') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_estado, '_', ' ')));
  end if;
  if nullif(btrim(v_mp.lote), '') is not null or v_mp.pesado then
    return jsonb_build_object('ok', false, 'codigo', 'NO_EDITABLE', 'detalle', null);
  end if;
  delete from produccion.fabricacion_mp where id = p_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values ('fabricacion', v_mp.fabricacion_id, 'editar', auth.uid(), v_disp,
    jsonb_build_object('mp_quitada', jsonb_build_object('codigo', v_mp.codigo)));
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.agregar_mp(uuid, text, text, numeric) from public, anon;
revoke execute on function produccion.quitar_mp(uuid) from public, anon;
grant execute on function produccion.agregar_mp(uuid, text, text, numeric) to authenticated;
grant execute on function produccion.quitar_mp(uuid) to authenticated;
