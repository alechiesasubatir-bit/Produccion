# Sobrante y merma en envasado y fraccionado — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar sobrante y merma de envasados y fraccionados en unidades de artículos (con sus consumibles), desde la tablet al finalizar y desde el panel, y devolverlos en el Historial y en una hoja final del Comprobante.

**Architecture:** Migración 042: `articulos`, `articulo_consumibles`, `sobrantes_mermas`, la deducción de presentación en SQL (una sola fuente, la usan la carga y el alta manual) y las RPC. Migración 043: los 302 artículos del Excel (solo código y descripción; el resto lo deduce la 042). Front: un componente de carga compartido por tablet y panel, Configuración → Artículos, sección en la ficha del Historial y hoja final en el comprobante (pdf-lib).

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía execute_sql), React + TS, Vitest, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-10-sobrante-merma-design.md`

## Global Constraints

- Proyecto **Plataforma** (`iyqufnmpjkyfzspujwyf`), esquema `produccion`; `apply_migration` solo con OK del usuario.
- RPCs de negocio devuelven `{ok:false, codigo, detalle}`, no lanzan. Errores: `DATOS_INVALIDOS`, `TRANSICION_INVALIDA`, `NO_AUTORIZADO` (ya existen en `src/lib/errores.ts`).
- Permisos (patrón de pallets, `_permiso_pallet`): panel = `es_panel()`; encargada = `es_encargada()` + `p_registra` encargada activa. **Consumibles y artículos: solo panel y encargada.** Editar/borrar renglones: solo `es_panel()`.
- Tablet de planta (`es_planta()` y no panel) solo registra renglones, con `p_registra` = operaria activa con una fila en `produccion.participaciones` de esa orden.
- Estados donde se carga: `activo`, `pausado`, `finalizado`.
- Presentación = **primera** medida de la descripción; regex (case-insensitive) `(?:\bx\s*)?(\d+(?:[.,]\d+)?)\s*(ml|cc|lts?|l|kgs?|k|grs?|g|unidades)\b`. Contenido en L o kg (ml/cc/g/gr ÷ 1000; «unidades» → null). Producto base = descripción sin esa medida ni `\(\s*Rinde[^)]*\)`, espacios colapsados, en minúsculas.
- Copia de consumibles en el renglón: `[{codigo, descripcion, por_unidad, total}]`, `total = por_unidad × unidades`; `null` = falta consumible.
- Textos fijos: botón **«Sobrante/Merma»**; pregunta de la tablet **«¿Sobró o faltó producto?»** con **No** · **Sobró** · **Faltó** y **«Ahora no»**; **«Sin consumibles · Cargar»** (panel) / **«Sin consumibles»** (tablet); **«Falta consumible»**; hoja **«Sobrante / Merma»**; observación **«Ver hoja Sobrante / Merma»**; resumen de lote **«Sobrante N u · Merma M u»**.
- Repo público: el Excel no se commitea (vive en el escritorio del usuario); la 043 sí lleva códigos y descripciones (ver pregunta abierta al usuario en el handoff).

## Review Focus

1. **Orden sin código, o con un código que no está en Artículos** (órdenes a mano) → la carga abre con el buscador y no rompe. Test Task 4.
2. **Artículo sin presentación** (los 26 sin medida) → no sale sugerido como «más chico», pero se puede agregar con el buscador. Test Task 3.
3. **Doble toque en Guardar** (tablet lenta) → una sola carga. Test Task 4.
4. **Consumibles cambiados después de cargar** → los renglones que ya tenían copia no cambian; solo se completan los que estaban sin. Test Task 1.
5. **Unidades «0», vacías, «1,5» o negativas** → las vacías y 0 no cuentan; decimales y negativos avisan sin llamar a la base. Test Task 4.

---

### Task 1: Migración 042 y su test SQL

**Files:** Create `supabase/migrations/20261210000042_produccion_sobrante_merma.sql`, `supabase/tests/sobrante_merma.test.sql`.

**Interfaces (Produces):**
- `produccion._deducir_presentacion(p_desc text) returns table (presentacion text, contenido numeric, producto_base text)` — `immutable`; con la regla de Global Constraints. `presentacion` = número tal como viene (con `.`) + espacio + unidad tal como viene («500 mL», «1.5 L», «3.5 Kg»); null si no hay medida (entonces `producto_base` = descripción normalizada).
- `produccion.articulos(codigo text pk, descripcion text not null, producto_base text, presentacion text, contenido numeric, activo bool default true, actualizado_at timestamptz default now())`. Trigger `before insert`: si `producto_base` es null, completa los tres campos con `_deducir_presentacion(descripcion)`.
- `produccion.articulo_consumibles(id uuid pk, articulo_codigo text fk → articulos on delete cascade, codigo text not null, descripcion text not null, cantidad numeric not null check (cantidad > 0), orden int not null default 0, unique (articulo_codigo, codigo))`.
- `produccion.sobrantes_mermas(id uuid pk, entidad text check in ('envasado','fraccionado'), entidad_id uuid not null, tipo text check in ('sobrante','merma'), articulo_codigo text fk → articulos, descripcion text not null, unidades int not null check (> 0), consumibles jsonb, cargado_por uuid → auth.users, cargado_empleado uuid → core.funcionarios, cargado_at timestamptz default now())`; índice por `(entidad, entidad_id)`.
- RLS select: `articulos` y `articulo_consumibles` → `es_panel() or es_encargada() or es_planta()`; `sobrantes_mermas` → `es_panel() or es_encargada()`. Sin escritura directa. `sobrantes_mermas` en Realtime.
- `guardar_articulo(p_codigo text, p_descripcion text, p_presentacion text, p_contenido numeric, p_producto_base text, p_activo boolean, p_registra uuid default null) returns jsonb` — upsert; si `p_presentacion` y `p_producto_base` vienen null usa la deducción. `DATOS_INVALIDOS` sin código o descripción.
- `guardar_consumibles(p_articulo text, p_consumibles jsonb, p_registra uuid default null) returns jsonb` — `p_consumibles = [{codigo, descripcion, cantidad}]`; reemplaza la lista (orden = posición). `DATOS_INVALIDOS`: artículo inexistente, código o descripción vacíos, cantidad ≤ 0, códigos repetidos. Después: `update sobrantes_mermas set consumibles = <copia> where articulo_codigo = p_articulo and consumibles is null` (lista vacía → no toca nada). Devuelve `{ok, completados: n}`.
- `registrar_sobrante_merma(p_entidad text, p_id uuid, p_tipo text, p_renglones jsonb, p_registra uuid default null) returns jsonb` — `p_renglones = [{articulo, unidades}]`. Permisos de Global Constraints (planta sin participación → `NO_AUTORIZADO`). Orden fuera de `activo/pausado/finalizado` → `TRANSICION_INVALIDA`. `DATOS_INVALIDOS`: tipo inválido, lista vacía, unidades no entero > 0, artículo inexistente. Inserta un renglón por elemento con `descripcion` del artículo y copia de consumibles (null si no tiene). Evento `editar` en la orden con `datos = {"sobrante_merma": {"tipo", "renglones": n}}` y `registra_empleado`. Devuelve `{ok, ids: [...]}`.
- `editar_sobrante_merma(p_id uuid, p_unidades int)` / `borrar_sobrante_merma(p_id uuid)` — solo `es_panel()` (si no `NO_AUTORIZADO`); editar recalcula `total` de la copia; ambos dejan evento con `{"sobrante_merma": {"antes", "despues"}}` (`despues` null al borrar).
- Grants: `revoke ... from public, anon` y `grant execute ... to authenticated` en las cinco RPC; `_deducir_presentacion` sin grant.

- [ ] **Step 1: Test SQL** `supabase/tests/sobrante_merma.test.sql` (formato de `pallets.test.sql`, con `_fixtures.sql`). Aserciones:
  - `_deducir_presentacion`: «Limpia Parabrisas x 1 L ( Rinde 30 L)» → `1 L`, `1`, `limpia parabrisas`; «Recarga Difusor de Aroma 500 mL PROlimpio VAINILLA S/ Varitas» → `500 mL`, `0.5`, `recarga difusor de aroma prolimpio vainilla s/ varitas`; «Percarbonato De Sodio X 1 K ( Venta publico )» → `1 K`, `1`; «Pastilla Triple Accion Piscinas x 3 Unidades» → `3 Unidades`, null; «Cloro Shock x 3.5 Kg» → `3.5 Kg`, `3.5`; «Aromatizador Multiuso en Bolsita Limon» → null, null, `aromatizador multiuso en bolsita limon`.
  - Insertar artículo sin `producto_base` completa los tres campos (trigger).
  - `guardar_consumibles` desde planta → `NO_AUTORIZADO`; desde encargada sin `p_registra` → `NO_AUTORIZADO`; cantidad 0 → `DATOS_INVALIDOS`; panel ok.
  - `registrar_sobrante_merma` desde panel (sobrante, 2 artículos: uno con consumibles, uno sin) → 2 renglones; el con consumibles tiene `total = por_unidad × unidades` (ej. 0,25 × 12 = 3); el otro `consumibles is null`.
  - Planta con operaria que participó → ok; con operaria que no participó → `NO_AUTORIZADO`. Encargada con `p_registra` → ok.
  - Orden en `cola` → `TRANSICION_INVALIDA`; unidades 0 → `DATOS_INVALIDOS`; artículo inexistente → `DATOS_INVALIDOS`; lista vacía → `DATOS_INVALIDOS`.
  - `guardar_consumibles` del artículo sin consumibles → su renglón pendiente se completa (`completados = 1`); y volver a cambiar los consumibles del otro artículo **no** cambia su renglón ya copiado (Review Focus 4).
  - `editar_sobrante_merma` desde encargada → `NO_AUTORIZADO`; panel → unidades y totales nuevos, evento con antes/después; `borrar` panel → fila borrada, evento.
  - RLS: planta no lee `sobrantes_mermas`; planta sí lee `articulos`.
- [ ] **Step 2:** RED: correr el bundle sin la migración → falla por `_deducir_presentacion` inexistente.
- [ ] **Step 3:** Escribir la migración.
- [ ] **Step 4:** Bundle `_fixtures.sql` + migración + test con rollback forzado (DO que hace `raise exception` con las líneas no-ok) → todas ok.
- [ ] **Step 5:** Pedir OK al usuario y `apply_migration` (`produccion_sobrante_merma`). Commit `feat(db): sobrante y merma, artículos y consumibles (042)`.

### Task 2: Migración 043 — artículos del Excel

**Files:** Create `scripts/articulos-excel-a-sql.py`, `supabase/migrations/20261210000043_produccion_articulos_excel.sql`.

**Interfaces:**
- Consumes: trigger de `articulos` (Task 1) que deduce presentación, contenido y producto base.
- Script: `python -I scripts/articulos-excel-a-sql.py <ruta.xlsx> > supabase/migrations/...043...sql`. Lee la primera hoja con openpyxl; la fila con «Cod. Articulo» / «Articulo» es el encabezado; salta filas sin código; código → `str(int(...))`; descripción con espacios colapsados; escapa `'`. Emite un solo `insert into produccion.articulos (codigo, descripcion) values (...), ... on conflict (codigo) do nothing;` con un comentario de cabecera (origen y fecha).

