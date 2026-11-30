# Flujo como línea de proceso (y Monitor) — diseño

Fecha: 2026-11-30 · Subproyecto 3 de 3 del salto gráfico de ProdControl (1, base visual B, en main 7c1c78d; 2, Planta sinóptico, en main 14a96e1).

## Objetivo

Reemplazar el kanban del Flujo por una **línea de proceso** que se lea de un vistazo — dónde está cada orden en el camino cola → tanques → envasado → fraccionado → terminadas — y llevar esa misma línea al **Monitor** de la TV. Tiene que servir para trabajar (no se pierde ningún botón) y lucirse en una demo.

## Decisiones tomadas con el usuario

- Layout **A: estaciones con columna debajo** (elegido entre A, bandas horizontales y una fila por orden; mockups en el visual companion).
- **5 estaciones**; «Terminadas hoy» es la 5ª, al final de la línea, y se despliega al tocarla (reemplaza la lengüeta lateral).
- «Fabricando» y «Para envasar» se juntan en la estación **Tanques**, con dos subgrupos.
- **Monitor = la misma línea en grande**, solo lectura (no sinóptico, no alternar).
- Valen las reglas del salto gráfico: todo en claro, **sin tooltips/globitos** (todo dato visible), animaciones de la base, sin producto que fluya por la línea.

## Qué se ve

### Flujo (`/panel` y `/demo`)

- **Arriba, igual que hoy:** título «Flujo», franja de KPIs del día (`KpisFlujo` con extras), «+ Nueva orden», aviso de error y `EsperandoFabricacion`.
- **La línea:** una fila de 5 estaciones numeradas unidas por una línea gris (token `--linea-2`). Cada estación: círculo con la **cantidad de órdenes** (fondo/tinta `--etapa-<e>-fondo/-tinta`), título «N · Nombre» y un dato debajo, siempre visible:

  | # | Estación | Órdenes (columnas de `agruparFlujo`) | Dato | Color de etapa |
  |---|---|---|---|---|
  | 1 | Cola | `cola` | «2.600 L esperando» (suma de `litros`; cola vacía → «sin órdenes») | cola |
  | 2 | Tanques | `fabricando` + `para_envasar` | «3 fabricando · 2 listas» | fabricando |
  | 3 | Envasado | `envasando` | «N en marcha» (N = `corriendo`) | envasando |
  | 4 | Fraccionado | `fraccionado` | «N en marcha» | fraccionado |
  | 5 | Terminadas hoy | `terminadas` | «4.800 L · 1.240 u» (de `resumenDia`) | terminada |

  Números con separador de miles es-UY (`toLocaleString('es-UY')`).
- **Debajo de cada estación, una columna con sus tarjetas**: las `TarjetaFlujo` de hoy sin cambios (al tocar abren el detalle con todos sus botones). Columnas 1–4 de igual ancho; la 5 más angosta.
  - **Tanques** muestra dos subgrupos con título: «Fabricando · 3» (incluye «en control») y «Listas para envasar · 2». Un subgrupo vacío no se muestra.
  - Estación vacía: un «—» apagado en la columna.
  - **Terminadas hoy**: la estación es un `button` con `aria-expanded` y `aria-controls`; al abrirse, su columna muestra las tarjetas terminadas (o «Todavía no terminó nada hoy.»). Escape o tocar fuera de la estación/columna 5 la cierran (como la lengüeta de hoy).
- **Abajo:** «Hoy en planta» igual que hoy.

### Monitor (`/panel/monitor`, `/demo/monitor`)

- Cabecera igual (marca, `KpisFlujo`, En vivo, hora, botones) y franja de pausa.
- La misma línea, en grande (reglas `.monitor .linea…`), sin botones de acción en las tarjetas (`soloLectura`).
- Hasta **8 tarjetas por columna** y después «+N más» (en Tanques, el límite cuenta los dos subgrupos juntos, en el orden fabricando → listas).
- Terminadas hoy muestra cantidad y totales y **no se despliega** (no es botón).

### Movimiento

- Lo que ya hay: las tarjetas se deslizan entre estaciones (`layout`/`layoutId` de motion), saltan al cambiar de estado, se levantan al pasar el mouse.
- Nuevo:
  - el círculo de una estación con algo en marcha (`enMarcha`) lleva un **anillo que respira** (keyframe `respirar` de la base, en el color de la etapa);
  - el número del círculo **salta** al cambiar la cantidad (`useSalto(cantidad, 'estacion-<id>')`).
