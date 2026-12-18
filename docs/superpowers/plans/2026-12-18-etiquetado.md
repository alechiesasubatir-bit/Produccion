# Etiquetado como orden propia — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el etiquetado sea una orden propia (entidad `etiquetado`), creada desde el renglón del envasado/fraccionado, operada como el resto, visible en Flujo, Monitor, Historial y KPI.

**Architecture:** Tabla `produccion.etiquetados` + la entidad `etiquetado` en `accion()` y en todo lo que hoy conoce tres entidades. Los etiquetados **no** son filas de `v_flujo`: una vista propia `v_etiquetados` los trae y la app los cuelga de su orden de origen (`origen_entidad:origen_id`). Se crean por trigger al insertar un envasado/fraccionado con `etiqueta_id`, así sirven todas las vías de carga sin tocar sus RPC.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía `execute_sql`), React + TypeScript, motion/react, Vitest + Testing Library, Playwright (DEMO).

**Spec:** `docs/superpowers/specs/2026-12-18-etiquetado-design.md`

## Global Constraints

- Proyecto Supabase **Plataforma** `iyqufnmpjkyfzspujwyf`, esquema `produccion`. Migraciones `supabase/migrations/20261218000053_…` en adelante, una por tarea de base.
- Tests SQL: `begin;` + migraciones nuevas + `supabase/tests/_fixtures.sql` + el test, en **un** `execute_sql` (no soporta `\i`); el test termina en `rollback`. Salida TAP vía tabla `_tap` (ver `supabase/tests/liberacion_firma.test.sql`).
- Funciones grandes ya existentes (`accion`, `pausa_general`, …) se modifican **parcheando** `pg_get_functiondef` con `replace()` sobre anclas y verificando que cada ancla aparezca exactamente una vez (patrón de `20261211000046_produccion_flujo_vencimiento.sql`); si una ancla no aparece, `raise exception`.
- Quién acciona un etiquetado: `es_panel()` o la encargada con `p_registra` (mismas reglas que envasado). La tablet de planta no.
- Unidad declarada del etiquetado: `'u'`. Diferencia con la orden: aviso, nunca bloqueo. Sin merma/sobrante, pallets, MP, vencimiento ni control.
- Solo de ahora en adelante: no se generan etiquetados para órdenes existentes.
- Textos en español rioplatense como el resto de la app («Etiquetado», «Etiquetando», «Etiquetas»).
- Publicar por etapas: tras las tareas 1–7 (etapa 1), 8–11 (etapa 2), 12–15 (etapa 3): aplicar migraciones con `execute_sql`, push a `main` y `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`.

## Review Focus

1. **Operaria en un envasado activo que entra a un etiquetado**: tiene que poder (la regla «una operaria en un solo envasado activo a la vez» de `accion()` no debe contar etiquetados, ni el etiquetado bloquear al envasado). → test en Tarea 2.
2. **Ramas `else` de `accion()` que hoy significan «fraccionado»** (bloqueo, update, `v_fila`, nombre de la alerta `sin_operaria`): con un cuarto tipo caerían en fraccionados y responderían `NO_ENCONTRADO` o tocarían otra tabla. → test «iniciar/pausar/finalizar un etiquetado cambia `etiquetados`, no `fraccionados`» en Tarea 2.
3. **Pausa general con un etiquetado activo**: debe pausarlo y el Arranque reanudarlo, con sus cantidades. → test en Tarea 2.
4. **Corregir la cantidad del envasado** con su etiquetado en cola (se ajusta) y ya iniciado (no se toca); **cancelar el envasado** con etiquetado en cola (se cancela) e iniciado (sigue). → tests en Tarea 3.
5. **Envasado terminado con etiquetado pendiente**: su tarjeta no debe irse a «Terminadas» hasta que termine el etiquetado. → test en Tarea 8.

---

## Etapa 1 — Base, carga y detalle

### Task 1: Tabla `etiquetados` y la entidad en las tablas compartidas

**Files:**
- Create: `supabase/migrations/20261218000053_produccion_etiquetados.sql`
- Create: `supabase/tests/etiquetados.test.sql`

