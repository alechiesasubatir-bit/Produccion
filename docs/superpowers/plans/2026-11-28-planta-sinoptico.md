# Planta (sinóptico en fila) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar la pestaña Tanques (pared + carrusel 3D) por el sinóptico «Planta»: 16 tanques en dos filas sobre una cañería, escalados por capacidad, con una columna fija de datos debajo de cada uno.

**Architecture:** Funciones puras en `src/domain/sinoptico.ts` (tamaño, cruce tanque↔orden activa, filas de 8); dos componentes en `src/panel/planta/` (`ColumnaTanque`, `Sinoptico`); `Tanques.tsx` los usa con `useTanques()` + `v_flujo` + `v_operarias` en vivo y sigue abriendo el `DetalleTanque` de siempre. Estilos en `src/panel/estilos/planta.css`.

**Tech Stack:** React 19, Vite 8, CSS con tokens (base B), Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-planta-sinoptico-design.md`

## Global Constraints

- Base visual B: solo tokens de `src/ui/tokens.css` (la guardia `src/ui/sinHex.test.ts` prohíbe hex fuera de tokens); todo en claro.
- Sin tooltips ni globitos: la información va siempre visible (texto recortado con «…» lleva `title` con el completo).
- URL sin cambios: `/panel/tanques` y `/demo/tanques`; `?tanque=T-01` abre el detalle.
- Texto de la pestaña y título de la vista: «Planta».
- `ancho = 40 + 40 · (capacidad − mín) / (máx − mín)`; si mín = máx, 60. Alto = 2 × ancho (lo hace `Tanque`).
- Filas de 8 en el orden recibido (la vista ya viene ordenada por `orden`).
- Sin flujo animado por la cañería. Animaciones de la base: salto con clave, luz de etapa, columna que se levanta; todo quieto con movimiento reducido.
- Sin cambios de lógica, datos ni Supabase. El Monitor no se toca.
- Repo público: nada de datos reales en tests ni capturas commiteadas.

## Review Focus

- **Tanque ocupado cuya fila de `v_flujo` todavía no llegó** (Realtime desfasado): la columna muestra chip, producto y litros del tanque, sin operarias/cronómetro/etapas, y no rompe. → test en Task 2.
- **Producto u operarias largos**: no ensanchan la columna ni empujan a los vecinos (una línea, «…», `title`). → test en Task 2 (title presente) + revisión visual en Task 5.
- **Tanque en polvo** (`producto_tipo` polvo): se dibuja la bolsa como hoy, escalada igual. → revisión visual en Task 5 (la demo tiene polvos).
- **`?tanque=` con un código que no existe**: no abre nada ni rompe. → test en Task 3.
- **Más de 16 tanques**: tercera fila sin romper el layout. → test de `filasDeOcho` en Task 1.

---

### Task 0: Capturas «antes»

**Files:**
- Modify: `e2e/capturas.spec.ts` (renombrar la vista `tanques` a `planta`, misma ruta `demo/tanques`)

- [ ] **Step 1:** Renombrar la vista y correr `CAPTURAS=antes-planta npx playwright test capturas -g "planta|detalle-tanque"` → 2 PNG en `capturas/antes-planta/`.
- [ ] **Step 2:** Commit `test(e2e): captura de la pestaña Planta`.

### Task 1: Dominio del sinóptico

**Files:**
- Create: `src/domain/sinoptico.ts`, `src/domain/sinoptico.test.ts`

**Interfaces:**
- Produces:
  - `export function anchoTanque(capacidad: number, min: number, max: number): number`
  - `export function ordenDelTanque(t: Pick<EstadoTanqueFila, 'fabricacion_id' | 'envasado_id'>, filas: FilaFlujo[]): FilaFlujo | null`
  - `export function filasDeOcho<T>(lista: T[]): T[][]`
  - (`EstadoTanqueFila` de `src/pages/ParedTanques.tsx`; `FilaFlujo` de `src/domain/flujo.ts`; importar solo tipos.)

- [ ] **Step 1: Tests que fallan.**
  - `anchoTanque(950, 950, 5800) === 40`; `anchoTanque(5800, 950, 5800) === 80`; `anchoTanque(3375, 950, 5800)` ≈ 60 (`toBeCloseTo(60, 0)`); `anchoTanque(2000, 2000, 2000) === 60`.
  - `ordenDelTanque({ fabricacion_id: null, envasado_id: null }, filas) === null`
  - con `fabricacion_id: 'f1'` y filas con `{entidad:'fabricacion', id:'f1'}` → esa fila
  - con `fabricacion_id: 'f1', envasado_id: 'e1'` y filas con la fabricación y `{entidad:'envasado', id:'e1'}` → el envasado
  - con `fabricacion_id: 'f1'` y filas vacías → `null` (Review Focus)
  - `filasDeOcho` de 16 → `[8, 8]` largos; de 17 → `[8, 8, 1]`; de 0 → `[]`
- [ ] **Step 2:** `npx vitest run src/domain/sinoptico.test.ts` → FAIL (no existe el módulo).
- [ ] **Step 3:** Implementar. `ordenDelTanque`: si `envasado_id`, buscar envasado; si no lo encuentra o no hay, buscar la fabricación por `fabricacion_id`; si nada, `null`.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat(planta): tamaño por capacidad, orden activa del tanque y filas de 8`.

