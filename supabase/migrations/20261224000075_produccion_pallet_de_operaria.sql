-- ProdControl · 075 — el pallet suma a lo hecho por una operaria (decisión del usuario, 2026-12-24)
-- Cada pallet queda a nombre de una operaria (pallets.empleado_id) y sus unidades son una declaración
-- de ella: si tiene un tramo abierto en la orden, se cierra con las unidades del pallet y se le abre
-- otro (como al pausar, 072); al pausar o finalizar declara solo lo suelto. Si no tiene tramo abierto
-- (orden pausada sin nadie o finalizada) se graba un tramo instantáneo (desde = hasta) con esas unidades.
-- De quién es: con una sola trabajando, de ella; con varias, se elige entre ellas; sin nadie trabajando,
-- entre las que pasaron por la orden (si pasó una sola, va a ella). Sin quién → PALLET_SIN_OPERARIA con
-- la lista de candidatas en detalle.
-- Editar el pallet cambia la cantidad de su tramo; borrarlo borra el tramo instantáneo o deja el tramo
-- en 0 con motivo «Pallet borrado».
-- Pallets ya declarados: ya estaban dentro de lo declarado por las operarias, así que NO se les crea
-- tramo; solo se ponen a nombre de quien estaba sola en la orden al declararlo. Los demás quedan sin
-- adjudicar y adjudicar_pallet solo les pone el nombre (no cambia cantidades).

alter table produccion.pallets
  add column empleado_id uuid references produccion.operarias(empleado_id),
  add column participacion_id uuid references produccion.participaciones(id) on delete set null;
create index pallets_participacion_idx on produccion.pallets (participacion_id);
create index pallets_empleado_idx on produccion.pallets (empleado_id);

-- 1. Candidatas a dueña de un pallet: las abiertas en la orden; si no hay, las que pasaron por ella ------
create function produccion._candidatas_pallet(p_entidad text, p_id uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select array_agg(distinct pa.empleado_id) from produccion.participaciones pa
     where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null),
    (select array_agg(distinct pa.empleado_id) from produccion.participaciones pa
     where pa.entidad = p_entidad and pa.entidad_id = p_id),
    '{}'::uuid[])
$$;
revoke all on function produccion._candidatas_pallet(text, uuid) from public, anon, authenticated;

-- 2. declarar_pallet con dueña ------------------------------------------------------------------------
drop function produccion.declarar_pallet(text, uuid, int, uuid);

create function produccion.declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null,
  p_empleado uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_o      record;
  v_numero int;
  v_id     uuid;
  v_suma   int;
  v_cand   uuid[];
  v_emp    uuid := p_empleado;
  v_tramo  uuid;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_entidad not in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  select * into v_o from produccion._orden_pallet(p_entidad, p_id, true);
  if v_o.estado is null then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_o.estado not in ('activo', 'pausado', 'finalizado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_o.estado, '_', ' ')));
  end if;
  if p_unidades is null or p_unidades <= 0 then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;

  -- (075) de quién es el pallet
  v_cand := produccion._candidatas_pallet(p_entidad, p_id);
  if v_emp is null and cardinality(v_cand) = 1 then
    v_emp := v_cand[1];
  end if;
  if v_emp is null or not (v_emp = any (v_cand)) then
    return jsonb_build_object('ok', false, 'codigo', 'PALLET_SIN_OPERARIA', 'detalle', to_jsonb(v_cand)::text);
  end if;

  select coalesce(max(numero), 0) + 1 into v_numero from produccion.pallets where entidad = p_entidad and entidad_id = p_id;

  -- (075) sus unidades son lo declarado por ella: cierra su tramo abierto y le abre otro, o tramo instantáneo
  update produccion.participaciones set hasta = now(), cantidad = p_unidades, unidad = 'u'
  where entidad = p_entidad and entidad_id = p_id and empleado_id = v_emp and hasta is null
  returning id into v_tramo;
  if v_tramo is not null then
    insert into produccion.participaciones (entidad, entidad_id, empleado_id) values (p_entidad, p_id, v_emp);
  else
    insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad)
    values (p_entidad, p_id, v_emp, now(), now(), p_unidades, 'u')
    returning id into v_tramo;
  end if;

  -- sin seguimiento del retiro: queda retirado al declararlo (041)
  insert into produccion.pallets (entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado,
    retirado_at, retirado_por, retirado_empleado, empleado_id, participacion_id)
  values (p_entidad, p_id, v_numero, p_unidades, auth.uid(), case when produccion.es_panel() then null else p_registra end,
    now(), auth.uid(), case when produccion.es_panel() then null else p_registra end, v_emp, v_tramo)
  returning id into v_id;
  select coalesce(sum(unidades), 0) into v_suma from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  -- solo el aviso push, sin alerta pendiente
  perform produccion._push('Pallet disponible',
    format('%s · lote %s · pallet Nº %s (%s u).', coalesce(v_o.titulo, 'orden'), coalesce(v_o.lote, 'sin número'), v_numero, p_unidades),
    'pallet-' || v_id, null);
  return jsonb_build_object('ok', true, 'id', v_id, 'numero', v_numero, 'suma', v_suma, 'cantidad_orden', v_o.cantidad,
    'declarado_at', (select declarado_at from produccion.pallets where id = v_id), 'empleado_id', v_emp);