**Interfaces:**
- Produces: tabla `produccion.etiquetados(id uuid pk default gen_random_uuid(), origen_entidad text not null check in ('envasado','fraccionado'), origen_id uuid not null, etiqueta_id uuid not null references produccion.etiquetas, presentacion_id uuid references produccion.presentaciones, cantidad int not null check (cantidad > 0), estado text not null default 'cola' check in ('cola','activo','pausado','finalizado','cancelado'), operaria_id uuid references core.funcionarios, inicio timestamptz, fin timestamptz, creado_por uuid default auth.uid(), created_at timestamptz not null default now())`, índice `(origen_entidad, origen_id)`; `'etiquetado'` admitido en `participaciones`, `eventos`, `alertas`, `asignaciones`, `pausa_general_ordenes`.

- [ ] **Step 1: Test que falla** — `supabase/tests/etiquetados.test.sql`, `plan(7)`:
  - `has_table('produccion','etiquetados')`.
  - insertar un etiquetado (como postgres) para un envasado de prueba → `lives_ok`.
  - insertar participación, evento, alerta, asignación y fila de `pausa_general_ordenes` con `entidad = 'etiquetado'` → `lives_ok` cada uno (5 → agrupar en 1 `lives_ok` con un bloque `do`).
  - como `authenticated` panel (`…a1`): `select count(*)` de etiquetados = 1; como planta (`…a2`) = 0 (RLS).
  - `insert` directo como panel → `throws_ok(…, '42501')` (escritura solo por RPC).
  - un `update` de estado genera evento `editar` del trigger genérico (`produccion._registrar_evento('etiquetado')`).
- [ ] **Step 2: Correr** (bundle sin la migración) → falla `has_table`.
- [ ] **Step 3: Migración 053** — tabla; RLS `etiquetados_leer` para `es_panel() or es_encargada()`; `grant select`; Realtime; trigger `after insert or update` con `produccion._registrar_evento('etiquetado')` como las otras tablas de órdenes; recrear los 5 checks de entidad sumando `'etiquetado'` (nombres de constraint: `<tabla>_entidad_check`).
- [ ] **Step 4: Correr** el bundle con la migración → `ok` 1..7.
- [ ] **Step 5: Commit** `feat(etiquetado): tabla etiquetados y entidad compartida (053)`.

### Task 2: `accion()` y funciones auxiliares para `etiquetado`