### Task 2: Columna del tanque

**Files:**
- Create: `src/panel/planta/ColumnaTanque.tsx`, `src/panel/planta/columnaTanque.test.tsx`

**Interfaces:**
- Consumes: `anchoTanque` no (el ancho llega calculado), `Tanque` (`src/ui/Tanque.tsx`), `Chip`, `Etapas` + `etapasDe`, `Cronometro` (`src/planta/TarjetaTarea.tsx`), `nivelTanque` (`src/domain/tanque.ts`), `useSalto`.
- Produces: `export function ColumnaTanque(props: { tanque: EstadoTanqueFila; orden: FilaFlujo | null; operarias: string[]; ancho: number; cargadoEn: number; elegido: boolean; onElegir: () => void; onUsar: () => void }): JSX.Element`
  - Raíz `<div className="col-tanque[ elegido]" style={{ '--producto': color }}>` con `ref` de `useSalto(tanque.estado, 'tanque-' + tanque.tanque_id)`.
  - Dentro, **un** `<button type="button" className="col-tanque-abrir" aria-label={`Tanque ${codigo}: ${producto ?? 'libre'}`} aria-pressed={elegido}>` con el `Tanque` (ancho dado; `nivel` como en `ParedTanques.Celda`), y el bloque de datos: `.col-tanque-codigo` («T-03 · 2.000 L»), `Chip` (con `clave` `'tanque-' + id`), `.col-tanque-producto` (con `title`), `.col-tanque-litros`, `.col-tanque-operarias` (con `title`), `Cronometro` y `Etapas` (estos tres solo si `orden`).
  - Si `estado === 'libre'`: fuera del botón principal (no anidar botones), `<button className="boton boton-sec col-tanque-usar">Usar {codigo}</button>`.
  - Litros: `litros` con `toLocaleString('es-UY')` + « L»; si `litros_restantes !== null && litros_restantes < litros`: « · quedan N».

- [ ] **Step 1: Tests que fallan.**
  - libre: muestra «Libre» y botón «Usar T-07»; clic → `onUsar` 1 vez; no muestra cronómetro.
  - ocupado (envasando, litros 1400, restantes 600, orden con `operarias: [{nombre:'Ana'},{nombre:'Lucía'}]` → prop `operarias=['Ana','Lucía']`): texto «1.400 L · quedan 600», «Ana · Lucía» con `title` «Ana · Lucía», `role="img"` de etapas presente; clic en `Tanque T-03` → `onElegir`.
  - ocupado sin orden (`orden={null}`): muestra producto y litros; no hay `.etapas` ni cronómetro (Review Focus).
  - producto largo: el elemento del producto tiene `title` con el nombre completo (Review Focus).
