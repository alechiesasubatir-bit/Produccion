# Litros vs kilos, unidades del fraccionado y productividad comparada — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** KPIs que separan litros de kilos, unidades estimadas en el fraccionado y una vista de productividad comparada (rango, operarias, dos períodos).

**Architecture:** Una migración chica (027) expone el tipo de producto en `v_historial` y el peso de la presentación en `v_flujo`; todo lo demás es dominio puro (`src/domain/unidades.ts`, `kpis.ts`, `productividad.ts`) más componentes del panel que lo muestran.

**Tech Stack:** React 19 + TS + Vite + Vitest + Playwright; Supabase Postgres (schema `produccion`, pgTAP).

**Spec:** `docs/superpowers/specs/2026-12-03-unidades-y-comparativas-design.md`

## Global Constraints

- Unidad por tipo: `polvo → 'kg'`; `liquido`, `denso` y desconocido/null → `'L'`.
- Nunca sumar L con kg en un mismo total, fila o celda.
- Unidades estimadas del fraccionado: `Math.round(kg / peso)`; peso null o ≤ 0 → no se muestra.
- Textos: «Litros fabricados», «Kilos fabricados», «Unidades envasadas», «Litros envasados», «Kilos envasados», «Kilos fraccionados», «≈ N u», «Mes a mes», «Comparar», «Comparar con otro período», «poca muestra».
- Reglas de productividad existentes: `MINUTOS_MINIMOS = 5`, `MINUTOS_CONFIABLES = 60`.
- Vistas recreadas **with (security_invoker = true)**; columnas nuevas al final.
- Repo público: sin datos reales. Migración solo con OK del usuario; nunca push/deploy en paralelo con la migración.

## Review Focus

1. Envasado de un polvo: «Kilos envasados» = unidades × kg de la presentación, nunca en «Litros envasados» (test en Task 2).
2. Fraccionado sin presentación o con `litros_equiv` null: muestra solo kg, sin «≈ NaN u» ni «≈ Infinity u» (test en Task 4).
3. Comparar con dos períodos donde una operaria trabajó solo en uno: «—» y variación null, sin dividir por cero (test en Task 5).
4. Período B que se superpone con A: cada tramo cuenta en cada período donde cae su `desde` (test en Task 5).
5. Filtro de operarias que deja una producción sin ninguna elegida: esa producción no aparece; el % vs equipo usa a todas (test en Task 5).

---

### Task 1: Migración 027 — tipo de producto en el historial y peso en el flujo

**Files:**
- Create: `supabase/migrations/20261203000027_produccion_unidades.sql`, `supabase/tests/unidades.test.sql`
- Modify: `src/lib/database.types.ts`, `src/test/fabricas.ts` (si los tipos nuevos lo piden)

**Interfaces:**
- Produces: `v_historial.producto_tipo: TipoProducto | null` (última columna); `v_flujo.peso_presentacion: number | null` (última columna; `presentaciones.litros_equiv` de la orden; null sin presentación). Si `v_flujo` ya expone `litros_equiv`, usar ese y no agregar columna (anotarlo en el reporte).

- [ ] **Step 1: Test pgTAP** `unidades.test.sql` (con `_fixtures.sql`, salida en `_tap`): `v_historial` tiene `producto_tipo` = `'liquido'` para una fabricación de Lavandina-test; `v_flujo` devuelve el `litros_equiv` (5) de 5L-test para un envasado; ambas vistas tienen `'security_invoker=true' = any(reloptions)`.
- [ ] **Step 2: Migración** con el patrón de 026 (`pg_get_viewdef` + reemplazo de ancla única, o recrear la vista si es corta), `create or replace view … with (security_invoker = true)`, columnas al final. NO ejecutar SQL: el controlador corre los tests con el usuario.
- [ ] **Step 3:** tipos a mano en `database.types.ts`; `npx tsc -b` y `npx vitest run` → PASS.
- [ ] **Step 4: Commit** `feat(db): tipo de producto en el historial y peso de la presentación en el flujo (027)`.