**Files:**
- Create: `supabase/migrations/20261218000054_produccion_etiquetado_accion.sql`
- Create: `supabase/tests/etiquetado_accion.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces: `produccion.accion('etiquetado', id, accion, empleado, null, cantidades, registra)` con las transiciones de envasado (`cola→activo⇄pausado→finalizado`, `cancelado`), participaciones, cantidades en `'u'`, alerta `sin_operaria` con texto `Etiquetado de <producto> <presentación>`.

Funciones a cubrir (todas las de `produccion` cuyo cuerpo menciona `'fraccionado'`): `accion`, `_sin_nadie`, `_avisos_asignacion`, `asignar_en_espera`, `_ocupada_en`, `_libres_orden`, `_libres_participacion`, `pausa_general`, `arranque_general`, `corregir_cantidad`, `revisar_alertas`, `_push_orden`, `_push_evento`. **No** se tocan: `_diferencia_sin_declarar`, `borrar_envasados_excedidos`, `declarar_pallet`, `registrar_sobrante_merma`, `set_vencimiento_orden`, `cargar_consumible`, `declarar_macrosoft`, drive y `_migrar_participaciones`.

- [ ] **Step 1: Tests que fallan** — `etiquetado_accion.test.sql` (fixtures: envasado EV de 100 u con operarias E2 y E5; etiquetado ET de 100 u de EV). Como panel:
  - `accion('etiquetado', ET, 'iniciar', E2, …)` → ok; `etiquetados.estado = 'activo'`; `fraccionados` sin cambios (count de filas con `updated` igual).
  - E2 inicia también el envasado EV mientras está en ET → ok (Review Focus 1); y al revés, con EV activo, `sumarse` de E5 a ET → ok.
  - `pausar` → `pausado`; `reanudar` → `activo`.
  - `salir` de E2 con `[{empleado_id:E2, cantidad:40, unidad:'u'}]` y sin nadie → alerta `sin_operaria` cuyo texto empieza con `Etiquetado de`.
  - `finalizar` con cantidad en `'L'` → `CANTIDAD_REQUERIDA`; con `'u'` → ok, `estado = 'finalizado'`, `fin` no nulo.
  - encargada (`…a4`) con `p_registra = E4` → puede iniciar otro etiquetado; planta (`…a2`) → `ROL_NO_PERMITIDO`.
  - `pausa_general` con ET2 activo → ET2 `pausado` y fila en `pausa_general_ordenes`; `arranque_general` → `activo` (Review Focus 3).
  - `asignar_en_espera('etiquetado', ET3, array[E5], null)` → ok, y `iniciar` por otra operaria → rechazado como en envasado.
- [ ] **Step 2: Correr** → fallan (entidad desconocida / caen en fraccionados).
- [ ] **Step 3: Migración 054** — por función, parches con anclas:
  - `accion`: lista de entidades válidas; bloqueo (`elsif 'fraccionado'` explícito + rama `etiquetados` con `estado, operaria_id`); transición (la rama de envasado aplica a `etiquetado`); update y `v_fila` con rama `etiquetados`; nombre de alerta; rol encargada y «a un envasado/fraccionado entran solo operarias» incluyen `etiquetado`; la regla de «un solo envasado activo» se aplica **solo** a envasado/fraccionado y no mira etiquetados; cantidades `'u'`; `(047)` asignaciones incluye `etiquetado`; `(045)` diferencia y `10.` cierre de fabricación siguen solo para envasado.
  - las auxiliares: donde haya `in ('envasado','fraccionado')` o un `case` por tabla, sumar `etiquetado`/`produccion.etiquetados` con la misma lógica que envasado.
- [ ] **Step 4: Correr** → todo `ok`. Correr también `participaciones.test.sql`, `pausa_general.test.sql`, `asignaciones.test.sql` con la migración (no regresión).
- [ ] **Step 5: Commit** `feat(etiquetado): accion() y auxiliares conocen el etiquetado (054)`.

### Task 3: Crear el etiquetado desde el renglón, ajustes y cancelación

**Files:**
- Create: `supabase/migrations/20261218000055_produccion_etiquetado_crear.sql`
- Create: `supabase/tests/etiquetado_crear.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces: trigger `etiquetado_desde_orden` (after insert on `envasados` y `fraccionados`) y `etiquetado_sigue_orden` (after update of `cantidad, estado`).

- [ ] **Step 1: Tests que fallan:**
  - insertar envasado con `etiqueta_id` y 120 u → 1 etiquetado `cola`, misma `presentacion_id`, `cantidad = 120`, mismo `etiqueta_id`.
  - envasado sin `etiqueta_id` → 0 etiquetados.
  - fraccionado con `etiqueta_id` → 1 etiquetado con `origen_entidad = 'fraccionado'`.
  - `crear_envasado_documento(…)` con un renglón con etiqueta → 1 etiquetado (las RPC quedan cubiertas por el trigger).
  - update `cantidad = 150` con etiquetado en cola → 150; con etiquetado `activo` → no cambia (Review Focus 4).
  - envasado → `cancelado`: etiquetado en cola → `cancelado`; etiquetado `activo` → sigue `activo`.
- [ ] **Step 2: Correr** → fallan.
- [ ] **Step 3: Migración 055** — función `produccion._etiquetado_desde_orden()` y `_etiquetado_sigue_orden()` `security definer`, `search_path = ''`, `revoke execute` a public/anon/authenticated.
- [ ] **Step 4: Correr** → ok.
- [ ] **Step 5: Commit** `feat(etiquetado): se crea con el renglón y sigue a su orden (055)`.

### Task 4: Vista `v_etiquetados`

