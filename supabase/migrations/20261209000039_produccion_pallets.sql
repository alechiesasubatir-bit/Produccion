-- ProdControl · 039 — pallets disponibles en envasado y fraccionado (spec 2026-12-09-pallet-disponible-design.md)
-- Admin o encargada declaran un pallet (unidades) de una orden en marcha, en pausa o terminada; queda una
-- alerta «pallet» por orden con los pendientes hasta que se marcan retirados. Solo el admin edita unidades.

-- 1. tabla ------------------------------------------------------------------------------------------------
create table produccion.pallets (
  id                 uuid primary key default gen_random_uuid(),
  entidad            text not null check (entidad in ('envasado', 'fraccionado')),
  entidad_id         uuid not null,
  numero             int not null check (numero > 0),
  unidades           int not null check (unidades > 0),
  declarado_por      uuid references auth.users (id),
  declarado_empleado uuid references core.funcionarios (id),
  declarado_at       timestamptz not null default now(),
  retirado_at        timestamptz,
  retirado_por       uuid references auth.users (id),
  retirado_empleado  uuid references core.funcionarios (id),
  unique (entidad, entidad_id, numero)
);
create index pallets_pendientes_idx on produccion.pallets (entidad, entidad_id) where retirado_at is null;
alter table produccion.pallets enable row level security;
create policy pallets_leer on produccion.pallets for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.pallets to authenticated;
alter publication supabase_realtime add table produccion.pallets;

alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido', 'liberar', 'pallet'));