- [ ] **Step 1:** Generar la migración desde `C:\Users\alech\OneDrive\Desktop\Codigo y articulo.xlsx` (si está bloqueado, copiar primero al scratchpad).
- [ ] **Step 2:** Verificar en una transacción con rollback forzado (042 ya aplicada): `count(*) = 302`, `count(*) filter (where presentacion is null) = 26`, `count(distinct producto_base) = 161`, y `presentacion` de 218201 = `1 L`.
- [ ] **Step 3:** OK del usuario → `apply_migration` (`produccion_articulos_excel`). Commit `feat(db): carga de los 302 artículos del Excel (043)`.

### Task 3: Front base — tipos, acciones, datos y sugerencia

**Files:** Modify `src/lib/database.types.ts`, `src/lib/acciones.ts` (+`acciones.test.ts`). Create `src/domain/sobranteMerma.ts` (+`sobranteMerma.test.ts`), `src/panel/datosArticulos.ts`.

**Interfaces (Produces):**
- Tipos en `database.types.ts` para las tres tablas y las cinco RPC (escritos a mano, como el resto).
- `src/domain/sobranteMerma.ts`:
  - `type Articulo = { codigo: string; descripcion: string; producto_base: string | null; presentacion: string | null; contenido: number | null; activo: boolean }`
  - `type Consumible = { codigo: string; descripcion: string; cantidad: number }`
  - `type ConsumibleCopia = { codigo: string; descripcion: string; por_unidad: number; total: number }`
  - `type RenglonSM = { id: string; entidad: 'envasado' | 'fraccionado'; entidad_id: string; tipo: 'sobrante' | 'merma'; articulo_codigo: string; descripcion: string; unidades: number; consumibles: ConsumibleCopia[] | null; cargado_at: string; cargado_por: string | null; cargado_empleado: string | null }`
  - `sugerirArticulos(articulos: Articulo[], codigoOrden: string | null): Articulo[]` — `[]` si no hay código o no está; si no: el de la orden primero y después los activos con el mismo `producto_base` y `contenido` menor (no null), de mayor a menor.
  - `buscarArticulos(articulos: Articulo[], texto: string): Articulo[]` — activos cuyo código o descripción normalizada (`normalizar` de `src/domain/historial.ts`) contiene el texto; máximo 20.
  - `resumenLote(renglones: RenglonSM[]): string | null` — «Sobrante N u · Merma M u» (omite el lado en 0; null si no hay).
  - `totalesConsumibles(renglones: RenglonSM[]): { tipo: 'sobrante' | 'merma'; codigo: string; descripcion: string; cantidad: number }[]` — suma `total` por tipo y código, orden por tipo (sobrante primero) y código.
  - `faltanConsumibles(renglones: RenglonSM[]): RenglonSM[]` — los de `consumibles === null`.
