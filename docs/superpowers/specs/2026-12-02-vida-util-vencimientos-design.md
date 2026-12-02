# Vida útil por producto y vencimiento automático — diseño

Fecha: 2026-12-02 · Estado: aprobado en chat, pendiente de revisión del spec

## Objetivo

Prefijar el plazo de vida útil de cada producto (p. ej. 12 o 24 meses) para que el vencimiento de
fabricaciones, envasados y fraccionados se ponga solo al iniciarlos. Si el producto no tiene plazo,
la fecha se carga a mano en la tablet (como desde la migración 022).

**Éxito:** la encargada carga los plazos una vez en Configuración; en planta la operaria toma la
orden y la fecha queda puesta sin preguntarle nada. Solo se le pide cuando el producto no tiene plazo.

## Decisiones (del usuario)

- Plazo **por producto**, en meses. Vacío = manual.
- Se calcula **al iniciar** la orden, desde ese día (fecha de Montevideo).
- **Envasado hereda** el vencimiento de la fabricación del tanque. Solo si esa fabricación no tiene
  fecha (granel de stock) se calcula desde el día en que se inicia el envasado.
- **Fraccionado** calcula desde el día en que se inicia (hoy no tiene vencimiento).
- Una fecha cargada a mano antes de iniciar (PDF o panel) **gana**: el plazo no la pisa.

## 1. Datos (migración 023)

- `productos.vida_util_meses int null`, `check (vida_util_meses between 1 and 120)`.
  No hace falta grant nuevo: `productos` tiene grant a nivel tabla para `authenticated`, que cubre
  la columna nueva, y la RLS (`productos_editar`) ya restringe la escritura a `es_panel()`.
- `envasados.vencimiento date null` — solo se usa cuando la fabricación del tanque no tiene fecha.
- `fraccionados.vencimiento date null`.
- Vencimiento **efectivo** de cada orden:
  - fabricación: `f.vencimiento`
  - envasado: `coalesce(f.vencimiento, v.vencimiento)`
  - fraccionado: `x.vencimiento`
- Producto que da el plazo: fabricación → `f.producto_id`; envasado → `f.producto_id` de su tanque;
  fraccionado → `x.producto_id` (puede ser null → manual).
- `v_tareas`: la columna `vencimiento` pasa a ser el efectivo (cambia la expresión de envasado y
  fraccionado) y se agrega **al final** `vida_util_meses int` (plazo del producto, o null).
  `create or replace view` solo permite agregar columnas al final.

## 2. Cálculo al iniciar — `accion()`

Dentro de la misma transacción de `iniciar` (desde `cola`), antes de cambiar el estado:

| Orden | Ya tiene fecha efectiva | Sin fecha, producto con plazo | Sin fecha, sin plazo |
|---|---|---|---|
| Fabricación | se respeta | `f.vencimiento = hoy + plazo` | planta: `VENCIMIENTO_FALTA` · panel: inicia sin fecha |
| Envasado (tanque con fecha) | hereda | — | — |
| Envasado (granel sin fecha) | se respeta | `v.vencimiento = hoy + plazo` | planta: `VENCIMIENTO_FALTA` · panel: inicia sin fecha |
| Fraccionado | se respeta | `x.vencimiento = hoy + plazo` | planta: `VENCIMIENTO_FALTA` · panel: inicia sin fecha |

- `hoy = (now() at time zone 'America/Montevideo')::date`;
  fecha = `(hoy + make_interval(months => plazo))::date` (fin de mes lo resuelve Postgres:
  31/01 + 1 mes = 28/02).
- La fecha automática deja un evento `editar` propio con
  `datos = {vencimiento: {antes: null, despues: <fecha>}, auto: true, meses: <plazo>}`; el update se
  hace con `produccion.evento_manual = '1'` para que el trigger de 007 no duplique el evento.
- `VENCIMIENTO_FALTA` (de 022) se extiende de fabricación a envasado y fraccionado.
- Se reescribe `accion()` entera en 023 (ya no por parche de ancla): la lógica nueva es más grande
  y conviene que la definición vigente quede legible en el repo.

