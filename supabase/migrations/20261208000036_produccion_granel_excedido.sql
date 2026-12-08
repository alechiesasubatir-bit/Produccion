-- ProdControl · 036 — envasados que se pasan del granel (spec 2026-12-08-granel-excedido-design.md)
-- Si los envasados no cancelados de un lote suman más que su granel (exacto, sin margen), ninguno del
-- lote se puede iniciar (GRANEL_EXCEDIDO), queda la alerta granel_excedido y admin o encargada borran
-- los que siguen en cola (borrar_envasados_excedidos). Quedar corto no traba: puede faltar otra parte.

-- 1. tipo de alerta ----------------------------------------------------------------------------------
alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido'));

-- 2. cálculo -----------------------------------------------------------------------------------------
-- Grupo: con fabricación → sus envasados; granel de stock (sin fabricación) → mismo granel_id y lote,
-- contra max(litros_granel) (sin litros_granel no se controla). null = no se pasa.
-- La alerta de stock cuelga del más antiguo SIN terminar (los finalizados de otro día no están en el Flujo).
create function produccion._exceso_grupo(p_fab uuid, p_granel uuid, p_lote text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_granel   numeric;
  v_producto uuid;
  v_lote     text;
  v_suma     numeric;
  v_grupo    uuid;
  v_nombre   text;
  v_unidad   text;
begin
  if p_fab is not null then
    select f.litros, f.producto_id, f.lote into v_granel, v_producto, v_lote
    from produccion.fabricaciones f where f.id = p_fab;
    if not found then return null; end if;
    select coalesce(sum(v.cantidad * pe.litros_equiv), 0) into v_suma
    from produccion.envasados v join produccion.presentaciones pe on pe.id = v.presentacion_id
    where v.fabricacion_id = p_fab and v.estado <> 'cancelado';
    v_grupo := p_fab;
  else
    if p_granel is null then return null; end if;
    select max(v.litros_granel), coalesce(sum(v.cantidad * pe.litros_equiv), 0) into v_granel, v_suma
    from produccion.envasados v join produccion.presentaciones pe on pe.id = v.presentacion_id
    where v.fabricacion_id is null and v.granel_id = p_granel and v.lote is not distinct from p_lote
      and v.estado <> 'cancelado';
    select v.id into v_grupo from produccion.envasados v
    where v.fabricacion_id is null and v.granel_id = p_granel and v.lote is not distinct from p_lote
      and v.estado <> 'cancelado'
    order by (v.estado = 'finalizado'), v.created_at, v.id limit 1;
    v_producto := p_granel;
    v_lote := p_lote;
  end if;
  if v_granel is null or v_suma <= v_granel then return null; end if;
  select p.nombre, case when p.tipo = 'polvo' then 'kg' else 'L' end into v_nombre, v_unidad
  from produccion.productos p where p.id = v_producto;
  return jsonb_build_object('suma', trim_scale(v_suma), 'granel', trim_scale(v_granel), 'unidad', coalesce(v_unidad, 'L'),
    'lote', v_lote, 'producto', v_nombre, 'fabricacion_id', p_fab, 'grupo', v_grupo);
end $$;

create function produccion._exceso_granel(p_envasado uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select produccion._exceso_grupo(v.fabricacion_id, case when v.fabricacion_id is null then v.granel_id end,
                                  case when v.fabricacion_id is null then v.lote end)
  from produccion.envasados v where v.id = p_envasado
$$;
revoke execute on function produccion._exceso_grupo(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function produccion._exceso_granel(uuid) from public, anon, authenticated;

-- 3. alerta (se crea y se borra sola; también con Pausa General abierta: es un error de carga) ---------
create function produccion._revisar_granel(p_fab uuid, p_granel uuid, p_lote text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v       jsonb := produccion._exceso_grupo(p_fab, p_granel, p_lote);
  v_ent   text := case when p_fab is not null then 'fabricacion' else 'envasado' end;
  v_texto text;
begin
  if p_fab is null and p_granel is null then return; end if;
  if p_fab is not null then
    delete from produccion.alertas a where v is null and a.tipo = 'granel_excedido' and a.entidad_id = p_fab;
  else
    -- La alerta de stock cuelga del envasado más antiguo del grupo, que puede cambiar: se borran las
    -- del grupo que ya no corresponden y las que quedaron sin envasado.
    delete from produccion.alertas a
    where a.tipo = 'granel_excedido' and a.entidad = 'envasado'
      and (v is null or a.entidad_id <> (v->>'grupo')::uuid)
      and (a.entidad_id in (select x.id from produccion.envasados x
                            where x.fabricacion_id is null and x.granel_id = p_granel and x.lote is not distinct from p_lote)
           or not exists (select 1 from produccion.envasados x where x.id = a.entidad_id));
  end if;
  if v is null then return; end if;
  v_texto := format('Los envasados del lote %s (%s) suman %s %s y el granel es %s %s.',
    coalesce(v->>'lote', 'sin número'), coalesce(v->>'producto', 'granel'), v->>'suma', v->>'unidad', v->>'granel', v->>'unidad');
  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  values ('granel_excedido', v_ent, (v->>'grupo')::uuid, v_texto)
  on conflict (tipo, entidad_id) do update set texto = excluded.texto
    where produccion.alertas.texto is distinct from excluded.texto;
end $$;
revoke execute on function produccion._revisar_granel(uuid, uuid, text) from public, anon, authenticated;

create function produccion._trg_revisar_granel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform produccion._revisar_granel(old.fabricacion_id, case when old.fabricacion_id is null then old.granel_id end,
                                       case when old.fabricacion_id is null then old.lote end);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and (new.fabricacion_id, new.granel_id, new.lote)
                          is distinct from (old.fabricacion_id, old.granel_id, old.lote)) then
    perform produccion._revisar_granel(new.fabricacion_id, case when new.fabricacion_id is null then new.granel_id end,
                                       case when new.fabricacion_id is null then new.lote end);
  end if;
  return null;
end $$;
create trigger envasados_revisar_granel
  after insert or update of cantidad, presentacion_id, fabricacion_id, granel_id, lote, litros_granel, estado or delete
  on produccion.envasados for each row execute function produccion._trg_revisar_granel();

-- Cambiar los litros de la fabricación también puede crear o resolver el exceso.
create function produccion._trg_revisar_granel_fab() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._revisar_granel(new.id, null, null);
  return null;
end $$;
create trigger fabricaciones_revisar_granel after update of litros on produccion.fabricaciones
  for each row when (old.litros is distinct from new.litros)
  execute function produccion._trg_revisar_granel_fab();

-- 4. accion(): no se inicia un envasado de un lote que se pasa del granel ----------------------------
do $do$
declare
  v_def   text;
  v_ancla text := '    -- (034) Una fabricación no se inicia sin verificar que el tanque está limpio';
  v_nuevo text := $a$    -- (036) Un envasado no se inicia si los envasados de su lote suman más que el granel
    if p_entidad = 'envasado' and p_accion = 'iniciar' then
      declare v_ex jsonb := produccion._exceso_granel(p_id);
      begin
        if v_ex is not null then
          raise exception using errcode = 'PC001', message = 'GRANEL_EXCEDIDO',
            detail = format('suman %s %s y el granel es %s %s', v_ex->>'suma', v_ex->>'unidad', v_ex->>'granel', v_ex->>'unidad');
        end if;
      end;
    end if;

$a$;
begin
  select pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure) into v_def;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '036: la ancla de accion() no aparece exactamente una vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);
end $do$;

-- 5. borrar los envasados sin iniciar de un lote que se pasa (admin o encargada) ---------------------
create function produccion.borrar_envasados_excedidos(p_entidad text, p_id uuid, p_registra uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_panel  boolean := produccion.es_panel();
  v_fab    uuid;
  v_granel uuid;
  v_lote   text;
  v_ids    uuid[];
  v_docs   uuid[];
  v_lista  jsonb;
  v_evento uuid;
  v_disp   text;
begin
  if not v_panel then
    if not produccion.es_encargada() or p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  else
    p_registra := null;
  end if;

  if p_entidad = 'fabricacion' then
    select f.id into v_fab from produccion.fabricaciones f where f.id = p_id for update;
  elsif p_entidad = 'envasado' then
    select v.fabricacion_id, case when v.fabricacion_id is null then v.granel_id end,
           case when v.fabricacion_id is null then v.lote end
      into v_fab, v_granel, v_lote
    from produccion.envasados v where v.id = p_id;
    if not found then v_fab := null; v_granel := null; end if;
    if v_fab is not null then
      perform 1 from produccion.fabricaciones f where f.id = v_fab for update;
    end if;
  end if;
  if v_fab is null and v_granel is null then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;

  -- Lock del grupo: si dos tocan «Borrar» a la vez, el segundo espera y ve SIN_EXCESO.
  perform 1 from produccion.envasados v
  where (v_fab is not null and v.fabricacion_id = v_fab)
     or (v_fab is null and v.fabricacion_id is null and v.granel_id = v_granel and v.lote is not distinct from v_lote)
  for update;
  if produccion._exceso_grupo(v_fab, v_granel, v_lote) is null then
    return jsonb_build_object('ok', false, 'codigo', 'SIN_EXCESO', 'detalle', null);
  end if;

  select array_agg(v.id), array_agg(distinct v.documento_id) filter (where v.documento_id is not null),
         jsonb_agg(jsonb_build_object('presentacion', pe.nombre, 'cantidad', v.cantidad) order by v.created_at)
    into v_ids, v_docs, v_lista
  from produccion.envasados v join produccion.presentaciones pe on pe.id = v.presentacion_id
  where v.estado = 'cola'
    and ((v_fab is not null and v.fabricacion_id = v_fab)
      or (v_fab is null and v.fabricacion_id is null and v.granel_id = v_granel and v.lote is not distinct from v_lote));
  if v_ids is null then
    return jsonb_build_object('ok', false, 'codigo', 'NADA_PARA_BORRAR', 'detalle', null);
  end if;

  delete from produccion.consumibles where entidad = 'envasado' and entidad_id = any (v_ids);
  delete from produccion.participaciones where entidad = 'envasado' and entidad_id = any (v_ids);
  delete from produccion.envasados where id = any (v_ids);
  delete from produccion.alertas where entidad = 'envasado' and entidad_id = any (v_ids);
  delete from produccion.eventos where entidad = 'envasado' and entidad_id = any (v_ids);
  delete from produccion.documentos d
  where d.id = any (coalesce(v_docs, '{}'))
    and not exists (select 1 from produccion.envasados x where x.documento_id = d.id)
    and not exists (select 1 from produccion.fabricaciones x where x.documento_id = d.id)
    and not exists (select 1 from produccion.fraccionados x where x.documento_id = d.id);

  -- Rastro: en la fabricación; en stock, en el envasado que quede del grupo (si no queda ninguno, nada).
  if v_fab is not null then
    v_evento := v_fab;
  else
    select v.id into v_evento from produccion.envasados v
    where v.fabricacion_id is null and v.granel_id = v_granel and v.lote is not distinct from v_lote
    order by (v.estado = 'finalizado'), v.created_at, v.id limit 1;
  end if;
  if v_evento is not null then
    select email into v_disp from public.perfiles where id = auth.uid();
    insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
    values (p_registra, case when v_fab is not null then 'fabricacion' else 'envasado' end, v_evento, 'editar',
            p_registra, auth.uid(), v_disp,
            jsonb_build_object('motivo', 'granel_excedido', 'envasados_borrados', v_lista));
  end if;

  return jsonb_build_object('ok', true, 'borrados', cardinality(v_ids));
end $$;
revoke execute on function produccion.borrar_envasados_excedidos(text, uuid, uuid) from public, anon;
grant execute on function produccion.borrar_envasados_excedidos(text, uuid, uuid) to authenticated;

-- 6. push: etiqueta de la alerta nueva ---------------------------------------------------------------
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
      else 'Alerta'
    end,
    new.texto, 'alerta-' || new.id, 'alertas');
  return null;
end $$;