- `src/lib/acciones.ts` (nombres en `llamar`): `registrarSobranteMerma(p: { entidad; id; tipo: 'sobrante' | 'merma'; renglones: { articulo: string; unidades: number }[]; registra?: string }): Promise<Resultado>`, `editarSobranteMerma(p: { id: string; unidades: number })`, `borrarSobranteMerma(id: string)`, `guardarArticulo(p: { codigo; descripcion; presentacion?: string | null; contenido?: number | null; productoBase?: string | null; activo: boolean; registra?: string })`, `guardarConsumibles(p: { articulo: string; consumibles: Consumible[]; registra?: string }): Promise<Resultado<{ completados: number }>>`.
- `src/panel/datosArticulos.ts`: `listarArticulos(): Promise<Articulo[]>` (con `fetchAll`, todos), `consumiblesDe(codigo: string): Promise<Consumible[]>`, `codigosConConsumibles(): Promise<Set<string>>`, `renglonesDe(entidad, id): Promise<RenglonSM[]>`, `renglonesDeOrdenes(ids: string[]): Promise<RenglonSM[]>` (en tandas de 100 ids).

- [ ] **Step 1:** Tests de dominio: `sugerirArticulos` con Pino Silvestre (orden 212505 x 5 L; hermanos 10 L, 1.5 L, 1 L sin activo, y uno sin contenido) → `['212505', '212507']` (los de mayor contenido que la orden y los sin contenido o inactivos quedan afuera); código desconocido → `[]`; `buscarArticulos(…, 'pino 1.5')` encuentra 212507 (Review Focus 2: un artículo sin presentación también aparece en la búsqueda); `resumenLote` → «Sobrante 15 u · Merma 4 u», solo merma → «Merma 4 u»; `totalesConsumibles` suma dos renglones con el mismo código y separa por tipo; `faltanConsumibles`.
- [ ] **Step 2:** Tests de acciones: cada función llama la RPC con los `p_*` exactos de Task 1 (`p_registra` solo si viene).
- [ ] **Step 3:** RED → implementar → `npx vitest run src/domain/sobranteMerma.test.ts src/lib/acciones.test.ts` verde; `npm run typecheck` limpio.
- [ ] **Step 4:** Commit `feat(front): base de sobrante y merma (tipos, acciones, sugerencia)`.