## 3. Carga manual — `set_vencimiento_orden`

Nueva RPC `produccion.set_vencimiento_orden(p_entidad text, p_id uuid, p_fecha date, p_empleado_id uuid default null)`,
con las mismas reglas que `set_vencimiento` (panel o planta con operaria activa; no en órdenes
cerradas; `NO_PARTICIPA` si hay operarias y quien carga no está):

- `fabricacion` → `fabricaciones.vencimiento`
- `fraccionado` → `fraccionados.vencimiento`
- `envasado` → `envasados.vencimiento`, solo si la fabricación del tanque no tiene fecha; si la
  tiene → `NO_EDITABLE` (la fecha es del granel).

`set_vencimiento(p_fab_id, …)` queda como está (compatibilidad); el front pasa a usar la nueva.
Deja el mismo evento `editar` con antes/después que hoy.

## 4. Configuración → «Vencimientos»

Nueva sección en `Configuracion.tsx` (componente `config/VidaUtil.tsx`):

- Lista de productos activos, ordenada por nombre, con buscador por nombre/código.
- Por fila: nombre, código (si tiene) y campo numérico «Vida útil (meses)».
- Guarda al salir del campo (o Enter): vacío → null; entero 1–120; otro valor → error en la fila sin
  guardar. Muestra «Guardado» breve o el error de `mensajeError`.
- Filtro rápido «Sin plazo» para ver qué falta cargar.

## 5. Tablet

- `MisTareas`: la ventana «Fecha de vencimiento» se abre al tomar una orden (fabricación, envasado o
  fraccionado) solo si `vencimiento` es null **y** `vida_util_meses` es null. Guarda con
  `set_vencimiento_orden` y después inicia (como hoy).
- Si el producto tiene plazo, inicia directo: la fecha la pone `accion()`.
- Si aun así `accion()` responde `VENCIMIENTO_FALTA` (p. ej. le borraron el plazo al producto
  mientras tanto), se muestra el aviso y la tarea se recarga; al volver a tocar aparece la ventana.
- Tarjeta: «Vence: dd/mm/aaaa» en las tres. ✎ para corregir en fabricación y fraccionado propios;
  en envasado solo se muestra.

## 6. Panel

- `SubirFormula` / `NuevaOrden`: sin cambios de comportamiento (vencimiento opcional).
- Detalle del tanque e historial: el evento automático se lee como
  «Vencimiento automático: dd/mm/aaaa (12 meses)» en `domain/recorrido.ts`.

## 7. Demo

El simulador replica el cálculo automático al iniciar (algunos productos demo con plazo) y
`set_vencimiento_orden`. No replica el bloqueo `VENCIMIENTO_FALTA` (el motor inicia órdenes sin
operaria y rompería sus tests; la tablet demo igual pide la fecha por la ventana).

## 8. Errores

- `VENCIMIENTO_FALTA` → «Falta la fecha de vencimiento: cargala para iniciar.» (existe).
- `NO_EDITABLE` en envasado → texto propio en el lugar: «El vencimiento es el de la fabricación del tanque.»

## 9. Tests

- pgTAP (`supabase/tests/vida_util.test.sql`): cada fila de la tabla de §2 desde planta y panel;
  fecha respetada si ya estaba; evento `auto`; fin de mes; `set_vencimiento_orden` en las tres
  entidades (incluido `NO_EDITABLE` y `NO_PARTICIPA`); check 1–120; `v_tareas` con vencimiento
  efectivo y `vida_util_meses`. Los tests existentes de `accion()` tienen que seguir pasando.
- Vitest: `VidaUtil` (guardar, vacío, inválido, buscador, «Sin plazo»); `MisTareas` (ventana solo
  sin fecha y sin plazo, en las tres entidades); `TarjetaTarea` (✎ según entidad); `recorrido`
  (texto del automático); simulador (cálculo al iniciar).

## Fuera de alcance

- Plazos por grupo o por tipo; plazo por presentación.
- Recalcular fechas de órdenes ya iniciadas al cambiar un plazo.
- Alertas de productos próximos a vencer.
- Campo de vencimiento en la carga de envasado/fraccionado desde el panel.
