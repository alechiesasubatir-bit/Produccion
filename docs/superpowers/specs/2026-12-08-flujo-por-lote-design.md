# Flujo: títulos completos y una tarjeta por lote — diseño

Fecha: 2026-12-08 · Solo front (sin migración)

## Objetivo

1. Que el título de las tarjetas del Flujo se lea entero, en la tablet y en la PC. Hoy se corta con «…»
   (ej. «Limpiador Desodorante Pino Silvestre x 10 L · 135»).
2. Que los envasados (y fraccionados) del mismo lote vayan en **una sola tarjeta** que resume qué se está
   envasando; al tocarla se ve el detalle del lote y desde ahí se entra a cada uno para iniciar, etc.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Estados distintos dentro del lote | **Una tarjeta por lote**, en la etapa más avanzada con algo en marcha |
| Detalle del lote | Lista por presentación con su botón principal; tocar la fila abre el detalle de hoy |
| Fraccionados | Se agrupan **igual** que los envasados |

## 1. Título completo

- `.tf-nombre` deja `white-space: nowrap` y `text-overflow: ellipsis`: pasa a `white-space: normal` con
  `overflow-wrap: anywhere` (las palabras largas también cortan). Sin límite de líneas.
- Aplica al Flujo del panel, al de la encargada y al Monitor (todos usan `TarjetaFlujo`).
- El atributo `title` se mantiene.

## 2. Tarjeta por lote

### 2.1 Qué es un lote (clave de grupo)

- **Envasado**: mismo `fabricacion_id` (mismo granel y lote; coincide con el grupo de la regla 036).
- **Fraccionado**: mismo `lote_doc ?? lote` y mismo `producto` (sin lote no se agrupa).
- Solo se agrupa con **2 o más** órdenes; un lote de una sola orden sigue con la tarjeta de hoy.
- Envasados «esperando fabricación» (`fabricacion_id` null): fuera de alcance, siguen como hoy.

### 2.2 Dónde va la tarjeta

Sobre las columnas de `agruparFlujo` (`para_envasar`, `envasando`, `fraccionado`, `terminadas`):

- Alguno `activo` o `pausado` → `envasando` (envasado) / `fraccionado` (fraccionado).
- Si no, alguno en `cola` → `para_envasar` (envasado) / `fraccionado` (fraccionado).
- Todos `finalizado` → `terminadas` (en «Terminadas hoy»).
- Los cancelados no están en `v_flujo`; los finalizados de días anteriores tampoco: el grupo se arma con lo
  que hay en el Flujo.
- Orden dentro de la columna: el del miembro que define la columna (como hoy).

### 2.3 Frente de la tarjeta (`TarjetaLote`)

- Título: `Lote <lote> · <producto>` (producto del granel; fraccionado: su producto). Sin lote: el producto.
- Una línea por miembro: `<descripción o presentación> · <cantidad>` + chip de estado chico
  (En cola / Envasando / En pausa / Terminado), en el orden en que se cargaron.
- Operarias trabajando (unión de las de los miembros).
- Chip «No coincide con el granel» si la fabricación tiene la alerta (036).
- El color de borde es el del producto, como hoy.

### 2.4 Detalle del lote (`DetalleLote`, modal)

- Cabecera: título del lote, tanque (si hay) y aviso de exceso con «Borrar envasados sin iniciar» (036),
  reutilizando lo que hoy hace `DetalleFlujo`.
- Lista de miembros: descripción · cantidad, chip de estado, operarias y **su botón principal** (el primero
  de `accionesPosibles` para ese estado y rol: Iniciar, Pausar, Reanudar, Finalizar). Ese botón hace lo mismo
  que el del detalle de hoy (pide operaria si hace falta, confirma lo que hoy se confirma).
- Tocar la fila (fuera del botón) abre el `DetalleFlujo` de ese miembro; al cerrarlo se vuelve al del lote.
- La encargada ve lo mismo con sus permisos (como hoy).

### 2.5 Monitor (TV)

Agrupa igual, en solo lectura (sin detalle).

### 2.6 Lo que no cambia

- KPIs de arriba: siguen contando órdenes (envasados), no lotes.
- Contadores de las estaciones de la línea: siguen contando órdenes.
- `?orden=envasado:<id>` (desde Alertas): si ese envasado está en un lote, abre el detalle del lote.
- Tablet de planta («Mis tareas»): sin cambios.

## 3. Pruebas (Vitest)

- `domain/flujo`: `agruparLotes` — clave por fabricación / lote+producto; un solo miembro no agrupa;
  columna según estados (activo > cola > todos finalizados); fraccionado sin lote no agrupa.
- `TarjetaLote`: título, una línea por miembro con estado, chip de exceso.
- Flujo: 3 envasados de la misma fabricación → 1 tarjeta; tocarla abre el detalle del lote; «Iniciar» de una
  fila llama la acción de ese envasado; tocar la fila abre su detalle; `?orden=` de un miembro abre el lote.
- Monitor: agrupa sin botones.
- Título largo: la clase permite salto de línea (sin `nowrap`).

## 4. Fuera de alcance

«Esperando fabricación», tablet de planta, DEMO más allá de lo que ya muestre el Flujo.
