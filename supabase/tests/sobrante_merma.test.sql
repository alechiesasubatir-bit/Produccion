-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Sobrante y merma, artículos y consumibles (042).
insert into _tap (l) select plan(45);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- 1. deducción de la presentación
insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion._deducir_presentacion('Limpia Parabrisas x 1 L ( Rinde 30 L)')),
  '1 L|1|limpia parabrisas', 'la primera medida, sin «( Rinde …)»');
insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion._deducir_presentacion('Recarga Difusor de Aroma 500 mL PROlimpio VAINILLA S/ Varitas')),
  '500 mL|0.5|recarga difusor de aroma prolimpio vainilla s/ varitas', 'medida en el medio, mL a litros');
insert into _tap (l) select is((select presentacion || '|' || contenido from produccion._deducir_presentacion('Percarbonato De Sodio X 1 K ( Venta publico )')),
  '1 K|1', '«X 1 K»');
insert into _tap (l) select is((select presentacion || '|' || coalesce(contenido::text, 'null') from produccion._deducir_presentacion('Pastilla Triple Accion Piscinas x 3 Unidades')),
  '3 Unidades|null', 'unidades: sin contenido');
insert into _tap (l) select is((select presentacion || '|' || contenido from produccion._deducir_presentacion('Cloro Shock x 3.5 Kg')),
  '3.5 Kg|3.5', 'kilos con decimal');
insert into _tap (l) select is((select coalesce(presentacion, 'null') || '|' || coalesce(contenido::text, 'null') || '|' || producto_base
  from produccion._deducir_presentacion('Aromatizador Multiuso en Bolsita  Limon')),
  'null|null|aromatizador multiuso en bolsita limon', 'sin medida: sin presentación');
insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion._deducir_presentacion('Limpiador Desodorante Pino Silvestre x 1.5 L')),
  '1.5 L|1.5|limpiador desodorante pino silvestre', '« x 1.5 L» al final');

insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion._deducir_presentacion('Gel Desengrasante P/manos x 1/2 Kg')),
  '1/2 Kg|0.5|gel desengrasante p/manos', 'fracción: 1/2 Kg (043)');
insert into _tap (l) select is((select presentacion || '|' || contenido from produccion._deducir_presentacion('Limpia y Desodoriza Graseras x 1/4 Kg')),
  '1/4 Kg|0.25', 'fracción: 1/4 Kg (043)');

-- artículos de prueba (el trigger deduce)
insert into produccion.articulos (codigo, descripcion) values
  ('T-505', 'Pino Test x 5 L'), ('T-507', 'Pino Test x 1.5 L'), ('T-510', 'Pino Test x 10 L');
insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion.articulos where codigo = 'T-507'),
  '1.5 L|1.5|pino test', 'el alta deduce presentación, contenido y producto base');

-- órdenes: V1 envasado activo (E1 participó), V2 en cola
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000042b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L42', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, codigo) values
  ('00000000-0000-0000-0000-0000000042e1', '00000000-0000-0000-0000-0000000042b1', '00000000-0000-0000-0000-0000000000f1', 200, 'activo', now(), 'T-505'),
  ('00000000-0000-0000-0000-0000000042e2', '00000000-0000-0000-0000-0000000042b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, 'T-505');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('envasado', '00000000-0000-0000-0000-0000000042e1', '00000000-0000-0000-0000-0000000000e1', now());

-- 2. consumibles: permisos y validación
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.guardar_consumibles('T-505', '[{"codigo":"E-50","descripcion":"Bidón 5 L","cantidad":1}]')->>'codigo',
  'NO_AUTORIZADO', 'la tablet no carga consumibles');
insert into _tap (l) select is((select count(*)::int from produccion.articulos where codigo like 'T-%'), 3, 'la tablet lee los artículos');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.guardar_consumibles('T-505', '[{"codigo":"E-50","descripcion":"Bidón 5 L","cantidad":1}]')->>'codigo',
  'NO_AUTORIZADO', 'la encargada sin p_registra no carga');
insert into _tap (l) select is((produccion.guardar_consumibles('T-510', '[{"codigo":"E-10","descripcion":"Bidón 10 L","cantidad":1}]',
  '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada con p_registra carga');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.guardar_consumibles('T-505', '[{"codigo":"E-50","descripcion":"Bidón 5 L","cantidad":0}]')->>'codigo',
  'DATOS_INVALIDOS', 'cantidad 0: inválido');
insert into _tap (l) select is(produccion.guardar_consumibles('T-505', '[{"codigo":"E-50","descripcion":"Bidón","cantidad":1},{"codigo":"E-50","descripcion":"Otro","cantidad":1}]')->>'codigo',
  'DATOS_INVALIDOS', 'códigos repetidos: inválido');
insert into _tap (l) select is(produccion.guardar_consumibles('NO-EXISTE', '[{"codigo":"E-50","descripcion":"Bidón","cantidad":1}]')->>'codigo',
  'DATOS_INVALIDOS', 'artículo inexistente: inválido');
insert into _tap (l) select is((produccion.guardar_consumibles('T-505',
  '[{"codigo":"E-50","descripcion":"Bidón 5 L","cantidad":1},{"codigo":"CJ-4","descripcion":"Caja x4","cantidad":0.25}]')->>'ok')::boolean,
  true, 'el panel carga consumibles');

-- 3. registrar renglones
insert into _tap (l) select is((select jsonb_array_length(r->'ids') from (select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'sobrante',
  '[{"articulo":"T-505","unidades":12},{"articulo":"T-507","unidades":3}]') r) x), 2, 'el panel registra dos renglones');
