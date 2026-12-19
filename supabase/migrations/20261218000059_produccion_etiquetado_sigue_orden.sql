-- ProdControl · 059 — el etiquetado en cola sigue también la presentación y el borrado de su orden.
--   · presentacion_id: si se edita el envasado/fraccionado y el etiquetado sigue en cola, se copia (como cantidad).
--   · borrado del envasado/fraccionado (borrar_envasados_excedidos o el borrado directo del panel): sus
--     etiquetados en cola se CANCELAN (con fin y evento 'cancelar'), igual que cuando la orden se cancela.
--     Se cancela y no se borra porque etiquetados no tiene FK al origen y la fila con su evento queda de rastro.
--     Uno ya en marcha o pausado no se toca (como en 055): se opera y, si hace falta, se cancela desde el cajón
--     «Etiquetas» del panel.
-- v_etiquetados ya lista cola/activo/pausado sin mirar el origen (056): no hace falta tocarla.
-- Parche por ancla sobre pg_get_functiondef (como 054/057): cada ancla debe aparecer exactamente una vez.

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '059: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

do $mig$
declare
  f text := '_etiquetado_sigue_orden';
  d text := pg_get_functiondef('produccion._etiquetado_sigue_orden()'::regprocedure);
begin
  -- borrar la orden = cancelarla (en un DELETE, new es null y old trae la fila)
  d := pg_temp._parche(f, d,
    $a$  if new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then$a$,
    $a$  if tg_op = 'DELETE' or (new.estado = 'cancelado' and old.estado is distinct from 'cancelado') then$a$);
  d := pg_temp._parche(f, d,
    $a$      where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola'
      returning id$a$,
    $a$      where origen_entidad = tg_argv[0] and origen_id = old.id and estado = 'cola'
      returning id$a$);
  -- cantidad y presentación, cada una por su lado
  d := pg_temp._parche(f, d,
    $a$  elsif new.cantidad is distinct from old.cantidad and new.cantidad > 0 then
    update produccion.etiquetados set cantidad = new.cantidad
    where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola';
  end if;$a$,
    $a$  else
    if new.cantidad is distinct from old.cantidad and new.cantidad > 0 then
      update produccion.etiquetados set cantidad = new.cantidad
      where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola';
    end if;
    if new.presentacion_id is distinct from old.presentacion_id then
      update produccion.etiquetados set presentacion_id = new.presentacion_id
      where origen_entidad = tg_argv[0] and origen_id = new.id and estado = 'cola';
    end if;
  end if;$a$);
  execute d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);

drop trigger etiquetado_sigue_orden on produccion.envasados;
drop trigger etiquetado_sigue_orden on produccion.fraccionados;
create trigger etiquetado_sigue_orden after update of cantidad, estado, presentacion_id on produccion.envasados
  for each row execute function produccion._etiquetado_sigue_orden('envasado');
create trigger etiquetado_sigue_orden after update of cantidad, estado, presentacion_id on produccion.fraccionados
  for each row execute function produccion._etiquetado_sigue_orden('fraccionado');
create trigger etiquetado_sigue_borrado after delete on produccion.envasados
  for each row execute function produccion._etiquetado_sigue_orden('envasado');
create trigger etiquetado_sigue_borrado after delete on produccion.fraccionados
  for each row execute function produccion._etiquetado_sigue_orden('fraccionado');
