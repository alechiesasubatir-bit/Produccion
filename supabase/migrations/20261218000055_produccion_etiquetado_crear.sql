-- ProdControl · 055 — el etiquetado nace con el renglón del envasado/fraccionado y sigue a su orden.
-- Un trigger (y no cada RPC) cubre crear_envasado_documento, crear_fraccionado_documento y el alta directa.
-- origen_entidad = tg_argv[0] ('envasado' | 'fraccionado').

create function produccion._etiquetado_desde_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.etiqueta_id is not null and new.cantidad is not null and new.cantidad > 0 then
    insert into produccion.etiquetados (origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad)
    values (tg_argv[0], new.id, new.etiqueta_id, new.presentacion_id, new.cantidad);
  end if;
  return null;
end $$;
revoke execute on function produccion._etiquetado_desde_orden() from public, anon, authenticated;

-- Cambios de cantidad (solo si el etiquetado sigue en cola) y cancelación de la orden (solo en cola).
-- Un etiquetado ya en marcha o terminado no se toca: la encargada lo resuelve a mano.
create function produccion._etiquetado_sigue_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then
    for v_id in
      update produccion.etiquetados set estado = 'cancelado', fin = now()
      where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola'
      returning id
    loop
      insert into produccion.eventos (entidad, entidad_id, accion, usuario_id)
      values ('etiquetado', v_id, 'cancelar', auth.uid());
    end loop;
  elsif new.cantidad is distinct from old.cantidad and new.cantidad > 0 then
    update produccion.etiquetados set cantidad = new.cantidad
    where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola';
  end if;
  return null;
end $$;
revoke execute on function produccion._etiquetado_sigue_orden() from public, anon, authenticated;

create trigger etiquetado_desde_orden after insert on produccion.envasados
  for each row execute function produccion._etiquetado_desde_orden('envasado');
create trigger etiquetado_desde_orden after insert on produccion.fraccionados
  for each row execute function produccion._etiquetado_desde_orden('fraccionado');
create trigger etiquetado_sigue_orden after update of cantidad, estado on produccion.envasados
  for each row execute function produccion._etiquetado_sigue_orden('envasado');
create trigger etiquetado_sigue_orden after update of cantidad, estado on produccion.fraccionados
  for each row execute function produccion._etiquetado_sigue_orden('fraccionado');
