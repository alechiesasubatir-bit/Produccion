# Flujo como línea de proceso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar el kanban del Flujo y del Monitor por una línea de proceso de 5 estaciones (Cola → Tanques → Envasado → Fraccionado → Terminadas hoy) con sus tarjetas debajo.

**Architecture:** Una función pura (`estacionesDe`) arma las 5 estaciones a partir de `agruparFlujo` + `resumenDia`; un componente compartido (`LineaProceso` + `EstacionLinea`) las dibuja; Flujo y Monitor lo usan con distintas opciones (desplegable / límite de 8). Las `TarjetaFlujo` no cambian.

**Tech Stack:** React 19, TypeScript, motion, CSS con tokens, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-flujo-linea-design.md`

## Global Constraints

- Sin hex fuera de `src/ui/tokens.css` (guardia `src/ui/sinHex.test.ts`); colores de estación con `--etapa-<cola|fabricando|envasando|fraccionado|terminada>-fondo/-tinta`.
- Sin tooltips como forma de mostrar datos: todo dato visible en pantalla.
- Todo en claro; sin modo oscuro.
- Animaciones: solo las de la base (`respirar`, `salto` vía `useSalto`), quietas con `prefers-reduced-motion` (bloque en `src/ui/movimiento.css`, test `movimiento.test.ts`).
- Números con `toLocaleString('es-UY')`.
- Textos exactos: estaciones «1 · Cola», «2 · Tanques», «3 · Envasado», «4 · Fraccionado», «5 · Terminadas hoy»; datos «2.600 L esperando» / «sin órdenes», «3 fabricando · 2 listas», «N en marcha», «4.800 L · 1.240 u»; subgrupos «Fabricando · N», «Listas para envasar · N»; «Todavía no terminó nada hoy.»; «+N más».
- Nada de Supabase ni lógica de órdenes. `COLUMNAS` y `agruparFlujo` se quedan.
- Commits con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Repo público: nada de datos reales.

## Accesibilidad / nombres (los usan tests y e2e)

- Cada estación tiene una columna `section` con `aria-label` = nombre sin número: «Cola», «Tanques», «Envasado», «Fraccionado», «Terminadas hoy».
- Dentro de Tanques, cada subgrupo no vacío es otra `section` con `aria-label` «Fabricando» / «Listas para envasar» (así `getByRole('region', { name: 'Fabricando' })` del e2e y tests sigue andando).
- La estación 5 con `terminadas` es `button` con nombre accesible que empieza con «Terminadas hoy», `aria-expanded`, `aria-controls="terminadas-hoy"` (id de su columna).

## Review Focus

1. Terminada abierta y llega una orden nueva por Realtime: la columna sigue abierta y muestra la nueva (no se resetea el estado).
2. Tocar una tarjeta dentro de la columna Terminadas abierta (abre su detalle) no debe cerrar la columna por «tocar afuera».
3. Orden en Tanques que pasa de fabricando a para_envasar: aparece una sola vez, en el subgrupo nuevo (el `layoutId` no duplica).
4. Monitor con 6 fabricando + 5 listas: se ven 8 en total (6 + 2) y «+3 más» una sola vez al pie de Tanques.
5. Cola con órdenes sin `litros` (null): el dato suma 0 sin romper («0 L esperando»).

---

### Task 1: Estaciones de la línea (dominio)

**Files:**
- Create: `src/domain/linea.ts`
- Test: `src/domain/linea.test.ts`

**Interfaces:**
- Consumes: `Columna`, `FilaFlujo`, `agruparFlujo` de `src/domain/flujo.ts`; `ResumenDia`, `resumenDia` de `src/domain/flujoDia.ts`.
- Produces:
  ```ts
  export type IdEstacion = 'cola' | 'tanques' | 'envasado' | 'fraccionado' | 'terminadas'
  export type EtapaEstacion = 'cola' | 'fabricando' | 'envasando' | 'fraccionado' | 'terminada'
  export type Subgrupo = { titulo: 'Fabricando' | 'Listas para envasar'; ordenes: FilaFlujo[] }
  export type Estacion = {
    id: IdEstacion; numero: number; titulo: string; etapa: EtapaEstacion
    ordenes: FilaFlujo[]; subgrupos: Subgrupo[] | null
    cantidad: number; dato: string; enMarcha: boolean
  }
  export const ESTACIONES: { id: IdEstacion; numero: number; titulo: string; etapa: EtapaEstacion }[]
  export function estacionesDe(grupos: Record<Columna, FilaFlujo[]>, dia: ResumenDia): Estacion[]
  ```
  `titulo` sin número («Cola», «Tanques», «Envasado», «Fraccionado», «Terminadas hoy»). Tanques: `ordenes` = fabricando seguido de para_envasar; `subgrupos` = solo los no vacíos (null en las demás estaciones). `enMarcha` = alguna orden `corriendo` (siempre false en cola y terminadas).

- [ ] **Step 1: Write the failing tests** (`linea.test.ts`, con un helper `fila(over)` mínimo casteado a `FilaFlujo` y `agruparFlujo`/`resumenDia` reales):
  - `'cinco estaciones en orden'`: `estacionesDe(agruparFlujo([]), resumenDia([])).map(e => [e.numero, e.titulo])` → `[[1,'Cola'],[2,'Tanques'],[3,'Envasado'],[4,'Fraccionado'],[5,'Terminadas hoy']]`.
  - `'cola: cantidad y litros esperando'`: dos fabricaciones en cola de 1.200 y 1.400 L → cola `cantidad 2`, `dato '2.600 L esperando'`, `enMarcha false`; vacía → `dato 'sin órdenes'`; una con `litros: null` → `'0 L esperando'`.
  - `'tanques junta fabricando y para envasar con sus subgrupos'`: 3 fabricando (una `en_control`) + 2 `para_envasar` → `cantidad 5`, `dato '3 fabricando · 2 listas'`, `subgrupos.map(s => [s.titulo, s.ordenes.length])` → `[['Fabricando',3],['Listas para envasar',2]]`; solo fabricando → un único subgrupo `Fabricando`.
  - `'envasado y fraccionado: en marcha'`: 2 envasados activos (uno `corriendo`, otro pausado) → `dato '1 en marcha'`, `enMarcha true`; todos pausados → `'0 en marcha'`, `enMarcha false`.
  - `'terminadas: totales del día'`: fabricación finalizada de 4800 L + envasado finalizado de 1240 u → `cantidad 2`, `dato '4.800 L · 1.240 u'`; sin nada → `'0 L · 0 u'`.

- [ ] **Step 2: Run** `npx vitest run src/domain/linea.test.ts` — Expected: FAIL (no existe `./linea`).
- [ ] **Step 3: Implement** `src/domain/linea.ts` con los tipos y la función de arriba. «N listas» sin singularizar (copia fija del spec).
- [ ] **Step 4: Run** `npx vitest run src/domain/linea.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(flujo): estaciones de la línea de proceso`.

### Task 2: Componentes de la línea y estilos

**Files:**
- Create: `src/panel/linea/EstacionLinea.tsx`, `src/panel/linea/LineaProceso.tsx`, `src/panel/estilos/linea.css`
- Modify: `src/panel/estilos/index.css` (importar `./linea.css` después de `./flujo.css`), `src/ui/movimiento.css` (anillo y reducido)
- Test: `src/panel/linea/lineaProceso.test.tsx`

**Interfaces:**
- Consumes: `Estacion`, `estacionesDe` (Task 1); `useSalto(valor, clave)` de `src/ui/useSalto.ts`.
- Produces:
  ```ts
  export function EstacionLinea(p: { estacion: Estacion; terminadas?: { abierta: boolean; onAlternar: () => void } }): JSX.Element
  export function LineaProceso(p: {
    estaciones: Estacion[]
    tarjeta: (f: FilaFlujo) => ReactNode
    limite?: number
    terminadas?: { abierta: boolean; onAlternar: () => void }
  }): JSX.Element
  ```
  Raíz `div.linea` con `ol.linea-estaciones` (un `li.estacion.estacion-<id>` por estación; clase `en-marcha` si `enMarcha`) y `div.linea-columnas` con las 5 `section.linea-col.col-<id>`. El círculo `span.estacion-n` lleva el ref de `useSalto(cantidad, 'estacion-' + id)`. Columna Terminadas: `id="terminadas-hoy"`, `inert` si no está abierta; tarjetas solo si abierta; abierta y vacía → `p.vacio` «Todavía no terminó nada hoy.». Estación 5 sin `terminadas` → no es botón. Columna vacía (1–4) → `p.linea-vacia` «—» con `aria-hidden`. Con `limite`: se renderizan las primeras `limite` órdenes de la estación (en Tanques, repartidas en orden fabricando → listas, subgrupo que queda vacío no se muestra) y al pie de la columna `p.linea-mas` «+N más».

- [ ] **Step 1: Write the failing tests** (`lineaProceso.test.tsx`; `tarjeta = f => <article key={f.id} aria-label={f.id} />`; estaciones con `estacionesDe(agruparFlujo(filas), resumenDia(filas))`):
  - `'cinco estaciones y columnas en orden'`: `getAllByRole('listitem')` textos contienen «1 · Cola» … «5 · Terminadas hoy»; regiones `Cola, Tanques, Envasado, Fraccionado, Terminadas hoy` existen.
  - `'tanques muestra sus subgrupos'`: con 1 fabricando y 1 para_envasar → `within(region Tanques)` tiene regiones «Fabricando» y «Listas para envasar», con encabezados «Fabricando · 1» y «Listas para envasar · 1».
  - `'con límite muestra las primeras y cuántas más'`: 6 fabricando + 5 para_envasar, `limite={8}` → 8 `article` en Tanques, región «Listas para envasar» con 2, y un solo `'+3 más'`.
  - `'sin terminadas, la estación 5 no es botón'`: `queryByRole('button', { name: /Terminadas hoy/ })` → null y la estación muestra su `dato`.
  - `'con terminadas, el botón alterna y muestra las terminadas'`: render con `abierta=false` → botón `aria-expanded="false"`, 0 article en «Terminadas hoy»; click llama `onAlternar`; render con `abierta=true` y una finalizada → 1 article; abierta y sin terminadas → texto «Todavía no terminó nada hoy.».
  - `'estación en marcha lleva el anillo'`: una fabricación `corriendo` → el `li` de Tanques tiene clase `en-marcha`; Cola no.
  - Test CSS (como en `columnaTanque.test.tsx`): `movimiento.css` contiene una regla `.estacion.en-marcha .estacion-n` con `animation: respirar` y el bloque `prefers-reduced-motion` la apaga (`.estacion.en-marcha .estacion-n` aparece dentro del bloque reduce).
- [ ] **Step 2: Run** `npx vitest run src/panel/linea` — Expected: FAIL (módulos no existen).
- [ ] **Step 3: Implement** los dos componentes y `linea.css`:
  - Estaciones en grid de `repeat(4, 1fr) minmax(150px, .7fr)`, mismo grid en columnas para que cada columna quede bajo su estación; línea gris detrás de los círculos con un pseudo-elemento (`--linea-2`, 4 px).
  - Círculo 40 px, borde blanco 3 px, `background: var(--etapa-<e>-fondo); color: var(--etapa-<e>-tinta)`; `--producto: var(--etapa-<e>-tinta)` en la estación para que `respirar` tome su color. Borde superior de 3 px en cada columna con la tinta de su etapa. Estación 5 con fondo `--etapa-terminada-fondo` y borde punteado.
  - Títulos de subgrupo como `.sub` (mayúsculas chicas, `--apagado`).
  - En `movimiento.css`: `.estacion.en-marcha .estacion-n { animation: respirar 3.2s ease-in-out infinite; }` y su anulación en el bloque reducido.
- [ ] **Step 4: Run** `npx vitest run src/panel/linea src/ui` — Expected: PASS (incluye sinHex, tokens, movimiento).
- [ ] **Step 5: Commit** `feat(flujo): componentes de la línea de proceso`.

### Task 3: El Flujo usa la línea

**Files:**
- Modify: `src/panel/Flujo.tsx`, `src/panel/estilos/flujo.css` (borrar `.kanban*`, `.terminadas*` sin uso), `src/panel/HoyEnPlanta.tsx`, `src/panel/EsperandoFabricacion.tsx`, `src/domain/flujoDia.ts` (comentarios «kanban» → «línea»)
- Test: `src/panel/flujo.test.tsx`

**Interfaces:**
- Consumes: `estacionesDe` (Task 1), `LineaProceso` (Task 2).

- [ ] **Step 1: Update the tests** en `flujo.test.tsx`:
  - Reemplazar `'muestra las 5 columnas en orden y Terminadas hoy como lengüeta'` por `'muestra la línea con 5 estaciones y Terminadas hoy cerrada'`: regiones de nivel línea `['Cola','Tanques','Envasado','Fraccionado','Terminadas hoy']` (via `getAllByRole('region')` filtrando por `.linea-col`, o comprobando cada nombre) y botón `/Terminadas hoy/` con `aria-expanded="false"`.
  - Reemplazar `'la lengüeta de Terminadas hoy…'` por `'Terminadas hoy se despliega desde la estación 5 y se cierra con Escape o tocando afuera'`: click → `aria-expanded="true"` y 1 article en la región; `keyDown Escape` → `"false"`; abrir otra vez, `pointerDown` en `document.body` → `"false"`.
  - Nuevo `'tocar una tarjeta terminada no cierra la columna'` (Review Focus 2): abierta, `pointerDown` sobre el botón `Ver detalle de …` de la tarjeta terminada → sigue `"true"`.
  - Nuevo `'con Terminadas abierta, una orden nueva no la cierra'` (Review Focus 1): abierta, `rerender` con una finalizada más → `"true"` y 2 article.
  - `'una tarea que cambia de estado aparece una sola vez…'`: sigue igual (región «Fabricando» existe como subgrupo). Agregar `'pasar a para envasar la mueve de subgrupo sin duplicarla'` (Review Focus 3): fabricando → `para_envasar` → 1 article total, dentro de región «Listas para envasar».
- [ ] **Step 2: Run** `npx vitest run src/panel/flujo.test.tsx` — Expected: FAIL en los tests nuevos/cambiados.
- [ ] **Step 3: Implement**: en `Flujo.tsx`, `const estaciones = useMemo(() => estacionesDe(grupos, dia), [grupos, dia])`; reemplazar el `div.kanban` y el `div.terminadas` por `<LineaProceso estaciones={estaciones} tarjeta={tarjeta} terminadas={{ abierta: terminadasAbierta, onAlternar: () => setTerminadasAbierta(v => !v) }} />` dentro del mismo `LayoutGroup`. El cierre por «afuera» usa `closest('.estacion-terminadas, .col-terminadas')`. Borrar del CSS las reglas de `.kanban`, `.kanban-col`, `.kanban-lista`, `.kanban-contador`, `.terminadas*` que ya nadie usa (verificar con grep en `src/` antes de cada borrado; `.monitor-kanban` se borra en Task 4).
- [ ] **Step 4: Run** `npx vitest run src/panel` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(flujo): el Flujo como línea de proceso`.

