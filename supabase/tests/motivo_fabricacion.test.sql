-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i). Requiere 064 y 077.
-- Fabricación: pausar o dejarla no exige motivo (077); si viene, se guarda en el evento, la participación y _pausas().
insert into _tap (l) select plan(8);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000064e6', 'Sol Vega', 'TEST-64E6', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');
insert into produccion.operarias (empleado_id, categoria, color_avatar, pin_hash, rol) values
  ('00000000-0000-0000-0000-0000000064e6', 'A', '#0d9488', extensions.crypt('1234', extensions.gen_salt('bf')), 'fabricante');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000064b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1');

-- 1. tablet: pausar sin motivo pausa
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'pausar', '00000000-0000-0000-0000-0000000000e1')->>'estado',
  'pausada', 'pausar sin motivo pausa');
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'reanudar', '00000000-0000-0000-0000-0000000000e1');
-- 4-5. con motivo pausa y queda en el evento
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'pausar', '00000000-0000-0000-0000-0000000000e1', p_motivo => ' Falta MP ')->>'estado',
  'pausada', 'con motivo pausa');
insert into _tap (l) select is(
  (select datos->>'motivo' from produccion.eventos where entidad_id = '00000000-0000-0000-0000-0000000064b1' and accion = 'pausar' and datos ? 'motivo'),
  'Falta MP', 'el evento pausar guarda el motivo (sin espacios de más)');
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'reanudar', '00000000-0000-0000-0000-0000000000e1');
-- 6. _pausas() lo devuelve (Historial)
insert into _tap (l) select is(
  (select string_agg(coalesce(p->>'motivo', '-'), ',' order by coalesce(p->>'motivo', '-')) from jsonb_array_elements(produccion._pausas('fabricacion', '00000000-0000-0000-0000-0000000064b1')) p),
  '-,Falta MP', '_pausas() trae el motivo si lo hay');
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'sumarse', '00000000-0000-0000-0000-0000000064e6');
-- 8. salir con motivo: tramo cerrado, sin cantidad, con el motivo
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'salir', '00000000-0000-0000-0000-0000000064e6', p_motivo => 'Otra tarea');
insert into _tap (l) select is(
  (select (hasta is not null) || '/' || coalesce(cantidad::text, '-') || '/' || motivo from produccion.participaciones
   where entidad_id = '00000000-0000-0000-0000-0000000064b1' and empleado_id = '00000000-0000-0000-0000-0000000064e6'),
  'true/-/Otra tarea', 'salir: tramo cerrado, sin cantidad y con motivo');
-- salir sin participar es NO_PARTICIPA
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'salir', '00000000-0000-0000-0000-0000000000e5')->>'codigo',
  'NO_PARTICIPA', 'salir sin participar: NO_PARTICIPA');
reset role;

-- panel: pausa sin motivo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000064b1', 'pausar')->>'estado',
  'pausada', 'panel: pausa una fabricación sin motivo');
reset role;

-- 11. una sola accion() (la de 7 argumentos ya no existe)
insert into _tap (l) select is(
  (select count(*)::int from pg_proc where proname = 'accion' and pronamespace = 'produccion'::regnamespace),
  1, 'una sola accion()');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
