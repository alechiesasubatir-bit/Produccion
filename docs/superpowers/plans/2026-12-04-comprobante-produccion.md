# Comprobante de Producción Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guardar el PDF original de cada orden y, al abrirlo desde el Historial, devolverlo completado con los datos de producción (más un formato armado para las órdenes sin PDF), con la verificación de tanque limpio obligatoria para iniciar una fabricación.

**Architecture:** Migración 034 (bucket privado `comprobantes`, tabla `documentos`, vínculos `documento_id`/`documento_bloque`, tanque limpio + `TANQUE_SIN_VERIFICAR`). Un módulo de dominio puro decide *qué texto va en qué coordenada* a partir de los fragmentos pdf.js del original; un generador con pdf-lib lo escribe sobre el original (o dibuja la plantilla). La UI genera el comprobante en el navegador al abrirlo.

**Tech Stack:** React 19 + Vite + TS, Supabase (Postgres + Storage), pdfjs-dist (ya está), pdf-lib (nueva), vitest, Playwright, pgTAP vía execute_sql.

**Spec:** `docs/superpowers/specs/2026-12-04-comprobante-produccion-design.md`

## Global Constraints

- Migraciones aplicadas a producción (Plataforma `iyqufnmpjkyfzspujwyf`) **solo con OK explícito del usuario en el turno**; antes, probarlas en una transacción revertida (fixtures + test + `do` que hace `raise` con el resumen de `_tap`).
- Parches de funciones existentes **por ancla** sobre `pg_get_functiondef` (helper `pg_temp._parchar` con `create or replace`, como 032/033), nunca copiando la función entera.
- `accion()` no lanza errores de negocio: devuelve `{ok:false, codigo, detalle}` (PC001).
- Repo público: fixtures con fórmulas inventadas; nunca subir PDFs reales.
- Comprobantes visibles para panel y encargada (`es_panel() or es_encargada()`); la tablet no.
- Texto escrito en el PDF: Helvetica 9 pt; un rótulo que no aparece manda su dato a **Observaciones**.
- Pie: `Cargado por <usuario> el <dd/mm/aaaa> · Comprobante generado el <dd/mm/aaaa hh:mm>`; sin PDF: `Cargado a mano · Comprobante generado el …`.
- Fechas y horas en America/Montevideo, `dd/mm/aaaa` y `hh:mm`.
- pdf-lib se importa dinámicamente (fuera del bundle principal), como pdf.js en `src/panel/leerPdf.ts`.
- Push a main: `gh auth switch -u alechiesasubatir-bit`, push, `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`, volver a `achiesa77-ctrl`. Nunca push antes de aplicar la migración.

## Review Focus

- **PDF con varias órdenes donde solo algunas terminaron** → el comprobante completa las terminadas y dice «pendiente» en las otras; Estado «En curso · n de m». (Task 4, test `envasado con 3 bloques…`; Task 6, estado en la lista.)
- **Rótulos que el PDF no trae** (el de envasado no tiene Elaborado ni Control; un PDF de otra versión) → el dato va a Observaciones, no se pierde ni se escribe en (0,0). (Task 4, test `rótulo faltante…`.)
- **Original que no se puede bajar/leer** (borrado, permisos, demo) → la vista previa avisa y ofrece el formato armado; nunca pantalla en blanco. (Task 6, test `sin original…`.)
- **Fabricación desde el panel sin tanque limpio** → la base responde `TANQUE_SIN_VERIFICAR` aunque el front lo omita. (Task 1, SQL; Task 3, el diálogo no deja confirmar sin la casilla.)
- **Observaciones largas** (muchos rechazos, varias operarias) → se parten en líneas dentro del ancho de la página y bajan sin pisar la sección siguiente del modelo; si no entran, la última línea termina en «…». (Task 4, test `observaciones largas…`.)

---

### Task 1: Migración 034 — documentos, storage y tanque limpio

**Files:**
- Create: `supabase/migrations/20261204000034_produccion_comprobantes.sql`
- Create: `supabase/tests/comprobante.test.sql`
- Modify: `src/lib/database.types.ts` (tabla `documentos`; columnas nuevas; RPC `verificar_tanque_limpio`; `v_historial`)
- Modify: `src/lib/errores.ts` (+ `TANQUE_SIN_VERIFICAR`)