### Task 4: El Monitor usa la línea

**Files:**
- Modify: `src/panel/monitor/Monitor.tsx`, `src/panel/estilos/monitor.css` (borrar `.monitor-kanban`, `.monitor-mas`; agregar tamaños `.monitor .linea …`)
- Test: `src/panel/monitor/monitor.test.tsx`

**Interfaces:**
- Consumes: `estacionesDe` (Task 1), `LineaProceso` (Task 2), `resumenDia` de `src/domain/flujoDia.ts`.

- [ ] **Step 1: Update the tests**:
  - `'muestra el flujo en 5 columnas (sin Terminadas hoy)…'` → `'muestra la línea sin botones de acción y Terminadas solo con la cantidad'`: existen las regiones de las 5 estaciones; la tarjeta sigue dentro de la región «Fabricando»; `queryByRole('button', { name: /Terminadas hoy/ })` null; con una finalizada de 900 L el texto `'900 L · 0 u'` está visible; ningún botón Pausar/Iniciar/Finalizar/Cancelar.
  - `'con muchas tarjetas…'`: igual con «Cola» (8 article, «+3 más»).
  - Nuevo `'en Tanques el límite cuenta los dos subgrupos'` (Review Focus 4): 6 fabricando + 5 para_envasar → 8 article en «Tanques» y `getAllByText('+3 más')` de largo 1.
  - `'una fabricación en control…'`: sigue usando región «Fabricando».
