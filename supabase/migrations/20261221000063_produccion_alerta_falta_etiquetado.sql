-- ProdControl · 063 — alerta «Falta etiquetado».
--   La orden (envasado/fraccionado) se finaliza normal; si su etiquetado sigue en cola, activo o pausado, queda una
--   alerta falta_etiquetado (entidad = la de la orden, entidad_id = la orden) hasta que el etiquetado se finaliza o
--   se cancela, o la orden se borra. Una por orden (alertas_tipo_entidad_uk + on conflict).
--   Las órdenes que ya estaban finalizadas al aplicar no reciben alerta (no se rellena hacia atrás).

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '063: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria',
                  'granel_excedido', 'liberar', 'pallet', 'operaria_libre', 'tanque_libre', 'falta_etiquetado'));

-- Al finalizar la orden: si su etiquetado no terminó, la alerta. tg_argv[0] = 'envasado' | 'fraccionado'.
create function produccion._falta_etiquetado_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_etq  text;
  v_lote text;
begin
  select coalesce(e.nombre, nullif(concat_ws(' ', coalesce(p.nombre, o.descripcion), pe.nombre), ''), 'La orden'), o.lote
    into v_etq, v_lote
  from produccion.etiquetados t
  left join produccion.etiquetas e on e.id = t.etiqueta_id
  left join produccion.presentaciones pe on pe.id = t.presentacion_id
  left join lateral (
    select coalesce(f.producto_id, v.granel_id) as producto_id, nullif(trim(coalesce(v.lote, f.lote)), '') as lote,
           null::text as descripcion
    from produccion.envasados v left join produccion.fabricaciones f on f.id = v.fabricacion_id
    where tg_argv[0] = 'envasado' and v.id = new.id
    union all
    select x.producto_id, nullif(trim(x.lote), ''), nullif(trim(x.descripcion), '')
    from produccion.fraccionados x
    where tg_argv[0] = 'fraccionado' and x.id = new.id
  ) o on true
  left join produccion.productos p on p.id = o.producto_id
  where t.origen_entidad = tg_argv[0] and t.origen_id = new.id and t.estado in ('cola', 'activo', 'pausado')
  limit 1;
  if not found then
    return null;
  end if;
  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  values ('falta_etiquetado', tg_argv[0], new.id,
          format('%s%s: terminó y falta el etiquetado.', v_etq, case when v_lote is not null then format(' (lote %s)', v_lote) else '' end))
  on conflict (tipo, entidad_id) do nothing;
  return null;
end $$;
revoke execute on function produccion._falta_etiquetado_orden() from public, anon, authenticated;

create trigger falta_etiquetado after update of estado on produccion.envasados
  for each row when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')
  execute function produccion._falta_etiquetado_orden('envasado');
create trigger falta_etiquetado after update of estado on produccion.fraccionados
  for each row when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')
  execute function produccion._falta_etiquetado_orden('fraccionado');

-- El etiquetado se cerró (finalizado o cancelado): si no queda otro pendiente de la orden, se va la alerta.
create function produccion._falta_etiquetado_cerrar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from produccion.etiquetados t
                 where t.origen_entidad = new.origen_entidad and t.origen_id = new.origen_id
                   and t.estado in ('cola', 'activo', 'pausado')) then
    delete from produccion.alertas where tipo = 'falta_etiquetado' and entidad_id = new.origen_id;
  end if;
  return null;
end $$;
revoke execute on function produccion._falta_etiquetado_cerrar() from public, anon, authenticated;

create trigger falta_etiquetado_cerrar after update of estado on produccion.etiquetados
  for each row when (new.estado in ('finalizado', 'cancelado') and old.estado is distinct from new.estado)
  execute function produccion._falta_etiquetado_cerrar();

-- La orden se borra: su alerta también.
create function produccion._falta_etiquetado_borrado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from produccion.alertas where tipo = 'falta_etiquetado' and entidad_id = old.id;
  return null;
end $$;
revoke execute on function produccion._falta_etiquetado_borrado() from public, anon, authenticated;

create trigger falta_etiquetado_borrado after delete on produccion.envasados
  for each row execute function produccion._falta_etiquetado_borrado();
create trigger falta_etiquetado_borrado after delete on produccion.fraccionados
  for each row execute function produccion._falta_etiquetado_borrado();

-- push: título de la alerta nueva
do $mig$
declare
  d text := pg_get_functiondef('produccion._push_alerta()'::regprocedure);
begin
  d := pg_temp._parche('_push_alerta', d,
    E'      when ''tanque_libre'' then ''Tanque libre''\n',
    E'      when ''tanque_libre'' then ''Tanque libre''\n      when ''falta_etiquetado'' then ''Falta etiquetado''\n');
  execute d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);
