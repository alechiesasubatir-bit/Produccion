# Etiquetado como orden propia — diseño

Fecha: 2026-12-18 · Estado: aprobado en chat por partes, a revisar por escrito

## Qué se quiere

Hoy, al cargar un envasado o fraccionado (PDF de envasado o Nueva orden), cada renglón dice «Etiquetado: Sí / No» y,
con Sí, qué etiqueta del catálogo. Eso solo queda anotado en la orden (`etiqueta_id`). Se quiere que el etiquetado sea
**trabajo medido**: una orden propia, con operarias, tiempos y cantidades, que se vea en el Flujo, el Monitor, el
Historial y los KPI.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Cuándo hay etiquetado | Se elige **por renglón** al cargar (Sí / No + etiqueta). Con Sí se crea la orden de etiquetado. |
| Cantidad | La del renglón: misma presentación y cantidad que el envasado/fraccionado. |
| Relación con el envasado | **Independiente**: se puede iniciar en cualquier momento, aunque el envasado esté en cola. |
| Quién acciona | Encargadas y admin (las operarias no usan dispositivos). Asignar una o varias operarias, cola, iniciar / pausar / terminar, intercambiar operarias las veces que haga falta. |
| Cantidades al terminar | Siempre se declara cuánto etiquetó cada operaria. Diferencia con la orden: **aviso, no bloquea**. Sin merma ni sobrante de etiquetas. |
| Simultaneidad | Una operaria puede estar envasando y etiquetando a la vez. |
| Dónde se acciona | **Dentro de cada envasado/fraccionado** (tarjeta y detalle). |
| Pestaña nueva | En el Flujo, junto a «tanques en uso»: botón con una etiqueta animada que abre un cajón con toda la actividad de etiquetado. |
| Dónde más se ve | Tarjeta del lote y detalle del tanque (indicador), Monitor (TV), **Historial** (filas propias). **No** en el comprobante PDF. |
| KPI | Por tiempo de cada operaria según lo que hacía a la vez: etiquetado solo, envasado + etiquetado, fraccionado + etiquetado (además de envasado solo y fraccionado solo). |
| Modelo | **Enfoque 1**: el etiquetado es un tipo de orden más (entidad `etiquetado`), no una fase del envasado. |

Fuera de alcance: órdenes viejas con «etiquetado sí» (no generan nada; solo de ahora en adelante), comprobante PDF,
merma/stock de etiquetas, etiquetado desde la fabricación.

## 1. Datos

### 1.1 Tabla `produccion.etiquetados`

- `id uuid pk`.
- `origen_entidad text not null check in ('envasado','fraccionado')`, `origen_id uuid not null` (índice).
- `etiqueta_id uuid not null` (catálogo `produccion.etiquetas`), `presentacion_id uuid`, `cantidad int not null > 0`.
- `estado text not null default 'cola' check in ('cola','activo','pausado','finalizado','cancelado')`, `inicio`, `fin`,
  `orden_cola int`, `creado_por`, `created_at` — mismos nombres y semántica que `envasados`.
- Lote, producto y documento **no se copian**: se leen de la orden de origen (una sola fuente).
- RLS: leen panel y encargada; escritura solo por RPC. En Realtime. Trigger de eventos (`crear`, `editar`) como las
  otras tablas de órdenes.

### 1.2 La entidad `etiquetado` en lo que ya existe

Se suma `'etiquetado'` a los `check (entidad in …)` y a la lógica de: `participaciones`, `eventos`, `asignaciones`
(asignar en espera), pausa general, alertas, `accion()` (iniciar / pausar / reanudar / finalizar / cancelar, sumarse /
salir con cantidades, corregir cantidad) y `revisar_alertas` donde aplique. Mismas reglas que un envasado: acciona
`es_panel()` o la encargada (`p_registra`), siempre se declara cantidad, la pausa general bloquea iniciar.
`set_vencimiento_orden`, pallets, sobrante/merma, MP y control **no** aplican al etiquetado.

### 1.3 Creación junto con la orden

- `crear_envasado_documento`, `crear_fraccionado_documento` y la carga de Nueva orden (envasado y fraccionado): con `etiqueta_id` en el renglón,
  en la misma transacción se inserta el envasado/fraccionado y su etiquetado (`cantidad` y `presentacion_id` del
  renglón). El renglón sigue guardando `etiqueta_id` (compatibilidad con lo que ya lo lee).
- Trigger en envasados/fraccionados:
  - cambia `cantidad` y el etiquetado está en `cola` → se ajusta su cantidad;
  - pasa a `cancelado` → su etiquetado en `cola` pasa a `cancelado`; si ya empezó, queda como está.

## 2. Pantallas

### 2.1 Tarjeta del envasado/fraccionado (Flujo)