**Interfaces:**
- Produces (SQL): tabla `produccion.documentos(id uuid pk default gen_random_uuid(), tipo text check (tipo in ('formula','envasado')), lote text, fecha date, ruta text not null, subido_por uuid default auth.uid(), created_at timestamptz default now())`; columnas `documento_id uuid references produccion.documentos`, `documento_bloque int` en fabricaciones/envasados/fraccionados; `fabricaciones.tanque_limpio_por uuid references core.funcionarios`, `tanque_limpio_at timestamptz`; RPC `produccion.verificar_tanque_limpio(p_fab uuid, p_empleado uuid) returns jsonb`; bucket `comprobantes` (privado) con políticas en `storage.objects` (select: `bucket_id='comprobantes' and (produccion.es_panel() or produccion.es_encargada())`; insert: `bucket_id='comprobantes' and produccion.es_panel()`).
- Produces (RPC alta): `crear_fabricacion_formula`, `crear_envasado_documento`, `crear_fraccionado_documento` aceptan en su jsonb `documento_id` y `documento_bloque` (si faltan, null).
- Produces (`v_historial`, al final): `documento_id uuid`, `documento_bloque int`, `tanque_limpio_nombre text`, `tanque_limpio_at timestamptz` (null fuera de fabricación).
- Produces (TS): `CodigoError` suma `'TANQUE_SIN_VERIFICAR'` con texto `'Falta verificar que el tanque está limpio.'`.

- [ ] **Step 1: Write the failing SQL test** `supabase/tests/comprobante.test.sql` (patrón de `dejar_sin_terminar.test.sql`): `plan(10)`.
  1. panel inserta en `documentos` → ok; tablet (`a2`) `select count(*) from produccion.documentos` → 0 filas visibles.
  2. `crear_fabricacion_formula` con `documento_id`, `documento_bloque=1` → la fila los guarda.
  3. `crear_envasado_documento` con `documento_id`, `documento_bloque=2` → los guarda.
  4. `accion('fabricacion', b1, 'iniciar', e1)` sin verificar → `codigo = 'TANQUE_SIN_VERIFICAR'`.
  5. `verificar_tanque_limpio(b1, e2)` (operaria) → `ROL_NO_PERMITIDO`.
  6. `verificar_tanque_limpio(b1, e1)` desde la tablet → ok; `tanque_limpio_por = e1`, `tanque_limpio_at` no null.
  7. iniciar ahora → ok.
  8. `verificar_tanque_limpio` sobre una fabricación ya iniciada → `TRANSICION_INVALIDA`.
  9. `v_historial` de b1 trae `tanque_limpio_nombre = 'Laura Paz'`.
  10. pausar y reanudar b1 no vuelven a pedir la verificación (`reanudar` → ok).

- [ ] **Step 2: Run it in a rolled-back transaction before the migration** (bundle `begin;` + `_fixtures.sql` + test + `do $z$ … raise … $z$`). Expected: error de que `documentos`/`verificar_tanque_limpio` no existen.

- [ ] **Step 3: Write the migration.** Secciones: 1 `documentos` + RLS + grants; 2 columnas nuevas + grants de select (y de insert de `documento_id`/`documento_bloque` para el panel); 3 bucket + políticas; 4 `verificar_tanque_limpio` (security definer; planta: `p_empleado` = la de la sesión; panel: la elegida; solo `estado='cola'`; fabricante activa; si ya verificada, se pisa con la nueva); 5 parche de `accion()` con ancla `E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n'` anteponiendo el chequeo `p_entidad='fabricacion' and p_accion='iniciar' and (select tanque_limpio_at …) is null → TANQUE_SIN_VERIFICAR`; 6 parche de las tres RPC de alta (agregar las dos columnas al insert, leyendo `(p->>'documento_id')::uuid`, `(p->>'documento_bloque')::int`); 7 `v_historial` recreada agregando las columnas al final (con `pg_get_viewdef` + reemplazo por ancla de cada rama `FROM`, como 030).

- [ ] **Step 4: Run the bundle migración + fixtures + test in a rolled-back transaction.** Expected: `RESULTADO: 1..10 | ok 1 … ok 10`. Correr también `supabase/tests/dejar_sin_terminar.test.sql` y `iniciar_con_persona.test.sql` con la migración: ajustar los que iniciaban fabricaciones sin verificar agregando `select produccion.verificar_tanque_limpio(<fab>, e1);` antes de iniciar.

