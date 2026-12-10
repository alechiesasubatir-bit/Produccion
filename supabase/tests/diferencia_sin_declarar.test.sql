-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Envasado/fraccionado: lo declarado distinto del PDF exige sobrante o merma que cubra la diferencia (045).
insert into _tap (l) select plan(17);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.articulos (codigo, descripcion) values
  ('T-901', 'Fuego Test x 1 L'), ('T-902', 'Fuego Test x 500 mL'), ('T-903', 'Fuego Test Bolsita');

-- V1..V6 activos, plan 100 u (V5 sin código: usa la presentación de 5 L), E1 trabajando en cada uno
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L45', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, codigo) values
  ('00000000-0000-0000-0000-0000000045e1', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901'),
  ('00000000-0000-0000-0000-0000000045e2', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901'),
  ('00000000-0000-0000-0000-0000000045e3', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901'),
  ('00000000-0000-0000-0000-0000000045e4', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901'),
  ('00000000-0000-0000-0000-0000000045e5', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 10, 'activo', now(), null),
  ('00000000-0000-0000-0000-0000000045e6', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901'),
  ('00000000-0000-0000-0000-0000000045e7', '00000000-0000-0000-0000-0000000045b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), 'T-901');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde)
select 'envasado', id, '00000000-0000-0000-0000-0000000000e1', now() from produccion.envasados where id::text like '%45e_';

create temp function pg_temp.fin(p_id text, p_cant int) returns jsonb language sql as $f$
  select produccion.accion('envasado', p_id::uuid, 'finalizar', null, null,
    case when p_cant is null then null
         else jsonb_build_array(jsonb_build_object('empleado_id', '00000000-0000-0000-0000-0000000000e1', 'cantidad', p_cant, 'unidad', 'u')) end)
$f$;
grant execute on function pg_temp.fin(text, int) to public;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. envasó de más (120 de 100 × 1 L) sin sobrante: no finaliza, faltan 20 L
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e1', 120)->>'codigo', 'DIFERENCIA_SIN_DECLARAR', 'de más sin sobrante: no finaliza');
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e1', 120)->>'detalle',
  '{"tipo": "sobrante", "litros": 20, "unidad": "L"}', 'el detalle dice qué falta y cuánto');
insert into _tap (l) select is((select estado || '|' || (select count(*) from produccion.participaciones where entidad_id = e.id and hasta is null)
  from produccion.envasados e where id = '00000000-0000-0000-0000-0000000045e1'), 'activo|1', 'la orden y la participación quedan como estaban');

-- 2. sobrante parcial: 10 u de 1 L → faltan 10 L; con 20 u de 500 mL más, se cubre
select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000045e1', 'sobrante', '[{"articulo":"T-901","unidades":10}]');
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e1', 120)->>'detalle',
  '{"tipo": "sobrante", "litros": 10, "unidad": "L"}', 'sobrante parcial: faltan 10 L');
select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000045e1', 'sobrante', '[{"articulo":"T-902","unidades":20}]');
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e1', 120)->>'ok')::boolean, true, 'sobrante en litros (otra presentación) cubre: finaliza');

-- 3. envasó de menos (90): pide merma de 10 L; con merma de 10 u, finaliza
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e2', 90)->>'detalle',
  '{"tipo": "merma", "litros": 10, "unidad": "L"}', 'de menos sin merma: faltan 10 L de merma');
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e2', 90)->>'codigo', 'DIFERENCIA_SIN_DECLARAR', 'de menos sin merma: no finaliza');
select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000045e2', 'merma', '[{"articulo":"T-901","unidades":10}]');
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e2', 90)->>'ok')::boolean, true, 'con la merma: finaliza');

-- 4. igual al PDF: finaliza, también con sobrante de más en otra presentación
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e3', 100)->>'ok')::boolean, true, 'igual al PDF: finaliza');
select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000045e4', 'sobrante', '[{"articulo":"T-902","unidades":40}]');
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e4', 100)->>'ok')::boolean, true, 'sobrante en otra presentación sin diferencia: finaliza');

-- 5. sin código: el contenido sale de la presentación (5 L) → 12 de 10 son 10 L de sobrante
insert into _tap (l) select is(pg_temp.fin('00000000-0000-0000-0000-0000000045e5', 12)->>'detalle',
  '{"tipo": "sobrante", "litros": 10, "unidad": "L"}', 'sin artículo: usa los litros de la presentación');

-- 6. sin datos para controlar: no bloquea
select produccion.registrar_sobrante_merma('envasado', '00000000-0000-0000-0000-0000000045e6', 'sobrante', '[{"articulo":"T-903","unidades":5}]');
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e6', 120)->>'ok')::boolean, true, 'sobrante de un artículo sin contenido: no se puede medir, finaliza');
insert into _tap (l) select is((pg_temp.fin('00000000-0000-0000-0000-0000000045e7', null)->>'ok')::boolean, true, 'el panel sin cantidades: finaliza como antes');

-- 7. fraccionado: misma regla
reset role;
insert into produccion.fraccionados (id, tipo, descripcion, presentacion_id, cantidad, estado, inicio, codigo) values
  ('00000000-0000-0000-0000-0000000045f1', 'fraccionado', 'Fuego', '00000000-0000-0000-0000-0000000000f1', 50, 'activo', now(), 'T-902');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('fraccionado', '00000000-0000-0000-0000-0000000045f1', '00000000-0000-0000-0000-0000000000e1', now());
set local role authenticated;
insert into _tap (l) select is(produccion.accion('fraccionado', '00000000-0000-0000-0000-0000000045f1', 'finalizar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e1","cantidad":40,"unidad":"u"}]')->>'detalle',
  '{"tipo": "merma", "litros": 5, "unidad": "L"}', 'fraccionado: 40 de 50 × 500 mL → 5 L de merma');

-- 7b. kilos: un artículo en Kg dice «kg»
reset role;
insert into produccion.articulos (codigo, descripcion) values ('T-904', 'Fuego Test x 1/2 Kg');
insert into produccion.fraccionados (id, tipo, descripcion, presentacion_id, cantidad, estado, inicio, codigo) values
  ('00000000-0000-0000-0000-0000000045f2', 'fraccionado', 'Fuego', '00000000-0000-0000-0000-0000000000f1', 10, 'activo', now(), 'T-904');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('fraccionado', '00000000-0000-0000-0000-0000000045f2', '00000000-0000-0000-0000-0000000000e1', now());
set local role authenticated;
insert into _tap (l) select is(produccion.accion('fraccionado', '00000000-0000-0000-0000-0000000045f2', 'finalizar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e1","cantidad":12,"unidad":"u"}]')->>'detalle',
  '{"tipo": "sobrante", "litros": 1, "unidad": "kg"}', 'en kilos: 2 de 1/2 Kg de más → 1 kg');

-- 8. la función sola (para el panel): sin diferencia, null
reset role;
insert into _tap (l) select is(produccion._diferencia_sin_declarar('envasado', '00000000-0000-0000-0000-0000000045e3'), null, 'finalizada igual al PDF: sin diferencia');
insert into _tap (l) select ok(not has_function_privilege('authenticated', 'produccion._diferencia_sin_declarar(text, uuid)', 'execute'), 'la función interna no es pública');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