### Task 4: Componente de carga compartido

**Files:** Create `src/ui/CargaSobranteMerma.tsx`, `src/ui/CargaSobranteMerma.css`, `src/ui/cargaSobranteMerma.test.tsx`.

**Interfaces:**
- Consumes: `Articulo`, `sugerirArticulos`, `buscarArticulos` (Task 3).
- Produces:
  ```ts
  function CargaSobranteMerma(props: {
    tipo: 'sobrante' | 'merma'
    titulo: string                                  // ej. «Pino Silvestre · lote 18015»
    articulos: Articulo[]
    codigoOrden: string | null
    conConsumibles: Set<string>                     // códigos que ya tienen consumibles
    onCargarConsumibles?: (a: Articulo) => void     // solo panel; sin él se muestra «Sin consumibles»
    onGuardar: (renglones: { articulo: string; unidades: number }[]) => Promise<Resultado>
    onCancelar: () => void
  }): JSX.Element
  ```
- Lista: `sugerirArticulos`; si queda vacía, el buscador abierto de entrada. Cada fila: código, descripción, campo «Unidades» (`inputMode="numeric"`, etiqueta accesible `Unidades de <descripción>`), y si no está en `conConsumibles`: botón «Sin consumibles · Cargar» (con `onCargarConsumibles`) o el texto «Sin consumibles».
- «+ Agregar otro artículo» abre el buscador (`buscarArticulos`); elegir uno lo suma a la lista.
- Guardar: renglones con unidades > 0. Vacías y «0» no cuentan; texto no entero (decimales, negativos, letras) → «Escribí unidades enteras.» sin llamar; ninguno > 0 → «Escribí las unidades de al menos un artículo.». Mientras guarda, el botón queda deshabilitado (un solo envío). Error del servidor → `r.texto` en un `role="alert"`.

