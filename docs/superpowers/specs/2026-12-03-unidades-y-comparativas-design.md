# Litros vs kilos, unidades del fraccionado y productividad comparada — diseño

Fecha: 2026-12-03 · Estado: aprobado en chat por el usuario (secciones 1–3)

## Contexto

- Productos con `tipo` ∈ {liquido, denso, polvo}. `presentaciones.litros_equiv` es un solo número: litros para
  líquidos/densos, **kilos** para polvos (p. ej. 3u = 0,6 kg).
- Los KPIs suman todo como «litros» (`resumenOperaciones.litrosFabricados`, `porProducto.litros`,
  `tiemposVsEstandar` en L/min), mezclando kg de polvos.
- En el fraccionado la operaria declara kg (`participaciones.unidad = 'kg'`); la app no muestra cuántas
  unidades de la presentación representan.
- Productividad (KPIs → Productividad) compara mes a mes los últimos meses, agrupado por producción
  (`src/domain/productividad.ts`).

## Decisiones del usuario

1. Unidad por tipo de producto: **polvo → kg; líquido y denso → L.**
2. Fraccionado: se sigue declarando en **kg**; la app muestra al lado las **unidades calculadas**.
3. Productividad: **rango de fechas + operarias lado a lado + comparar dos períodos** (opción C).

## 1. Litros y kilos por separado

- Regla única en el dominio: `unidadDeProducto(tipo) = tipo === 'polvo' ? 'kg' : 'L'` (tipo desconocido → 'L').
- Migración **027**: `v_historial` suma `producto_tipo` (text, null en fraccionados sin producto) **al final**,
  recreada **with (security_invoker = true)**. Sin otros cambios de base.
- KPIs → resumen:
  - «Litros fabricados» se divide en **Litros fabricados** y **Kilos fabricados**.
  - «Unidades envasadas» queda; se suman **Litros envasados**, **Kilos envasados** (unidades × `litros_equiv`
    según el tipo) y **Kilos fraccionados** (lo declarado).
  - Las tarjetas grandes muestran litros y kilos fabricados por separado (además de unidades, tareas, horas).
- Tabla «por producto»: cada fila con su unidad (columna «Cantidad» + «Unidad», o L/kg en el título de la celda);
  nunca un total que sume L con kg.
- Tiempos vs estándar de fabricación: la tasa se rotula L/h o kg/h según el producto (el estándar configurado se
  interpreta en la misma unidad que el producto).
- CSV de cada tabla con la unidad explícita.

## 2. Unidades en el fraccionado

- `unidadesEstimadas(kg, pesoPresentacion)` = `Math.round(kg / pesoPresentacion)`; si el peso es null o ≤ 0 → null
  (no se muestra).
- Donde aparece lo declarado en un fraccionado se muestra «≈ N u» al lado de los kg: detalle (DetalleFlujo /
  OperariasOrden y el total), tarjeta del Flujo, Historial (tabla y CSV: columna «Unidades (estim.)») y la DEMO.
- Si la presentación no tiene peso: solo kg.

## 3. Productividad entre fechas y comparativas

- KPIs → Productividad gana un selector de vista: **Mes a mes** (la actual, sin cambios) | **Comparar**.
- Vista **Comparar**:
  - Filtros: **Período A** (desde/hasta, obligatorio); **«Comparar con otro período»** (opcional, Período B);
    **Operarias**: multi-selección, por defecto todas las que tienen tramos en A (o en A ∪ B).
  - Un período: una tabla por producción (misma clave que hoy: producto; en envasado + presentación; unidad de
    la tasa). Filas = operarias elegidas con cantidad, horas efectivas, tasa (L/h, kg/h o u/h) y **% vs el promedio
    del equipo** en ese período (equipo = todas, no solo las elegidas). Orden: tasa descendente. Solo producciones
    con al menos una elegida.
  - Dos períodos: cada fila muestra tasa A, tasa B y **variación %** (B contra A). Una operaria sin tramos en un
    período muestra «—».
  - Reglas iguales a hoy: tramos < `MINUTOS_MINIMOS` (5) no cuentan; celdas con < `MINUTOS_CONFIABLES` (60) se
    marcan «poca muestra»; nunca se mezclan unidades.
  - «Exportar CSV» exporta la vista visible.
- Solo administración (la encargada no tiene la pestaña KPIs).
- Dominio: función pura nueva `productividadComparada(filas, periodoA, periodoB | null, operarias | null)` en
  `src/domain/productividad.ts` (o archivo hermano), reutilizando la agrupación existente; la carga trae el
  historial del rango A ∪ B.

## Fuera de alcance

- Cambiar cómo se declara (sigue en kg / L / unidades como hoy).
- Unidad configurable por producto (se decide por tipo).
- Comparativas para la encargada.

## Pruebas

- Dominio: `unidadDeProducto`; resumen con polvo + líquido da litros y kilos separados; kilos envasados =
  unidades × kg de la presentación; `unidadesEstimadas` (redondeo, peso null); `productividadComparada` (un
  período, dos períodos, operaria sin tramos, filtro de operarias, equipo = todas, poca muestra).
- Componentes: KPIs muestran Litros/Kilos; fraccionado muestra «≈ N u»; vista Comparar con filtros y CSV.
- Base: test pgTAP de 027 (`v_historial.producto_tipo` y `security_invoker`).
- DEMO: el simulador da `producto_tipo` en v_historial.
