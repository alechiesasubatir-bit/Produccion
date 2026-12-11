# Merma / Sobrante → TXT para Macrosoft — diseño

Fecha: 2026-12-11 · Migración 050

## Para qué

Los renglones de merma y sobrante que se cargan en las órdenes de envasado y fraccionado (042) se declaran en
Macrosoft importando un TXT. Hoy ese TXT se arma a mano. Esta vista lo arma desde ProdControl y lleva la cuenta de
qué ya se declaró, para que nada se declare dos veces ni quede sin declarar.

## Decisiones del usuario

- Botón **«Merma / Sobrante»** en Historial, a la derecha de «Pallets». **Solo admin** (panel); la encargada no lo ve.
- Dos columnas: **Merma** y **Sobrante**, con **todos los pendientes** (sin el rango de fechas). Se tilda renglón por
  renglón o «Tildar todo».
- Formato del TXT (de los archivos de ejemplo del usuario):
  - Egreso (merma): `código,-unidades` → `212205,-3`
  - Ingreso (sobrante): `código, unidades` (coma y un espacio) → `212205, 3`
  - Una línea **por renglón** (un código repetido no se suma). Solo el código del artículo, **sin consumibles**.
  - Fin de línea CRLF, sin fin de línea después de la última, sin BOM.
- Nombre: `STOCK_dd-mm-aaaa_EGRESO.txt` / `STOCK_dd-mm-aaaa_INGRESO.txt` con la fecha de la declaración
  (America/Montevideo). Dos declaraciones del mismo tipo el mismo día dan el mismo nombre; el navegador numera la copia.
- Al descargar, los renglones tildados pasan a **«Declarados a Macrosoft»** con fecha y salen de las columnas.
- Lo declarado **no vuelve a pendiente**.

## Base (050)

- Tabla `produccion.declaraciones_macrosoft`: `id uuid pk`, `tipo text check (merma|sobrante)`,
  `declarado_at timestamptz default now()`, `declarado_por uuid → auth.users`, `archivo text`, `contenido text`
  (el TXT exacto), `renglones int`. RLS: select solo `es_panel()`. Sin escritura directa.
- `produccion.sobrantes_mermas.declaracion_id uuid null → declaraciones_macrosoft(id)`, con índice parcial de
  pendientes (`where declaracion_id is null`).
- RPC `declarar_macrosoft(p_tipo text, p_ids uuid[]) returns jsonb`:
  - Solo `es_panel()`; si no, `NO_AUTORIZADO`.
  - `p_tipo` merma|sobrante y `p_ids` no vacío y sin repetidos; si no, `DATOS_INVALIDOS`.
  - Bloquea los renglones (`for update`). Si alguno no existe, es de otro tipo, ya está declarado o su orden está
    cancelada → `NO_DISPONIBLE` y no declara nada (todo o nada).
  - Arma el contenido en la base (una sola fuente del formato), ordenado por `cargado_at, id`; inserta la declaración,
    marca los renglones y devuelve `{ok:true, id, archivo, contenido}`.
  - Registra un evento por orden afectada (`accion 'editar'`, `datos.declarado_macrosoft {tipo, id, renglones}`).
- `editar_sobrante_merma` y `borrar_sobrante_merma` devuelven `YA_DECLARADO` para un renglón declarado.
- El trigger de Drive de `sobrantes_mermas` (048) **ignora** un cambio que solo toca `declaracion_id`: declarar no
  cambia el comprobante y no debe volver a subirlo.
- Pendiente = `declaracion_id is null` y la orden no está cancelada (`envasados.estado <> 'cancelado'`,
  `fraccionados.estado <> 'cancelado'`).

## Panel

- `Historial`: vista nueva `'macrosoft'`, botón «Merma / Sobrante» después de «Pallets», solo si el usuario es panel
  (no encargada).
- Componente `MermaSobrante` (src/panel/historial/):
  - Arriba, dos columnas (Merma | Sobrante). Cada renglón: casilla, fecha de carga, orden (tipo y lote), código,
    descripción, unidades. «Tildar todo» por columna. Botón «Descargar TXT de egreso» / «Descargar TXT de ingreso»,
    deshabilitado sin renglones tildados; muestra cuántos van.
  - Descargar: llama a `declarar_macrosoft`; si `ok`, baja `contenido` como `archivo` (Blob `text/plain`) y recarga;
    si no, muestra el error y no baja nada. Los renglones nunca quedan declarados sin que el TXT se haya generado.
  - Abajo, «Declarados a Macrosoft»: declaraciones del rango de Historial (más nuevas primero) con fecha y hora,
    Merma/Sobrante, cantidad de renglones, quién, y «Descargar de nuevo» (baja el `contenido` guardado).
  - Se recarga con realtime de `sobrantes_mermas`.
- `SobranteMermaOrden`: un renglón declarado muestra «Declarado a Macrosoft el dd/mm» y no ofrece editar ni borrar.
- `errores.ts`: `YA_DECLARADO` → «Ya está declarado a Macrosoft»; `NO_DISPONIBLE` → «Algún renglón ya no está
  pendiente; se actualizó la lista».
- La demo no tiene Historial: no cambia.

## Pruebas

- pgTAP: formato exacto de los dos TXT (CRLF, sin fin de línea final, espacio solo en ingreso), nombre con la fecha,
  todo o nada, otro tipo / ya declarado / orden cancelada → `NO_DISPONIBLE`, encargada → `NO_AUTORIZADO`, editar y
  borrar declarado → `YA_DECLARADO`, declarar no crea ni re-marca envíos de Drive.
- Vitest: columnas y tildes, «Tildar todo», descarga (nombre y contenido del Blob) y que el renglón desaparece, error
  sin descarga, «Descargar de nuevo», botón oculto para encargada, renglón declarado sin editar/borrar en la orden.
