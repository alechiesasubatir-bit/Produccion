# Liberación aprobada por personas habilitadas, con firma — diseño

Fecha: 2026-12-08 · Migración: 037

## Objetivo

Que la aprobación (o el rechazo) de la liberación de una fabricación la hagan **solo** las personas
habilitadas —algunos administradores y las encargadas—, avisadas al instante en Alertas, y que la
aprobación lleve la **imagen de su firma** en el Comprobante de Producción.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Reparto | La **fabricante carga** los parámetros en la tablet; **admin/encargada aprueban o rechazan** |
| Firma | **JPG** de la firma de cada persona habilitada, cargado en Configuración; va en el PDF final |
| Habilitadas | Algunos administradores y las encargadas (las que tienen firma cargada) |
| Aviso | Alerta al panel principal y Alertas, para admin y encargadas |

## 1. Base (migración 037)

### 1.1 Firmas

- Tabla `produccion.firmas`: `id`, `perfil_id uuid` (usuario del panel, `auth.users`) **o**
  `empleado_id uuid` (encargada, `produccion.operarias`) — exactamente uno —, `nombre text` (el que se
  imprime), `archivo text` (ruta en el bucket), `activo boolean`, `actualizada_at`. Únicos por persona.
- Bucket privado `firmas`. Cada carga es un archivo nuevo (`<firma_id>/<timestamp>.jpg|png`); los viejos
  no se borran (las liberaciones pasadas apuntan a su archivo).
- Lectura (tabla y bucket): `es_panel() or es_encargada()`. Escritura: solo `es_panel()`.
- RPC `guardar_firma(p_perfil uuid, p_empleado uuid, p_nombre text, p_archivo text) returns jsonb` (alta o
  reemplazo, `es_panel`), `quitar_firma(p_id uuid)` (marca `activo = false`).
- Una persona está **habilitada** si tiene una firma activa: el panel por `perfil_id = auth.uid()`; la
  tablet de encargadas por `empleado_id = p_registra` (encargada activa).

### 1.2 Controles

- `controles.resultado` admite `'pendiente'`. Columnas nuevas: `cargado_empleado uuid` (quien envió los
  parámetros desde la tablet), `firma_archivo text` (copia de la ruta de la firma al aprobar),
  `resuelto_at timestamptz`, `motivo text` (rechazo). `firmado_nombre` pasa a nullable; el check de firma
  queda: `resultado = 'pendiente'` → sin firmante; si no, exactamente uno.
- **`enviar_parametros(p_fab_id, p_ph, p_densidad, p_viscosidad, p_perfume_ok, p_perfume_comentario,
  p_visual_ok, p_visual_comentario, p_observaciones, p_con_parametros, p_empleado)`** — tablet de planta:
  fabricación en `en_control`; `p_empleado` fabricante activa. Crea el control `pendiente` del intento
  actual o reemplaza los valores del pendiente que ya hay. Crea la alerta `liberar`.
  Errores: `TRANSICION_INVALIDA`, `OPERARIA_INACTIVA`, `ROL_NO_PERMITIDO`.
- **`registrar_control`** (se parchea, misma firma + `p_registra uuid default null` al final): solo
  `es_panel()` o `es_encargada()`; la persona (panel: `auth.uid()`; encargada: `p_registra`) tiene que
  estar **habilitada** → si no, `SIN_FIRMA`. Desde la tablet de planta → `ROL_NO_PERMITIDO`.
  Si hay un pendiente del intento actual lo resuelve (con los valores que mande el panel, que pueden
  corregir los cargados); si no, crea el control resuelto (carga y aprueba en un paso). Guarda firmante,
  `firma_archivo`, `resuelto_at`, `motivo`. Aprobar → `para_envasar`; rechazar → `fabricando` (como hoy;
  `MOTIVO_REQUERIDO` si rechaza sin motivo). Borra la alerta `liberar`.
- Alerta nueva `liberar` (`entidad = 'fabricacion'`): «Lavandina · lote L-001 · tanque T-01: lista para
  liberar.» Se crea aunque haya Pausa General. Push: «Lista para liberar».
- `sin_control` (más de 1 h en `en_control`) sigue igual.

## 2. Front

- **Tablet de planta**: el diálogo de parámetros termina en **«Enviar a liberación»** (sin Aprobar/Rechazar);
  la tarjeta queda «Esperando liberación» hasta que la resuelvan.
- **Configuración → Firmas** (solo administrador): lista de habilitadas (nombre, de quién es, vista previa),
  **Agregar** (elegir usuario del panel o encargada, nombre a imprimir, subir JPG/PNG ≤ 1 MB), **Cambiar
  imagen**, **Quitar**.
- **Panel / encargada**: `DialogoControl` muestra los parámetros enviados (editables) y Aprobar / Rechazar
  (con motivo). Sin firma cargada: los botones no están y dice «Para liberar necesitás tu firma cargada en
  Configuración → Firmas». La encargada firma con quien eligió en «¿Quién sos?».
- **Alertas**: `liberar` con botón **«Liberar»** que abre la fabricación en el Flujo con el diálogo.
- **Flujo**: chip «Esperando liberación» en la tarjeta si hay alerta `liberar` de esa fabricación.
- **Comprobante de Producción**: en el renglón «Firma:» del control, la imagen de la firma (escalada al
  alto del renglón) con nombre y fecha/hora debajo; en el formato armado, igual. Controles viejos sin
  `firma_archivo`: el nombre, como hoy.

## 3. Errores

| Código | Cuándo | Mensaje |
| --- | --- | --- |
| `SIN_FIRMA` | aprobar/rechazar sin firma activa | «Para liberar necesitás tu firma cargada en Configuración → Firmas.» |
| `ROL_NO_PERMITIDO` | la tablet de planta intenta resolver | (el actual) |

## 4. Pruebas

- **SQL**: enviar_parametros (fabricante, no operaria, estado distinto); pendiente reemplazable;
  alerta `liberar` creada y borrada al resolver; registrar_control: panel con/sin firma, encargada
  con/sin `p_registra`/firma, planta rechazado; aprobar/rechazar mueven el estado; `firma_archivo` guardado;
  rechazo sin motivo; carga y aprobación en un paso sin pendiente; RLS de `firmas` y del bucket.
- **Vitest**: Configuración → Firmas; diálogo de la tablet (solo Enviar); DialogoControl con/sin firma;
  Alertas «Liberar»; chip en el Flujo; comprobante con imagen de firma (domain + generarPdf).

## 5. Fuera de alcance

Firma electrónica con certificado; PIN; firmas en otros documentos; migrar las liberaciones viejas.
