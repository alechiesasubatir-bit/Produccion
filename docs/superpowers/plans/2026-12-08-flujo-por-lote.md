# Flujo: títulos completos y una tarjeta por lote — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Títulos de tarjeta del Flujo legibles enteros y una sola tarjeta por lote para envasados y fraccionados, con detalle del lote desde el que se acciona cada uno.

**Architecture:** Solo front. Una función pura en `domain/flujo.ts` arma los lotes y reemplaza a sus miembros por un representante en las columnas; Flujo y Monitor dibujan `TarjetaLote` para ese representante. El botón principal de cada fila reutiliza `useGestionOperarias` y la misma regla de «por operaria» que `DetalleFlujo` (extraída a una función compartida).

**Tech Stack:** React + TypeScript, motion, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-08-flujo-por-lote-design.md`

## Global Constraints

- Sin migración ni cambios en la base.
- Solo se agrupa con 2 o más miembros; envasados con `fabricacion_id` null («esperando fabricación») no se agrupan.
- KPIs y contadores de estaciones siguen contando órdenes, no lotes.
- La tablet de planta no cambia.
- Textos en español rioplatense; prettier, si se usa: `--single-quote --no-semi --print-width 140`, solo sobre líneas nuevas.

## Review Focus

1. **Un miembro cambia de estado en vivo** (Realtime) → la tarjeta del lote cambia de columna sin duplicarse. Test en Task 1 (columna por estados) y Task 3 (rerender).
2. **El lote queda con un solo miembro** (los otros se terminaron otro día o se borraron) → vuelve la tarjeta normal. Test en Task 1.
3. **`?orden=envasado:<id>` de un miembro** → abre el detalle del lote, no se pierde. Test en Task 3.
4. **La encargada** ve el detalle del lote con sus permisos (sin Editar/Cancelar) y el botón principal firma ella. Test en Task 2.
5. **Lote con exceso de granel (036)** → chip en la tarjeta del lote y «Borrar envasados sin iniciar» en su detalle. Test en Task 3.

---

### Task 1: Agrupar por lote (dominio) y título en varias líneas

**Files:**
- Modify: `src/domain/flujo.ts` (+ `src/domain/flujo.test.ts`)
- Modify: `src/domain/linea.ts` (+ `src/domain/linea.test.ts`)
- Modify: `src/panel/estilos/flujo.css` (`.tf-nombre`)

**Interfaces:**
- Produces:
  - `export type Lote = { clave: string; entidad: 'envasado' | 'fraccionado'; miembros: FilaFlujo[]; representante: FilaFlujo; columna: Columna; titulo: string }`
  - `export function lotesFlujo(filas: FilaFlujo[]): Map<string, Lote>` — clave → lote, solo grupos de 2+ (clave envasado: `env:<fabricacion_id>`; fraccionado: `fra:<lote_doc ?? lote>:<producto>`; sin lote no agrupa).
  - `export function agruparFlujoPorLote(filas: FilaFlujo[]): { grupos: Record<Columna, FilaFlujo[]>; lotes: Map<string, Lote>; loteDe: Map<string, Lote> }` — como `agruparFlujo`, pero cada lote aparece una sola vez (su `representante`) en su `columna`; `loteDe` indexa por `id` del representante **y** de cada miembro.
  - `estacionesDe(grupos, dia, conteo?: Record<Columna, FilaFlujo[]>)` — si viene `conteo`, `cantidad` y `dato` salen de ahí (órdenes); `ordenes` de `grupos`.
- Columna del lote: envasado → `envasando` si algún miembro `activo|pausado`; si no, `para_envasar` si alguno `cola`; si todos `finalizado` → `terminadas`. Fraccionado → `fraccionado` salvo todos finalizados → `terminadas`. Representante: el miembro que define la columna (el primero por `created_at` entre los que tienen ese estado). Miembros ordenados por `created_at`.
- Título: `Lote <lote> · <producto>` (lote = `lote_doc ?? lote`; sin lote: `producto`).

- [ ] **Step 1: Tests** en `flujo.test.ts`: (a) 3 envasados de `F1` (cola, activo, cola) → 1 lote en `envasando`, `miembros.length === 3`, representante = el activo; (b) 2 envasados en cola → `para_envasar`; (c) 2 finalizados → `terminadas`; (d) 1 solo envasado de `F2` → no es lote y queda como fila normal; (e) 2 fraccionados mismo lote+producto → lote en `fraccionado`; distinto producto → 2 filas; sin lote → 2 filas; (f) `agruparFlujoPorLote`: la columna no tiene a los otros miembros, `loteDe.get(idDeMiembro) === lote`; (g) cambiar el estado de un miembro a `activo` mueve el lote de `para_envasar` a `envasando` sin duplicar. En `linea.test.ts`: con `conteo`, la estación Envasado cuenta 3 aunque `ordenes` tenga 1.
- [ ] **Step 2:** `npx vitest run src/domain/flujo.test.ts src/domain/linea.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. `.tf-nombre`: sacar `white-space: nowrap`, `overflow: hidden`, `text-overflow: ellipsis`; poner `white-space: normal; overflow-wrap: anywhere`.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(flujo): agrupar envasados y fraccionados por lote (dominio) y títulos completos`.

---

### Task 2: Tarjeta y detalle del lote

**Files:**
- Create: `src/panel/accionesOrden.ts` — `porOperaria(p: { entidad: FilaFlujo['entidad']; accion: Accion; activas: number; esEncargada: boolean }): boolean` (la regla que hoy está inline en `DetalleFlujo`) y `accionPrincipal(fila: FilaFlujo, esEncargada: boolean): 'asignar' | 'pausar' | 'reanudar' | null` (cola → `asignar`, activo → `pausar`, pausado → `reanudar`, resto null).
- Modify: `src/panel/DetalleFlujo.tsx` — usa `porOperaria` de `accionesOrden.ts` (sin cambiar comportamiento).
- Create: `src/panel/TarjetaLote.tsx` — tarjeta + `DetalleLote` (modal con `Modal`) + `AccionPrincipal` por fila.
- Modify: `src/panel/estilos/flujo.css` (clases `tl-*`)
- Test: `src/panel/tarjetaLote.test.tsx`, `src/panel/accionesOrden.test.ts`

**Interfaces:**
- Consumes: `Lote` (Task 1), `useGestionOperarias`, `Modal`, `DetalleFlujo`, `ExcesoGranel` (036).
- Produces: `TarjetaLote(props: { lote: Lote; nombres: Map<string, string>; habilitado: boolean; cargadoEn: number; soloLectura?: boolean; abrirAlMontar?: boolean; exceso?: ExcesoGranel | null; onAccion: (f: FilaFlujo, a: Accion) => void; onCambio?: () => void; onEditar?: (f: FilaFlujo) => void; onBorrarExcedidos?: () => void })`.
- Etiquetas del botón principal: `asignar` → «Asignar operarias», `pausar` → «Pausar», `reanudar` → «Reanudar». `asignar` → `gestion.ejecutar('asignar')`; `pausar`/`reanudar` → `gestion.ejecutar(a)` si `porOperaria(...)`, si no `onAccion(fila, a)`.

- [ ] **Step 1: Tests** — `accionesOrden.test.ts`: `porOperaria` con los mismos casos que hoy cubre DetalleFlujo (encargada pausar → true; panel pausar → false; reanudar sin activas → true; finalizar con activas → true); `accionPrincipal` por estado. `tarjetaLote.test.tsx`: (a) título «Lote 135 · Limpiador Pino» y una línea por miembro con texto `x 10 L · 135` y su estado («Envasando», «En cola», «Terminado»); (b) operarias de los miembros, sin repetir; (c) con `exceso` muestra «No coincide con el granel»; (d) tocar la tarjeta abre el diálogo «Detalle del lote 135»; (e) fila en cola tiene «Asignar operarias»; fila activa en modo panel: «Pausar» llama `onAccion(miembro, 'pausar')`; en modo encargada, «Pausar» abre el diálogo de operarias (no llama `onAccion`); (f) tocar el nombre de una fila cierra el detalle del lote y abre «Detalle de <título del miembro>»; cerrarlo vuelve al del lote; (g) `soloLectura`: sin botón para abrir; (h) con `exceso` y `onBorrarExcedidos`, el detalle del lote muestra «Borrar envasados sin iniciar».
- [ ] **Step 2:** `npx vitest run src/panel/tarjetaLote.test.tsx src/panel/accionesOrden.test.ts src/panel/flujo.test.tsx` → FAIL los nuevos (flujo.test sigue verde).
- [ ] **Step 3:** Implementar. Estado del chip chico por miembro: reutilizar `Chip` con `estado`. El aviso de exceso y el borrado: mover el bloque de `DetalleFlujo` (`df-granel`) a un componente `AvisoGranel` exportado y usarlo en los dos.
- [ ] **Step 4:** Mismo comando → PASS; `npx tsc -b --noEmit` limpio.
- [ ] **Step 5: Commit** `feat(flujo): tarjeta y detalle por lote`.

---

### Task 3: Flujo y Monitor usan los lotes

**Files:**
- Modify: `src/panel/Flujo.tsx`, `src/panel/monitor/Monitor.tsx`
- Test: `src/panel/flujo.test.tsx`, `src/panel/monitor/monitor.test.tsx`

**Interfaces:**
- Consumes: `agruparFlujoPorLote`, `estacionesDe(…, conteo)` (Task 1), `TarjetaLote` (Task 2).

- [ ] **Step 1: Tests** — `flujo.test.tsx`: (a) fabricación `F` + 3 envasados de `F` → en Envasado/Tanques hay 1 tarjeta de lote (no 3) y la estación sigue contando 3; (b) `?orden=envasado:<miembro>` abre «Detalle del lote …»; (c) con alerta `granel_excedido` de `F` la tarjeta del lote lleva el chip y su detalle el botón de borrar; (d) rerender con un miembro pasado a `activo` → una sola tarjeta del lote, ahora en Envasado; (e) los tests existentes siguen verdes. `monitor.test.tsx`: 2 envasados de la misma fabricación → 1 tarjeta, sin botón «Ver detalle».
- [ ] **Step 2:** `npx vitest run src/panel/flujo.test.tsx src/panel/monitor` → FAIL los nuevos.
- [ ] **Step 3:** Implementar: `grupos`/`loteDe` de `agruparFlujoPorLote`; `estacionesDe(grupos, dia, agruparFlujo(flujo.datos))`; en `tarjeta(f)`, si `loteDe.get(f.id)?.representante.id === f.id` → `TarjetaLote` (con `exceso` = `excesoDeFila(representante, …)`, `abrirAlMontar` si `abrirOrden` es de algún miembro, `onEditar` → `setEditando(miembro.id)` salvo encargada), si no `TarjetaFlujo` como hoy. `terminadas` sale de `grupos`.
- [ ] **Step 4:** `npx vitest run` completo → PASS; `npx tsc -b --noEmit` limpio.
- [ ] **Step 5: Commit** `feat(flujo): el Flujo y el Monitor muestran una tarjeta por lote`.

---

### Task 4: Publicación

- [ ] **Step 1:** Revisión de toda la rama (reviewer nuevo).
- [ ] **Step 2:** Merge squash a `main` (local). Push y deploy los corre el usuario con `!`.
- [ ] **Step 3:** Confirmar `version.json` nuevo y actualizar la memoria.
