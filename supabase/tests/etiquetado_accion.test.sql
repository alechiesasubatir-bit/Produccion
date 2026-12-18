-- Ejecutar: begin; + 053 + 054 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- accion() y auxiliares con la entidad 'etiquetado' (054): transiciones, participaciones, cantidades en 'u',
-- alerta sin_operaria, roles, pausa/arranque general y asignaciones en espera.
-- Operarias: Rosa Díaz (E2) e Inés Gil (E5). Envasado EV de 100 u; etiquetados ET, ET2, ET3, ET4 de EV.
insert into _tap (l) select plan(46);

-- Base real: las órdenes en marcha se dan por canceladas para que no entren en la pausa general (rollback).
update produccion.fabricaciones set estado = 'cancelada', fin = now() where estado in ('fabricando', 'pausada');
update produccion.envasados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.fraccionados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000054b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L54', 'para_envasar', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000054e1', '00000000-0000-0000-0000-0000000054b1', '00000000-0000-0000-0000-0000000000f1', 100, 'cola');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000054f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'cola');
insert into produccion.etiquetados (id, origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000054c1', 'envasado', '00000000-0000-0000-0000-0000000054e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 100),
  ('00000000-0000-0000-0000-0000000054c2', 'envasado', '00000000-0000-0000-0000-0000000054e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 100),
  ('00000000-0000-0000-0000-0000000054c3', 'envasado', '00000000-0000-0000-0000-0000000054e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 100),
  ('00000000-0000-0000-0000-0000000054c4', 'fraccionado', '00000000-0000-0000-0000-0000000054f1', '00000000-0000-0000-0000-0000000000e7', null, 5);

-- foto de fraccionados: las acciones de etiquetado no la tocan
create temp table _frac as
  select (select jsonb_agg(to_jsonb(x) order by id) from produccion.fraccionados x) as j;

do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. iniciar (panel)
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'el panel inicia el etiquetado con Rosa');
reset role;
insert into _tap (l) select is((select estado || '|' || operaria_id || '|' || (inicio is not null)
  from produccion.etiquetados where id = '00000000-0000-0000-0000-0000000054c1'),
  'activo|00000000-0000-0000-0000-0000000000e2|true', 'etiquetado activo, con operaria e inicio');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1'
    and empleado_id = '00000000-0000-0000-0000-0000000000e2' and hasta is null), 1, 'Rosa tiene participación abierta en el etiquetado');
insert into _tap (l) select is((select count(*)::int from produccion.eventos
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1' and accion = 'iniciar'), 1,
  'queda el evento iniciar del etiquetado');
insert into _tap (l) select is((select count(*)::int from produccion.eventos
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1' and accion = 'editar'), 0,
  'el etiquetado no pone vencimiento (sin evento editar)');

-- 2. simultaneidad: envasado y etiquetado a la vez (Review Focus 1)
set local role authenticated;
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000054e1', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'Rosa (en el etiquetado) inicia también el envasado');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000054e1', 'sumarse',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'Inés se suma al envasado');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'sumarse',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'con el envasado activo, Inés se suma al etiquetado');
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'sumarse',
  '00000000-0000-0000-0000-0000000000e5')->>'codigo', 'YA_PARTICIPA', 'sumarse dos veces: YA_PARTICIPA');
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'sumarse',
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'ROL_NO_PERMITIDO', 'una fabricante no entra al etiquetado');

-- 3. pausar / reanudar
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'pausar')->>'estado',
  'pausado', 'pausar → pausado');
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'reanudar')->>'estado',
  'activo', 'reanudar → activo (no le aplica «un solo envasado activo»)');

-- 4. salir con cantidades; la última que sale la deja sin terminar
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'salir',
  '00000000-0000-0000-0000-0000000000e5', null,
  jsonb_build_array(jsonb_build_object('empleado_id', '00000000-0000-0000-0000-0000000000e5', 'cantidad', 10, 'unidad', 'L')))->>'codigo',
  'CANTIDAD_REQUERIDA', 'salir con cantidad en L: CANTIDAD_REQUERIDA');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'salir',
  '00000000-0000-0000-0000-0000000000e5', null,
  jsonb_build_array(jsonb_build_object('empleado_id', '00000000-0000-0000-0000-0000000000e5', 'cantidad', 10, 'unidad', 'u')))->>'ok')::boolean,
  true, 'Inés sale declarando 10 u');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'salir',
  '00000000-0000-0000-0000-0000000000e2', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":40,"unidad":"u"}]')->>'ok')::boolean,
  true, 'Rosa (la última) sale declarando 40 u');
