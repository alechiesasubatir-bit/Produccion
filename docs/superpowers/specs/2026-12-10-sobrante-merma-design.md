# Sobrante y merma en envasado y fraccionado — diseño

Fecha: 2026-12-10 · Migraciones: 042 (estructura), 043 (carga de artículos del Excel)
Estado: partes 1–3 aprobadas en chat por el usuario; spec a revisar.

## Objetivo

En envasado y fraccionado muchas veces **sobra** producto (en el tanque, o en bolsas o tarrinas) o **falta**
(merma). Hay que registrarlo en unidades de artículos (la misma presentación de la orden y las más chicas del
mismo producto), con los **consumibles** de cada artículo, y devolverlo en el **Comprobante de Producción**
para que el sistema de stock que emitió el PDF dé las altas y bajas y cierre la orden.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Consumible | Lista por artículo: **código, descripción y cantidad por unidad** (ej. caja x4 → 0,25) |
| Dónde se carga | **Las dos**: la tablet al finalizar y el botón **«Sobrante/Merma»** del panel |
| Sugerencia | **Lista de presentaciones** (la misma y las más chicas del mismo producto); se escriben las unidades a mano |
| Consumibles que faltan | Se cargan en el momento y quedan en la ficha del artículo; **solo admin y encargadas** |
| Excel | Se importa **una vez**: código, descripción y presentación deducida de la descripción |
| Comprobante | Hoja final **«Sobrante / Merma»** con renglones y total de consumibles |
| Fuera de alcance | Qué más se hace con estos datos desde el botón (otro paso) |

## 1. Datos — migración 042

### 1.1 Artículos

- **`produccion.articulos`**: `codigo text pk` (el del sistema de stock), `descripcion text not null`,
  `producto_base text` (descripción sin la medida), `presentacion text` (ej. «500 mL», null si no se dedujo),
  `contenido numeric` (en L o kg: 5 L → 5, 500 mL → 0,5, 3.5 Kg → 3,5; para ordenar), `activo boolean default
  true`, `actualizado_at timestamptz`.
- **`produccion.articulo_consumibles`**: `id uuid pk`, `articulo_codigo text fk → articulos`, `codigo text not
  null`, `descripcion text not null`, `cantidad numeric not null check (> 0)` (por unidad del artículo),
  `orden int`. Único (`articulo_codigo`, `codigo`).
- Lectura: `es_panel() or es_encargada() or es_planta()` (la tablet necesita las sugerencias). Escritura solo
  por RPC.
- RPC `guardar_articulo(p_codigo, p_descripcion, p_producto_base, p_presentacion, p_contenido, p_activo)` y
  `guardar_consumibles(p_articulo text, p_consumibles jsonb)` (reemplaza la lista entera): **`es_panel()` o
  encargada con `p_registra`**. Desde la tablet → `NO_AUTORIZADO`.
- Al guardar consumibles de un artículo, los renglones de sobrante/merma de ese artículo que estaban **sin
  consumibles** se completan con la lista nueva (ver 1.2). Los que ya tenían copia no cambian.

### 1.2 Renglones de sobrante y merma

- **`produccion.sobrantes_mermas`**: `id uuid pk`, `entidad text check in ('envasado','fraccionado')`,
  `entidad_id uuid`, `tipo text check in ('sobrante','merma')`, `articulo_codigo text` (fk a articulos),
  `descripcion text` (copia), `unidades int check (> 0)`, `consumibles jsonb` (copia: `[{codigo,
  descripcion, por_unidad, total}]`, `total = por_unidad × unidades`; **null = falta consumible**),
  `cargado_por uuid` (auth.users), `cargado_empleado uuid` (operaria o encargada), `cargado_at timestamptz`.
- Lectura: panel y encargada. Escritura por RPC.
- **`registrar_sobrante_merma(p_entidad, p_id, p_tipo, p_renglones jsonb, p_registra uuid)`** —
  `p_renglones = [{articulo, unidades}]`, solo los de unidades > 0. Inserta un renglón por artículo con la
  copia de sus consumibles (null si el artículo no tiene). Permisos: panel; encargada con `p_registra`;
  **tablet de planta** con `p_registra` = operaria activa **que participó** de la orden. Estado de la orden:
  `activo`, `pausado` o `finalizado`. Errores: `NO_AUTORIZADO`, `TRANSICION_INVALIDA`, `DATOS_INVALIDOS`
  (sin renglones, unidades ≤ 0, artículo inexistente).
- **`editar_sobrante_merma(p_id, p_unidades)`** y **`borrar_sobrante_merma(p_id)`**: solo admin
  (`es_panel()`). Editar recalcula los totales de la copia. Ambos dejan evento en `produccion.eventos`
  (`datos.sobrante_merma` con antes/después).
- Cada alta también deja evento (para el historial de la orden).

## 2. Carga de los artículos — migración 043

Se genera **una vez** desde «Codigo y articulo.xlsx» (302 artículos: columnas «Cod. Articulo» y «Articulo»):

- Espacios repetidos de la descripción se normalizan a uno.
- **Presentación** = la **primera** medida de la descripción, con la forma `número + unidad`, unidad en
  ml/mL/cc, L/lt/lts, kg/kgs/K, g/gr/grs o «Unidades» (opcional una «x» antes). La primera, para que
  «Limpia Parabrisas x 1 L ( Rinde 30 L)» quede en 1 L.
