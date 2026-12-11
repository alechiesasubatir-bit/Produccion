# PDF a Google Drive — diseño

Fecha: 2026-12-11 · Estado: aprobado en chat, a revisar por escrito

## Qué se quiere

Los PDF de producción se guardan solos en la carpeta de Drive **PRODUCCION COMPROBANTES**
(`1_OoUr71haP3fz-slJA-l1NEAPpvBTuRn`, de la cuenta del usuario), en la subcarpeta que corresponde:

| Subcarpeta  | Id                                  | Qué va |
|-------------|-------------------------------------|--------|
| FABRICACION | `1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_` | PDF original de fórmula cargado |
| ENVASADO    | `1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz` | PDF original de envasado que creó al menos un envasado |
| FRACCIONADO | `14orXq8yoJ4tREiUmE5kT73iNWdBwExo0` | PDF original de envasado que creó al menos un fraccionado |
| TERMINADAS  | `1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z` | Comprobante final (el de Historial › Comprobantes) |

Decisiones del usuario:
- **PDF final** = el comprobante de Historial › Comprobantes, cuando terminan todas las órdenes (no canceladas) de
  ese PDF, o la orden si se creó sin PDF. «Terminada» es la misma regla que ya usa el comprobante: fabricación en
  `para_envasar` o `finalizada`; envasado y fraccionado en `finalizado`.
- **PDF mixto** (envasados y fraccionados): el original va a ENVASADO y a FRACCIONADO.
- **Solo de ahora en adelante**: no se suben los PDF anteriores a la publicación.
- **Corrección**: si cambia algo de una orden ya terminada, el comprobante se vuelve a armar y **reemplaza el mismo
  archivo** de Drive (mismo nombre y enlace; Drive guarda las versiones anteriores). Varios cambios seguidos → una
  subida con el último estado. Si la orden se reabre, el archivo queda como estaba hasta que vuelva a terminar.
  El original nunca se vuelve a subir.
- Las operarias no usan dispositivos: quien despacha es el panel de admin o de encargada.

Fuera de alcance: los PDF anteriores, la demo (no sube nada), borrar de Drive lo cancelado, mover archivos.

## Restricciones que deciden la forma

1. El comprobante se arma **en el navegador** (`armarComprobante`: pdf.js lee el original, pdf-lib estampa). No se
   porta al servidor: duplicaría la parte más delicada y el PDF de Drive podría diferir del que muestra la app.
2. Google no deja a una cuenta de servicio guardar en el «Mi unidad» de una persona (no tiene cuota). Se escribe
   **como el usuario**, con un Google Apps Script publicado como aplicación web que corre con su cuenta.

## Arquitectura

```
base (triggers) ──► produccion.drive_envios (pendientes)
                          │  realtime + al abrir el panel
                          ▼
panel admin/encargada: toma un pendiente (lease) ─► arma el PDF ─► Edge Function subir-drive ─► Apps Script ─► Drive
                          ◄──────────────── marca subido (drive_id, url) o error ◄───────────────┘
```

### 1. Lista de pendientes: `produccion.drive_envios` (migración 048)

Una fila por archivo de Drive:

- `id uuid pk`, `clave text unique` — `original:<documento_id>:<carpeta>` · `final:doc:<documento_id>` ·
  `final:<entidad>:<id>` (orden sin PDF).
- `clase` (`original` | `final`), `carpeta` (`FABRICACION` | `ENVASADO` | `FRACCIONADO` | `TERMINADAS`).
- `documento_id uuid null` (fk documentos), `entidad text null`, `entidad_id uuid null`.
- `nombre text` — nombre del archivo, fijado al crear la fila.
- `pendiente boolean` — hay que subir (o volver a subir); `version int` — sube con cada marca de pendiente.
- `tomado_hasta timestamptz null` — lease: un panel la tomó y nadie más la toma hasta ese momento (5 min).
- `drive_id text null`, `drive_url text null`, `subido_at timestamptz null`.
- `intentos int`, `ultimo_error text null`, `proximo_intento timestamptz` (espera creciente tras error).

RLS: leen panel y encargada. Nadie escribe directo; solo RPCs `security definer`:

- `drive_tomar() → fila | null` — la próxima `pendiente`, sin lease vigente y con `proximo_intento <= now()`;
  le pone `tomado_hasta = now() + 5 min`. `for update skip locked`, así dos paneles no toman la misma.
- `drive_listo(p_id, p_drive_id, p_url)` — `pendiente = false`, guarda id/url, `subido_at`, limpia error y lease.
  Si mientras subía la fila se volvió a marcar pendiente (una corrección), queda pendiente: se compara un
  contador `version` que sube con cada marca (la toma devuelve la versión; `drive_listo` solo apaga si coincide).
- `drive_fallo(p_id, p_error)` — `intentos + 1`, `ultimo_error`, `proximo_intento = now() + least(2^intentos, 60) min`,
  libera el lease.

Se llenan con triggers:

- **Original**: al insertar una fabricación / envasado / fraccionado con `documento_id`, se agrega (si no existe)
  `original:<doc>:FABRICACION|ENVASADO|FRACCIONADO`. Así un PDF mixto da dos filas.
