-- Datos de prueba. Se concatena al inicio de cada *.test.sql, dentro de su begin … rollback.
-- Ids fijos:
--   funcionarios  E1 …e1 (Laura Paz, fabricante) · E2 …e2 (Rosa Díaz, operaria) · E3 …e3 (baja)
--                 E4 …e4 (Marta Sol, encargada) · E5 …e5 (Inés Gil, operaria)
--   usuarios      U_PANEL …a1 · U_TABLET …a2 · U_OTRO …a3 · U_ENC …a4 (encargada)
--   tanque T-TEST …c1 · producto Lavandina-test …d1 · presentación 5L-test …f1

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'test-panel@prodcontrol.test',  'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'test-tablet@prodcontrol.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'test-otro@prodcontrol.test',   'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'test-encargada@prodcontrol.test', 'authenticated', 'authenticated');
-- trigger_crear_perfil crea las filas de perfiles con rol 'sin_acceso'
update public.perfiles set rol_produccion = 'panel'  where id = '00000000-0000-0000-0000-0000000000a1';
update public.perfiles set rol_produccion = 'planta' where id = '00000000-0000-0000-0000-0000000000a2';
update public.perfiles set rol_produccion = 'encargada' where id = '00000000-0000-0000-0000-0000000000a4';

insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000000e1', 'Laura Paz',  'TEST-E1', current_date, 'Operaria', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000000e2', 'Rosa Díaz',  'TEST-E2', current_date, 'Operaria', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000000e3', 'Ana Baja',   'TEST-E3', current_date, 'Operaria', 'Producción', 'indefinido', 'baja'),
  ('00000000-0000-0000-0000-0000000000e4', 'Marta Sol',  'TEST-E4', current_date, 'Encargada', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000000e5', 'Inés Gil',   'TEST-E5', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');

insert into produccion.operarias (empleado_id, categoria, color_avatar, pin_hash, rol) values
  ('00000000-0000-0000-0000-0000000000e1', 'A', '#db2777', extensions.crypt('1234', extensions.gen_salt('bf')), 'fabricante'),
  ('00000000-0000-0000-0000-0000000000e2', 'A', '#0284c7', extensions.crypt('1234', extensions.gen_salt('bf')), 'operaria'),
  ('00000000-0000-0000-0000-0000000000e3', 'B', '#65a30d', extensions.crypt('1234', extensions.gen_salt('bf')), 'operaria'),
  ('00000000-0000-0000-0000-0000000000e4', 'A', '#7c3aed', extensions.crypt('1234', extensions.gen_salt('bf')), 'encargada'),
  ('00000000-0000-0000-0000-0000000000e5', 'B', '#ea580c', extensions.crypt('1234', extensions.gen_salt('bf')), 'operaria');

insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000c1', 'T-TEST', 2000, 1);
-- Lavandina-test con vida útil (023): al iniciar desde la tablet la fecha se pone sola, así los
-- tests que no son de vencimiento no chocan con VENCIMIENTO_FALTA.
insert into produccion.productos (id, nombre, color, tipo, vida_util_meses) values
  ('00000000-0000-0000-0000-0000000000d1', 'Lavandina-test', '#0284c7', 'liquido', 24);
insert into produccion.presentaciones (id, nombre, litros_equiv) values
  ('00000000-0000-0000-0000-0000000000f1', '5L-test', 5);
insert into produccion.etiquetas (id, nombre, activo) values
  ('00000000-0000-0000-0000-0000000000e7', 'Etiqueta-test', true),
  ('00000000-0000-0000-0000-0000000000e8', 'Etiqueta-inactiva-test', false);

-- Salida TAP: execute_sql solo devuelve el último resultado, así que cada aserción
-- se inserta en _tap y el test termina con `select l from _tap order by n`.
create temp table _tap (n serial, l text) on commit drop;

-- Desde la 034 una fabricación no se inicia sin verificar el tanque limpio. Los tests que no son de eso
-- arrancan con el tanque ya verificado (solo dentro de la transacción del test; comprobante.test.sql
-- lo apaga para probar la regla).
create function pg_temp._tanque_limpio_por_defecto() returns trigger language plpgsql as $$
begin
  new.tanque_limpio_at := coalesce(new.tanque_limpio_at, now());
  return new;
end $$;
create trigger _test_tanque_limpio before insert on produccion.fabricaciones
  for each row execute function pg_temp._tanque_limpio_por_defecto();

-- Desde la 038 una fabricación no se finaliza sin materias primas. Los tests que no son de eso arrancan
-- con una MP completa de prueba en cada fabricación (formula_mp, mp_sin_lote y mp_a_mano lo apagan).
-- security definer: los tests insertan fabricaciones como authenticated, que no puede insertar MP
create function pg_temp._mp_de_prueba() returns trigger language plpgsql security definer as $$
begin
  insert into produccion.fabricacion_mp (fabricacion_id, orden, codigo, descripcion, cantidad, lote, pesado)
  values (new.id, 0, 'TEST-MP', 'MP de prueba', 1, 'L-TEST', true);
  return null;
end $$;
create trigger _test_mp_de_prueba after insert on produccion.fabricaciones
  for each row execute function pg_temp._mp_de_prueba();