### Task 2: Dominio — unidades y KPIs separados

**Files:**
- Create: `src/domain/unidades.ts`, `src/domain/unidades.test.ts`
- Modify: `src/domain/kpis.ts`, `src/domain/kpis.test.ts`

**Interfaces:**
- Consumes: `FilaHistorial.producto_tipo` (Task 1).
- Produces:
  - `unidadDeProducto(tipo: string | null | undefined): 'L' | 'kg'`
  - `unidadesEstimadas(kg: number | null, peso: number | null): number | null`
  - `resumenOperaciones` devuelve además `kilosFabricados`, `litrosEnvasados`, `kilosEnvasados`, `kilosFraccionados` (`litrosFabricados` pasa a contar solo L).
  - `porProducto` filas con `cantidad: number` y `unidad: 'L' | 'kg'` (reemplaza `litros`).
  - `tiemposVsEstandar` filas con `unidad: 'L' | 'kg'`.

- [ ] **Step 1: Tests:** `unidadDeProducto('polvo')='kg'`, `('denso')='L'`, `(null)='L'`; `unidadesEstimadas(30,3)=10`, `(10,3)=3`, `(5,null)=null`, `(5,0)=null`, `(null,3)=null`; resumen con una fabricación líquida de 1000 L y una de polvo de 200 kg → `litrosFabricados=1000`, `kilosFabricados=200`; envasado de polvo con 10 unidades de 0,6 kg → `kilosEnvasados=6`, `litrosEnvasados=0`; fraccionado con 30 kg declarados → `kilosFraccionados=30`; `porProducto` nunca junta un polvo y un líquido en la misma fila.
- [ ] **Step 2:** correr → fallan. **Step 3:** implementar. **Step 4:** `npx vitest run src/domain` → PASS (ajustar consumidores para que `npx tsc -b` pase).
- [ ] **Step 5: Commit** `feat(kpis): litros y kilos por separado en el dominio`.

### Task 3: KPIs — mostrar litros y kilos

**Files:**
- Modify: `src/panel/kpis/Kpis.tsx`, `src/panel/kpis/kpis.test.tsx`

**Interfaces:**
- Consumes: Task 2.

- [ ] **Step 1: Tests:** las tarjetas grandes muestran «litros fabricados» y «kilos fabricados» por separado; la tabla de operaciones lista los siete conceptos de Global Constraints; la tabla por producto muestra la unidad de cada fila; tiempos vs estándar rotula «L/h» o «kg/h»; el CSV de productos tiene columna «Unidad».
- [ ] **Step 2–4:** fallan → implementar → `npx vitest run src/panel/kpis` PASS.
- [ ] **Step 5: Commit** `feat(kpis): tarjetas y tablas con litros y kilos`.

### Task 4: Fraccionado — «≈ N u» al lado de los kg

**Files:**
- Modify: `src/panel/OperariasOrden.tsx`, `src/panel/TarjetaFlujo.tsx`, `src/panel/historial/Historial.tsx` (+ CSV), `src/domain/historial.ts` si arma el texto; sus tests.

**Interfaces:**
- Consumes: `unidadesEstimadas` (Task 2); `v_flujo.peso_presentacion` (Task 1); `v_historial.litros_equiv`.

- [ ] **Step 1: Tests:** fraccionado con 30 kg declarados y presentación de 3 kg → detalle y tarjeta muestran «30 kg ≈ 10 u» (formato de número existente); Historial muestra «≈ 10 u» y el CSV columna «Unidades (estim.)» = 10; con peso null → solo «30 kg», sin «≈» (Review Focus 2); envasados y fabricaciones sin cambios.
- [ ] **Step 2–4:** fallan → implementar → `npx vitest run src/panel` PASS.
- [ ] **Step 5: Commit** `feat(fraccionado): unidades estimadas según los kg declarados`.

### Task 5: Dominio — productividad comparada