end $$;

-- 3. editar: el tramo del pallet lleva sus unidades -------------------------------------------------
create or replace function produccion.editar_pallet(p_id uuid, p_unidades int, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no   text := produccion._permiso_pallet(p_registra);
  v_p    record;
  v_disp text;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  if p_unidades is null or p_unidades <= 0 then return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, numero, unidades, retirado_at, participacion_id into v_p from produccion.pallets where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  if v_p.unidades = p_unidades then return jsonb_build_object('ok', true); end if;
  update produccion.pallets set unidades = p_unidades where id = p_id;
  -- (075)
  if v_p.participacion_id is not null then
    update produccion.participaciones set cantidad = p_unidades, cantidad_corregida = null, corregida_por = null, corregida_at = null
    where id = v_p.participacion_id;
  end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', p_unidades)));
  if v_p.retirado_at is null then perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 4. borrar: el tramo instantáneo se borra; uno con tiempo queda en 0 con motivo --------------------
create or replace function produccion.borrar_pallet(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no   text := produccion._permiso_pallet(p_registra);
  v_p    record;
  v_disp text;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- el mismo lock de la orden que toman declarar/editar: los cambios de pallets de una orden van de a uno
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  delete from produccion.pallets where id = p_id returning entidad, entidad_id, numero, unidades, participacion_id into v_p;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- (075)
  if v_p.participacion_id is not null then
    delete from produccion.participaciones where id = v_p.participacion_id and desde = hasta;
    if not found then
      update produccion.participaciones
      set cantidad = 0, motivo = 'Pallet borrado', cantidad_corregida = null, corregida_por = null, corregida_at = null
      where id = v_p.participacion_id;
    end if;
  end if;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, registra_empleado, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp, case when produccion.es_panel() then null else p_registra end,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', null)));
  perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false);
  return jsonb_build_object('ok', true);
end $$;

-- 5. adjudicar un pallet viejo (sin tramo): solo el nombre, entre las que pasaron por la orden ----------
create function produccion.adjudicar_pallet(p_id uuid, p_empleado uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no text := produccion._permiso_pallet(p_registra);
  v_p  record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, participacion_id into v_p from produccion.pallets where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- los nuevos ya nacen con dueña y su tramo: cambiarla movería cantidades
  if v_p.participacion_id is not null then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA', 'detalle', 'el pallet ya es de una operaria');
  end if;
  if p_empleado is null or not exists (select 1 from produccion.participaciones pa
      where pa.entidad = v_p.entidad and pa.entidad_id = v_p.entidad_id and pa.empleado_id = p_empleado) then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  update produccion.pallets set empleado_id = p_empleado where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function produccion.declarar_pallet(text, uuid, int, uuid, uuid) from public, anon;
revoke execute on function produccion.adjudicar_pallet(uuid, uuid, uuid) from public, anon;
grant execute on function produccion.declarar_pallet(text, uuid, int, uuid, uuid) to authenticated;
grant execute on function produccion.adjudicar_pallet(uuid, uuid, uuid) to authenticated;

-- 6. pallets ya declarados: a nombre de quien estaba sola en la orden (sin tocar cantidades) ------------
update produccion.pallets pl set empleado_id = s.empleado_id
from (
  select pl2.id, min(pa.empleado_id::text)::uuid as empleado_id
  from produccion.pallets pl2
  join produccion.participaciones pa on pa.entidad = pl2.entidad and pa.entidad_id = pl2.entidad_id
    and pa.desde <= pl2.declarado_at and (pa.hasta is null or pa.hasta > pl2.declarado_at)
  where pl2.empleado_id is null
  group by pl2.id
  having count(distinct pa.empleado_id) = 1
) s
where pl.id = s.id;