**Files:**
- Create: `supabase/migrations/20261218000056_produccion_v_etiquetados.sql`
- Create: `supabase/tests/v_etiquetados.test.sql`
- Modify: `src/lib/database.types.ts` (vista nueva; `EntidadEvento` y `Entidad` en `src/domain/acciones.ts` suman `'etiquetado'`)

**Interfaces:**
- Produces: `produccion.v_etiquetados` (`security_invoker`): `id, estado, origen_entidad, origen_id, etiqueta (nombre), producto, color, presentacion, lote (el de la orden de origen: lote_doc ?? lote como en v_historial), cantidad, hecho numeric (suma de cantidad efectiva de participaciones cerradas), inicio, fin, created_at, min_efectivos, corriendo boolean, operarias OperariaEnOrden[], asignadas (mismo formato que v_flujo), participaciones Participacion[]`. Filas: no canceladas, y las finalizadas solo con `fin >= now() - interval '2 days'`.

- [ ] **Step 1: Test que falla** — un etiquetado activo con una participación cerrada de 30 u y una abierta: `hecho = 30`, `corriendo = true`, `operarias` con 1 elemento, `lote` igual al del envasado; uno finalizado hace 3 días no aparece; uno cancelado no aparece; planta ve 0 filas.
- [ ] **Step 2–4:** migración, correr, ok. `npx tsc -b --noEmit` limpio tras tocar los tipos.
- [ ] **Step 5: Commit** `feat(etiquetado): vista v_etiquetados (056)`.

### Task 5: Dominio y datos del etiquetado en la app

**Files:**
- Create: `src/domain/etiquetado.ts`, `src/domain/etiquetado.test.ts`
- Create: `src/panel/datosEtiquetados.ts`

**Interfaces:**
- Consumes: `v_etiquetados` (Task 4).
- Produces:
  - `type Etiquetado = Database['produccion']['Views']['v_etiquetados']['Row']`
  - `claveOrigen(e: { origen_entidad: string; origen_id: string }): string` → `` `${origen_entidad}:${origen_id}` `` (y la misma clave para una `FilaFlujo`: `claveOrigen({ origen_entidad: f.entidad, origen_id: f.id })`).
  - `porOrigen(lista: Etiquetado[]): Map<string, Etiquetado[]>`
  - `pendiente(e: Etiquetado): boolean` → estado en `cola | activo | pausado`.
  - `progreso(lista: Etiquetado[]): { hecho: number; total: number }` (suma, sin canceladas).
  - `resumenEtiquetas(lista: Etiquetado[], hoy: string /* AAAA-MM-DD Montevideo */): { enCurso: Etiquetado[]; pendientes: Etiquetado[]; terminadasHoy: Etiquetado[] }` (en curso = activo|pausado, corriendo primero; pendientes = cola, más viejas primero; terminadas hoy = finalizado con `fin` del día).
  - `cargarEtiquetados(): Promise<Etiquetado[]>` (todas las filas de la vista).
- [ ] **Step 1: Tests** de `porOrigen`, `progreso` (`{hecho: 30+50, total: 200}` con dos filas y una cancelada fuera), `resumenEtiquetas` (orden de cada bloque, terminada ayer excluida).
- [ ] **Step 2–4:** fallan → implementar → pasan (`npx vitest run src/domain/etiquetado.test.ts`).
- [ ] **Step 5: Commit** `feat(etiquetado): dominio y datos`.

### Task 6: Sección «Etiquetado» en el detalle del envasado/fraccionado

**Files:**
- Create: `src/panel/SeccionEtiquetado.tsx`, `src/panel/seccionEtiquetado.test.tsx`
- Modify: `src/panel/DetalleFlujo.tsx` (montar la sección cuando la orden es envasado o fraccionado y tiene etiquetados), `src/lib/acciones.ts` y `src/panel/accionesOrden.ts` si su tipo de entidad no admite `'etiquetado'`