- [ ] **Step 5: Types and error text**; `npx tsc -b --noEmit` limpio.

- [ ] **Step 6: Commit** `feat(db): migración 034 — documentos, comprobantes y tanque limpio (sin aplicar)`.

### Task 2: Guardar el PDF original al crear desde PDF

**Files:**
- Create: `src/panel/datosDocumentos.ts`, `src/panel/datosDocumentos.test.ts`
- Modify: `src/panel/datosOrden.ts` (pasar `documento_id`/`documento_bloque` en `crearFabricacionFormula`, `crearEnvasadoDocumento`, `crearFraccionadoDocumento`)
- Modify: `src/panel/SubirFormula.tsx`, `src/panel/SubirEnvasado.tsx` (subir una vez por archivo; índice de bloque en cada tarjeta)
- Modify: `src/demo/fetchDemo.ts` (storage y `documentos`: responder que no hay almacenamiento → `subirDocumento` devuelve `null`)
- Test: `src/panel/subirFormula.test.tsx`, `src/panel/subirEnvasado.test.tsx`

**Interfaces:**
- Consumes: Task 1 (tabla, bucket, columnas en las RPC).
- Produces: `subirDocumento(archivo: File, tipo: 'formula' | 'envasado', cab: { lote: string; fecha: string }): Promise<Resultado<{ documentoId: string | null }>>` — sube a `comprobantes/originales/<id>.pdf` y crea la fila; `documentoId: null` solo en la demo (sin storage). Error de subida → `{ ok:false, texto:'No se pudo guardar el PDF original: probá de nuevo.' }`.
- Produces: cada tarjeta conoce `bloque: number` = índice en el orden de lectura (fórmulas de `leerFormulas`; bloques aplanados de `documentos[].bloques` de `leerEnvasados`, *antes* de filtrar por tipo).

- [ ] **Step 1: Failing tests.** `datosDocumentos.test.ts`: sube con la ruta `originales/<uuid>.pdf` y `contentType 'application/pdf'`; si el upload falla no inserta en `documentos` y devuelve el texto de error. `subirFormula.test.tsx`: con un PDF de 2 fórmulas, crear la segunda llama a `crearFabricacionFormula` con `documento_id` del único `subirDocumento` y `documento_bloque: 1`; `subirDocumento` se llama **una sola vez** aunque se creen las dos. `subirEnvasado.test.tsx`: la tercera tarjeta manda `documento_bloque: 2`; si `subirDocumento` falla, no se crea la orden y la tarjeta muestra el error.
- [ ] **Step 2: Run** `npx vitest run src/panel/datosDocumentos.test.ts src/panel/subirFormula.test.tsx src/panel/subirEnvasado.test.tsx` → FAIL.
- [ ] **Step 3: Implement** `subirDocumento` (storage `db.storage.from('comprobantes').upload`, luego insert en `documentos`); en SubirFormula/SubirEnvasado guardar el `File` elegido y memoizar la promesa de subida por archivo (la primera creación sube; las demás reusan el id).
- [ ] **Step 4: Run** → PASS; `npx vitest run src/demo` sigue en verde.
- [ ] **Step 5: Commit** `feat: guardar el PDF original de cada orden creada desde PDF`.

### Task 3: Tanque limpio obligatorio (tablet y panel)

**Files:**
- Modify: `src/lib/acciones.ts` (+ `verificarTanqueLimpio`)
- Modify: `src/planta/MisTareas.tsx` (paso de confirmar al «Tomar»), `src/panel/IniciarFabricacion.tsx` (casilla en «¿Quién la fabrica?»)
- Modify: `src/demo/simulador.ts`, `src/demo/fetchDemo.ts`, `src/demo/motor.ts` (RPC y regla)
- Test: `src/planta/tareas.test.tsx`, `src/panel/flujo.test.tsx`, `src/demo/simulador.test.ts`

**Interfaces:**
- Consumes: Task 1 (`verificar_tanque_limpio`, `TANQUE_SIN_VERIFICAR`).
- Produces: `verificarTanqueLimpio(fabricacionId: string, empleadoId: string): Promise<Resultado>`.
- Copy: casilla `Verifiqué que el tanque ${codigo} está limpio`; en el panel `Verificó que el tanque ${codigo} está limpio`.