reset role;
insert into _tap (l) select is((select consumibles from produccion.sobrantes_mermas where articulo_codigo = 'T-505'),
  '[{"codigo":"E-50","descripcion":"Bidón 5 L","por_unidad":1,"total":12},{"codigo":"CJ-4","descripcion":"Caja x4","por_unidad":0.25,"total":3.00}]'::jsonb,
  'copia de consumibles con totales');
insert into _tap (l) select ok((select consumibles is null from produccion.sobrantes_mermas where articulo_codigo = 'T-507'), 'sin consumibles: null');
insert into _tap (l) select is((select descripcion from produccion.sobrantes_mermas where articulo_codigo = 'T-507'), 'Pino Test x 1.5 L', 'copia la descripción');
insert into _tap (l) select is((select datos->'sobrante_merma'->>'renglones' from produccion.eventos where entidad_id = '00000000-0000-0000-0000-0000000042e1' and datos ? 'sobrante_merma'),
  '2', 'deja evento en la orden');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'merma',
  '[{"articulo":"T-505","unidades":2}]', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean, true, 'la tablet con una operaria que participó');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'merma',
  '[{"articulo":"T-505","unidades":2}]', '00000000-0000-0000-0000-0000000000e2')->>'codigo', 'NO_AUTORIZADO', 'la tablet con una operaria que no participó');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'merma',
  '[{"articulo":"T-505","unidades":2}]')->>'codigo', 'NO_AUTORIZADO', 'la tablet sin p_registra');
insert into _tap (l) select is((select count(*)::int from produccion.sobrantes_mermas), 0, 'la tablet no lee los renglones');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'sobrante',
  '[{"articulo":"T-510","unidades":1}]', '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada con p_registra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e2', 'sobrante',
  '[{"articulo":"T-505","unidades":1}]')->>'codigo', 'TRANSICION_INVALIDA', 'en cola no se carga');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'sobrante',
  '[{"articulo":"T-505","unidades":0}]')->>'codigo', 'DATOS_INVALIDOS', 'unidades 0: inválido');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'sobrante',
  '[{"articulo":"NO-EXISTE","unidades":1}]')->>'codigo', 'DATOS_INVALIDOS', 'artículo inexistente: inválido');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'sobrante',
  '[]')->>'codigo', 'DATOS_INVALIDOS', 'sin renglones: inválido');
insert into _tap (l) select is(produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000042e1', 'otro',
  '[{"articulo":"T-505","unidades":1}]')->>'codigo', 'DATOS_INVALIDOS', 'tipo inválido');

-- 4. completar los pendientes al cargar consumibles; los ya copiados no cambian
insert into _tap (l) select is((produccion.guardar_consumibles('T-507', '[{"codigo":"E-15","descripcion":"Botella 1.5 L","cantidad":1}]')->>'completados')::int,
  1, 'cargar consumibles completa el renglón pendiente');
insert into _tap (l) select is((produccion.guardar_consumibles('T-505', '[{"codigo":"E-99","descripcion":"Otro bidón","cantidad":2}]')->>'completados')::int,
  0, 'cambiar consumibles no toca renglones ya copiados');
reset role;
insert into _tap (l) select is((select consumibles->0->>'total' from produccion.sobrantes_mermas where articulo_codigo = 'T-507'), '3', 'el pendiente quedó con totales');
insert into _tap (l) select is((select consumibles->0->>'codigo' from produccion.sobrantes_mermas where articulo_codigo = 'T-505' and tipo = 'sobrante'), 'E-50',
  'el renglón ya copiado mantiene sus consumibles');

-- 5. editar y borrar: solo admin
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.editar_sobrante_merma((select id from produccion.sobrantes_mermas where articulo_codigo = 'T-505' and tipo = 'sobrante'), 10)->>'codigo',
  'NO_AUTORIZADO', 'la encargada no edita');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.editar_sobrante_merma((select id from produccion.sobrantes_mermas where articulo_codigo = 'T-505' and tipo = 'sobrante'), 10)->>'ok')::boolean,
  true, 'el panel edita');
reset role;
insert into _tap (l) select is((select unidades || '|' || (consumibles->1->>'total') from produccion.sobrantes_mermas where articulo_codigo = 'T-505' and tipo = 'sobrante'),
  '10|2.50', 'editar recalcula los totales');
insert into _tap (l) select is((select datos->'sobrante_merma'->>'antes' || '>' || (datos->'sobrante_merma'->>'despues') from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000042e1' and datos->'sobrante_merma' ? 'antes' order by at desc limit 1), '12>10', 'evento con antes y después');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.borrar_sobrante_merma((select id from produccion.sobrantes_mermas where articulo_codigo = 'T-510'))->>'ok')::boolean,
  true, 'el panel borra');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.sobrantes_mermas where articulo_codigo = 'T-510'), 0, 'quedó borrado');

-- 6. guardar_articulo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.guardar_articulo('T-NEW', 'Cera Test x 500 mL', null, null, null, true)->>'ok')::boolean, true, 'alta manual');
reset role;
insert into _tap (l) select is((select presentacion || '|' || contenido || '|' || producto_base from produccion.articulos where codigo = 'T-NEW'),
  '500 mL|0.5|cera test', 'el alta manual deduce');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