Franja «🏷 Etiquetado» al pie: estado, avatares de operarias, «hecho / cantidad». Botones propios (Asignar, Iniciar,
Pausar, Reanudar, Terminar) separados de los del envasado. Si el envasado terminó y el etiquetado no, la tarjeta
sigue en la línea (estación del envasado, marcado terminado) hasta que termine el etiquetado.

### 2.2 Detalle del envasado/fraccionado

Sección «Etiquetado», igual a la de operarias del envasado: presentes y pasadas, lo declarado por cada una,
sumar / sacar con declaración, tiempo efectivo y recorrido. La misma operaria puede estar en ambas secciones.

### 2.3 Cajón «Etiquetas» del Flujo

Botón junto a «tanques en uso» en la barra del Flujo: etiqueta que se balancea mientras hay etiquetado en curso
(respeta `prefers-reduced-motion`) y globo con la cantidad de pendientes. Abre un cajón (como «Terminadas») con:

- **En curso:** producto, lote, operarias con su tiempo, «hecho / cantidad» y barra.
- **Pendientes:** en cola, con cantidad y desde cuándo.
- **Terminadas hoy:** cantidad, tiempo total, operarias, u/h.

Tocar una fila abre el detalle de su envasado/fraccionado.

### 2.4 Lote, tanque y Monitor

- Tarjeta del lote y detalle del tanque: «Etiquetado hecho / total» sumando los etiquetados del lote.
- Monitor (TV): franja con el etiquetado en curso (producto, operarias, progreso).

### 2.5 Historial

`v_historial` suma las filas de `etiquetados` (tipo «Etiquetado», lote/producto de su origen, cantidad, operarias,
tiempos, recorrido). Filtrable por tipo y en la exportación Excel/CSV. El comprobante PDF no cambia.

### 2.6 DEMO

El simulador y el motor crean y operan etiquetados como el resto.

## 3. KPI

### 3.1 Regla de tiempos

Para cada operaria se toman sus tramos (participaciones, sin las pausas de la orden) y se cortan donde se superponen.
Cada minuto cae en **una** categoría:

| Categoría | Cuándo |
| --- | --- |
| Etiquetado solo | en un etiquetado y en ninguna otra orden |
| Envasado + etiquetado | en un envasado y en un etiquetado a la vez |
| Fraccionado + etiquetado | en un fraccionado y en un etiquetado a la vez |
| Envasado solo / Fraccionado solo | sin etiquetado en paralelo |

Fabricación no cambia; si una fabricante etiqueta, ese tiempo cuenta como «etiquetado solo» cuando no se superpone.
Si un minuto toca más de dos órdenes (raro: envasado + fraccionado + etiquetado), cuenta en la combinación con
etiquetado del primer tipo en orden envasado, fraccionado.

### 3.2 Reparto de unidades

Las unidades declaradas en un tramo se reparten entre sus categorías en proporción al tiempo. Ej.: 200 etiquetas en
2 h, de las que 1 h fue a la vez con un envasado → 100 en «envasado + etiquetado» y 100 en «etiquetado solo». Igual
con lo declarado en el envasado.

### 3.3 Qué se muestra (KPIs › Operaciones)

- Resumen: etiquetados terminados, unidades etiquetadas y minutos efectivos de etiquetado.
- Tabla por categoría: horas, unidades y u/h de las cinco categorías.
- Productividad por operaria: grupo «Etiquetado» (u/h mes a mes), con `MINUTOS_MINIMOS` como hoy.

La regla vive en una función pura de `src/domain` (sin React ni Supabase) con sus tests.

## 4. Errores y casos borde

- Pausa general activa: no se inicia un etiquetado (como el resto).
- Una operaria en dos etiquetados a la vez: permitido, como hoy en otras órdenes.
- Etiqueta desactivada en el catálogo después de crear la orden: la orden sigue.
- Cantidad declarada distinta de la orden: aviso, no bloqueo.
- Orden vieja con `etiqueta_id`: no se toca, no genera etiquetado.

## 5. Pruebas

- **Base (pgTAP vía execute_sql):** creación con el renglón, ajuste de cantidad en cola, cancelación en cascada,
  `accion()` y participaciones del etiquetado, pausa general, permisos (panel, encargada con `p_registra`, planta no),
  `v_historial`.
- **App (Vitest):** regla de KPI (cortes y reparto), franja de la tarjeta, sección del detalle, cajón «Etiquetas»,
  indicador de lote/tanque, Monitor, Historial.
- **E2E (Playwright, DEMO):** cargar un envasado con etiquetado y operarlo de punta a punta.

## 6. Publicación por etapas

Cada etapa es usable sola y se publica por separado:

1. **Base y carga:** tabla, entidad en `accion()` y compañía, creación desde el renglón; el etiquetado se acciona
   desde el detalle del envasado/fraccionado.
2. **Flujo y vistas:** franja de la tarjeta, cajón «Etiquetas», indicador de lote/tanque, Monitor, DEMO.
3. **Historial y KPI.**
