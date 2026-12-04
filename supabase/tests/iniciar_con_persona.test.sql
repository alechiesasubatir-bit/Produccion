-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Nada se inicia sin quien lo haga (031): fabricación con fabricante; envasado/fraccionado con operaria.
insert into _tap (l) select plan(10);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000003c2', 'T-TEST2', 2000, 2),
  ('00000000-0000-0000-0000-0000000003c3', 'T-TEST3', 2000, 3),
  ('00000000-0000-0000-0000-0000000003c4', 'T-TEST4', 2000, 4);
-- b1 sin asignada · b2 asignada a una operaria (no fabricante) · b3 asignada a la fabricante
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, operaria_id) values
  ('00000000-0000-0000-0000-0000000003b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 500, null),
  ('00000000-0000-0000-0000-0000000003b2', '00000000-0000-0000-0000-0000000003c2', '00000000-0000-0000-0000-0000000000d1', 500, '00000000-0000-0000-0000-0000000000e2'),
  ('00000000-0000-0000-0000-0000000003b3', '00000000-0000-0000-0000-0000000003c3', '00000000-0000-0000-0000-0000000000d1', 500, '00000000-0000-0000-0000-0000000000e1');
-- envasado de b4 (lista para envasar) asignado a la fabricante: no es operaria
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000003b4', '00000000-0000-0000-0000-0000000003c4', '00000000-0000-0000-0000-0000000000d1', 500, 'para_envasar', now() - interval '2 hours', now() - interval '1 hour');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, operaria_1) values
  ('00000000-0000-0000-0000-0000000003e5', '00000000-0000-0000-0000-0000000003b4', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e1');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. fabricación desde el panel
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b1', 'iniciar')->>'codigo',
  'FABRICANTE_REQUERIDA', 'el panel no inicia una fabricación sin nadie');
insert into _tap (l) select is(
  (select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000003b1'),
  'cola', 'y queda en cola');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b1', 'iniciar', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'ROL_NO_PERMITIDO', 'una operaria no inicia una fabricación');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b1', 'iniciar', '00000000-0000-0000-0000-0000000000e3')->>'codigo',
  'OPERARIA_INACTIVA', 'alguien dado de baja no inicia');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b2', 'iniciar')->>'codigo',
  'ROL_NO_PERMITIDO', 'la asignada en la orden tampoco sirve si no es fabricante');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'con la fabricante elegida, inicia');
insert into _tap (l) select is(
  (select count(*)::int from produccion.participaciones
   where entidad = 'fabricacion' and entidad_id = '00000000-0000-0000-0000-0000000003b1'
     and empleado_id = '00000000-0000-0000-0000-0000000000e1' and hasta is null),
  1, 'y queda trabajando en ella');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000003b3', 'iniciar')->>'ok')::boolean,
  true, 'con una fabricante asignada en la orden, el panel la inicia a su nombre');

-- 2. envasado: la asignada en la orden tiene que ser operaria
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000003e5', 'iniciar')->>'codigo',
  'ROL_NO_PERMITIDO', 'un envasado asignado a una fabricante no se inicia');
insert into _tap (l) select is(
  (select estado from produccion.envasados where id = '00000000-0000-0000-0000-0000000003e5'),
  'cola', 'y queda en cola');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