- [ ] **Step 1:** Tests: con código 212505 lista 212505 y 212507 con sus campos; sin código (y con código desconocido) el buscador aparece abierto (Review Focus 1); buscar «pino 1.5» y elegir lo agrega; «0», vacía y 12 → `onGuardar([{articulo: '212505', unidades: 12}])`; «1,5» o «-2» → aviso y `onGuardar` no llamado (Review Focus 5); doble click en Guardar con promesa pendiente → `onGuardar` una vez (Review Focus 3); artículo sin consumibles muestra «Sin consumibles · Cargar» con `onCargarConsumibles` y «Sin consumibles» sin él; error del servidor visible.
- [ ] **Step 2:** RED → implementar → `npx vitest run src/ui/cargaSobranteMerma.test.tsx` verde.
- [ ] **Step 3:** Commit `feat(ui): carga de sobrante y merma`.

### Task 5: Panel — botón «Sobrante/Merma» y formulario de consumibles

**Files:** Create `src/panel/SobranteMermaOrden.tsx` (+`sobranteMermaOrden.test.tsx`), `src/panel/FormConsumibles.tsx` (+`formConsumibles.test.tsx`). Modify `src/panel/DetalleFlujo.tsx:312` (montarlo al lado de `PalletsOrden`, mismas condiciones), estilos en el CSS de pallets.

**Interfaces:**
- Consumes: `CargaSobranteMerma` (Task 4); acciones y datos (Task 3); `useModoPanel` (`registra` en modo encargada; `NO_AUTORIZADO` en encargada → `modo.olvidar()`, como `PalletsOrden`).
- Produces: `SobranteMermaOrden({ fila, habilitado }: { fila: FilaFlujo; habilitado: boolean })`; `FormConsumibles({ articulo, inicial, registra, onGuardado, onCancelar }: { articulo: Articulo; inicial: Consumible[]; registra?: string; onGuardado: (completados: number) => void; onCancelar: () => void })` (lo reusa Task 7).
- `SobranteMermaOrden`: sección con título y botón **«Sobrante/Merma»**; lista de renglones (tipo, código, descripción, unidades, hora, «Falta consumible» si `consumibles === null`). Botones **Sobró** y **Faltó** abren `CargaSobranteMerma` con ese tipo. Solo admin: «Corregir» (unidades) y «Borrar» por renglón. Estados permitidos para agregar: `activo`, `pausado`, `finalizado`; en otro estado solo se listan (y si no hay renglones, no se muestra).
- `FormConsumibles`: filas código / descripción / cantidad por unidad (acepta coma decimal), agregar y quitar filas; Guardar → `guardarConsumibles`; con `completados > 0` muestra «Se completaron N renglones.».

- [ ] **Step 1:** Tests `SobranteMermaOrden`: lista renglones con «Falta consumible»; Sobró → guardar llama `registrarSobranteMerma` con `tipo: 'sobrante'` (y `registra` en encargada); encargada no ve Corregir/Borrar, admin sí y llaman `editarSobranteMerma`/`borrarSobranteMerma`; «Sin consumibles · Cargar» abre `FormConsumibles` y al guardar recarga la lista; en `cola` no hay botones.
- [ ] **Step 2:** Tests `FormConsumibles`: «0,25» se manda como 0.25; cantidad vacía o 0 → aviso sin llamar; mensaje de completados.
- [ ] **Step 3:** RED → implementar → `npx vitest run src/panel/sobranteMermaOrden.test.tsx src/panel/formConsumibles.test.tsx src/panel/flujo.test.tsx` verde.
- [ ] **Step 4:** Commit `feat(panel): botón Sobrante/Merma con carga de consumibles`.