**Interfaces:**
- Consumes: `porOrigen`, `Etiquetado` (Task 5); los mismos componentes y acciones que usa el detalle para las operarias del envasado (`OperariasOrden`, `AsignarOperarias`, `accionesOrden`), con `entidad = 'etiquetado'` e `id` del etiquetado.
- Produces: `<SeccionEtiquetado etiquetados={Etiquetado[]} habilitado={boolean} onCambio={() => void} />`.

- [ ] **Step 1: Tests** (mock de `../lib/acciones`): muestra «Etiquetado · 30 / 100» y el nombre de la etiqueta; en cola muestra «Asignar» e «Iniciar»; activo muestra «Pausar» y «Terminar»; «Terminar» pide la cantidad de cada operaria y llama `accion` con `p_entidad: 'etiquetado'` y unidades `'u'`; si la suma difiere de la cantidad, muestra el aviso pero deja confirmar.
- [ ] **Step 2–4:** fallan → implementar → pasan.
- [ ] **Step 5: Commit** `feat(etiquetado): sección en el detalle de la orden`.

### Task 7: Carga (renglón) y DEMO mínima; publicar etapa 1

**Files:**
- Modify: `src/panel/SubirEnvasado.tsx:515-545`, `src/panel/NuevaOrden.tsx:526-560` y `:640-660` (texto de ayuda bajo «Etiquetado: Sí»: «Se crea la orden de etiquetado con esta presentación y cantidad.»), `src/demo/fetchDemo.ts` (`v_etiquetados` → `[]`), tests existentes que cambien.

- [ ] **Step 1: Test** en `nuevaOrden.test.tsx`: con «Sí» se ve el texto de ayuda; el insert sigue mandando `etiqueta_id` (la creación la hace el trigger).
- [ ] **Step 2–4:** fallan → implementar → `npx vitest run` completo, `npx tsc -b --noEmit`, `npx oxlint` sin errores nuevos.
- [ ] **Step 5: Publicar etapa 1** — aplicar 053–056 con `execute_sql` (verificar con una consulta que existan tabla, vista y triggers), commit, push y deploy. Probar en real: cargar un envasado con etiquetado, iniciarlo y terminarlo desde el detalle.

## Etapa 2 — Flujo, cajón, lote, Monitor y DEMO

### Task 8: Franja en la tarjeta y la tarjeta sigue mientras falte etiquetar

**Files:**
- Modify: `src/domain/flujo.ts` (`columnaFlujo`, `agruparFlujo`), `src/domain/flujo.test.ts`
- Create: `src/panel/FranjaEtiquetado.tsx`, `src/panel/franjaEtiquetado.test.tsx`
- Modify: `src/panel/TarjetaFlujo.tsx`, `src/panel/Flujo.tsx` (cargar `v_etiquetados` con `useRealtime(..., ['etiquetados','participaciones','asignaciones'])` y pasar `porOrigen`)

**Interfaces:**
- Produces: `agruparFlujo(filas, conEtiquetadoPendiente?: Set<string>)` — una orden `finalizado` cuya `claveOrigen` está en el set queda en su columna de trabajo (`envasando` o `fraccionado`), no en `terminadas`. `<FranjaEtiquetado etiquetados={Etiquetado[]} habilitado onCambio />` con estado («En cola», «Etiquetando», «En pausa», «Terminado»), avatares, «hecho / total» y botones Asignar / Iniciar / Pausar / Reanudar / Terminar.
- [ ] **Step 1: Tests:** `agruparFlujo` con envasado finalizado + clave en el set → columna `envasando` (Review Focus 5); sin el set → `terminadas`. Franja: textos y botones por estado; los botones del envasado no cambian.
- [ ] **Step 2–4:** fallan → implementar → pasan.
- [ ] **Step 5: Commit** `feat(etiquetado): franja en la tarjeta del flujo`.

### Task 9: Cajón «Etiquetas» del Flujo

**Files:**
- Create: `src/panel/linea/CajonEtiquetas.tsx`, `src/panel/linea/cajonEtiquetas.test.tsx`, `src/panel/estilos/etiquetas.css`
- Modify: `src/panel/Flujo.tsx` (botón en `.flujo-barra`, después de `KpisFlujo`)