-- 2. ayudas internas -----------------------------------------------------------------------------------------
-- Datos de la orden para la alerta y el control: título, lote, unidades de la orden y estado (lock de la fila).
create function produccion._orden_pallet(p_entidad text, p_id uuid, p_lock boolean default false)
returns table (titulo text, lote text, cantidad int, estado text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_entidad = 'envasado' then
    if p_lock then perform 1 from produccion.envasados v where v.id = p_id for update; end if;
    return query
      select coalesce(nullif(btrim(v.descripcion), ''), concat_ws(' ', p.nombre, pe.nombre)),
             coalesce(nullif(btrim(v.lote), ''), f.lote), v.cantidad, v.estado
      from produccion.envasados v
      join produccion.presentaciones pe on pe.id = v.presentacion_id
      left join produccion.fabricaciones f on f.id = v.fabricacion_id
      left join produccion.productos p on p.id = coalesce(f.producto_id, v.granel_id)
      where v.id = p_id;
  elsif p_entidad = 'fraccionado' then
    if p_lock then perform 1 from produccion.fraccionados x where x.id = p_id for update; end if;
    return query
      select coalesce(nullif(btrim(x.descripcion), ''), p.nombre), x.lote, x.cantidad, x.estado
      from produccion.fraccionados x
      left join produccion.productos p on p.id = x.producto_id
      where x.id = p_id;
  end if;
end $$;

-- La alerta de la orden: los pallets pendientes; sin pendientes se borra. `p_reabrir` la deja sin leer.
create function produccion._revisar_alerta_pallet(p_entidad text, p_id uuid, p_reabrir boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_n    int;
  v_suma int;
  v_o    record;
begin
  select count(*), coalesce(sum(unidades), 0) into v_n, v_suma
  from produccion.pallets where entidad = p_entidad and entidad_id = p_id and retirado_at is null;
  if v_n = 0 then
    delete from produccion.alertas where tipo = 'pallet' and entidad_id = p_id;
    return;
  end if;
  select * into v_o from produccion._orden_pallet(p_entidad, p_id);
  -- al declarar un pallet nuevo la alerta se vuelve a crear: queda sin leer y sale el aviso push
  if p_reabrir then
    delete from produccion.alertas where tipo = 'pallet' and entidad_id = p_id;
  end if;
  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  values ('pallet', p_entidad, p_id,
    format('Pallet disponible: %s · lote %s · %s (%s u).', coalesce(v_o.titulo, 'orden'), coalesce(v_o.lote, 'sin número'),
           case when v_n = 1 then '1 pallet' else v_n || ' pallets' end, v_suma))
  on conflict (tipo, entidad_id) do update set texto = excluded.texto;
end $$;

-- Panel, o encargada con p_registra encargada activa. Devuelve el código de rechazo o null.
create function produccion._permiso_pallet(p_registra uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when produccion.es_panel() then null
    when produccion.es_encargada() and p_registra is not null and exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja') then null
    else 'NO_AUTORIZADO'
  end
$$;
revoke execute on function produccion._orden_pallet(text, uuid, boolean) from public, anon, authenticated;
revoke execute on function produccion._revisar_alerta_pallet(text, uuid, boolean) from public, anon, authenticated;
revoke execute on function produccion._permiso_pallet(uuid) from public, anon, authenticated;

-- 3. declarar / retirar / editar ------------------------------------------------------------------------
create function produccion.declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no     text := produccion._permiso_pallet(p_registra);
  v_o      record;
  v_numero int;
  v_id     uuid;
  v_suma   int;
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
  select coalesce(max(numero), 0) + 1 into v_numero from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  insert into produccion.pallets (entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado)
  values (p_entidad, p_id, v_numero, p_unidades, auth.uid(), case when produccion.es_panel() then null else p_registra end)
  returning id into v_id;
  select coalesce(sum(unidades), 0) into v_suma from produccion.pallets where entidad = p_entidad and entidad_id = p_id;
  perform produccion._revisar_alerta_pallet(p_entidad, p_id, true);
  return jsonb_build_object('ok', true, 'id', v_id, 'numero', v_numero, 'suma', v_suma, 'cantidad_orden', v_o.cantidad,
    'declarado_at', (select declarado_at from produccion.pallets where id = v_id));
end $$;

create function produccion.retirar_pallet(p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_no text := produccion._permiso_pallet(p_registra);
  v_p  record;
begin
  if v_no is not null then return jsonb_build_object('ok', false, 'codigo', v_no, 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  -- el mismo lock de la orden que toma declarar_pallet: los cambios de pallets de una orden van de a uno,
  -- así la alerta se recalcula siempre con lo último (dos retiros a la vez no dejan una alerta colgada)
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, retirado_at into v_p from produccion.pallets where id = p_id for update;
  if v_p.retirado_at is not null then return jsonb_build_object('ok', false, 'codigo', 'SIN_CAMBIOS', 'detalle', null); end if;
  update produccion.pallets
  set retirado_at = now(), retirado_por = auth.uid(),
      retirado_empleado = case when produccion.es_panel() then null else p_registra end
  where id = p_id;
  perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false);
  return jsonb_build_object('ok', true);
end $$;

create function produccion.editar_pallet(p_id uuid, p_unidades int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p    record;
  v_disp text;
begin
  if not produccion.es_panel() then return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null); end if;
  if p_unidades is null or p_unidades <= 0 then return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null); end if;
  select entidad, entidad_id into v_p from produccion.pallets where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null); end if;
  perform 1 from produccion._orden_pallet(v_p.entidad, v_p.entidad_id, true);
  select entidad, entidad_id, numero, unidades, retirado_at into v_p from produccion.pallets where id = p_id for update;
  if v_p.unidades = p_unidades then return jsonb_build_object('ok', true); end if;
  update produccion.pallets set unidades = p_unidades where id = p_id;
  select email into v_disp from public.perfiles where id = auth.uid();
  insert into produccion.eventos (entidad, entidad_id, accion, usuario_id, dispositivo, datos)
  values (v_p.entidad, v_p.entidad_id, 'editar', auth.uid(), v_disp,
    jsonb_build_object('pallet', jsonb_build_object('numero', v_p.numero, 'antes', v_p.unidades, 'despues', p_unidades)));
  if v_p.retirado_at is null then perform produccion._revisar_alerta_pallet(v_p.entidad, v_p.entidad_id, false); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.declarar_pallet(text, uuid, int, uuid) from public, anon;
revoke execute on function produccion.retirar_pallet(uuid, uuid) from public, anon;
revoke execute on function produccion.editar_pallet(uuid, int) from public, anon;
grant execute on function produccion.declarar_pallet(text, uuid, int, uuid) to authenticated;
grant execute on function produccion.retirar_pallet(uuid, uuid) to authenticated;
grant execute on function produccion.editar_pallet(uuid, int) to authenticated;

-- 4. push ---------------------------------------------------------------------------------------------------
create or replace function produccion._push_alerta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._push(
    case new.tipo
      when 'exceso_9h' then 'Más de 9 horas'
      when 'desvio_estandar' then 'Desvío del estándar'
      when 'pausa_larga' then 'Pausa larga'
      when 'falta_envasado' then 'Falta envasado'
      when 'sin_operaria' then 'Sin operaria'
      when 'sin_control' then 'Sin liberación'
      when 'granel_excedido' then 'No coincide con el granel'
      when 'liberar' then 'Lista para liberar'
      when 'pallet' then 'Pallet disponible'
      else 'Alerta'
    end,
    new.texto, 'alerta-' || new.id, 'alertas');
  return null;
end $$;
