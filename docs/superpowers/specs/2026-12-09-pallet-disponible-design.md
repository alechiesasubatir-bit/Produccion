# Pallet disponible — diseño

Fecha: 2026-12-09 · Migración: 039

## Objetivo

Que administradores y encargadas declaren, en un envasado o fraccionado, que hay un **pallet disponible**
(con sus unidades), que eso se avise en el panel y en Alertas, y que alguien lo marque **retirado**.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Quién declara y retira | Administradores y encargadas |
| Cuándo | Con la orden en marcha, en pausa o terminada; varias veces (cada pallet, una declaración) |
| Unidades vs orden | Si la suma de pallets supera las unidades de la orden: **aviso, no bloquea** |
| Cierre | El aviso queda hasta que alguien toca **«Retirado»** |
| Editar unidades | Solo el **administrador** (la encargada no) |
| Etiqueta | Cada pallet genera una **etiqueta de 10 × 10 cm** (etiquetadora) con producto/presentación, lote y unidades; queda en el **Historial** de ese lote para reimprimirla |
| DEMO | **No se toca**: en la DEMO no aparece nada de pallets |
| Botón | **Opción C**: pallet quieto que da un saltito cada tanto, con globo naranja; bidones si el producto es líquido, cajas si es polvo o unidades |

## 1. Base (migración 039)

- Tabla `produccion.pallets`: `id`, `entidad` (`envasado` \| `fraccionado`), `entidad_id`, `numero int` (1, 2, 3… por
  orden, para la etiqueta «Pallet Nº 2»), `unidades int > 0`,
  `declarado_por uuid` (usuario), `declarado_empleado uuid` (encargada), `declarado_at`, `retirado_at`,
  `retirado_por uuid`, `retirado_empleado uuid`. Índice por (`entidad`, `entidad_id`) y por pendientes
  (`retirado_at is null`). RLS: lectura para `es_panel() or es_encargada()`; escritura solo por RPC.
  En Realtime.
- `declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null) returns jsonb`:
  panel o encargada (con `p_registra` encargada activa, si no `NO_AUTORIZADO`); la orden existe y está en
  `activo`, `pausado` o `finalizado` (si no `TRANSICION_INVALIDA`); `p_unidades > 0` (`DATOS_INVALIDOS`).
  Inserta el pallet, actualiza la alerta y devuelve `{ok, id, suma, cantidad_orden}`.
- `retirar_pallet(p_id uuid, p_registra uuid default null) returns jsonb`: mismos permisos; si ya estaba
  retirado → `SIN_CAMBIOS`. Marca retirado y actualiza la alerta.
- `editar_pallet(p_id uuid, p_unidades int) returns jsonb`: **solo `es_panel()`** (la encargada →
  `NO_AUTORIZADO`); `p_unidades > 0`. Cambia las unidades (pendiente o retirado), deja un evento `editar` en
  la orden con `{"pallet": {numero, antes, despues}}` y actualiza la alerta si estaba pendiente.
- Alerta nueva `pallet` (`entidad` = la de la orden, `entidad_id` = la orden): una por orden, con los
  pendientes: «Pallet disponible: Lavandina 5 L · lote 135 · 2 pallets (240 u).» Se actualiza al declarar
  o retirar (vuelve a «sin leer» al declarar uno nuevo) y se borra cuando no quedan pendientes. Se crea aunque
  haya Pausa General. Push: «Pallet disponible».
- Vista `v_pallets_pendientes` (o consulta directa) con lo necesario para el front: pallet, orden, producto,
  presentación, lote, unidades, `producto_tipo`, quién y cuándo declaró.

## 2. Front

- **Botón «Pallet disponible»** (componente `BotonPallet`, SVG + CSS, opción C): bidones si
  `producto_tipo` es líquido o denso; cajas si es polvo o la presentación se cuenta en unidades. Respeta
  «reducir movimiento».
- **Detalle de envasado/fraccionado** (`DetalleFlujo`) y filas del **detalle de un lote** (`TarjetaLote`):
  el botón para admin y encargada con la orden activa, en pausa o terminada → diálogo «¿Cuántas unidades
  tiene el pallet?» (entero > 0). Si la suma con los ya declarados supera la cantidad de la orden, aviso
  «Suman X u y la orden es de Y u» con «Declarar igual». La encargada firma con quien eligió en «¿Quién sos?».
- **Pallets de la orden**: en el detalle, lista con número, unidades, quién y cuándo, estado (pendiente o
  retirado), «Retirado» (pendientes), «Editar unidades» (solo administrador) y «Etiqueta».
- **Etiqueta 10 × 10 cm** (`domain/etiquetaPallet.ts` arma los datos; `generarEtiquetaPallet` la dibuja con
  pdf-lib): producto y presentación (o la descripción de la orden), **lote**, **unidades** en grande,
  «Pallet Nº N», fecha y hora de la declaración, y si es envasado o fraccionado. Se abre para imprimir al
  declarar el pallet y se reimprime desde el detalle de la orden y desde el Historial.
- **Historial**: la ficha de la orden (`FichaOrden`) suma la sección «Pallets» con cada pallet (número,
  unidades, declarado, retirado) y su «Etiqueta».
- **Flujo y Monitor**: la tarjeta (o la tarjeta del lote) de una orden con pallets pendientes muestra el pallet
  animado chico con las unidades pendientes («240 u»). En el Monitor, sin botón.
- **Alertas**: `pallet` con etiqueta «Pallet disponible» y botón **«Ver pallets»** que abre la orden en el
  Flujo.
- **Mensajes**: `SIN_CAMBIOS` → «Ese pallet ya estaba retirado.»
- **DEMO**: no se toca. En la DEMO no se muestra el botón ni nada de pallets.

## 3. Pruebas

- SQL: declarar como panel y como encargada (con y sin `p_registra`); planta → `NO_AUTORIZADO`; orden en
  cola → `TRANSICION_INVALIDA`; unidades 0 → `DATOS_INVALIDOS`; alerta creada con el texto y la suma de
  pendientes; segundo pallet actualiza la alerta (y la deja sin leer); retirar uno actualiza; retirar el
  último la borra; retirar dos veces → `SIN_CAMBIOS`; suma mayor que la orden se declara igual.
  `editar_pallet`: panel ok (evento), encargada → `NO_AUTORIZADO`.
- Vitest: `BotonPallet` (bidones/cajas, sin animación con reducir movimiento); diálogo de unidades con el aviso
  de exceso; lista con «Retirado», «Editar unidades» solo para el administrador y «Etiqueta»; chip en la
  tarjeta; Alertas «Ver pallets»; datos y PDF de la etiqueta (10 × 10 cm, lote y unidades); sección «Pallets»
  en la ficha del Historial; nada de pallets en la DEMO.

## 4. Fuera de alcance

Tablet de planta; vínculo con stock o expedición; código de barras o QR en la etiqueta; DEMO.