reset role;
insert into _tap (l) select is((select string_agg(cantidad::text || unidad, ',' order by cantidad) from produccion.participaciones
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1'), '10u,40u',
  'las participaciones guardan lo declarado en u');
insert into _tap (l) select is((select estado from produccion.etiquetados where id = '00000000-0000-0000-0000-0000000054c1'),
  'pausado', 'sin nadie: el etiquetado queda pausado');
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'sin_operaria' and entidad = 'etiquetado'
  and entidad_id = '00000000-0000-0000-0000-0000000054c1'),
  'Etiquetado de Lavandina-test 5L-test quedó sin terminar: asigná a alguien para que siga.',
  'alerta sin_operaria «Etiquetado de <producto> <presentación> …»');
select produccion.revisar_alertas();
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'sin_operaria' and entidad = 'etiquetado'
  and entidad_id = '00000000-0000-0000-0000-0000000054c1'), 1, 'revisar_alertas conserva la alerta (_sin_nadie conoce el etiquetado)');
insert into _tap (l) select is(produccion._sin_nadie('etiquetado', '00000000-0000-0000-0000-0000000054c1'), true,
  '_sin_nadie: pausado y sin nadie');

-- 5. reanudar con persona y finalizar
set local role authenticated;
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'reanudar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'Rosa retoma el etiquetado');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'sin_operaria'
  and entidad_id = '00000000-0000-0000-0000-0000000054c1'), 0, 'al retomarlo se va la alerta');
set local role authenticated;
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'finalizar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":50,"unidad":"L"}]')->>'codigo',
  'CANTIDAD_REQUERIDA', 'finalizar con cantidad en L: CANTIDAD_REQUERIDA');
insert into _tap (l) select is((select (r->>'ok') || '|' || (r->>'estado') || '|' || (r->>'fin' is not null) || '|' || (r->>'fabricacion_cerrada')
  from (select produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c1', 'finalizar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":50,"unidad":"u"}]') r) x),
  'true|finalizado|true|false', 'finalizar en u: ok, finalizado, con fin, sin cerrar la fabricación');
reset role;
insert into _tap (l) select is((select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000054b1')
  || '|' || (select estado from produccion.envasados where id = '00000000-0000-0000-0000-0000000054e1'),
  'para_envasar|activo', 'finalizar el etiquetado no toca el envasado ni la fabricación');
insert into _tap (l) select is((select coalesce(string_agg(texto, ' | '), '') from produccion.alertas
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1'), '', 'finalizado: sin alertas');
insert into _tap (l) select is(produccion._push_orden('etiquetado', '00000000-0000-0000-0000-0000000054c1'),
  'Etiquetado de Lavandina-test 5L-test · lote L54', '_push_orden: nombre y lote del origen');
insert into _tap (l) select is((select j from _frac), (select jsonb_agg(to_jsonb(x) order by id) from produccion.fraccionados x),
  'fraccionados sin cambios');

-- 6. corregir_cantidad de una participación cerrada del etiquetado
set local role authenticated;
insert into _tap (l) select is((produccion.corregir_cantidad((select id from produccion.participaciones
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1'
    and empleado_id = '00000000-0000-0000-0000-0000000000e5'), 12)->>'ok')::boolean, true, 'corregir_cantidad: ok');
reset role;
insert into _tap (l) select is((select cantidad_corregida::text || unidad from produccion.participaciones
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000054c1'
    and empleado_id = '00000000-0000-0000-0000-0000000000e5'), '12u', 'corregida en u');

-- 7. roles: encargada con p_registra sí (sin vencimiento: no choca con VENCIMIENTO_FALTA); planta no
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c4', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5')->>'codigo', 'NO_AUTORIZADO', 'encargada sin p_registra: NO_AUTORIZADO');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c4', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean,
  true, 'la encargada (p_registra E4) inicia otro etiquetado');
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c4', 'cancelar',
  '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'ROL_NO_PERMITIDO', 'la encargada no cancela');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c4', 'pausar',
  '00000000-0000-0000-0000-0000000000e5')->>'codigo', 'ROL_NO_PERMITIDO', 'la planta (tablet): ROL_NO_PERMITIDO');