**Files:**
- Modify: `src/domain/productividad.ts`, `src/domain/productividad.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Periodo = { desde: string; hasta: string } // YYYY-MM-DD, inclusive, día de Montevideo
  type FilaComparada = { empleadoId: string; nombre: string; a: Celda | null; b: Celda | null; vsEquipoPct: number | null; variacionPct: number | null; pocaMuestra: boolean }
  type GrupoComparado = { clave: string; entidad: FilaHistorial['entidad']; titulo: string; unidad: string; equipoA: Celda | null; equipoB: Celda | null; filas: FilaComparada[] }
  function productividadComparada(filas: FilaHistorial[], a: Periodo, b: Periodo | null, operarias: string[] | null): GrupoComparado[]
  ```
  Misma clave/título/unidad que `productividadMensual` (extraer la lógica común de tramo → (clave, cantidad) a una función interna compartida, sin cambiar el resultado de `productividadMensual`). `vsEquipoPct` = tasa A vs `equipoA`; `variacionPct` = B contra A (null si falta alguna); `pocaMuestra` = minutos de A < `MINUTOS_CONFIABLES` (o de B cuando hay B). Orden de filas: tasa A desc. `operarias` null = todas.

- [ ] **Step 1: Tests:** un período (tasas, % vs equipo, orden); dos períodos (variación); operaria solo en B → `a=null`, `variacionPct=null` (Review Focus 3); períodos superpuestos (Review Focus 4); filtro que deja una producción vacía → no aparece, y `equipoA` sigue contando a todas (Review Focus 5); tramos < 5 min fuera; `productividadMensual` da lo mismo que antes (los tests existentes siguen verdes).
- [ ] **Step 2–4:** fallan → implementar → `npx vitest run src/domain/productividad` PASS.
- [ ] **Step 5: Commit** `feat(productividad): comparación por rango, operarias y dos períodos`.

### Task 6: Productividad — vista «Comparar»

**Files:**
- Modify: `src/panel/kpis/Productividad.tsx` (o crear `src/panel/kpis/Comparar.tsx`), `src/panel/kpis/Kpis.tsx`, `src/panel/kpis/kpis.test.tsx`

**Interfaces:**
- Consumes: `productividadComparada`, `Periodo` (Task 5); el cargador de historial que hoy usa Productividad (rango A ∪ B).

- [ ] **Step 1: Tests:** selector «Mes a mes» | «Comparar» (Mes a mes sin cambios); en Comparar: desde/hasta del Período A, casilla «Comparar con otro período» que muestra Período B, multi-selección de operarias (por defecto todas las del período); con un período la tabla muestra cantidad, horas, tasa y % vs equipo; con dos, tasa A, tasa B y variación %; celdas con poca muestra marcadas «poca muestra»; «Exportar CSV» en Comparar exporta la vista visible.
- [ ] **Step 2–4:** fallan → implementar → `npx vitest run src/panel/kpis` PASS.
- [ ] **Step 5: Commit** `feat(kpis): productividad comparada entre fechas y operarias`.

### Task 7: DEMO, e2e, verificación y publicación (con OK del usuario)

**Files:**
- Modify: `src/demo/simulador.ts` (+ test) para `producto_tipo` en v_historial y `peso_presentacion` en v_flujo; e2e si alguno se rompe.

- [ ] **Step 1:** DEMO: test de que `v_historial` trae `producto_tipo` y `v_flujo` el peso; implementar.
- [ ] **Step 2:** `npx vitest run`, `npx tsc -b`, `npm run lint`, `npm run build`, `npx playwright test --workers=1` → limpios.
- [ ] **Step 3:** Bundle SQL (`build_bundle.py` del scratchpad, con 027 además de 026 ya aplicada: solo 027 + fixtures + tests) → el usuario lo pega en el SQL Editor de **Plataforma** → todo ok.
- [ ] **Step 4:** con OK del usuario: `apply_migration` 027 → verificar columnas y `security_invoker` → merge squash a `main` → `gh auth switch -u alechiesasubatir-bit` → push → `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main` → volver a `achiesa77-ctrl` → deploy OK.