- [ ] **Step 1: Failing tests.** Tablet: «Tomar» una fabricación abre un diálogo con la casilla; «Confirmar» deshabilitado hasta tildarla; al confirmar llama `verificarTanqueLimpio(id, E1)` y después `iniciar`; con vencimiento faltante, casilla y fecha están en el **mismo** diálogo. Panel: «¿Quién la fabrica?» no deja confirmar sin la casilla; confirma → `verificarTanqueLimpio(id, 'E1')` y luego `ejecutarAccion iniciar`. Simulador: iniciar fabricación sin verificar → `TANQUE_SIN_VERIFICAR`; `verificarTanqueLimpio` y luego iniciar → ok; el modo autónomo verifica solo antes de iniciar.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Si `verificarTanqueLimpio` falla, no se inicia y se muestra su texto.
- [ ] **Step 4: Run** `npx vitest run` → PASS completo.
- [ ] **Step 5: Commit** `feat: verificación de tanque limpio obligatoria para iniciar una fabricación`.

### Task 4: Dominio — qué va dónde

**Files:**
- Create: `src/domain/comprobante.ts`, `src/domain/comprobante.test.ts`

**Interfaces:**
- Consumes: `Fragmento`, `leerFormulas`, `leerEnvasados`, `agruparPorFila` de `src/domain/formulaPdf.ts` / `envasadoPdf.ts`.
- Produces:
```ts
export type Escritura = { pagina: number; x: number; y: number; texto: string; tamano: number }
export type ControlComprobante = {
  ph: number | null; densidad: number | null; viscosidad: number | null
  perfumeOk: boolean | null; perfumeComentario: string | null
  visualOk: boolean | null; visualComentario: string | null
  observaciones: string | null; firmante: string | null; fecha: string // ISO
}
export type OrdenComprobante = {
  entidad: 'fabricacion' | 'envasado' | 'fraccionado'; id: string; bloque: number | null
  terminada: boolean; fin: string | null; producto: string; presentacion: string | null
  cantidad: number | null; litros: number | null; lote: string | null; loteGranel: string | null
  vencimiento: string | null // YYYY-MM-DD
  tanque: string | null; tanqueLimpio: { nombre: string; at: string } | null
  mp: { codigo: string; lote: string | null; sinLote: boolean; pesado: boolean }[]
  participaciones: { nombre: string; cantidad: number | null; unidad: 'L' | 'kg' | 'u' | null }[]
  control: ControlComprobante | null; rechazos: { motivo: string; fecha: string }[]
}
export type DatosComprobante = {
  tipo: 'formula' | 'envasado' | 'sin_pdf'
  lote: string | null; fecha: string | null // del documento (o de la orden sin PDF)
  cargadoPor: string | null; cargadoAt: string | null
  ordenes: OrdenComprobante[]
}
export type PlanComprobante = {
  escrituras: Escritura[]          // sobre el original (vacío en sin_pdf)
  observaciones: string[]          // líneas ya partidas
  pie: string
  estado: { terminadas: number; total: number }
}
export function planComprobante(fr: Fragmento[] | null, d: DatosComprobante, generadoAt: Date): PlanComprobante
export function textoObservaciones(d: DatosComprobante): string[]   // sin partir
export function partirLineas(texto: string, maxCaracteres: number): string[]
```
- Reglas de ubicación (de la spec §2): columna = x del rótulo «Lote»/«Pesado» de la tabla; renglón = fragmento con `str === codigo` en la fila (`agruparPorFila`) que pertenece al bloque `orden.bloque` (bloques y sus renglones en el mismo orden que `leerFormulas`/`leerEnvasados`); campos = rótulo + desplazamiento: «VENCIMIENTO» → misma x, `y − 12`; «Tanque destinado», «Verificacion de Tanque Limpio», «pH», «Densidad», «Perfume», «Visual» → a la derecha del rótulo (`x + ancho estimado del rótulo + 8`, misma y); «Nombre:» de Elaborado y «Firma:»/«Fecha:» de Controlado → sobre la línea (`x + 40`, `y + 2`); Observaciones → desde `y − 14` hacia abajo, 11 pt de interlineado, hasta el rótulo siguiente (o el margen inferior 40).