-- 8. pausa general y arranque (Review Focus 3)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c2', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'Rosa inicia ET2');
reset role;
select set_config('t.cant', (select coalesce(jsonb_agg(jsonb_build_object('entidad', p.entidad, 'entidad_id', p.entidad_id,
  'empleado_id', p.empleado_id, 'cantidad', 1, 'unidad', 'u')), '[]'::jsonb)::text
  from produccion.participaciones p where p.hasta is null and p.entidad <> 'fabricacion'), true);
set local role authenticated;
insert into _tap (l) select is((select (r->>'codigo') || ' / ' || (r->>'detalle') from (select produccion.pausa_general(
  (select jsonb_agg(e) from jsonb_array_elements(current_setting('t.cant')::jsonb) e where e->>'entidad' <> 'etiquetado')) r) x),
  'CANTIDAD_REQUERIDA / Rosa Díaz en Etiquetado de Lavandina-test 5L-test',
  'pausa general sin la cantidad del etiquetado: CANTIDAD_REQUERIDA con la operaria y el etiquetado');
select set_config('t.pg', produccion.pausa_general(current_setting('t.cant')::jsonb)::text, true);
insert into _tap (l) select is((current_setting('t.pg')::jsonb->>'ok')::boolean, true, 'pausa general: ok');
reset role;
insert into _tap (l) select is((select estado from produccion.etiquetados where id = '00000000-0000-0000-0000-0000000054c2'),
  'pausado', 'ET2 queda pausado');
insert into _tap (l) select is((select estaba || '|' || array_to_string(operarias, ',') from produccion.pausa_general_ordenes
  where pausa_id = (current_setting('t.pg')::jsonb->>'pausa_id')::uuid and entidad = 'etiquetado'
    and entidad_id = '00000000-0000-0000-0000-0000000054c2'),
  'en_curso|00000000-0000-0000-0000-0000000000e2', 'pausa_general_ordenes registra ET2 en curso con Rosa');
set local role authenticated;
insert into _tap (l) select is((produccion.arranque_general(jsonb_build_array(jsonb_build_object('entidad', 'etiquetado',
  'entidad_id', '00000000-0000-0000-0000-0000000054c2', 'empleados', array['00000000-0000-0000-0000-0000000000e2'])))->>'ok')::boolean,
  true, 'arranque general con ET2 y Rosa: ok');
reset role;
insert into _tap (l) select is((select estado from produccion.etiquetados where id = '00000000-0000-0000-0000-0000000054c2')
  || '|' || (select count(*) from produccion.participaciones where entidad = 'etiquetado'
       and entidad_id = '00000000-0000-0000-0000-0000000054c2' and hasta is null),
  'activo|1', 'ET2 vuelve a activo con Rosa');
insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2'), 'Etiquetado de Lavandina-test 5L-test',
  '_ocupada_en: Rosa, solo en ET2 activo, está ocupada en el etiquetado');

-- 9. asignar en espera
set local role authenticated;
insert into _tap (l) select is((produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000054c3',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[], null)->>'ok')::boolean, true, 'asignar Inés en espera de ET3');
insert into _tap (l) select is((select r->>'codigo' || '|' || (r->>'detalle') from (select produccion.accion('etiquetado',
  '00000000-0000-0000-0000-0000000054c3', 'iniciar', '00000000-0000-0000-0000-0000000000e2') r) x),
  'NO_ASIGNADA|Inés Gil', 'iniciar con otra operaria: NO_ASIGNADA');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000054c3', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'la asignada inicia ET3');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  0, 'la que inició ya no está en espera');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