- **Final**: `_drive_revisar_final(documento_id | entidad+id)` — si todas las órdenes no canceladas están terminadas
  (y hay al menos una), upsert de la fila final con `pendiente = true` y `version + 1`; si no, no toca nada. Se llama
  desde triggers de las tablas que alimentan el comprobante: fabricaciones, envasados, fraccionados,
  participaciones, controles, fabricacion_mp, mp_sin_lote, sobrantes_mermas (y la tabla de cantidades por persona
  si es otra; el plan las confirma contra `cargarComprobante`). Un cambio en una orden terminada vuelve a marcar
  pendiente → reemplazo. Todas canceladas → no se sube nada.
- Solo para lo creado desde la publicación: la migración no siembra filas para lo existente. Una orden vieja que
  se corrija o termine después **sí** genera su final (es «de ahora en adelante» por evento).

Nombres:
- Original: `Fabricacion-<lote>-<fecha>.pdf`, `Envasado-<lote>-<fecha>.pdf` (lote y fecha del documento; fecha de
  carga si falta). El mismo archivo en ENVASADO y FRACCIONADO lleva el mismo nombre.
- Final: el de la descarga actual (`nombreArchivo`) con la fecha del comprobante: `Comprobante-Envasado-L5678-2026-12-11.pdf`.
- Se limpian igual que `nombreArchivo` (sin tildes ni símbolos).

### 2. Despacho en el panel: `useEnvioDrive`

Montado una vez en el panel (admin y encargada; no en la tablet ni en la demo):
- Al montar, cada 5 minutos y al llegar un cambio de `drive_envios` por realtime: bucle `drive_tomar` → procesar →
  hasta que no haya pendientes. Uno a la vez; se corta al desmontar.
- Original: baja `documentos.ruta` del bucket `comprobantes`. Final: `armarComprobante(ref)` (el mismo que
  Historial). Luego llama a la Edge Function con `{ id, carpeta, nombre, drive_id, pdf(base64) }`.
- Éxito → `drive_listo`. Error → `drive_fallo`. Nada de avisos invasivos: el estado se ve en Historial.

### 3. Edge Function `subir-drive`

- Autenticada con el JWT del usuario (`verify_jwt = true`); verifica que sea panel o encargada.
- Traduce `carpeta` al id de Drive (tabla fija en la función, la de arriba) y reenvía al Apps Script con la clave
  compartida. Secretos: `DRIVE_SCRIPT_URL`, `DRIVE_SCRIPT_CLAVE`. El navegador nunca ve ninguno de los dos.
- Devuelve `{ ok, drive_id, url }` o `{ ok: false, error }`.
- El pedido lleva también `envio` (id de la fila): el script marca el archivo con la propiedad privada `envio` (Drive API v2) y, si no
  tiene `drive_id`, primero busca un archivo con esa marca en la carpeta y lo reemplaza — así una subida que se
  completó pero no quedó registrada no deja un duplicado.

### 4. Apps Script (lo pega el usuario en script.google.com, una vez)

`doPost(e)`: valida la clave; si viene `drive_id`, reemplaza el contenido de ese archivo (servicio avanzado Drive,
`Drive.Files.update`); si no, crea el archivo en la carpeta. Solo acepta las cuatro carpetas de arriba. Devuelve
`{ ok, id, url }`. Publicado como aplicación web «ejecutar como: yo», «acceso: cualquiera» (lo protege la clave).
El plan incluye el código completo y los pasos, uno por uno.

### 5. Historial › Comprobantes

Cada fila muestra el estado en Drive: «En Drive» con enlace al archivo, «Pendiente», o «Error: …» con «Reintentar»
(pone `proximo_intento = now()`). Para los originales no hay pantalla: se ven en Drive.

## Errores

- Sin internet / Drive caído / script mal configurado → `drive_fallo`, reintento con espera creciente (máx. 1 h).
- Panel cerrado a mitad de subida → el lease vence a los 5 min y otro panel (o el mismo al reabrir) la retoma.
- Archivo de Drive borrado a mano → el reemplazo falla «no existe»: se crea uno nuevo y se guarda el id nuevo.
- Original que no se puede bajar del bucket → error visible, reintento.
- Doble panel → `skip locked` + lease: nunca dos subidas del mismo pendiente a la vez.

## Pruebas

- pgTAP (`drive_envios.test.sql`): filas de originales (fórmula, envasado, mixto → 2), final al terminar la última,
  canceladas no cuentan, todas canceladas no sube, corrección re-marca, reabrir no marca, toma con lease y skip
  locked, `drive_listo` respeta la versión, `drive_fallo` con espera, RLS (planta no lee ni toma).
- Vitest: nombres de archivo, el bucle de `useEnvioDrive` (toma → arma → sube → listo; error → fallo; corta al
  desmontar; no corre en demo ni en planta), estado en Comprobantes.
- Edge Function: prueba manual con el script real antes de publicar (subida, reemplazo, clave inválida).

## Puesta en marcha

1. El usuario crea el Apps Script con el código del plan y lo publica; pasa la URL.
2. Se cargan los secretos `DRIVE_SCRIPT_URL` y `DRIVE_SCRIPT_CLAVE` y se despliega `subir-drive`.
3. Se aplica la 048 (con OK del usuario) y se publica la app.
