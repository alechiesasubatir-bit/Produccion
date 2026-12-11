# Merma / Sobrante → TXT para Macrosoft — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Historial › «Merma / Sobrante» lista los renglones pendientes de declarar, baja el TXT de egreso/ingreso para Macrosoft y los deja como «Declarados a Macrosoft».

**Architecture:** La migración 050 agrega `declaraciones_macrosoft` y `sobrantes_mermas.declaracion_id`; la RPC `declarar_macrosoft` arma el TXT en la base (única fuente del formato) y marca los renglones en la misma transacción. El panel lista pendientes y declaraciones, baja el `contenido` devuelto como archivo y bloquea editar/borrar lo declarado.

**Tech Stack:** Postgres (Supabase, schema `produccion`, pgTAP), React + TS, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-merma-sobrante-macrosoft-design.md`

## Global Constraints

- Errores de RPC: `{ok:false, codigo, detalle}`; códigos nuevos `YA_DECLARADO` y `NO_DISPONIBLE`.
- Funciones `security definer set search_path = ''`, `revoke … from public, anon` y `grant … to authenticated`.
- Egreso: `codigo,-unidades`; ingreso: `codigo, unidades`. Separador `E'\r\n'`, sin separador final, sin BOM.
- Archivo: `STOCK_dd-mm-aaaa_EGRESO.txt` (merma) / `STOCK_dd-mm-aaaa_INGRESO.txt` (sobrante), fecha de `now()` en `America/Montevideo`.
- Estados cancelados: `envasados.estado = 'cancelado'`, `fraccionados.estado = 'cancelado'`.
- Pruebas pgTAP: `begin;` + `supabase/tests/_fixtures.sql` + el test, terminando en `raise exception 'TAP …'` (nada queda en la base). La migración **no** se aplica en producción sin OK del usuario.
- Repo público: sin datos reales en tests ni fixtures.
- Textos en español rioplatense, como el resto de la UI.

## Review Focus

- Dos pantallas declaran el mismo renglón a la vez → la segunda recibe `NO_DISPONIBLE` y no baja archivo (`for update` + verificación). Test pgTAP de «ya declarado».
- Renglón de una orden que se cancela después de cargarlo → no aparece en pendientes ni se puede declarar. Test pgTAP + filtro en `pendientesMacrosoft`.
- Declarar no re-marca el comprobante de Drive (048). Test pgTAP: `drive_envios.version` no cambia.
- Error de red o `ok:false` al descargar → no se baja ningún archivo y los renglones siguen tildados en la lista. Test Vitest.
- Encargada en Historial → no ve el botón. Test Vitest.

---

### Task 1: Migración 050 y pruebas pgTAP

**Files:**
- Create: `supabase/migrations/20261211000050_produccion_declarar_macrosoft.sql`
- Create: `supabase/tests/declarar_macrosoft.test.sql`

**Interfaces:**
- Produces:
  - tabla `produccion.declaraciones_macrosoft (id uuid pk default gen_random_uuid(), tipo text not null check (tipo in ('merma','sobrante')), declarado_at timestamptz not null default now(), declarado_por uuid references auth.users(id), declarado_email text, archivo text not null, contenido text not null, renglones int not null)`. RLS on, policy select `using ((select produccion.es_panel()))`, `grant select … to authenticated`.
  - `produccion.sobrantes_mermas.declaracion_id uuid references produccion.declaraciones_macrosoft(id)`; índice `sobrantes_mermas_sin_declarar_idx on (tipo, cargado_at) where declaracion_id is null`.
  - `produccion.declarar_macrosoft(p_tipo text, p_ids uuid[]) returns jsonb` → `{ok:true, id, archivo, contenido}` o `{ok:false, codigo: NO_AUTORIZADO|DATOS_INVALIDOS|NO_DISPONIBLE, detalle:null}`.
  - `editar_sobrante_merma` / `borrar_sobrante_merma` → `YA_DECLARADO` si `declaracion_id is not null`.

- [ ] **Step 1: Escribir el test** `supabase/tests/declarar_macrosoft.test.sql` con el encabezado de los demás (`plan(N)`, grant a las temp tables como `sobrante_merma.test.sql`). Fixtures propios: artículos `TEST-A1` y `TEST-A2`, un envasado `finalizado` y uno `cancelado` sobre una fabricación de prueba (como `drive_nombres.test.sql`), renglones insertados directo en `sobrantes_mermas` con `cargado_at` crecientes. Actuar como panel con `set local request.jwt.claims` / `set local role authenticated` como en `sobrante_merma.test.sql`. Aserciones:
  1. merma de 2 renglones (`TEST-A1` 3 u, `TEST-A2` 12 u) → `contenido = E'TEST-A1,-3\r\nTEST-A2,-12'`.
  2. `archivo = 'STOCK_' || to_char(now() at time zone 'America/Montevideo', 'DD-MM-YYYY') || '_EGRESO.txt'`.
  3. sobrante de 2 renglones del mismo código → `E'TEST-A1, 4\r\nTEST-A1, 1'` (sin sumar) y archivo `…_INGRESO.txt`.
  4. los renglones declarados tienen `declaracion_id` = el `id` devuelto; la declaración guarda `renglones`, `declarado_por`, `contenido`.
  5. volver a declarar uno ya declarado → `NO_DISPONIBLE`, y un renglón pendiente que iba junto **no** quedó declarado (todo o nada).
  6. renglón de otro tipo → `NO_DISPONIBLE`.
  7. renglón de orden `cancelado` → `NO_DISPONIBLE`.
  8. id inexistente → `NO_DISPONIBLE`.
  9. `p_ids` vacío, con repetidos, o `p_tipo = 'otro'` → `DATOS_INVALIDOS` (tres aserciones).
  10. como encargada (rol `encargada`) → `NO_AUTORIZADO`.
  11. `editar_sobrante_merma` y `borrar_sobrante_merma` de un declarado → `YA_DECLARADO` (dos aserciones) y el renglón sigue igual.
  12. con una fila `final:envasado:<id>` en `drive_envios`, declarar no cambia su `version`; editar un renglón pendiente sí la cambia.
  13. un evento `datos ? 'declarado_macrosoft'` por orden afectada.

- [ ] **Step 2: Correrlo contra Plataforma sin la migración** (bundle `begin; + _fixtures + test` vía `execute_sql`). Esperado: falla (no existe `declarar_macrosoft`).

- [ ] **Step 3: Escribir la migración 050.**
  - Tabla, columna, índice, RLS y grants de Interfaces.
  - `declarar_macrosoft`: `es_panel()` o `NO_AUTORIZADO`; validar tipo y `cardinality(p_ids) > 0` y sin repetidos (`cardinality(array(select distinct unnest(p_ids))) = cardinality(p_ids)`); `select … from sobrantes_mermas where id = any(p_ids) for update`; si la cantidad de filas con `tipo = p_tipo and declaracion_id is null` y orden no cancelada (`left join envasados v on s.entidad='envasado' and v.id = s.entidad_id left join fraccionados x on s.entidad='fraccionado' and x.id = s.entidad_id`, `coalesce(v.estado, x.estado) <> 'cancelado'`) no es `cardinality(p_ids)` → `NO_DISPONIBLE`. Contenido: `string_agg(articulo_codigo || case when p_tipo = 'merma' then ',-' else ', ' end || unidades, E'\r\n' order by cargado_at, id)`. `declarado_email` de `public.perfiles.email`. Insert, `update … set declaracion_id`, evento por orden (`accion 'editar'`, `datos jsonb_build_object('declarado_macrosoft', jsonb_build_object('tipo', p_tipo, 'id', v_id, 'renglones', n))`), devolver `{ok, id, archivo, contenido}`.
  - `create or replace` de `editar_sobrante_merma` y `borrar_sobrante_merma` copiando la 042 (única definición) con el chequeo `YA_DECLARADO` después de `NO_ENCONTRADO` (en borrar: leer con `for update` antes de borrar).
  - Reemplazar el trigger `drive_final_cambio` de `sobrantes_mermas`: `when ((to_jsonb(old) - 'declaracion_id') is distinct from (to_jsonb(new) - 'declaracion_id'))`.

- [ ] **Step 4: Correr el test con la migración adelante** (bundle `begin; + migración + _fixtures + test`). Esperado: todas `ok`. Correr también `sobrante_merma.test.sql` y `drive_envios.test.sql` con la migración adelante: siguen verdes.

- [ ] **Step 5: Commit** `feat(050): declarar merma y sobrante a Macrosoft (base)`.

### Task 2: Datos, acciones y errores del panel

**Files:**
- Modify: `src/lib/database.types.ts` (tabla, columna, RPC)
- Modify: `src/lib/acciones.ts`, `src/lib/acciones.test.ts`
- Modify: `src/lib/errores.ts` (+ su test si existe)
- Modify: `src/domain/sobranteMerma.ts` (`RenglonSM.declaracion_id: string | null`, `declarado_at?: string | null`)
- Create: `src/panel/datosMacrosoft.ts`, `src/panel/datosMacrosoft.test.ts`
- Modify: `src/panel/datosArticulos.ts` (`renglonesDe` trae la fecha)

**Interfaces:**
- Produces:
  - `declararMacrosoft(p: { tipo: TipoSM; ids: string[] }): Promise<{ ok: true; id: string; archivo: string; contenido: string } | ResultadoError>` en `acciones.ts` (mismo patrón que `registrarSobranteMerma`).
  - `type PendienteMacrosoft = RenglonSM & { orden: { tipo: 'Envasado' | 'Fraccionado'; lote: string | null; titulo: string } }`
  - `pendientesMacrosoft(): Promise<PendienteMacrosoft[]>` — `sobrantes_mermas` con `declaracion_id is null` (fetchAll, orden `cargado_at`), órdenes de `v_historial` (`entidad, id, estado, producto, presentacion, descripcion, lote, lote_doc`) en tandas de 100; descarta `estado = 'cancelado'`. `titulo` = `descripcion` o `producto presentacion`; `lote` = `lote_doc ?? lote`.
  - `type DeclaracionMacrosoft = { id: string; tipo: TipoSM; declarado_at: string; declarado_email: string | null; archivo: string; contenido: string; renglones: number }`
  - `declaracionesDelRango(desde: string, hasta: string): Promise<DeclaracionMacrosoft[]>` — mismo corte de fechas que `palletsDelRango` (`-03:00`, hasta inclusive), más nuevas primero.
  - `bajarTxt(archivo: string, contenido: string): void` — Blob `text/plain` + `<a download>` (como `descargar` de `datosComprobante.ts`).
  - `renglonesDe` usa `select('*, declaraciones_macrosoft(declarado_at)')` y aplana a `declarado_at`.
  - errores: `YA_DECLARADO` → `'Ya está declarado a Macrosoft.'`; `NO_DISPONIBLE` → `'Algún renglón ya no está pendiente; se actualizó la lista.'`

- [ ] **Step 1: Tests**: `acciones.test.ts` — `declararMacrosoft` llama `declarar_macrosoft` con `{p_tipo, p_ids}` y devuelve `archivo`/`contenido`; error pasa el código. `datosMacrosoft.test.ts` (mock de `db` como `datosPallets`): descarta canceladas, arma `titulo` y `lote`; `declaracionesDelRango` filtra por `declarado_at` con el corte de fechas; `bajarTxt` crea un Blob con el contenido exacto y `download = archivo`. `errores`: los dos códigos dan su texto.
- [ ] **Step 2: Correr** `npx vitest run src/lib src/panel/datosMacrosoft.test.ts` → fallan.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** los mismos tests y `npx tsc -b --noEmit` → verde.
- [ ] **Step 5: Commit** `feat(050): datos y acción de declarar a Macrosoft`.

### Task 3: Vista «Merma / Sobrante» en Historial

**Files:**
- Create: `src/panel/historial/MermaSobrante.tsx`, `src/panel/historial/mermaSobrante.test.tsx`
- Modify: `src/panel/historial/Historial.tsx` (vista `'macrosoft'`), `src/panel/historial/historial.test.tsx`
- Modify: `src/panel/historial/historial.css`

**Interfaces:**
- Consumes: `pendientesMacrosoft`, `declaracionesDelRango`, `bajarTxt`, `declararMacrosoft`, `mensajeError`.
- Produces: `export function MermaSobrante({ rango }: { rango: { desde: string; hasta: string } })`.

- [ ] **Step 1: Tests** (`mermaSobrante.test.tsx`, mocks de `../datosMacrosoft` y `../../lib/acciones`):
  - dos columnas con encabezado «Merma» y «Sobrante»; cada renglón muestra fecha de carga, «Envasado · lote …», código, descripción, unidades.
  - el botón «Descargar TXT de egreso» está deshabilitado sin tildes; al tildar dos dice «Descargar TXT de egreso (2)».
  - «Tildar todo» de Merma tilda solo los de Merma; vuelve a destildarlos.
  - descargar: `declararMacrosoft({tipo:'merma', ids:[…]})`, luego `bajarTxt(archivo, contenido)`, recarga pendientes y declaraciones; los renglones ya no están.
  - con `ok:false` (`NO_DISPONIBLE`): muestra el texto, **no** llama `bajarTxt`, recarga la lista.
  - «Declarados a Macrosoft»: fecha y hora, «Merma»/«Sobrante», «2 renglones», email; «Descargar de nuevo» llama `bajarTxt` con el `archivo` y `contenido` guardados y no llama `declararMacrosoft`.
  - sin pendientes: «No hay merma ni sobrante para declarar.»
  - `historial.test.tsx`: admin ve «Merma / Sobrante» a la derecha de «Pallets» y lo abre; encargada (`ModoPanelProvider` modo encargada) no lo ve.
- [ ] **Step 2: Correr** `npx vitest run src/panel/historial` → fallan.
- [ ] **Step 3: Implementar.** `MermaSobrante` carga ambas listas al montar y cuando cambia `rango`; se suscribe a realtime de `sobrantes_mermas` (mismo patrón de canal que `Comprobantes`/`useEnvioDrive`) para recargar; un descargando a la vez (botón deshabilitado mientras). En `Historial`, el botón va en el grupo «Documentos» después de «Pallets» solo si `useModoPanel().modo === 'admin'`; el `SelectorRango` se muestra también en `'macrosoft'`. Estilos con las clases existentes (`segmento`, `boton`, `boton-mini`, `tabla`) y lo mínimo nuevo en `historial.css` para las dos columnas.
- [ ] **Step 4: Correr** `npx vitest run src/panel/historial` y `npx tsc -b --noEmit` → verde.
- [ ] **Step 5: Commit** `feat(050): Historial › Merma / Sobrante con TXT para Macrosoft`.

### Task 4: Renglón declarado en la orden

**Files:**
- Modify: `src/panel/SobranteMermaOrden.tsx`, `src/panel/sobranteMermaOrden.test.tsx`

**Interfaces:**
- Consumes: `RenglonSM.declaracion_id`, `RenglonSM.declarado_at` (Task 2).

- [ ] **Step 1: Test**: un renglón con `declaracion_id` y `declarado_at: '2026-12-11T13:00:00Z'` muestra «Declarado a Macrosoft el 11/12» y no tiene «Corregir» ni «Borrar» para admin; uno sin `declaracion_id` los sigue teniendo. Con `declaracion_id` pero `declarado_at` null (encargada, sin permiso de lectura) muestra «Declarado a Macrosoft».
- [ ] **Step 2: Correr** `npx vitest run src/panel/sobranteMermaOrden.test.tsx` → falla.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** la suite entera `npx vitest run` y `npx tsc -b --noEmit` → verde.
- [ ] **Step 5: Commit** `feat(050): un renglón declarado a Macrosoft no se corrige ni se borra`.

### Después del plan (controlador, con el usuario)

Aplicar la 050 en Plataforma con OK del usuario, verificar (funciones, trigger, test en rollback), merge a main; el usuario hace push + deploy con `!`.
