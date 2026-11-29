# Planta (sinóptico en fila) — diseño

Fecha: 2026-11-28 · Subproyecto 2 de 3 del salto gráfico de ProdControl (el 1, base visual B, está publicado en main 7c1c78d).

## Objetivo

Reemplazar la pestaña Tanques (pared de fichas + carrusel 3D) por un **sinóptico de planta**: los 16 tanques dibujados como en un panel mímico industrial, sobre una cañería, con toda la información de trabajo **siempre visible** (sin tooltips ni globitos). Tiene que servir para trabajar y lucirse en una demo.

## Decisiones tomadas con el usuario

- **Dos filas de 8 tanques**, todo a la vista sin scroll en 1440 px.
- **Tamaño del tanque según su capacidad.**
- **Columna fija debajo de cada tanque** con: código y capacidad, chip de estado, producto, litros, operarias, cronómetro y barra de etapas. Sin lote.
- **Se van la pared de fichas y el carrusel 3D**; el «Usar T-xx» del carrusel pasa a un botón en los tanques libres.
- Base visual B, todo en claro, con las animaciones de la base (ver spec 2026-11-27-base-visual-b-design.md). Sin flujo animado por la cañería (descartado por el usuario).

## Qué se ve

- La pestaña se llama **«Planta»**. La URL sigue siendo `/panel/tanques` (y `/demo/tanques`): siguen andando los links `?tanque=T-01` del historial y no se confunde con la app de la tablet (`/planta`). El título de la vista es «Planta».
- **Dos filas** de 8 tanques en el orden del campo `orden` (los primeros 8 arriba, el resto abajo; si un día hay más de 16, las filas siguen de a 8).
- Cada fila apoya sobre una **cañería**: una barra horizontal gris (tokens) con un tramo vertical corto hacia la base de cada tanque. Estática.
- **Tamaño**: el `Tanque` de siempre (`src/ui/Tanque.tsx`, proporción 1:2) escalado entero. `ancho = 40 + 40 · (capacidad − mín) / (máx − mín)` px con mín/máx de la capacidad de los tanques mostrados (hoy 950 → 40×80 px, 5.800 → 80×160 px). Si todos tienen la misma capacidad, ancho 60. Bases alineadas sobre la cañería. Conserva ola, burbujas, polvo, destello y respiro.
- **Columna** (ancho fijo, una por tanque), en este orden:
  1. `T-03 · 2.000 L` (código en Fira Code, capacidad apagada).
  2. Chip de estado (`Chip` con `clave` del tanque o de la orden: salta al cambiar).
  3. Producto (una línea, recortado con «…» y el nombre completo en `title`).
  4. Litros: «1.400 L»; si hay `litros_restantes` menor a `litros`: «1.400 L · quedan 600».
  5. Operarias de la orden activa: «Ana · Lucía» (recortado, completo en `title`); sin nadie, nada.
  6. Cronómetro de la orden activa (el mismo `Cronometro` del Flujo).
  7. Barra de etapas (`<Etapas>` de la orden activa; nada si no hay).
  - **Tanque libre**: código y capacidad, chip «Libre» y botón **«Usar T-07»** (abre Nueva orden de fabricación con ese tanque, como hacía el carrusel).
- **Clic** en el tanque o su columna: queda marcado (borde `--marca`) y se abre el `DetalleTanque` actual a la derecha (con Nueva orden / Cargar envasado). Escape o la × lo cierran. `?tanque=T-01` lo abre al cargar.
- **Movimiento**: salto del chip y de la columna al cambiar de estado (`useCambio`/`useSalto` con clave), luz en la etapa en curso, la columna se levanta al pasar el mouse. Todo quieto con movimiento reducido.
- Sin conexión: la banda «sin conexión» de siempre; error de carga: el aviso de error de siempre; sin tanques: «Todavía no hay tanques cargados.»

## Cómo se arma

### Datos

- `useTanques()` (`v_tanque_estado`, Realtime) como hoy.
- `v_flujo` en vivo con el mismo `useRealtime('v_flujo', cargarFlujo, …)` que usa el Flujo, para operarias, cronómetro y etapas.
- **Orden activa del tanque** (`ordenDelTanque`): si el tanque tiene `envasado_id`, la fila de `v_flujo` con `entidad = 'envasado'` e `id = envasado_id`; si no, la de `entidad = 'fabricacion'` e `id = fabricacion_id`; si no hay ninguna (libre o la fila todavía no llegó), `null`.

### Unidades

| Archivo | Responsabilidad |
|---|---|
| `src/domain/sinoptico.ts` (nuevo) | `anchoTanque(capacidad, min, max): number`; `ordenDelTanque(tanque, filas): FilaFlujo \| null`; `filasDeOcho<T>(lista): T[][]`. Puras, con tests. |
| `src/panel/planta/ColumnaTanque.tsx` (nuevo) | Un tanque escalado + su columna; botón «Usar» si está libre; seleccionable. |
| `src/panel/planta/Sinoptico.tsx` (nuevo) | Las filas con su cañería; arma las columnas con la orden activa de cada tanque. |
| `src/panel/Tanques.tsx` | Usa `Sinoptico` en lugar de `ParedTanques` + `CarruselTanques`; carga `v_flujo`; título «Planta». |
| `src/panel/estilos/planta.css` (nuevo) | Estilos del sinóptico (tokens; sin hex). Reemplaza en `index.css` a lo que quede de `tanques.css` que ya no se use. |
| `src/panel/PanelApp.tsx` | Texto de la pestaña: «Planta». |

Se borran: `src/panel/CarruselTanques.tsx`, el componente `ParedTanques` (se queda el archivo con `useTanques` y el tipo `EstadoTanqueFila`) y sus reglas CSS (`.pared*`, `.carrusel*`) que queden sin uso, más sus tests.

## Fuera de alcance

Monitor (subproyecto 3), Flujo, lógica de órdenes, Supabase, plano físico real de la planta, flujo animado por la cañería.

## Pruebas

- `sinoptico.test.ts`: `anchoTanque` (mín → 40, máx → 80, intermedio proporcional, mín = máx → 60); `ordenDelTanque` (libre → null; fabricando → la fabricación; envasando con `envasado_id` → el envasado; para envasar sin envasado → la fabricación; fila que no llegó → null); `filasDeOcho` (16 → 8+8, 17 → 8+8+1).
- `ColumnaTanque`: libre muestra «Usar T-07» y al tocarlo llama `onUsar`; ocupado muestra producto, «1.400 L · quedan 600», operarias y barra de etapas; clic llama `onElegir`.
- `Tanques`/`Sinoptico`: 16 tanques → 2 filas; `?tanque=T-03` abre el detalle; Escape lo cierra (ajustar `tanques.test.tsx`).
- E2E de la demo: la pestaña se llama «Planta» y se puede abrir el tanque T-16 (ajustar `demo.spec.ts`).
- Capturas antes/después (`e2e/capturas.spec.ts`: renombrar la vista a «planta»).
- La guardia `sinHex.test.ts` y el contraste siguen verdes.

## Entrega

Rama `planta-sinoptico`, commits por paso, capturas para el usuario, merge squash a main y deploy (cuenta `alechiesasubatir-bit`) con su OK.