- [ ] **Step 1: Failing tests** con `bactipro.json` y `envasado-limpiador.json`:
  - `fórmula: cada dato en su lugar` — lote de `900101` en la x de «Lote» y la y del renglón `900101`; `✓` en la x de «Pesado» solo para las MP pesadas; `T-16` a la derecha de «Tanque destinado»; vencimiento `21/10/2028` debajo de «VENCIMIENTO»; `Laura Paz · Eva Rey` en «Nombre:»; pH `7.2` junto a «pH»; `OK` junto a «Perfume»; firmante y `22/10/2026 10:05` en Controlado.
  - `MP sin lote` → `Sin lote`.
  - `observaciones de fórmula` — incluye `Viscosidad: 1200`, `Rechazo 21/10 15:00: color fuera de rango`, `Eva Rey dejó la fabricación: 300 L`.
  - `envasado con 3 bloques, 2 terminados` — lote del granel en el renglón `F9` de los bloques terminados; Observaciones con `Limpiador Prueba x 1.5 L: 598 u — Ana 300 u · Bea 298 u — terminado 12/11 15:30` y `Limpiador Prueba x 10 L: pendiente`; `estado = { terminadas: 2, total: 3 }`.
  - `rótulo faltante` — con los fragmentos de envasado (sin «pH»), un control presente va a Observaciones como `pH 7.2 · Densidad 1.02 · …`.
  - `sin PDF` — `fr = null` → `escrituras = []`, observaciones y pie presentes.
  - `pie` — `Cargado por Alejandro el 21/10/2026 · Comprobante generado el 22/10/2026 10:05`; sin PDF `Cargado a mano · …`.
  - `observaciones largas` — 30 rechazos → líneas ≤ 95 caracteres y la última termina en `…` si pasan el límite de líneas del espacio.