- [ ] **Step 2: Run** `npx vitest run src/panel/monitor` — Expected: FAIL.
- [ ] **Step 3: Implement**: `const dia = useMemo(() => resumenDia(flujo.datos), [flujo.datos])`, `estaciones = estacionesDe(grupos, dia)`, `<LineaProceso estaciones={estaciones} tarjeta={…TarjetaFlujo soloLectura…} limite={8} />` en lugar de `div.monitor-kanban`; quitar `VISIBLES` y `COLUMNAS`. CSS: en `.monitor .linea` círculos 56 px, títulos y datos con `--cifra-m`/`max(13px, 1vw)`, la línea ocupa el alto restante.
- [ ] **Step 4: Run** `npx vitest run src/panel src/ui src/domain` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(monitor): la línea de proceso en la TV`.

### Task 5: E2E, capturas y verificación final

**Files:**
- Modify: `e2e/demo.spec.ts`, `e2e/capturas.spec.ts` (solo si algún selector cambió), y cualquier e2e que use `kanban`/lengüeta.

- [ ] **Step 1: Run** `npm run typecheck`, `npm run lint`, `npx vitest run` — Expected: sin errores; lint solo con advertencias preexistentes; todos los tests en verde.
- [ ] **Step 2: Run** e2e en serie: `npx playwright test --workers=1` — Expected: todo pasa. Si un selector del Flujo falló (por ej. buscaba la lengüeta), ajustarlo a la estación 5 y volver a correr.
- [ ] **Step 3: Capturas**: antes, desde un worktree de `main` (`git worktree add ../prod-main main`, `npm ci` ahí), `CAPTURAS=<scratchpad>/antes npx playwright test e2e/capturas.spec.ts --workers=1`; después, en la rama, lo mismo con `<scratchpad>/despues`. Mirar Flujo, Monitor y detalle-orden: nada recortado a 1440 px ni en la TV. Borrar el worktree al terminar.
- [ ] **Step 4: Commit** `test(e2e): la demo con la línea de proceso` (si hubo cambios).