- Con `prefers-reduced-motion`, todo quieto (bloque de reducido en `movimiento.css`).

## Cómo se arma

### Datos

Sin cambios: `useRealtime('v_flujo', …)`, `useRealtime('v_operarias', …)`, `agruparFlujo`, `resumenDia`. Nada en Supabase ni en la lógica de órdenes.

### Unidades

| Archivo | Responsabilidad |
|---|---|
| `src/domain/linea.ts` (nuevo) | `type IdEstacion = 'cola' \| 'tanques' \| 'envasado' \| 'fraccionado' \| 'terminadas'`; `ESTACIONES: { id; numero; titulo; etapa }[]`; `estacionesDe(grupos: Record<Columna, FilaFlujo[]>, dia: ResumenDia): Estacion[]` con `Estacion = { id, numero, titulo, etapa, ordenes: FilaFlujo[], subgrupos: { titulo: string; ordenes: FilaFlujo[] }[] \| null, cantidad: number, dato: string, enMarcha: boolean }`. Pura, con tests. |
| `src/panel/linea/EstacionLinea.tsx` (nuevo) | Círculo + título + dato; salto al cambiar la cantidad; clase de anillo si `enMarcha`. En Terminadas con `onAlternar` es `button` (`aria-expanded`). |
| `src/panel/linea/LineaProceso.tsx` (nuevo) | La fila de estaciones y las columnas (`section` con `aria-label` = título de la estación). Props: `{ estaciones: Estacion[]; tarjeta: (f: FilaFlujo) => ReactNode; limite?: number; terminadas?: { abierta: boolean; onAlternar: () => void } }`. Sin `terminadas`, la 5 no se despliega. Con `limite`, «+N más». |
| `src/panel/estilos/linea.css` (nuevo) | Estilos de la línea (tokens; sin hex), incluido el tamaño del Monitor. Se importa en `estilos/index.css` en lugar de las reglas que se borran. |
| `src/panel/Flujo.tsx` | Usa `LineaProceso`; conserva el estado de Terminadas abierta con Escape/tocar afuera (el selector de «afuera» pasa a la estación y columna 5). |
| `src/panel/monitor/Monitor.tsx` | Usa `LineaProceso` con `limite={8}` y sin `terminadas`; calcula `resumenDia`. |

Se borran las reglas `.kanban*`, `.terminadas*`, `.monitor-kanban`, `.monitor-mas` que queden sin uso (de `flujo.css` y `monitor.css`). `COLUMNAS` y `agruparFlujo` se quedan (los usan `flujoDia`, tests y otros). Comentarios que nombran «kanban» se actualizan a «línea».

## Errores y bordes

- Sin conexión / error de carga: banda y aviso de siempre.
- Estación vacía: «—» en la columna (Cola dice «sin órdenes»); sin terminadas hoy: «0» y «0 L · 0 u».
- Envasados esperando fabricación siguen fuera de la línea (los muestra `EsperandoFabricacion`).
- Muchas órdenes en una columna del Flujo: la columna crece hacia abajo (la página scrollea), como hoy.

## Fuera de alcance

Planta, KPIs, Historial, tablet, Supabase, lógica de órdenes, producto que fluye por la línea, modo oscuro.

## Pruebas

- `linea.test.ts`: cantidades por estación (Tanques = fabricando + para_envasar, con sus dos subgrupos y sin subgrupo vacío); datos («2.600 L esperando», «3 fabricando · 2 listas», «N en marcha», «4.800 L · 1.240 u»); `enMarcha` falso con todo pausado o en cola.
- `lineaProceso.test.tsx`: 5 estaciones en orden; subgrupos en Tanques; «+N más» con `limite`; sin `terminadas` la 5 no es botón; con `terminadas`, el botón alterna.
- `flujo.test.tsx`: ajustar a 5 estaciones; Terminadas se despliega desde la estación 5 y se cierra con Escape y tocando afuera.
- `monitor.test.tsx`: la línea sin botones de acción; Terminadas no es botón y muestra la cantidad.
- E2E de la demo ajustado; capturas antes/después de Flujo y Monitor (`e2e/capturas.spec.ts`).
- Guardias `sinHex`, contraste y `movimiento` en verde.

## Entrega

Rama `flujo-linea`, commits por paso, capturas para el usuario, merge squash a main y deploy (cuenta `alechiesasubatir-bit`) con su OK.
