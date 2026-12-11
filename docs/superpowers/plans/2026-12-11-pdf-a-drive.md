# PDF a Google Drive — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que los PDF originales (fórmula, envasado, fraccionado) y el comprobante final se guarden solos en la carpeta de Drive que corresponde, y que una corrección de una orden terminada reemplace el comprobante en Drive.

**Architecture:** la base anota pendientes en `produccion.drive_envios` con triggers; un hook del panel (admin y encargada) los toma con lease, arma el PDF (original del bucket o `armarComprobante`) y lo manda a la Edge Function `subir-drive`, que lo reenvía a un Apps Script que escribe en el Drive del usuario. Historial › Comprobantes muestra el estado.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía execute_sql), Supabase Edge Functions (Deno), Google Apps Script, React + TypeScript, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-pdf-a-drive-design.md`

## Global Constraints

- Carpetas (nombre → id de Drive), fijas: `FABRICACION` → `1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_`, `ENVASADO` → `1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz`, `FRACCIONADO` → `14orXq8yoJ4tREiUmE5kT73iNWdBwExo0`, `TERMINADAS` → `1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z`. Los ids viven solo en la Edge Function y en el Apps Script; la base y el front usan los nombres.
- «Terminada» = fabricación en `para_envasar` o `finalizada`; envasado y fraccionado en `finalizado`. «Cancelada» = `cancelada`/`cancelado`. Misma regla que `datosComprobante.ts`.
- Solo despachan panel (`es_panel()`) y encargada (`es_encargada()`). La tablet de planta y la DEMO no suben nada.
- La migración no siembra filas para lo existente («de ahora en adelante»).
- Las RPC de `produccion` devuelven `{ok:false, codigo, detalle}`, no lanzan errores de negocio.
- Lease de 5 minutos (el spec dice 2; se amplía para que un comprobante grande no se suba dos veces — Ruling del plan).
- Secretos de la Edge Function: `DRIVE_SCRIPT_URL`, `DRIVE_SCRIPT_CLAVE`. Nunca en el repo (repo público) ni en el front.
- `src/lib/database.types.ts` se edita a mano.
- Estilo: comillas simples, sin punto y coma, ancho 140. No reformatear archivos.
- Textos de interfaz en español rioplatense.
- Aplicar la migración a Plataforma (`iyqufnmpjkyfzspujwyf`), cargar secretos y desplegar la función solo con OK explícito del usuario.

## Review Focus

1. **Corrección durante una subida** → la fila queda pendiente y se vuelve a subir (versión). → Task 1 (`drive_listo` con versión vieja) y Task 3 (el bucle sigue tomando).
2. **Archivo borrado a mano en Drive** → el reemplazo falla y se crea uno nuevo con id nuevo. → Task 2 (Apps Script: fallback a crear; verificación manual en Task 5).
3. **Orden reabierta** (deja de estar terminada) → no se marca; al volver a terminar, sí. → Task 1.
4. **Panel de encargada** (no admin) → también despacha y puede leer el bucket. → Task 1 (RLS/RPC con encargada) y Task 3 (hook montado en modo encargada).
5. **Todas las órdenes del PDF canceladas** → no se crea el final. → Task 1.

---

### Task 1: Migración 048 — `drive_envios`, RPCs y triggers

**Files:**
- Create: `supabase/migrations/20261211000048_produccion_drive_envios.sql`
- Create: `supabase/tests/drive_envios.test.sql`

**Interfaces:**
- Produces (lo usa Task 3 y 4):
  - tabla `produccion.drive_envios(id uuid pk, clave text unique, clase text, carpeta text, documento_id uuid null, entidad text null, entidad_id uuid null, nombre text, pendiente boolean, version int, tomado_hasta timestamptz, drive_id text, drive_url text, subido_at timestamptz, intentos int, ultimo_error text, proximo_intento timestamptz, created_at timestamptz)`, en la publicación `supabase_realtime`; RLS: select para panel o encargada.
  - `produccion.drive_tomar() returns jsonb` → `{ok:true, envio: null | {id, clase, carpeta, documento_id, entidad, entidad_id, nombre, drive_id, version}}`.
  - `produccion.drive_listo(p_id uuid, p_version int, p_drive_id text, p_url text) returns jsonb`.
  - `produccion.drive_fallo(p_id uuid, p_error text) returns jsonb`.
  - `produccion.drive_reintentar(p_id uuid) returns jsonb` (pone `proximo_intento = now()`, `intentos = 0`).
  - `produccion.drive_puede() returns boolean` (`es_panel() or es_encargada()`; la usa la Edge Function).
  - Todas: `security definer`, `set search_path = ''`, sin permiso → `{ok:false, codigo:'NO_AUTORIZADO'}`; id inexistente → `{ok:false, codigo:'NO_ENCONTRADO'}`.

Reglas:
- Claves: `original:<documento_id>:<CARPETA>`, `final:doc:<documento_id>`, `final:<entidad>:<id>`.
- Original: trigger `after insert` en fabricaciones / envasados / fraccionados con `documento_id` no nulo → `insert … on conflict (clave) do nothing` con carpeta FABRICACION / ENVASADO / FRACCIONADO, `pendiente = true`, `version = 1`.
- `_drive_revisar_final(p_documento uuid, p_entidad text, p_id uuid)`: si `p_documento` no es nulo mira todas las órdenes de ese documento; si no, la orden sola. Si hay ≥1 no cancelada y todas las no canceladas están terminadas → upsert de la fila final (`TERMINADAS`) con `pendiente = true`, `version = version + 1`, `proximo_intento = now()`, `intentos = 0`. Si no, no hace nada.
- Triggers que llaman a `_drive_revisar_final` (`after insert or update or delete`, por fila, resolviendo la orden afectada): fabricaciones, envasados, fraccionados, participaciones, controles, fabricacion_mp, mp_sin_lote, sobrantes_mermas. Antes de escribir los triggers, leer `src/panel/comprobante/datosComprobante.ts` (`ordenesDe` y lo que llama) y agregar cualquier otra tabla que alimente el comprobante; anotarlo en el reporte.
- Nombres (función `_drive_nombre`): limpieza igual a `nombreArchivo` (sin tildes vía `translate`, `[^A-Za-z0-9-]+` → `-`). Original: `Fabricacion-<lote>-<fecha>.pdf` (documento `formula`) o `Envasado-<lote>-<fecha>.pdf` (documento `envasado`, en las dos carpetas). Final: `Comprobante-<Tipo>-<lote>-<fecha>.pdf` con Tipo `Fabricacion` (documento formula o fabricación suelta), `Envasado` (documento envasado con algún envasado, o envasado suelto), `Fraccionado` (documento solo con fraccionados, o fraccionado suelto). Lote: el del documento, o el de la orden. Fecha `YYYY-MM-DD`: `documentos.fecha`, si no `documentos.created_at`, si no el `inicio` de la orden, si no `current_date`. Un segmento nulo se omite (sin guiones dobles). El nombre se fija al crear la fila y no cambia.
- `drive_tomar`: la próxima fila con `pendiente and coalesce(tomado_hasta, '-infinity') < now() and proximo_intento <= now()` ordenada por `created_at`, `for update skip locked`; le pone `tomado_hasta = now() + interval '5 minutes'`.
- `drive_listo`: guarda `drive_id`, `drive_url`, `subido_at = now()`, limpia `tomado_hasta`, `ultimo_error`, `intentos = 0`; pone `pendiente = false` solo si `version = p_version`.
- `drive_fallo`: `intentos + 1`, `ultimo_error = left(p_error, 500)`, `proximo_intento = now() + least(power(2, intentos), 60) * interval '1 minute'` (con el `intentos` ya sumado), `tomado_hasta = null`.

- [ ] **Step 1: Escribir `drive_envios.test.sql`** (patrón de `asignaciones.test.sql`: `_tap`, `plan(N)`, roles con `set local request.jwt.claims`, fixtures de `_fixtures.sql`). Aserciones, con estos nombres:
  - `fórmula con documento: fila original FABRICACION pendiente` (clave `original:<doc>:FABRICACION`, nombre `Fabricacion-L-48-2026-12-01.pdf` con documento lote `L 48`, fecha `2026-12-01`).
  - `PDF mixto: dos originales, ENVASADO y FRACCIONADO, mismo nombre`.
  - `segunda orden del mismo documento no duplica el original`.
  - `sin final mientras quede una orden sin terminar`.
  - `al finalizar la última: final TERMINADAS pendiente, version 1` (nombre `Comprobante-Envasado-L-48-2026-12-01.pdf`).
  - `una cancelada no impide el final`; `todas canceladas: sin final`.
  - `orden sin documento: final final:envasado:<id> al finalizar`.
  - `drive_tomar devuelve la fila y pone lease`; `drive_tomar otra vez: no la devuelve (lease)`.
  - `drive_listo con la versión: pendiente false, guarda drive_id`.
  - `corrección (update de participaciones de una orden terminada): pendiente true, version 2`.
  - `drive_listo con versión vieja: guarda drive_id pero sigue pendiente`.
  - `reabrir (envasado vuelve a activo): no marca`; `al volver a finalizar: marca`.
  - `drive_fallo: intentos 1, error guardado, proximo_intento en el futuro, no se toma`.
  - `drive_reintentar: se puede tomar ya`.
  - `encargada (U_ENC) toma y marca listo`; `planta (U_TABLET) no toma: NO_AUTORIZADO`; `planta no lee drive_envios (0 filas)`.
  - `drive_puede: true panel, true encargada, false planta`.
- [ ] **Step 2: Correr el test contra Plataforma sin la migración** (bundle `begin;` + `_fixtures.sql` + test con cierre `do $z$ begin raise exception E'TAP\n%', … end $z$;`, como en 047) → falla (no existe la tabla).
- [ ] **Step 3: Escribir la migración 048** según las reglas de arriba. Agregar la tabla a `supabase_realtime`.
- [ ] **Step 4: Correr bundle `begin;` + migración + fixtures + test** → todas `ok`, y verificar después que `to_regclass('produccion.drive_envios')` es null (nada persistió).
- [ ] **Step 5: Commit** `feat(048): drive_envios — pendientes para subir PDF a Drive`.

### Task 2: Edge Function `subir-drive` y Apps Script

**Files:**
- Create: `supabase/functions/subir-drive/index.ts`
- Create: `supabase/functions/subir-drive/carpetas.ts` (mapa nombre → id y `validarPedido`)
- Create: `src/lib/driveCarpetas.test.ts` (importa `../../supabase/functions/subir-drive/carpetas.ts`; si vitest/tsconfig no lo permite, mover el test a `supabase/functions/subir-drive/carpetas.test.ts` e incluirlo en vitest)
- Create: `docs/drive/subir-drive.gs` (el script que pega el usuario)
- Create: `docs/drive/LEEME.md` (pasos de instalación del Apps Script)

**Interfaces:**
- Consumes: `produccion.drive_puede()` (Task 1).
- Produces: `POST /functions/v1/subir-drive` con JWT del usuario, cuerpo `{ carpeta: 'FABRICACION'|'ENVASADO'|'FRACCIONADO'|'TERMINADAS', nombre: string, drive_id: string | null, pdf: string /* base64 */ }` → `200 { ok: true, drive_id, url }` | `4xx/5xx { ok: false, error }`.
- `carpetas.ts`: `export const CARPETAS: Record<Carpeta, string>`, `export type Carpeta`, `export function validarPedido(x: unknown): { ok: true; pedido: Pedido } | { ok: false; error: string }` (carpeta conocida, nombre no vacío terminado en `.pdf`, pdf base64 no vacío, drive_id string o null).

- [ ] **Step 1: Test de `validarPedido`**: `acepta un pedido válido`, `rechaza carpeta desconocida`, `rechaza nombre sin .pdf`, `rechaza pdf vacío`, `CARPETAS tiene las cuatro con sus ids` (valores de Global Constraints).
- [ ] **Step 2: Correr** `npx vitest run <archivo>` → falla.
- [ ] **Step 3: `carpetas.ts`** (sin imports de Deno, para que vitest lo cargue).
- [ ] **Step 4: Correr** → pasa.
- [ ] **Step 5: `index.ts`** — sigue el estilo de `enviar-push`: `Deno.serve`, solo POST; cliente supabase con `SUPABASE_URL` + `SUPABASE_ANON_KEY` y el header `Authorization` del pedido, `db: { schema: 'produccion' }`; `rpc('drive_puede')` ≠ true → 403; `validarPedido`; faltan secretos → 500 `falta DRIVE_SCRIPT_URL`; `fetch(DRIVE_SCRIPT_URL, { method: 'POST', body: JSON.stringify({ clave, carpeta: CARPETAS[c], nombre, drive_id, pdf }) })` (Apps Script redirige: `redirect: 'follow'`); respuesta del script `{ok, id, url}` → `{ok:true, drive_id:id, url}`; otra cosa → 502 con el error. CORS: responder `OPTIONS` y poner `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Headers: authorization, x-client-info, apikey, content-type`. Comentario de cabecera: qué hace, secretos, `verify_jwt = true`.
- [ ] **Step 6: `docs/drive/subir-drive.gs`**: `const CARPETAS_OK = [los cuatro ids]`; `doPost(e)`: parsea JSON; `clave !== PropertiesService.getScriptProperties().getProperty('CLAVE')` → `{ok:false, error:'clave'}`; carpeta fuera de `CARPETAS_OK` → error; `blob = Utilities.newBlob(Utilities.base64Decode(pdf), 'application/pdf', nombre)`; si `drive_id`: `try { Drive.Files.update({}, drive_id, blob); return {ok, id: drive_id, url} } catch { /* borrado: sigue a crear */ }`; crear: `DriveApp.getFolderById(carpeta).createFile(blob)` → `{ok, id, url: file.getUrl()}`. Respuesta con `ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON)`.
- [ ] **Step 7: `docs/drive/LEEME.md`**: pasos numerados para el usuario — script.google.com › Nuevo proyecto › pegar el código › Servicios › agregar «Drive API» › Configuración del proyecto › Propiedades del script › `CLAVE` = (la que se le pasa) › Implementar › Nueva implementación › Aplicación web › Ejecutar como «Yo» · Quién tiene acceso «Cualquier usuario» › Autorizar › copiar la URL.
- [ ] **Step 8: `npx tsc -b --noEmit` y vitest del archivo** → ok. Commit `feat(drive): Edge Function subir-drive y Apps Script`.

### Task 3: Despacho en el panel — `envioDrive` + `useEnvioDrive`

**Files:**
- Modify: `src/lib/database.types.ts` (tabla `drive_envios`, funciones `drive_tomar`, `drive_listo`, `drive_fallo`, `drive_reintentar`, `drive_puede`)
- Create: `src/panel/drive/datosDrive.ts`
- Create: `src/panel/drive/envioDrive.ts`
- Create: `src/panel/drive/envioDrive.test.ts`
- Create: `src/panel/drive/useEnvioDrive.ts`
- Modify: `src/panel/PanelApp.tsx` (montar `useEnvioDrive(!demo)`)
- Test: `src/panel/PanelApp.test.tsx` (agregar caso)

**Interfaces:**
- Consumes: RPCs de Task 1; Edge Function de Task 2; `armarComprobante(ref)` y `RefComprobante` de `src/panel/comprobante`.
- Produces:
  - `datosDrive.ts`: `type Envio = { id: string; clase: 'original' | 'final'; carpeta: string; documento_id: string | null; entidad: 'fabricacion' | 'envasado' | 'fraccionado' | null; entidad_id: string | null; nombre: string; drive_id: string | null; version: number }`; `tomar(): Promise<Envio | null>`; `listo(e: Envio, r: { drive_id: string; url: string }): Promise<void>`; `fallo(id: string, error: string): Promise<void>`; `reintentar(id: string): Promise<void>`; `subir(e: Envio, pdf: Uint8Array): Promise<{ drive_id: string; url: string }>` (base64 + `supabase.functions.invoke('subir-drive', { body })`; error → throw `Error` con el texto); `bytesDe(e: Envio): Promise<Uint8Array>` (original: `documentos.ruta` → `storage.from('comprobantes').download`; final: `armarComprobante(e.documento_id ? { documentoId } : { entidad, id: entidad_id }).bytes`); `estadosDrive(claves: string[]): Promise<Map<string, EstadoDrive>>` con `type EstadoDrive = { pendiente: boolean; drive_url: string | null; ultimo_error: string | null; id: string }`.
  - `envioDrive.ts`: `procesarPendientes(dep: { tomar; bytesDe; subir; listo; fallo }, sigue: () => boolean): Promise<number>` — bucle: `tomar` → null corta; si no `bytesDe` → `subir` → `listo`; cualquier throw → `fallo(id, mensaje)` y sigue con la próxima; corta cuando `sigue()` es false; devuelve cuántas subió. Tope de 50 por llamada.
  - `useEnvioDrive(activo: boolean): void` — si `activo`: corre `procesarPendientes` al montar, cada 5 minutos y con `useCambios(['drive_envios'], …)`; nunca dos corridas a la vez en la pestaña (si llega un aviso durante una corrida, se repite al terminar); al desmontar `sigue()` pasa a false.
  - `claveFinal(ref: RefComprobante): string` en `datosDrive.ts` (`final:doc:<id>` o `final:<entidad>:<id>`) para Task 4.

- [ ] **Step 1: Tests de `procesarPendientes`** (dependencias falsas): `sube dos pendientes y marca listo con su versión`, `error al armar: fallo con el mensaje y sigue con la próxima`, `error al subir: fallo, no listo`, `sin pendientes: no sube nada (0)`, `corta cuando sigue() es false`, `tope de 50`. Y de `claveFinal`: `final:doc:<id>` y `final:envasado:<id>`.
- [ ] **Step 2: Correr** → falla.
- [ ] **Step 3: Implementar** `datosDrive.ts`, `envioDrive.ts`, tipos en `database.types.ts`.
- [ ] **Step 4: Correr** → pasa.
- [ ] **Step 5: `useEnvioDrive` + montaje en `PanelApp`** (en admin y en encargada; no con `demo`). Test en `PanelApp.test.tsx`: `en demo no toma pendientes de Drive` (mock de `datosDrive.tomar` no llamado) y `en el panel toma pendientes de Drive al abrir` (llamado).
- [ ] **Step 6: `npx tsc -b --noEmit`, `npx vitest run`** → todo pasa. Commit `feat(drive): el panel sube los pendientes a Drive`.

### Task 4: Estado en Historial › Comprobantes

**Files:**
- Modify: `src/panel/historial/Comprobantes.tsx`
- Modify: `src/panel/historial/comprobantes.test.tsx`
- Modify: el CSS de la tabla de comprobantes (el que define `.comprobante-estado`) para `.drive-estado`

**Interfaces:**
- Consumes: `estadosDrive`, `reintentar`, `claveFinal` (Task 3).

- [ ] **Step 1: Tests**: columna «Drive»: `subido: enlace «En Drive» a drive_url (target _blank)`, `pendiente: «Pendiente»`, `con error: «Error» con el texto en title y botón «Reintentar» que llama a reintentar(id) y pasa a «Pendiente»`, `sin fila: «—»`, `en demo no consulta estados`.
- [ ] **Step 2: Correr** → falla.
- [ ] **Step 3: Implementar**: tras `listarComprobantes`, `estadosDrive(filas.map(f => claveFinal(f.ref)))` (fuera de demo; si falla, la columna queda «—» sin romper la tabla); recarga con `useCambios(['drive_envios'], …)`. Columna «Drive» después de «Estado».
- [ ] **Step 4: Correr** `npx vitest run src/panel/historial` → pasa; `npx tsc -b --noEmit` ok. Commit `feat(drive): estado en Drive en Historial › Comprobantes`.

### Task 5: Puesta en marcha (controlador + usuario)

- [ ] **Step 1:** suite completa (`npx tsc -b --noEmit`, `npx vitest run`, `npx playwright test`, `npx oxlint`) en la rama.
- [ ] **Step 2:** pedir al usuario que instale el Apps Script con `docs/drive/LEEME.md` y una clave generada (`openssl rand -hex 24`), y que pase la URL de la aplicación web.
- [ ] **Step 3:** con OK del usuario: cargar secretos `DRIVE_SCRIPT_URL` y `DRIVE_SCRIPT_CLAVE` (`create_edge_function_secret`), desplegar `subir-drive` con `verify_jwt = true` (`deploy_edge_function`), aplicar 048 (`apply_migration`) y verificar objetos + correr `drive_envios.test.sql` contra la base migrada (sin la migración en el bundle).
- [ ] **Step 4:** prueba real: desde el panel publicado (o local contra Plataforma), cargar un PDF de prueba que el usuario indique → aparece en la carpeta; corregir una orden terminada → se reemplaza (mismo id, versión nueva en Drive); borrar el archivo en Drive y corregir → se crea uno nuevo.
- [ ] **Step 5:** merge a main y publicar (el usuario corre push y deploy con `!`).
