# Vida útil por producto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plazo de vida útil por producto que pone solo el vencimiento de fabricaciones, envasados y fraccionados al iniciarlos; sin plazo, la tablet lo pide a mano.

**Architecture:** Migración 023 (columnas, helper de fecha, `set_vencimiento_orden`, `accion()` reescrita entera, `v_tareas` con vencimiento efectivo + `vida_util_meses` al final). Front: sección «Vencimientos» en Configuración, ventana de la tablet generalizada a las tres entidades, ✎ por entidad, texto del evento automático, simulador demo.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía `execute_sql`), React + TypeScript, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-vida-util-vencimientos-design.md`

## Global Constraints

- Migración: `supabase/migrations/20261202000023_produccion_vida_util.sql`. Se aplica a producción **solo con OK del usuario**, y **antes** del push/deploy del front (el front nuevo llama a `set_vencimiento_orden`). Nunca en paralelo con el deploy.
- `vida_util_meses int null check (vida_util_meses between 1 and 120)`.
- Día = `(now() at time zone 'America/Montevideo')::date`; fecha = `(día + make_interval(months => n))::date`.
- Evento automático: `accion='editar'`, `datos = {vencimiento: {antes: null, despues: 'YYYY-MM-DD'}, auto: true, meses: n}`; el update va entre `set_config('produccion.evento_manual','1',true)` y `''`.
- `VENCIMIENTO_FALTA` solo desde planta (`not v_panel`); el panel inicia sin fecha.
- Una fecha ya cargada nunca se pisa.
- `accion()` conserva TODO lo de 021+022 (pausa general, participaciones, `OPERARIA_REQUERIDA`, `MP_INCOMPLETA`, cierre automático…): se parte de `pg_get_functiondef` vigente, no de una migración vieja.
- `create or replace view v_tareas`: mismas columnas en el mismo orden; `vida_util_meses` se agrega **al final**.
- Textos: «Vencimiento automático: dd/mm/aaaa (N meses)»; envasado con fecha del tanque: «El vencimiento es el de la fabricación del tanque.»
- Tests SQL: bundle `begin;` + migración 023 + `_fixtures.sql` + test, cerrado con un `DO` que hace `raise exception` con el resumen de `_tap` (rollback forzado; ver `supabase/tests/formula_mp.test.sql` y la memoria del proyecto). No correrlos en horario de planta (toman locks).
- Repo público: fixtures con datos inventados (T-TEST, *-test).

## Review Focus

1. **Inicio cerca de medianoche** (22:30 en Montevideo = día siguiente en UTC): la fecha tiene que salir del día de Montevideo → test del helper `_hoy_uy()` contra `now() at time zone`, Task 1.
2. **Fin de mes** (31/01 + 1 mes, 29/02 + 12 meses): fecha válida, sin error → test del helper, Task 1.
3. **Plazo cambiado mientras la tablet tiene datos viejos** (productos no está en Realtime): si `accion()` responde `VENCIMIENTO_FALTA`, aviso + recarga, y el siguiente toque abre la ventana → test en `MisTareas`/`PlantaApp`, Task 4.
4. **Entrada inválida en Vencimientos** («12,5», «0», «121», «-3», «abc»): error en la fila y no guarda; vaciar guarda null → tests, Task 5.
5. **Fraccionado sin producto** (PDF sin coincidencia): no hay plazo → ventana manual; desde el panel inicia sin fecha → tests, Tasks 2 y 4.

---

### Task 1: Migración 023 — datos, helper de fecha, `set_vencimiento_orden`, `v_tareas`

**Files:**
- Create: `supabase/migrations/20261202000023_produccion_vida_util.sql` (secciones 1–3; la 4, `accion()`, la agrega Task 2)
- Create: `supabase/tests/vida_util.test.sql`

**Interfaces:**
- Produces (SQL):
  - `productos.vida_util_meses int` (check 1–120), `envasados.vencimiento date`, `fraccionados.vencimiento date`.
  - `produccion._hoy_uy() returns date` (stable): `(now() at time zone 'America/Montevideo')::date`.
  - `produccion._vencimiento_desde(p_dia date, p_meses int) returns date` (immutable).
  - `produccion.set_vencimiento_orden(p_entidad text, p_id uuid, p_fecha date, p_empleado_id uuid default null) returns jsonb` — `{ok:true}` o `{ok:false, codigo, detalle}`; códigos `NO_AUTORIZADO`, `DATOS_INVALIDOS` (fecha null o entidad desconocida), `OPERARIA_INACTIVA`, `NO_ENCONTRADO`, `TRANSICION_INVALIDA` (orden cerrada: finalizada/cancelada/finalizado/cancelado), `NO_PARTICIPA`, `NO_EDITABLE` (envasado cuya fabricación tiene fecha). Security definer, `search_path = ''`, `revoke … from public, anon; grant … to authenticated`. Mismo evento `editar` con antes/después que `set_vencimiento`.
  - `v_tareas`: `vencimiento` = efectivo (fabricación `f.vencimiento`; envasado `coalesce(f.vencimiento, v.vencimiento)`; fraccionado `x.vencimiento`) y nueva última columna `vida_util_meses int` (`p.vida_util_meses`; en fraccionado null si no hay producto). Partir de la definición de 017 (`20261113000017…sql:826`), `security_invoker = true`.

- [ ] **Step 1: Escribir `supabase/tests/vida_util.test.sql` (parte 1)** con fixtures propios (tanque T-TEST2, producto `Plazo-test` con `vida_util_meses = 12`, `SinPlazo-test` sin plazo) y estas aserciones:
  - `_vencimiento_desde('2026-12-02', 12) = '2027-12-02'`; `('2027-01-31', 1) = '2027-02-28'`; `('2028-02-29', 12) = '2029-02-28'`.
  - `_hoy_uy() = (now() at time zone 'America/Montevideo')::date`.
  - `update productos set vida_util_meses = 0` y `= 121` → `throws_ok` 23514.
  - `set_vencimiento_orden('fraccionado', x, '2027-06-01', e1)` desde planta → ok y `fraccionados.vencimiento = '2027-06-01'`, evento `editar` con `datos->'vencimiento'->>'despues' = '2027-06-01'`.
  - envasado cuyo tanque tiene fecha → `NO_EDITABLE`; envasado de granel sin fecha → ok y queda en `envasados.vencimiento`.
  - planta con otra operaria en la orden → `NO_PARTICIPA`; entidad `'otra'` → `DATOS_INVALIDOS`; fraccionado cancelado → `TRANSICION_INVALIDA`.
  - `v_tareas`: envasado con `f.vencimiento` null y `v.vencimiento` cargado muestra el de `v`; con los dos, muestra el de `f`; `vida_util_meses` = 12 para la fabricación de `Plazo-test`, null para la de `SinPlazo-test`.

- [ ] **Step 2: Correr el bundle sin la migración** — `begin;` + `_fixtures.sql` + test + DO final, por `execute_sql` al proyecto `iyqufnmpjkyfzspujwyf`. Esperado: error (columna/función inexistente).

- [ ] **Step 3: Escribir las secciones 1–3 de la migración** (columnas + check, helpers, `set_vencimiento_orden`, `create or replace view produccion.v_tareas`).

- [ ] **Step 4: Correr el bundle con la migración** (`begin;` + 023 + fixtures + test). Esperado: el `raise` final informa 0 fallas. Correr también `formula_mp.test.sql` y `tablet.test.sql` con 023 delante: 0 fallas.

- [ ] **Step 5: Commit** — `git add supabase/migrations/20261202000023_produccion_vida_util.sql supabase/tests/vida_util.test.sql && git commit -m "feat(db): vida útil por producto, set_vencimiento_orden y vencimiento efectivo en v_tareas"`

### Task 2: Migración 023 — `accion()` con vencimiento automático

**Files:**
- Modify: `supabase/migrations/20261202000023_produccion_vida_util.sql` (sección 4: `create or replace function produccion.accion(…)` completa)
- Modify: `supabase/tests/vida_util.test.sql` (parte 2)

**Interfaces:**
- Consumes: `_hoy_uy()`, `_vencimiento_desde()`, columnas de Task 1.
- Produces: `accion()` con la misma firma `(p_entidad text, p_id uuid, p_accion text, p_empleado_id uuid, p_pin text, p_cantidades jsonb)` y respuesta; en `iniciar` desde `cola` aplica la tabla del spec §2. Reemplaza el bloque «4a» de 022 por uno que cubre las tres entidades.

- [ ] **Step 1: Agregar al test (parte 2)**, una orden nueva por caso, todas en cola:
  - fabricación `Plazo-test` sin fecha, planta inicia → `ok`, `vencimiento = _vencimiento_desde(_hoy_uy(), 12)`, evento `editar` con `datos->>'auto' = 'true'` y `datos->>'meses' = '12'`, y un único evento `editar` (el trigger no duplica).
  - fabricación `Plazo-test` con fecha `'2030-01-01'` → la conserva, sin evento `editar` nuevo.
  - fabricación `SinPlazo-test` sin fecha: planta → `VENCIMIENTO_FALTA` y sigue en cola; panel → ok con vencimiento null.
  - envasado sobre fabricación con fecha → hereda (`envasados.vencimiento` sigue null; `v_tareas.vencimiento` = la del tanque).
  - envasado sobre granel de stock (`crear_granel_stock`) de `Plazo-test` → `envasados.vencimiento` calculado; de `SinPlazo-test` desde planta → `VENCIMIENTO_FALTA`.
  - fraccionado `Plazo-test` → calculado; fraccionado sin producto desde planta → `VENCIMIENTO_FALTA`; desde panel con operaria asignada → ok con null.
  - regresión 022: envasado desde panel sin operaria → `OPERARIA_REQUERIDA`.

- [ ] **Step 2: Correr el bundle** (023 actual + fixtures + test). Esperado: fallan los casos nuevos.

- [ ] **Step 3: Escribir la sección 4** — tomar `select pg_get_functiondef('produccion.accion(text,uuid,text,uuid,text,jsonb)'::regprocedure)` de producción, pegarla en la migración y cambiar solo el bloque «4a»: buscar el producto (fabricación: `f.producto_id`; envasado: el de su fabricación; fraccionado: `x.producto_id`), la fecha efectiva y el plazo; si no hay fecha y hay plazo → update de la tabla que corresponda (fabricación → `fabricaciones`; envasado → `envasados`; fraccionado → `fraccionados`) con `evento_manual` y el evento `editar` del Global Constraints; si no hay fecha ni plazo y `not v_panel` → `raise … 'VENCIMIENTO_FALTA'`. Va después del chequeo de transición (solo `iniciar` válido desde cola).

- [ ] **Step 4: Correr el bundle de vida_util y los de `participaciones`, `pausa_general`, `tablet`, `rpc`, `formula_mp`, `envasado_documento`** con 023 delante (archivos grandes: uno por llamada, ≤ ~82 KB). Esperado: 0 fallas en todos.

- [ ] **Step 5: Commit** — `git commit -am "feat(db): accion() pone el vencimiento por vida útil al iniciar"`

### Task 3: Tipos y acceso desde el front

**Files:**
- Modify: `src/lib/database.types.ts` (v_tareas `vida_util_meses: number | null` al final; `productos.vida_util_meses`; `envasados.vencimiento`, `fraccionados.vencimiento`; Function `set_vencimiento_orden`)
- Modify: `src/lib/acciones.ts`
- Test: `src/lib/acciones.test.ts`

**Interfaces:**
- Produces: `setVencimientoOrden(p: { entidad: Entidad; id: string; fecha: string; empleadoId?: string }): Promise<Resultado>` → RPC `set_vencimiento_orden` con `p_entidad, p_id, p_fecha, p_empleado_id`. `setVencimiento` se borra si queda sin usos tras Task 4.

- [ ] **Step 1: Test** `setVencimientoOrden manda entidad, id, fecha y empleado` (espía de `db.rpc` como los tests vecinos: `expect(rpc).toHaveBeenCalledWith('set_vencimiento_orden', { p_entidad: 'fraccionado', p_id: 'x1', p_fecha: '2027-06-01', p_empleado_id: 'E1' })`) y `{ok:false, codigo:'NO_EDITABLE'}` → `{ ok: false, codigo: 'NO_EDITABLE' }`.
- [ ] **Step 2: Correr** `npx vitest run src/lib/acciones.test.ts` → FAIL.
- [ ] **Step 3: Implementar** tipos y `setVencimientoOrden` (agregar `'set_vencimiento_orden'` a la unión de `llamar`).
- [ ] **Step 4: Correr** el test y `npx tsc -b` → PASS / sin errores.
- [ ] **Step 5: Commit** — `git commit -am "feat: setVencimientoOrden y tipos de vida útil"`

### Task 4: Tablet — ventana por entidad y ✎

**Files:**
- Modify: `src/planta/MisTareas.tsx` (`PedirVencimiento`, condición en `accionar`)
- Modify: `src/planta/TarjetaTarea.tsx` (`Vencimiento`)
- Test: `src/planta/tareas.test.tsx`

**Interfaces:**
- Consumes: `setVencimientoOrden` (Task 3), `Tarea.vida_util_meses`.
- Produces: `pideVencimiento(t: Tarea): boolean` exportada desde `src/domain/tareas.ts` = `t.vencimiento === null && t.vida_util_meses === null` (las tres entidades).

- [ ] **Step 1: Tests** (en `describe('vencimiento al iniciar')`; el helper `tarea()` suma `vida_util_meses: null`):
  - `pideVencimiento` true/false en los 4 casos de fecha × plazo.
  - fraccionado y envasado sin fecha ni plazo: Tomar abre la ventana; «Guardar e iniciar» llama `setVencimientoOrden({ entidad, id, fecha, empleadoId: 'E1' })` y después `onAccion(t, 'iniciar')`.
  - fabricación sin fecha con `vida_util_meses: 12` → `onAccion(t,'iniciar')` directo, sin ventana.
  - `TarjetaTarea` propia: fabricación y fraccionado muestran ✎ («Cambiar vencimiento»); envasado muestra «Vence: 02/12/2027» sin ✎ y sin «Cargar vencimiento».
  - Review Focus 3: tras un aviso `VENCIMIENTO_FALTA` y recarga con `vida_util_meses: null`, el siguiente Tomar abre la ventana (render con la tarea actualizada).
- [ ] **Step 2: Correr** `npx vitest run src/planta` → FAIL.
- [ ] **Step 3: Implementar** `pideVencimiento`; `accionar`: `if (a === 'iniciar' && pideVencimiento(t))`; `PedirVencimiento` y `Vencimiento` usan `setVencimientoOrden` con `t.entidad`; `Vencimiento` se renderiza para fabricación y fraccionado propios (editable) y para envasado solo lectura si hay fecha. Quitar la mención a «tablet» de fabricación en el comentario de `PedirVencimiento`.
- [ ] **Step 4: Correr** `npx vitest run src/planta src/domain` y `npx tsc -b` → PASS.
- [ ] **Step 5: Commit** — `git commit -am "feat(planta): vencimiento manual solo sin plazo, en las tres entidades"`

### Task 5: Configuración → «Vencimientos»

**Files:**
- Create: `src/panel/config/VidaUtil.tsx`
- Modify: `src/panel/config/Configuracion.tsx` (sección `'vencimientos'`, texto «Vencimientos», después de «Productos»)
- Modify: `src/panel/config/datosCatalogo.ts` (reusar `listar('productos')` y `actualizar('productos', id, { vida_util_meses })`)
- Create: `src/domain/vidaUtil.ts` + `src/domain/vidaUtil.test.ts`
- Test: `src/panel/config/vidaUtil.test.tsx`

**Interfaces:**
- Produces: `parsearMeses(texto: string): { ok: true; meses: number | null } | { ok: false; error: string }` — `''`/espacios → `{ok:true, meses:null}`; entero 1–120 → meses; otro → `error: 'Entero de 1 a 120 meses (vacío = manual).'`.

- [ ] **Step 1: Tests de dominio** `parsearMeses`: `''`→null, `' 12 '`→12, `'120'`→120, y error para `'0'`, `'121'`, `'-3'`, `'12,5'`, `'12.5'`, `'abc'`.
- [ ] **Step 2: Tests de componente** (mock de `datosCatalogo`): lista solo activos ordenados por nombre con su código; buscador filtra por nombre y código (sin distinguir mayúsculas/acentos, con `normalizar` si existe en `src/domain`); «Sin plazo» deja solo los null; cambiar a `24` y salir del campo → `actualizar('productos', id, { vida_util_meses: 24 })` y «Guardado»; Enter también guarda; vaciar → `{ vida_util_meses: null }`; `'12,5'` → error en la fila y `actualizar` no se llama; error de la base → texto de `mensajeError`; `Configuracion` muestra el segmento «Vencimientos».
- [ ] **Step 3: Correr** `npx vitest run src/domain/vidaUtil.test.ts src/panel/config` → FAIL.
- [ ] **Step 4: Implementar** `parsearMeses` y `VidaUtil` (tabla con las clases del `EditorCatalogo`; input `inputMode="numeric"`, `aria-label` = «Vida útil de <nombre> (meses)»).
- [ ] **Step 5: Correr** los tests y `npx tsc -b` → PASS.
- [ ] **Step 6: Commit** — `git commit -am "feat(config): sección Vencimientos con vida útil por producto"`

### Task 6: Historial — texto del vencimiento automático

**Files:**
- Modify: `src/domain/recorrido.ts` (`textoEventoOperaria`)
- Test: `src/domain/recorrido.test.ts`

- [ ] **Step 1: Test** evento `{accion:'editar', datos:{vencimiento:{antes:null, despues:'2027-12-02'}, auto:true, meses:12}}` → `'Vencimiento automático: 02/12/2027 (12 meses)'`; con `meses: 1` → `'(1 mes)'`; el manual sigue dando «… cambió el vencimiento a …».
- [ ] **Step 2: Correr** `npx vitest run src/domain/recorrido.test.ts` → FAIL.
- [ ] **Step 3: Implementar** la rama `d.auto === true` antes de la del manual.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `git commit -am "feat: historial muestra el vencimiento automático"`

### Task 7: Demo

**Files:**
- Modify: `src/demo/simulador.ts` (productos demo con `vida_util_meses`; `Env.vencimiento`, `Frac.vencimiento`; cálculo en `accion` al iniciar; `setVencimientoOrden`; `v_tareas` con vencimiento efectivo y `vida_util_meses`; `productos` con la columna)
- Modify: `src/demo/fetchDemo.ts` (ruta `rpc/set_vencimiento_orden`)
- Test: `src/demo/simulador.test.ts`, `src/demo/fetchDemo.test.ts`

**Interfaces:**
- Produces: `setVencimientoOrden(entidad: Entidad, id: string, fecha: string | null, empleadoId?: string | null): { ok: true } | Rechazo` en la interfaz del simulador (mismas reglas que la RPC, incluido `NO_EDITABLE`).

- [ ] **Step 1: Tests**: iniciar una fabricación de un producto demo con 12 meses deja `vencimiento` = hoy (fecha local del simulador) + 12 meses y un evento `editar` con `auto: true`; sin plazo queda null (el simulador no bloquea); fraccionado con plazo calcula; `set_vencimiento_orden` por `fetchDemo` en envasado con tanque fechado → `NO_EDITABLE`; `v_tareas` trae `vida_util_meses`.
- [ ] **Step 2: Correr** `npx vitest run src/demo` → FAIL.
- [ ] **Step 3: Implementar** (asignar plazo a ~2/3 de los productos demo, determinista por índice).
- [ ] **Step 4: Correr** `npx vitest run` completo y `npx tsc -b` → todo PASS.
- [ ] **Step 5: Commit** — `git commit -am "feat(demo): vida útil y vencimiento automático en el simulador"`

### Task 8: Publicar

- [ ] **Step 1:** `npx vitest run`, `npx tsc -b` y los e2e (`npx playwright test`, en serie) → todo verde.
- [ ] **Step 2:** Pedir OK al usuario. Con OK: `apply_migration` de 023 (nombre `produccion_vida_util`) — avisar que el conector pide confirmación con vencimiento de 2 min.
- [ ] **Step 3: Verificar en la base**: `prosrc` de `accion` contiene `_vencimiento_desde` y `OPERARIA_REQUERIDA`; existe `set_vencimiento_orden` con execute para `authenticated` y no para `anon`; `select vida_util_meses from produccion.v_tareas limit 1` no falla.
- [ ] **Step 4:** `gh auth switch -u alechiesasubatir-bit` → `git push origin main` → `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main` → `gh run watch` OK → `gh auth switch -u achiesa77-ctrl`.
- [ ] **Step 5:** Actualizar la memoria `prodcontrol-infra.md` (023 aplicada, commit desplegado).