**Interfaces:**
- Consumes: `resumenEtiquetas` (Task 5).
- Produces: `<BotonEtiquetas pendientes={number} enCurso={boolean} abierto onAlternar />` (etiqueta SVG que se balancea con `motion` mientras `enCurso`, sin animación con `prefers-reduced-motion`; globo con `pendientes` si > 0) y `<CajonEtiquetas resumen abierta onAbrirOrden={(clave: string) => void} />` con los bloques «En curso», «Pendientes» y «Terminadas hoy» (columnas del spec 2.3); cierra con Escape y clic afuera como `CajonTerminadas`.
- [ ] **Step 1: Tests:** globo con «3»; sin pendientes no hay globo; los tres bloques con sus filas; clic en una fila llama `onAbrirOrden('envasado:<id>')`; Escape cierra.
- [ ] **Step 2–4:** fallan → implementar → pasan.
- [ ] **Step 5: Commit** `feat(etiquetado): cajón Etiquetas en el flujo`.

### Task 10: Indicador en lote y tanque, y Monitor

**Files:**
- Modify: `src/panel/TarjetaLote.tsx`, `src/panel/DetalleTanque.tsx`, `src/panel/monitor/Monitor.tsx`, sus tests (`tarjetaLote.test.tsx`, `detalleTanqueEnvasado.test.tsx`, `monitor/monitor.test.tsx`)

**Interfaces:**
- Consumes: `progreso`, `porOrigen`, `resumenEtiquetas.enCurso` (Task 5).
- Produces: texto «Etiquetado {hecho} / {total}» (sin línea si `total = 0`) en lote y tanque, sumando los etiquetados de las órdenes del lote; en el Monitor, franja «Etiquetando» con producto, operarias y barra de progreso de cada etiquetado en curso (nada si no hay).
- [ ] **Step 1–4:** tests de los tres textos (con y sin etiquetados) → implementar → pasan.
- [ ] **Step 5: Commit** `feat(etiquetado): lote, tanque y monitor`.

### Task 11: DEMO con etiquetados; publicar etapa 2

**Files:**
- Modify: `src/demo/simulador.ts` (lista `etiquetados`, creación con el renglón, `accion` para `etiquetado`, consulta `v_etiquetados`), `src/demo/motor.ts` (el motor opera etiquetados como envasados), `src/demo/fetchDemo.ts`, `src/demo/simulador.test.ts`

- [ ] **Step 1: Test** en `simulador.test.ts`: un envasado creado con etiqueta genera un etiquetado; `accion('etiquetado', …, 'iniciar')` lo pasa a activo; `v_etiquetados` lo devuelve con `hecho`.
- [ ] **Step 2–4:** fallan → implementar → pasan; `npx vitest run`, `tsc`, `oxlint`.
- [ ] **Step 5: Publicar etapa 2** (commit, push, deploy). Revisar en la DEMO que la franja, el cajón y el Monitor se vean.

## Etapa 3 — Historial y KPI

### Task 12: `v_historial` con etiquetados y pausas

**Files:**
- Create: `supabase/migrations/20261218000057_produccion_historial_etiquetado.sql`, `supabase/tests/historial_etiquetado.test.sql`
- Modify: `src/lib/database.types.ts`, `src/panel/historial/Historial.tsx`, `src/domain/historial.ts` (etiqueta del tipo «Etiquetado» y filtro), `src/domain/csv.ts`/`excel.ts` si listan tipos, sus tests

**Interfaces:**
- Produces: `v_historial` suma un `union all` de `etiquetados` (entidad `'etiquetado'`, producto/presentación/lote de su origen, `cantidad`, participaciones, tiempos de `v_tiempos_efectivos`, `etiqueta`) y una columna nueva para **todas** las filas: `pausas jsonb` = `[{desde, hasta}]` de cada `pausar` → próximo `reanudar|finalizar|cancelar` (hasta `null` si sigue).
- [ ] **Step 1: Tests SQL:** el etiquetado finalizado aparece con entidad `etiquetado`, su lote y sus participaciones; un envasado con una pausa de 10 min trae `pausas` con un elemento.
- [ ] **Step 2: Tests app:** Historial muestra «Etiquetado» como tipo y el filtro por tipo lo incluye; la exportación trae la fila.
- [ ] **Step 3–4:** implementar → pasan.
- [ ] **Step 5: Commit** `feat(etiquetado): historial (057)`.