### Task 6: Tablet — «¿Sobró o faltó producto?» al finalizar

**Files:** Modify `src/planta/MisTareas.tsx` (nuevo `Paso`), test en `src/planta/` (archivo nuevo `sobranteMerma.test.tsx`).

**Interfaces:**
- Consumes: `CargaSobranteMerma` (sin `onCargarConsumibles`), `listarArticulos`, `codigosConConsumibles`, `registrarSobranteMerma` con `registra: empleadoId`.
- `Paso` suma `{ tipo: 'sobrante'; t: Tarea }`. Cuando la acción `finalizar` de un envasado o fraccionado sale ok, en vez de cerrar el paso se abre `{ tipo: 'sobrante', t }`: pregunta «¿Sobró o faltó producto?» con **No** (cierra), **Sobró**, **Faltó** (abren la carga) y **«Ahora no»** dentro de la carga (cierra sin guardar). Fabricaciones: sin cambios. El código de la orden sale de `t.codigo` (agregarlo a la vista de tareas si no está: verificar `v_tareas` y, si falta, sumarlo en la 042 con `create or replace view` agregando la columna al final).

- [ ] **Step 1:** Tests: finalizar un envasado ok → aparece la pregunta; No → cierra sin llamar; Sobró → carga, guardar → `registrarSobranteMerma({ …, tipo: 'sobrante', registra: <empleado> })`; Ahora no → cierra; finalizar una fabricación → no aparece; la tablet muestra «Sin consumibles» sin botón Cargar.
- [ ] **Step 2:** RED → implementar → `npx vitest run src/planta` verde.
- [ ] **Step 3:** Commit `feat(planta): sobrante o merma al finalizar envasado y fraccionado`.

### Task 7: Configuración → Artículos

**Files:** Create `src/panel/config/Articulos.tsx` (+`articulos.test.tsx`). Modify `src/panel/config/Configuracion.tsx` (sección `'articulos'`, texto «Artículos», después de «Presentaciones»).

**Interfaces:**
- Consumes: `listarArticulos`, `consumiblesDe`, `codigosConConsumibles`, `guardarArticulo`, `FormConsumibles` (Task 5), `buscarArticulos`.
- Lista con buscador y filtros **«Sin consumibles»** y **«Sin presentación»**; columnas código, descripción, presentación, consumibles (cantidad o «—»). Al elegir uno: ficha editable (descripción, producto base, presentación, contenido, activo) con Guardar (`guardarArticulo`) y debajo `FormConsumibles`. **«Nuevo artículo»**: código y descripción (presentación, contenido y producto base vacíos → los deduce la base). Encargada: igual que admin, con `registra`.

- [ ] **Step 1:** Tests: filtro «Sin presentación» muestra solo los de `presentacion === null`; buscar por código; editar la presentación llama `guardarArticulo` con los campos; nuevo artículo manda `presentacion: null`; la ficha muestra `FormConsumibles` con los consumibles del artículo.
- [ ] **Step 2:** RED → implementar → `npx vitest run src/panel/config` verde.
- [ ] **Step 3:** Commit `feat(config): pestaña Artículos con consumibles`.

### Task 8: Historial — ficha, línea del lote y Excel

**Files:** Create `src/panel/historial/SobranteMermaFicha.tsx` (+test). Modify `src/panel/historial/FichaOrden.tsx` (junto a cada `PalletsFicha`), `src/panel/historial/Historial.tsx` (resumen en la línea del lote y columnas del Excel), `src/domain/historial.ts` si la exportación arma las filas ahí.

**Interfaces:**
- Consumes: `renglonesDe`, `renglonesDeOrdenes`, `resumenLote`.
- `SobranteMermaFicha({ entidad, id })`: tabla tipo / código / artículo / unidades / consumibles («E-0050 × 12; T-0038 × 12» o «Falta consumible») / cuándo; nada si no hay renglones.
- Historial: carga `renglonesDeOrdenes(<ids de envasados y fraccionados del rango>)`; la línea del lote muestra `resumenLote(...)` de sus órdenes; el Excel suma columnas **«Sobrante (u)»** y **«Merma (u)»** por orden.