- [ ] **Step 2:** `npx vitest run src/panel/planta` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat(planta): columna de datos del tanque`.

### Task 3: Sinóptico en la pestaña Planta

**Files:**
- Create: `src/panel/planta/Sinoptico.tsx`, `src/panel/estilos/planta.css`
- Modify: `src/panel/Tanques.tsx`, `src/panel/PanelApp.tsx:24` (texto «Planta»), `src/panel/estilos/index.css` (agregar `planta.css` al final), `src/panel/tanques.test.tsx`

**Interfaces:**
- Consumes: Task 1 y Task 2; `useTanques` (`src/pages/ParedTanques.tsx`); `useRealtime('v_flujo', cargarFlujo, ['fabricaciones','envasados','fraccionados','participaciones','controles'])` y `useRealtime('v_operarias', cargarOperarias, ['operarias'])` como en `src/panel/Flujo.tsx:21-22`; `nombresOperarias` (`src/panel/flujoMini.ts`).
- Produces: `export function Sinoptico(props: { tanques: EstadoTanqueFila[]; flujo: FilaFlujo[]; nombres: Map<string, string>; cargadoEn: number; elegido: string | null; onElegir: (id: string) => void; onUsar: (id: string) => void }): JSX.Element` — `<section className="sinoptico" aria-label="Planta">` con un `<div className="sinoptico-fila">` por cada `filasDeOcho(tanques)`; cada fila: las columnas en grid de 8 y debajo `<div className="sinoptico-caneria" aria-hidden>`. mín/máx de capacidad sobre todos los tanques.
- `Tanques.tsx`: título «Planta»; reemplaza `ParedTanques` + `CarruselTanques` por `Sinoptico` (más los avisos `banda-offline`/`aviso-error`/vacío que hoy pinta `ParedTanques`); `onUsar(id)` = `setNuevaEn(id)`; `cargadoEn = useMemo(() => Date.now(), [flujo.datos])`. Detalle, `?tanque=`, Escape y NuevaOrden sin cambios.
- `planta.css`: `.sinoptico-fila` con grid `repeat(8, minmax(0, 1fr))`, columnas alineadas abajo (`align-items: end` en la zona del tanque) para que las bases apoyen en la cañería; `.sinoptico-caneria` barra de 6px `--linea-2` con borde redondeado; `.col-tanque` caja blanca (`--tarjeta`, `--linea`, `--radio`), `.elegido` con borde `--marca`; textos de una línea con `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`; hover: `translate: 0 -3px` + `--sombra-levantada` (agregar `.col-tanque` al bloque reduced-motion de `movimiento.css`).

- [ ] **Step 1: Ajustar tests que fallan.** En `tanques.test.tsx`: el mock de `useRealtime` pasa a `(tabla: string) => ({ datos: tabla === 'v_tanque_estado' ? m.tanques : [], … })`. Reemplazar «cada tanque de la pared muestra su capacidad» por: «el sinóptico muestra 2 filas con 16 tanques y la capacidad de cada uno» (16 tanques de prueba → `container.querySelectorAll('.sinoptico-fila')` largo 2; `getByRole('button', { name: /Tanque T-01/ })` contiene «2.000 L»). Nuevo: «la pestaña se titula Planta» (`getByRole('heading', { level: 1, name: 'Planta' })`). Nuevo: «Usar en un tanque libre abre Nueva orden con ese tanque». Nuevo (Review Focus): `?tanque=T-99` inexistente → no hay `complementary`. Los demás tests (detalle, control, recorrido, ¿Seguro?, ?tanque=, cargar envasado, lote/MP) quedan igual.
- [ ] **Step 2:** `npx vitest run src/panel/tanques.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar `Sinoptico`, cambiar `Tanques.tsx` y `PanelApp.tsx`, escribir `planta.css`.
- [ ] **Step 4:** `npx vitest run` → PASS (toda la suite; `PanelApp.test` puede buscar el link «Tanques»: ajustar a «Planta»).
- [ ] **Step 5:** Commit `feat(planta): sinóptico en dos filas en la pestaña Planta`.

### Task 4: Sacar pared y carrusel

**Files:**
- Delete: `src/panel/CarruselTanques.tsx` (y su test si existe)
- Modify: `src/pages/ParedTanques.tsx` (queda solo `useTanques` y el tipo `EstadoTanqueFila`; borrar `ParedTanques` y `Celda`), `src/panel/estilos/tanques.css` (borrar reglas `.carrusel*`, `.pared*`, `.tanques-pared`, `.tanques` de layout viejo que ya no se usen), `src/ui/app.css` (borrar `.pared*`), `src/ui/movimiento.css` (borrar reglas `.pared-celda*`), `src/ui/movimiento.test.ts` (borrar el test «la ficha de la pared de tanques se levanta con transición»)

- [ ] **Step 1:** Borrar y limpiar. Para cada clase a borrar, `grep -rn "<clase>" src --include=*.tsx` → sin usos antes de borrar la regla.
- [ ] **Step 2:** `npm run typecheck && npx vitest run && npm run build` → PASS.
- [ ] **Step 3:** Commit `refactor(planta): fuera la pared de fichas y el carrusel 3D`.

### Task 5: E2E, capturas y entrega

**Files:**
- Modify: `e2e/demo.spec.ts:36,157`, `e2e/panel.spec.ts:27` (link «Tanques» → «Planta»)

- [ ] **Step 1:** Ajustar los tres `getByRole('link', { name: 'Tanques' })` a `'Planta'`. Run `npx playwright test e2e/demo.spec.ts e2e/panel.spec.ts e2e/detalle-tanque.spec.ts --workers=1` → PASS.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npx vitest run` → PASS; `npm run e2e -- --workers=1` → PASS.
- [ ] **Step 3:** `CAPTURAS=despues-planta npx playwright test capturas -g "planta|detalle-tanque"`; revisar: dos filas, bases sobre la cañería, tanques en polvo (bolsa) escalados, textos largos recortados, detalle abierto sin tapar mal la grilla (Review Focus).
- [ ] **Step 4:** Commit `test(e2e): la pestaña se llama Planta`.
- [ ] **Step 5:** Mostrar capturas al usuario; con su OK: merge squash a main, push y `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main` con `gh auth switch -u alechiesasubatir-bit` (y volver a `achiesa77-ctrl`); verificar que el run termine en success.