### Task 13: Regla de tiempos por categoría

**Files:**
- Create: `src/domain/kpiEtiquetado.ts`, `src/domain/kpiEtiquetado.test.ts`

**Interfaces:**
- Consumes: `FilaHistorial` con `participaciones` y `pausas` (Task 12).
- Produces:
  - `type Categoria = 'etiquetado' | 'envasado+etiquetado' | 'fraccionado+etiquetado' | 'envasado' | 'fraccionado'`
  - `categoriasPorTiempo(filas: FilaHistorial[]): Record<Categoria, { minutos: number; unidades: number; porHora: number | null }>`

Algoritmo (lo que las firmas no fijan): por operaria, cada tramo = `[desde, hasta ?? ahora]` de su participación menos los intervalos de `pausas` de su orden. Se juntan todos los bordes de los tramos de esa operaria y se recorre cada sub-intervalo: según qué entidades están abiertas, la categoría es `etiquetado` sola → `'etiquetado'`; etiquetado + envasado → `'envasado+etiquetado'`; etiquetado + fraccionado (sin envasado) → `'fraccionado+etiquetado'`; envasado sin etiquetado → `'envasado'`; fraccionado sin etiquetado ni envasado → `'fraccionado'`; fabricación sola → se ignora. Las unidades efectivas de cada participación (`cantidadEfectiva`) se reparten entre sus sub-intervalos en proporción a la duración. `porHora = unidades / (minutos / 60)` con `minutos ≥ MINUTOS_MINIMOS`, si no `null`.

- [ ] **Step 1: Tests** con los números del spec: 200 etiquetas en 2 h, 1 h superpuesta con un envasado de 120 u en 1 h → `etiquetado` {60 min, 100 u}, `envasado+etiquetado` {60 min, 100 + 120 u}; pausa de 30 min en el etiquetado no suma minutos; dos operarias no se mezclan; fabricación no aparece.
- [ ] **Step 2–4:** fallan → implementar → pasan.
- [ ] **Step 5: Commit** `feat(kpi): tiempos por categoría con etiquetado`.

### Task 14: KPIs › Operaciones y Productividad

**Files:**
- Modify: `src/domain/kpis.ts` (`resumenOperaciones` suma `etiquetados`, `unidadesEtiquetadas`, `minutosEtiquetado`; hoy el `else` trata todo lo no envasado como fraccionado — rama explícita), `src/domain/productividad.ts` (grupo «Etiquetado» en u/h), `src/panel/kpis/Kpis.tsx`, `src/panel/kpis/Productividad.tsx`, tests de cada uno

- [ ] **Step 1: Tests:** `resumenOperaciones` con un etiquetado terminado no cambia `fraccionados`; la tabla por categoría muestra las cinco filas con horas, unidades y u/h; Productividad lista el grupo «Etiquetado».
- [ ] **Step 2–4:** fallan → implementar → pasan.
- [ ] **Step 5: Commit** `feat(kpi): etiquetado en operaciones y productividad`.

### Task 15: E2E y publicación de la etapa 3

**Files:**
- Create: `e2e/etiquetado.spec.ts`

- [ ] **Step 1: E2E en la DEMO:** cargar un envasado con «Etiquetado: Sí», abrir su detalle, asignar e iniciar el etiquetado, terminarlo declarando la cantidad; ver la franja «Terminado», el cajón «Etiquetas» con la fila en «Terminadas hoy» y la fila en Historial.
- [ ] **Step 2:** `npx playwright test e2e/etiquetado.spec.ts` → pasa; `npx vitest run`, `tsc`, `oxlint` limpios.
- [ ] **Step 3: Publicar etapa 3** — aplicar 057, commit, push, deploy; revisar KPIs con datos reales del día.