- **Contenido** en L o kg (ml y g se dividen por 1000; «Unidades» queda null).
- **Producto base** = descripción sin la medida ni «( Rinde …)», en minúsculas para comparar. Con el Excel
  actual: 161 productos base, 69 con varias presentaciones.
- **26 sin medida** (difusores «c / Varitas (8)», aromatizadores en bolsita o «+ 1 Tirilla», etc.): quedan con
  presentación y contenido null, para completar a mano. Mientras tanto no se sugieren como «más chicas».
- `on conflict (codigo) do nothing`: re-correrla no pisa lo editado a mano.

## 3. Sugerencia de presentaciones

Función de dominio (front, testeable): dada la orden, su **artículo** = `articulos` por `envasados.codigo` /
`fraccionados.codigo`. Si no hay código o no está en Artículos, se busca a mano (código o descripción).
La lista sugerida = artículos activos con el **mismo producto base**, primero **la misma presentación** y
después los de **menor contenido**, de mayor a menor. Siempre está **«+ Agregar otro artículo»** (buscador).

## 4. Front

### 4.1 Tablet de planta, al finalizar (envasado y fraccionado)

- Después de confirmar Finalizar (la orden ya queda finalizada): **«¿Sobró o faltó producto?»** con
  **No** · **Sobró** · **Faltó**.
- Sobró o Faltó → la lista de la sección 3 con un campo de unidades por artículo, y **Guardar**. Las vacías no
  cuentan. **«Ahora no»** cierra sin cargar nada (se puede cargar después desde el panel).
- Los artículos sin consumibles se ven con **«Sin consumibles»**: en la tablet solo se avisa; los carga la
  oficina.
- Registra con la operaria de la sesión (`p_registra`).

### 4.2 Panel: botón «Sobrante/Merma»

- Al lado de «Pallets» en el detalle de la orden (envasado y fraccionado), admin y encargada (la encargada con
  quien eligió en «¿Quién sos?»). Estados: en marcha, en pausa o terminada.
- Muestra los renglones (tipo, código, artículo, unidades, quién y cuándo, «Falta consumible» si
  corresponde) y **Agregar** (elegir Sobrante o Merma → la misma lista de la tablet).
- **Corregir unidades** y **Borrar**: solo admin.
- **«Sin consumibles · Cargar»** al lado del artículo: mini formulario (código, descripción, cantidad por
  unidad; uno o varios) que guarda en la ficha del artículo y completa sus renglones pendientes.

### 4.3 Configuración → Artículos

- Pestaña nueva (admin y encargada): buscador por código o descripción; filtro **«Sin consumibles»** y
  **«Sin presentación»**.
- Ficha: descripción, producto base, presentación, contenido, activo y la lista de consumibles (agregar,
  editar, quitar, ordenar).
- Alta manual de un artículo nuevo (código y descripción; presentación deducida y editable).

### 4.4 Historial

- **Ficha de la orden**: sección **«Sobrante / Merma»** con los renglones y sus consumibles.
- **Línea del lote**: resumen «Sobrante 15 u · Merma 4 u» cuando hay.
- **Exportar Excel**: columnas de sobrante y merma (unidades) por orden.

### 4.5 Comprobante de Producción

- Si alguna orden del comprobante tiene renglones, al final se agrega la hoja **«Sobrante / Merma»** (después
  de las páginas originales; también en el formato armado por la app). En las Observaciones de esa orden va
  «Ver hoja Sobrante / Merma».
- Por orden (lote y artículo de la orden): tabla **Sobrante** (código, artículo, unidades) y tabla **Merma**
  (ídem).
- Al pie: **total de consumibles** sumado por código, separado en Sobrante y Merma (código, descripción,
  cantidad).
- Renglones sin consumibles: **«Falta consumible: <código> <artículo>»** en la hoja.
- Se arma al abrir el comprobante, como hoy: siempre con lo último cargado.

## 5. Errores

| Código | Cuándo | Mensaje |
| --- | --- | --- |
| `DATOS_INVALIDOS` | sin renglones, unidades ≤ 0, artículo inexistente, consumible con cantidad ≤ 0 | (el actual) |
| `TRANSICION_INVALIDA` | orden en cola o cancelada | (el actual) |
| `NO_AUTORIZADO` | tablet cargando consumibles o editando; operaria que no participó; encargada sin `p_registra` | (el actual) |

## 6. Pruebas

- **SQL**: alta desde panel, encargada y tablet (participó / no participó); estados permitidos; copia de
  consumibles y totales; renglón sin consumibles que se completa al guardar los del artículo (y uno que ya
  tenía copia no cambia); editar y borrar solo admin con evento; guardar artículo y consumibles por rol; RLS de
  las tres tablas; la 043 deja 302 artículos y 26 sin presentación.
- **Vitest**: deducción de presentación, contenido y producto base (casos del Excel: «x 1 L ( Rinde 30 L)»,
  «500 mL PROlimpio», «X 1 K», «x 3 Unidades», sin medida); sugerencia (misma primero, más chicas de mayor a
  menor, sin presentación afuera); diálogo de la tablet (No / Sobró / Faltó, Ahora no); botón del panel
  (permisos, Cargar consumibles); Configuración → Artículos; ficha y línea del Historial; hoja del
  comprobante (tablas, totales, «Falta consumible»).

## 7. Fuera de alcance

- Qué más se hace con los datos desde el botón «Sobrante/Merma» (lo explica el usuario en otro paso).
- Sincronizar artículos con el sistema de stock (la carga es una vez; después, a mano).
- Sobrante o merma en fabricaciones.
