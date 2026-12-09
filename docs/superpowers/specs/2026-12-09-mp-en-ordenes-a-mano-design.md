# Materias primas obligatorias también en las fabricaciones a mano — diseño

Fecha: 2026-12-09 · Migración: 038

## Problema

`accion('finalizar')` de una fabricación bloquea con `MP_INCOMPLETA` si alguna materia prima de la orden no
tiene lote o no está pesada. Pero una fabricación creada **a mano** (Nueva orden, sin PDF de fórmula) no tiene
filas en `fabricacion_mp`: no hay nada que revisar y se finaliza sin cargar nada. El 8/12 pasaron así a
liberación los lotes 4545, 622, 4949 y 498598 (y 4548 está en curso sin MP).

## Decisión del usuario

**A mano, cargando las MP**: se sigue pudiendo crear a mano, pero con la lista de materias primas (código,
descripción, cantidad). Sin esa lista no se puede finalizar. Lo ya liberado queda como está.

## 1. Base (migración 038)

- `accion()` (parche por ancla, como 022/036): al `finalizar` una fabricación, si no tiene ninguna fila en
  `fabricacion_mp` → `SIN_MP` («La fabricación no tiene materias primas cargadas: cargalas para poder
  finalizar.»). Se suma a la regla actual (`MP_INCOMPLETA`), no la reemplaza. Aplica a toda fabricación.
- `agregar_mp(p_fab uuid, p_codigo text, p_descripcion text, p_cantidad numeric) returns jsonb` — solo
  `es_panel()`; fabricación en `cola`, `fabricando` o `pausada` (si no `TRANSICION_INVALIDA`); código y
  descripción no vacíos y cantidad > 0 (`DATOS_INVALIDOS`); `orden` = máximo + 1. Evento `editar` con
  `{"mp_agregada": {codigo, cantidad}}`. Devuelve `{ok, id}`.
- `quitar_mp(p_id uuid) returns jsonb` — solo `es_panel()`; misma condición de estado; solo si la fila no
  tiene lote ni está pesada (`NO_EDITABLE`). Evento `editar` con `{"mp_quitada": {codigo}}`.
- Tests SQL: `_fixtures.sql` agrega, como con el tanque limpio, un trigger `pg_temp` que le pone a cada
  fabricación nueva una MP completa de prueba (así los tests que finalizan no chocan con `SIN_MP`);
  `formula_mp.test.sql` y `mp_sin_lote.test.sql` lo apagan al empezar. Test nuevo `mp_a_mano.test.sql`.

## 2. Front

- **Nueva orden → Fabricación (a mano)**: sección **«Materias primas»** con filas (código, descripción,
  cantidad), «Agregar materia prima» y «Quitar» por fila. **Sin al menos una MP completa no deja crear**
  («Cargá al menos una materia prima.»). Al crear: se inserta la fabricación (como hoy) y después cada MP con
  `agregar_mp`; si alguna falla, se avisa y la orden queda creada (se completan desde el detalle).
- **Detalle de la fabricación (TablaMp)**: para el administrador, mientras la fabricación esté en cola,
  fabricando o en pausa, «Agregar materia prima» (formulario en línea) y «Quitar» en las filas sin lote ni
  pesado. Así se completan las que ya existen sin MP (4548).
- **Mensajes**: `SIN_MP` con el texto de arriba.
- **Tablet**: sin cambios: las MP cargadas a mano aparecen en la lista para lote y pesado como las del PDF.
- **DEMO**: el simulador no replica `SIN_MP` (como en cambios anteriores).

## 3. Pruebas

- SQL: finalizar sin MP → `SIN_MP`; con MP incompleta → `MP_INCOMPLETA`; completa → finaliza; `agregar_mp`
  panel ok / planta y encargada `NO_AUTORIZADO` / fabricación en control `TRANSICION_INVALIDA` / datos
  inválidos; `quitar_mp` ok sin lote ni pesado, `NO_EDITABLE` con lote.
- Vitest: Nueva orden exige MP y las manda; TablaMp agrega y quita; mensaje `SIN_MP`.

## 4. Fuera de alcance

Cambiar lo ya liberado; editar código/descripción/cantidad de una MP existente (se quita y se agrega).