- [ ] **Step 1:** Tests: la ficha lista los renglones y marca «Falta consumible»; la línea del lote muestra «Sobrante 15 u · Merma 4 u»; el Excel exportado tiene las dos columnas con los valores (mock de `write-excel-file` como en los tests existentes).
- [ ] **Step 2:** RED → implementar → `npx vitest run src/panel/historial src/domain/historial.test.ts` verde.
- [ ] **Step 3:** Commit `feat(historial): sobrante y merma en la ficha, el lote y el Excel`.

### Task 9: Comprobante — hoja «Sobrante / Merma»

**Files:** Modify `src/domain/comprobante.ts` (+test), `src/panel/comprobante/datosComprobante.ts` (+test), `src/panel/comprobante/generarPdf.ts` (+test).

**Interfaces:**
- Consumes: `renglonesDeOrdenes`, `totalesConsumibles`, `faltanConsumibles` (Task 3).
- `OrdenComprobante` suma `sobranteMerma: RenglonSM[]` (vacío por defecto); `cargarComprobante` lo llena para envasados y fraccionados.
- `PlanComprobante` suma `hojaSM: LineaHoja[] | null` con `type LineaHoja = { texto: string; negrita?: boolean; columnas?: [string, string, string] }`. `planComprobante` la arma si alguna orden tiene renglones: por orden un título «Lote <lote> · <producto> <presentación>», luego «Sobrante» y «Merma» con columnas código / artículo / unidades (omite el bloque vacío); al final «Consumibles» con `totalesConsumibles` (columnas código / descripción / cantidad, separados en Sobrante y Merma) y una línea **«Falta consumible: <código> <descripción>»** por cada renglón de `faltanConsumibles`. A esas órdenes, `textoObservaciones` les suma **«Ver hoja Sobrante / Merma»**.
- `generarPdfComprobante` agrega las páginas de `hojaSM` al final (después del anexo), título «Sobrante / Merma», Helvetica 9 pt, columnas en x = 40 / 140 / 470 (cantidad alineada a la derecha en 555), nueva página al llegar al margen inferior. Usa `seguro()` para el texto.

- [ ] **Step 1:** Tests dominio: una orden con 2 renglones de sobrante (uno sin consumibles) y 1 de merma → la hoja tiene los dos bloques, los totales sumados y la línea «Falta consumible: 212507 Limpiador Desodorante Pino Silvestre x 1.5 L»; las observaciones de esa orden incluyen «Ver hoja Sobrante / Merma»; sin renglones → `hojaSM === null` y observaciones sin cambio.
- [ ] **Step 2:** Test `generarPdf`: con `hojaSM` el PDF tiene una página más que sin ella (original de fixture y sin PDF); 80 líneas → dos páginas extra.
- [ ] **Step 3:** Test `datosComprobante`: pide los renglones de las órdenes y los asigna a cada una.
- [ ] **Step 4:** RED → implementar → `npx vitest run src/domain/comprobante.test.ts src/panel/comprobante` verde.
- [ ] **Step 5:** Commit `feat(comprobante): hoja Sobrante / Merma con totales de consumibles`.

### Task 10: DEMO, e2e y cierre

**Files:** Modify `src/demo/fetchDemo.ts` (+test), `e2e/mocks.ts`.

- [ ] **Step 1:** DEMO: las cinco RPC nuevas devuelven `{ok: true}` (`guardar_consumibles` con `completados: 0`) y las tres tablas devuelven `[]`, para que la DEMO no rompa. Test en `fetchDemo.test.ts`.
- [ ] **Step 2:** e2e mocks: las mismas rutas.
- [ ] **Step 3:** Verificación completa: `npm run typecheck`, `npm run lint` (sin avisos nuevos), `npx vitest run` (todo verde; si un test de PDF da timeout bajo carga, correrlo solo y anotarlo), y el test SQL de la Task 1 otra vez contra la base con 042 y 043 aplicadas.
- [ ] **Step 4:** Commit `chore: demo y e2e para sobrante y merma`. Push a main y deploy (`gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`, cuenta alechiesasubatir-bit) **solo con OK del usuario**.
