# Asignar operarias en espera — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que la encargada o el admin puedan asignar operarias ocupadas a un envasado/fraccionado, que queda en espera de ellas, con alerta y push cuando alguna queda libre.

**Architecture:** tabla `produccion.asignaciones` + RPCs `asignar_en_espera`/`quitar_asignacion`, parche por ancla a `accion()`, triggers de limpieza y de «quedó libre» que insertan la alerta `operaria_libre` (el trigger `push_alerta` existente manda el push). `v_flujo.asignadas` lleva la espera al panel; el front decide entre iniciar ya o dejar en espera.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía execute_sql), React + TypeScript, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-asignar-en-espera-design.md`

## Global Constraints

- Las operarias no usan tablet ni PC: toda acción la hacen admin (`es_panel()`) o encargada (`es_encargada()`, firmando con `p_registra`).
- Las RPC de `produccion` no lanzan errores de negocio: devuelven `{ok:false, codigo, detalle}`.
- «Ocupada» = participación abierta en un envasado/fraccionado en estado `activo` (misma regla que `OPERARIA_OCUPADA`; lo pausado no ocupa).
- Una sola orden en espera por operaria (`asignaciones.empleado_id` único).
- Parchear funciones existentes con `pg_get_functiondef` + reemplazo de un ancla que se verifica (como 022/026/045), nunca copiándolas enteras.
- Columnas nuevas de vistas, al final (como 046).
- `src/lib/database.types.ts` se edita a mano.
- Repo público: nunca datos reales en tests ni en commits.
- Textos de interfaz en español rioplatense, como el resto del panel.
- DEMO sin cambios: en `modoDemo` las ocupadas siguen deshabilitadas y el simulador devuelve `asignadas: []`.
- Prettier, si se usa: `--single-quote --no-semi --print-width 140`.
- Aplicar la migración a Plataforma (`iyqufnmpjkyfzspujwyf`) solo con OK explícito del usuario.

## Review Focus

1. **Asignar a una operaria que ya está en espera de otra orden** → se mueve, la orden anterior pierde esa asignación y su alerta `operaria_libre`, y el diálogo lo avisa antes de confirmar. → tests en Tasks 1 y 4.
2. **La asignada queda libre porque su orden se pausa (no porque se cierre su participación)** → igual se crea la alerta. → test en Task 2.
3. **La asignada sale de una orden pero sigue activa en otra** → no hay alerta. → test en Task 2.
4. **Orden en espera borrada con «Borrar envasados sin iniciar» (036)** → se van sus asignaciones y sus alertas, sin error de FK. → test en Task 2.
5. **Encargada inicia una orden en espera eligiendo a alguien que no está asignado** (por carrera con otra pestaña) → `NO_ASIGNADA` con texto que nombra a las asignadas; el diálogo no se cierra. → tests en Tasks 1 y 5.

---

### Task 1: Migración 047 — tabla, RPCs y `accion()`

**Files:**
- Create: `supabase/migrations/20261211000047_produccion_asignar_en_espera.sql`
- Create: `supabase/tests/asignaciones.test.sql`
- Modify: `supabase/tests/_fixtures.sql` (solo si faltan dos operarias rol `operaria` y dos envasados en cola para los tests)

**Interfaces:**
- Produces:
  - tabla `produccion.asignaciones(id uuid pk, entidad text check in ('envasado','fraccionado'), entidad_id uuid, empleado_id uuid unique references produccion.operarias(empleado_id), asignada_por uuid references auth.users on delete set null, registra_empleado uuid null, created_at timestamptz default now())`; RLS lectura `es_panel() or es_encargada()`; sin grants de escritura; en `supabase_realtime`.
  - `produccion.asignar_en_espera(p_entidad text, p_id uuid, p_empleados uuid[], p_registra uuid default null) returns jsonb` → `{ok:true, movidas:[{empleado_id, entidad, entidad_id}]}`.
  - `produccion.quitar_asignacion(p_empleado uuid, p_registra uuid default null) returns jsonb` → `{ok:true}`.
  - `accion()` devuelve `{ok:false, codigo:'NO_ASIGNADA', detalle:'Ana, Rosa'}` al `iniciar` una orden en cola con asignaciones usando a una persona no asignada.

- [ ] **Step 1: Escribir `asignaciones.test.sql`** (formato de `sobrante_merma.test.sql`: `plan(n)`, `_tap`, `finish()`, `rollback`). Aserciones:
  - panel asigna [E1, E2] a ENV1 en cola → `ok` y 2 filas en `asignaciones`;
  - volver a llamar con [E2] → queda solo E2 (reemplazo);
  - asignar [E2] a ENV2 → `movidas` = `[{empleado_id: E2, entidad: 'envasado', entidad_id: ENV1}]` y ENV1 sin asignaciones;
  - `p_empleados = '{}'` → borra todas las de la orden;
  - planta (`rol_produccion='planta'`) → `NO_AUTORIZADO`; fabricante → `ROL_NO_PERMITIDO`; orden `finalizado` → `TRANSICION_INVALIDA`;
  - encargada con `p_registra` válido → `ok`;
  - con E1 asignada a ENV1: `accion('envasado', ENV1, 'iniciar', E3)` → `NO_ASIGNADA`, detalle con el nombre de E1;
  - `accion(..., 'iniciar', E1)` → `ok` y E1 ya no está en `asignaciones`;
  - con E2 asignada a ENV1 ya activo: `accion(..., 'sumarse', E2)` → `ok` y E2 sin asignación;
  - `quitar_asignacion(E2)` → `ok` y sin fila.
- [ ] **Step 2: Correr el test y ver que falla** — `begin;` + `_fixtures.sql` + el test, por `execute_sql` en Plataforma (todo termina en `rollback`). Esperado: error «function produccion.asignar_en_espera does not exist».
- [ ] **Step 3: Escribir la migración**: tabla + RLS + realtime; las dos RPCs (`security definer`, `search_path = ''`, permisos como `borrar_envasados_excedidos`: `es_panel()` o encargada con `p_registra` válido; validan estado `cola|activo|pausado` y `operarias.rol = 'operaria'` activa); parche de `accion()` con dos anclas: antes del chequeo `OPERARIA_OCUPADA` en `iniciar` el chequeo `NO_ASIGNADA` (detalle = `string_agg` de nombres de `v_nombres_operarias`, ordenados), y tras abrir la participación en `iniciar`/`sumarse` `delete from produccion.asignaciones where empleado_id = v_emp and entidad_id = p_id`. Cada ancla con `raise exception` si no se encuentra.
- [ ] **Step 4: Correr el test** con la migración pegada antes del test en el mismo bundle (`begin;` + migración + fixtures + test). Esperado: todas `ok`.
- [ ] **Step 5: Commit** — `feat(047): asignaciones en espera: tabla, RPCs y NO_ASIGNADA en accion()`.

### Task 2: Migración 047 — limpieza, alerta `operaria_libre` y `v_flujo.asignadas`

**Files:**
- Modify: `supabase/migrations/20261211000047_produccion_asignar_en_espera.sql`
- Modify: `supabase/tests/asignaciones.test.sql`

**Interfaces:**
- Consumes: tabla y RPCs de Task 1.
- Produces:
  - `alertas.tipo` admite `'operaria_libre'`; columna nueva `alertas.empleado_id uuid null` (al final) para que haya una por orden + empleada y se pueda borrar la de una sola persona; índice único parcial `(entidad_id, empleado_id) where tipo = 'operaria_libre'`.
  - texto: `'<Nombre> quedó libre: puede iniciar <título>.'` (orden en cola) o `'<Nombre> quedó libre: puede sumarse a <título>.'` (activo/pausado); `<título>` con `produccion._orden_pallet(entidad, id)`.
  - `_push_alerta`: `when 'operaria_libre' then 'Operaria libre'`.
  - `v_flujo.asignadas jsonb` al final de las 3 ramas: `[{empleado_id, nombre, ocupada_en}]` ordenado por `created_at` (en fabricaciones `'[]'::jsonb`); `ocupada_en` = título de la orden `activo` donde tiene participación abierta, o null.

- [ ] **Step 1: Agregar al test**:
  - E1 activa en ENV2 y asignada a ENV1; finalizar ENV2 → 1 alerta `operaria_libre` de ENV1 con texto `'<E1> quedó libre: puede iniciar …'`;
  - E1 activa en ENV2 y en espera de ENV1 ya activo; pausar ENV2 → alerta «puede sumarse a» (Review Focus 2);
  - E1 sale de ENV2 pero sigue activa en FRAC1 → sin alerta (Review Focus 3);
  - iniciar ENV1 con E1 → su alerta se borra;
  - mover E1 a ENV3 con `asignar_en_espera` → la alerta de ENV1 se borra;
  - finalizar/cancelar ENV1 con asignadas → 0 asignaciones de ENV1;
  - `borrar_envasados_excedidos` sobre una fabricación cuyo envasado en cola tenía asignadas → ok, 0 asignaciones y 0 alertas `operaria_libre` de ese envasado (Review Focus 4);
  - `v_flujo.asignadas` de ENV1 con E1 ocupada en ENV2 → `[{"empleado_id": E1, "nombre": …, "ocupada_en": <título ENV2>}]`.
- [ ] **Step 2: Correr y ver que fallan las nuevas** (mismo bundle que Task 1).
- [ ] **Step 3: Implementar** en la migración:
  - `produccion._revisar_libres(p_empleados uuid[])`: para cada asignada en la lista que ya no está ocupada y cuya orden sigue `cola|activo|pausado`, insertar la alerta si no existe.
  - trigger `after update of hasta on participaciones` (old.hasta null → new.hasta no nulo) → `_revisar_libres(array[new.empleado_id])`;
  - trigger `after update of estado on envasados` y `on fraccionados`: si `old.estado = 'activo'` y cambió → `_revisar_libres` con las de participación abierta en la orden; si `new.estado in ('finalizado','cancelado')` → borrar asignaciones de la orden;
  - trigger `after delete on envasados`/`fraccionados` → borrar asignaciones de la orden;
  - trigger `after delete on asignaciones` → borrar su alerta `operaria_libre`;
  - check de `alertas.tipo`, `_push_alerta` (reemplazo de la función con el mismo cuerpo + el `when` nuevo, por ancla), `v_flujo` por `regexp_replace` + verificación de 3 ramas como 046.
- [ ] **Step 4: Correr el bundle completo** — esperado: todas `ok`. Correr también `granel_excedido.test.sql`, `participaciones.test.sql` y `pausa_general.test.sql` con la migración en el bundle: sin fallas nuevas.
- [ ] **Step 5: Commit** — `feat(047): alerta operaria_libre, limpieza y v_flujo.asignadas`.

### Task 3: Tipos y llamadas del front

**Files:**
- Modify: `src/lib/database.types.ts` (tabla `asignaciones`, RPCs, `v_flujo.asignadas`, tipo de alerta `operaria_libre`)
- Modify: `src/lib/errores.ts`, `src/lib/acciones.ts`, `src/lib/acciones.test.ts`, `src/lib/errores.test.ts` (si existe)
- Modify: `src/demo/simulador.ts` (`asignadas: []` en las filas de `v_flujo`)
- Modify: los `fila()` de tests que construyen `FilaFlujo` completa (`asignadas: []`, como se hizo con `vencimiento` en 046)

**Interfaces:**
- Produces:
  - `type Asignada = { empleado_id: string; nombre: string; ocupada_en: string | null }`, exportado de `src/domain/flujo.ts`; `FilaFlujo['asignadas']: Asignada[] | null`.
  - `asignarEnEspera(p: { entidad: 'envasado' | 'fraccionado'; id: string; empleados: string[]; registra?: string }): Promise<Resultado<{ movidas: { empleado_id: string; entidad: string; entidad_id: string }[] }>>`
  - `quitarAsignacion(p: { empleadoId: string; registra?: string }): Promise<Resultado>`
  - `CodigoError` con `'NO_ASIGNADA'`; `mensajeError` → `'Esta orden espera a ${detalle}: iniciala con ellas o cambiá la asignación.'`

- [ ] **Step 1: Tests** en `acciones.test.ts`: `asignarEnEspera` llama `rpc('asignar_en_espera', { p_entidad: 'envasado', p_id: 'v1', p_empleados: ['e1','e2'] })` (con `p_registra` solo si viene) y devuelve `movidas`; `quitarAsignacion` llama `rpc('quitar_asignacion', { p_empleado: 'e1' })`. En errores: `NO_ASIGNADA` con detalle `'Ana, Rosa'` → `'Esta orden espera a Ana, Rosa: iniciala con ellas o cambiá la asignación.'`
- [ ] **Step 2: Correr** `npx vitest run src/lib` → fallan.
- [ ] **Step 3: Implementar** (sumar los dos nombres al union de `llamar`).
- [ ] **Step 4: Correr** `npx tsc -b --noEmit` y `npx vitest run src/lib src/demo` → pasan.
- [ ] **Step 5: Commit** — `feat(047): tipos y llamadas de asignaciones en espera`.

### Task 4: Candidatas y decisión de `asignar`

**Files:**
- Modify: `src/panel/asignar.ts`, `src/panel/asignar.test.ts`, `src/panel/datosFlujo.ts`

**Interfaces:**
- Consumes: `asignarEnEspera`, `Asignada` (Task 3).
- Produces:
  - `Candidata` suma `asignadaEn: string | null` (título de otra orden donde está en espera); `candidatasDe(personas, flujo, excluir, ordenId?)` lo calcula desde `flujo[].asignadas` ignorando la orden `ordenId`.
  - `asignar(orden, ids, nombres, registra?, ocupadas?: Set<string>)`: si ninguna de `ids` está en `ocupadas` → comportamiento actual; si alguna está y `orden.estado === 'cola'` → `asignarEnEspera` con todas; si la orden está iniciada → `sumarse` las libres y `asignarEnEspera` con las ocupadas **más las que ya esperaban** en esa orden (el RPC reemplaza el conjunto).
  - devuelve `{ ok: true; enEspera?: string[] }` (nombres que quedaron esperando) para el aviso.

- [ ] **Step 1: Tests**:
  - `candidatasDe`: E2 en espera de ENV9 (título «Envasado Lavandina 5 L») → `asignadaEn: 'Envasado Lavandina 5 L'`; con `ordenId = ENV9` → `null`;
  - `asignar` en cola con `[e1 libre, e2 ocupada]` → una sola llamada `asignarEnEspera({ entidad, id, empleados: ['e1','e2'] })`, ninguna a `accionPorOperaria`, resultado `{ ok: true, enEspera: ['Ana','Rosa'] }`;
  - `asignar` en cola con todas libres → igual que hoy (`iniciar` + `sumarse`);
  - `asignar` en `activo` con `[e1 libre, e2 ocupada]` y E3 ya esperando → `sumarse(e1)` y `asignarEnEspera(['e3','e2'])`.
- [ ] **Step 2: Correr** `npx vitest run src/panel/asignar.test.ts` → fallan.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → pasan.
- [ ] **Step 5: Commit** — `feat(047): asignar decide entre iniciar ya o dejar en espera`.

### Task 5: Diálogos en el panel (asignar, iniciar con asignadas, cambiar/quitar, sumar)

**Files:**
- Modify: `src/panel/AsignarOperarias.tsx`, `src/panel/asignarOperarias.test.tsx`
- Modify: `src/panel/GestionOperarias.tsx` y su test (`src/panel/modoEncargada.test.tsx` / `detalleEnvasado.test.tsx`, donde estén las pruebas de asignar)
- Modify: `src/panel/DetalleFlujo.tsx` (botones)

**Interfaces:**
- Consumes: `Candidata.asignadaEn`, `asignar(..., ocupadas)`, `quitarAsignacion` (Tasks 3–4); `modoDemo` de `src/lib/modoDemo`.
- Produces:
  - `AsignarOperarias` prop nueva `permitirOcupadas?: boolean` (default `false`; el panel la pasa `!modoDemo`) y `soloEstas?: string[]` (iniciar con asignadas: lista solo esas; ocupadas en gris).
  - `AccionOperarias` suma `'cambiarEspera' | 'quitarEspera'`.

- [ ] **Step 1: Tests** (Testing Library):
  - con `permitirOcupadas`, la ocupada se puede tildar y el pie dice `Quedará en espera de Rosa.`;
  - elegir una con `asignadaEn` muestra `Rosa estaba en espera de Envasado Lavandina 5 L: pasa a esta.` antes de confirmar;
  - sin `permitirOcupadas` (DEMO), la ocupada sigue `disabled`;
  - detalle de un envasado en cola con `asignadas = [Ana libre, Rosa en Envasado T-03]`: el botón dice «Iniciar», el diálogo lista solo Ana y Rosa, Ana viene marcada y Rosa deshabilitada con «en Envasado T-03»;
  - «Quitar asignación» llama `quitarAsignacion` por cada asignada (en modo encargada con `registra`);
  - «Cambiar asignación» abre el diálogo normal con las asignadas pre-marcadas;
  - si `asignar` devuelve `NO_ASIGNADA`, el aviso muestra el texto de Task 3 y el diálogo sigue abierto (Review Focus 5);
  - orden activa con Rosa asignada y libre: botón «Sumar a Rosa» → `sumarse` con Rosa.
- [ ] **Step 2: Correr** los tests tocados → fallan.
- [ ] **Step 3: Implementar.** En `ejecutar('asignar'|'sumar')` las candidatas ya no se filtran a libres cuando `!modoDemo`: se pasan con `ocupadaEn` y el conjunto `ocupadas` se arma de ahí.
- [ ] **Step 4: Correr** → pasan.
- [ ] **Step 5: Commit** — `feat(047): panel asigna ocupadas en espera, inicia con asignadas y las cambia o quita`.

### Task 6: Chips en tarjetas y detalle, y la alerta en Alertas

**Files:**
- Modify: `src/panel/TarjetaFlujo.tsx`, `src/panel/TarjetaLote.tsx`, `src/panel/DetalleFlujo.tsx`, `src/panel/monitor/Monitor.tsx`, `src/panel/estilos/flujo.css`
- Modify: `src/domain/alertas.ts`, `src/panel/alertas/Alertas.tsx`
- Create: `src/domain/espera.ts`, `src/domain/espera.test.ts`
- Modify: los tests de tarjeta/detalle/monitor/alertas correspondientes

**Interfaces:**
- Consumes: `FilaFlujo.asignadas` (Task 3).
- Produces: `textoEspera(asignadas: Asignada[] | null): { texto: string; lista: boolean } | null` en `src/domain/espera.ts`.

- [ ] **Step 1: Tests**:
  - `textoEspera([])` y `textoEspera(null)` → `null`;
  - `[Ana ocupada en 'Envasado T-03', Rosa ocupada en 'Fraccionado Pulidor']` → `{ texto: 'Espera a: Ana (en Envasado T-03), Rosa (en Fraccionado Pulidor)', lista: false }`;
  - `[Ana libre, Rosa ocupada en 'Envasado T-03']` → `{ texto: 'Lista: Ana libre · espera a Rosa (en Envasado T-03)', lista: true }`;
  - tarjeta de un envasado en cola con asignadas muestra el chip con ese texto (clase `chip-espera`, `chip-espera lista` cuando `lista`); en `TarjetaLote` por miembro; en Monitor la tarjeta lo muestra;
  - `Alertas`: una alerta `operaria_libre` muestra la etiqueta `Operaria libre` y el botón `Ir a la orden` que abre la orden (como `sin_operaria`).
- [ ] **Step 2: Correr** → fallan.
- [ ] **Step 3: Implementar** (etiqueta `operaria_libre: 'Operaria libre'` en el mapa de `src/domain/alertas.ts`).
- [ ] **Step 4: Correr** `npx tsc -b --noEmit` y `npx vitest run` completo → todo pasa.
- [ ] **Step 5: Commit** — `feat(047): chip «Espera a…» en el flujo y alerta Operaria libre`.

### Task 7: Puesta en marcha

**Files:** ninguno nuevo (salvo arreglos que salgan).

- [ ] **Step 1:** `npx vitest run`, `npx tsc -b --noEmit`, `npm run lint` (si existe) y `npx playwright test` → sin fallas nuevas (los e2e inestables conocidos: demo «una operaria se suma…», «Prioridad alta… arrastrando», «Planta entra entera 1440x900»).
- [ ] **Step 2:** pedir OK al usuario y aplicar 047 en Plataforma con `apply_migration`; verificar con `select` que existen la tabla, las RPCs, `v_flujo.asignadas` y el tipo de alerta, y correr `asignaciones.test.sql` contra la base ya migrada (sin la migración en el bundle).
- [ ] **Step 3:** squash/merge a `main` y push + `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main` (cuenta `alechiesasubatir-bit`; el auto-mode bloquea push/deploy: el usuario lo corre con `!`).