- [ ] **Step 2: Run** `npx vitest run src/domain/comprobante.test.ts` → FAIL.
- [ ] **Step 3: Implement** `planComprobante` y auxiliares (puro, sin pdf-lib).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(dominio): plan del comprobante — qué dato va en qué lugar del PDF`.

### Task 5: Datos y generación del PDF

**Files:**
- Create: `src/panel/comprobante/datosComprobante.ts`, `src/panel/comprobante/generarPdf.ts`, tests `datosComprobante.test.ts`, `generarPdf.test.ts`
- Modify: `package.json` (+ `pdf-lib`)

**Interfaces:**
- Consumes: Task 1 (`v_historial` con documento y tanque limpio; `documentos`; storage), Task 4 (`DatosComprobante`, `planComprobante`, `PlanComprobante`), `extraerFragmentos` (aceptar `Blob` además de `File`).
- Produces:
```ts
export type RefComprobante = { documentoId: string } | { entidad: 'fabricacion' | 'envasado' | 'fraccionado'; id: string }
export function cargarComprobante(ref: RefComprobante): Promise<{ datos: DatosComprobante; original: Blob | null }>
export type FilaComprobante = {
  ref: RefComprobante; fecha: string; tipo: 'Fabricación' | 'Envasado' | 'Fraccionado'
  lote: string | null; productos: string; terminadas: number; total: number; cargadoPor: string | null
}
export function listarComprobantes(desde: string, hasta: string): Promise<FilaComprobante[]>
export function generarPdfComprobante(original: Uint8Array | null, plan: PlanComprobante, d: DatosComprobante): Promise<Uint8Array>
export function nombreArchivo(f: Pick<FilaComprobante, 'tipo' | 'lote'>): string // `Comprobante-Fabricacion-17702.pdf` (sin tildes)
```
- `cargarComprobante` arma `DatosComprobante` desde `v_historial` (órdenes del documento o la orden suelta), `fabricacion_mp` + `mp_sin_lote`, `controles` (aprobado = último con `resultado='aprobado'`; rechazos = los anteriores con su motivo de `eventos`), `documentos` + `perfiles` (cargado por). Original: `db.storage.from('comprobantes').download(ruta)`; si falla → `original: null` (la vista lo avisa).
- `generarPdfComprobante`: con original, `PDFDocument.load`, `drawText` de cada escritura y de las observaciones/pie; sin original, página A4 con la plantilla del modelo (encabezado, tabla Código/Cantidad/Descripción/Lote/Pesado/Depósito con los renglones de la orden y sus valores, secciones Tanque destinado, Observaciones, Elaborado, Control) y el mismo pie.

- [ ] **Step 1: Failing tests.** `generarPdf.test.ts` (sin mocks: pdf-lib + pdf.js reales en vitest): generar sobre `e2e/fixtures/BACTIPRO.pdf` con un plan de 2 escrituras y leer el resultado con `extraerFragmentos` → aparecen ambos textos en sus coordenadas (±1) y siguen todos los fragmentos originales; sin original → el resultado contiene `Datos del Comprobante`, `LOTE Nº`, el código de la MP y el pie. `datosComprobante.test.ts` (mock de `db`): un documento con 3 envasados devuelve 3 órdenes ordenadas por `documento_bloque`; storage que falla → `original: null`; `listarComprobantes` agrupa por documento y deja las órdenes sin PDF como filas propias, con `terminadas/total`. `nombreArchivo({tipo:'Fabricación', lote:'17702'})` → `Comprobante-Fabricacion-17702.pdf`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (`npm i pdf-lib`). **Step 4: Run** → PASS; `npm run build` sin advertencias de bundle nuevas en el chunk principal.
- [ ] **Step 5: Commit** `feat: generar el comprobante PDF (original completado o formato armado)`.

### Task 6: Historial — pestaña, vista previa y botón en la ficha

**Files:**
- Create: `src/panel/historial/Comprobantes.tsx`, `src/panel/historial/VistaComprobante.tsx`, `src/panel/historial/comprobantes.test.tsx`
- Modify: `src/panel/historial/Historial.tsx` (`type Vista` suma `'comprobantes'`; segmento «Comprobante de Producción»), `src/panel/historial/FichaOrden.tsx` (botón «Comprobante»), estilos en `src/panel/estilos/historial.css`
- Modify: `src/demo/fetchDemo.ts` (lo que haga falta para que la pestaña ande en la demo con formato armado)

**Interfaces:**
- Consumes: Task 5 (`listarComprobantes`, `cargarComprobante`, `generarPdfComprobante`, `nombreArchivo`), Task 4 (`planComprobante`).
- Produces: `<VistaComprobante ref={RefComprobante} onCerrar />` — modal: «Generando…», luego `<iframe title="Comprobante">` con un object URL del PDF y botón «Descargar»; si `original` es null en un documento con PDF: aviso `No se pudo abrir el PDF original: se muestra con el formato armado.`

- [ ] **Step 1: Failing tests** (`comprobantes.test.tsx`, mocks de Task 5): la pestaña lista `Fecha · Tipo · Lote · Productos · Estado · Cargado por`; Estado `Completo` o `En curso · 2 de 3`; «Ver» abre el modal con el iframe; «Descargar» descarga con `nombreArchivo`; `sin original…` muestra el aviso y aun así el iframe; la ficha de un envasado tiene «Comprobante» y abre el de su documento; la encargada ve la pestaña.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run` → PASS completo.
- [ ] **Step 5: Commit** `feat(historial): pestaña Comprobante de Producción con vista previa y descarga`.

### Task 7: e2e, migración en producción y publicación

**Files:**
- Modify: `e2e/nueva-orden.spec.ts` (o nuevo `e2e/comprobante.spec.ts`), `e2e/mocks.ts` (storage + `documentos` simulados), `e2e/demo.spec.ts`, `e2e/planta.spec.ts` (casilla de tanque limpio al tomar)

- [ ] **Step 1: Failing e2e.** Panel con mocks: subir `BACTIPRO.pdf` → crear → (mocks: terminada con MP, control) → Historial → Comprobante de Producción → «Descargar»; leer el PDF bajado con pdf.js en el test → contiene el lote de `900101`, `T-01` y `7.2`. Demo: Historial → Comprobante de Producción → «Ver» muestra el iframe. Planta: «Tomar» pide la casilla.
- [ ] **Step 2: Run** `npx playwright test --workers=1` → FAIL en los nuevos; **Step 3** ajustar hasta PASS (toda la suite).
- [ ] **Step 4: Pedir OK al usuario**, aplicar la 034 (`apply_migration`), verificarla (bucket, políticas, columnas, `prosrc` de `accion` con `TANQUE_SIN_VERIFICAR`).
- [ ] **Step 5: Commit, push y deploy** (ver Global Constraints); confirmar `success` del workflow.
- [ ] **Step 6: Recordar al usuario** marcar fabricantes en Configuración → Operarias (hoy 0) y que las órdenes previas salen con formato armado.
