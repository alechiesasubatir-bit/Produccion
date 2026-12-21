# Etiquetado obligatorio — diseño

Fecha: 2026-12-21 · Estado: aprobado en chat, a revisar por escrito · Sigue a
[etiquetado como orden propia](2026-12-18-etiquetado-design.md) (053–060).

## Qué se quiere

El etiquetado sigue siendo una tarea independiente (orden propia, con operarias, tiempos y cantidades), pero deja de
ser opcional: **todo envasado y todo fraccionado lleva su etiquetado**. En los envasados va atado a la fabricación
(se ve desde el lote), porque a veces se etiquetan los bidones vacíos antes de envasar. Lo asignan y accionan admin y
encargadas, como hoy (las operarias no usan dispositivos).

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Cuándo existe | **Uno por envasado/fraccionado**, creado al cargar la orden. Se puede iniciar aunque la orden esté en cola (como hoy). No hay etiquetado «de la fabricación» antes de cargar envasados. |
| Si no está terminado | **No bloquea**: el envasado/fraccionado se finaliza normal, pero la tarjeta sigue en el Flujo con «Falta etiquetado» y hay una alerta para admin/encargadas hasta que se termine. |
| Qué etiqueta | **No se elige**: es la del producto y la presentación del renglón. Se quita «Etiquetado: Sí / No» y el selector. |
| Órdenes ya cargadas | **Todas las abiertas** reciben su etiquetado (al 2026-12-21: 24 envasados —22 en cola, 2 activos— y 1 fraccionado en cola, todos con cantidad). |

Fuera de alcance: etiquetado anticipado desde la fabricación sin envasado cargado, bloquear el cierre de la orden o del
lote, merma/stock de etiquetas, comprobante PDF. El catálogo Configuración → Etiquetas queda como está (no se borra),
pero el etiquetado no lo usa.

## 1. Datos (migración 062)

- `produccion.etiquetados.etiqueta_id` pasa a **nullable**. Las vistas que lo unen a `produccion.etiquetas`
  (`v_etiquetados` 056, `v_historial` 058) pasan a `left join`; donde se mostraba el nombre de la etiqueta se muestra
  producto + presentación (ya disponibles por el origen).
- Trigger de creación (055, `_trg_etiquetado_crear`): se saca la condición `new.etiqueta_id is not null`. Todo
  envasado/fraccionado insertado con `cantidad > 0` crea su etiquetado en `cola` con `presentacion_id` y `cantidad`
  de la orden; `etiqueta_id` se copia si viene (compatibilidad), si no queda null.
- `envasados.etiqueta_id` / `fraccionados.etiqueta_id` quedan en la tabla sin uso nuevo (no se borran columnas).
- Se mantiene lo de 059/060: cantidad de la orden cambia con el etiquetado en cola → se ajusta; la orden se cancela o
  borra con el etiquetado en cola → se cancela; no se borra una orden con etiquetado activo/pausado.

### 1.1 Alerta `falta_etiquetado`

- Nuevo tipo en `alertas_tipo_check` (se suma a la lista de 061).
- Se **crea** cuando un envasado/fraccionado pasa a `finalizado` y su etiquetado no está `finalizado` ni `cancelado`
  (trigger sobre el cambio de estado de la orden; una alerta por orden, `entidad` = la del origen, `entidad_id` = id
  del origen). Texto: «Falta etiquetado».
- Se **borra** cuando su etiquetado pasa a `finalizado` o `cancelado` (trigger sobre `etiquetados`), y si la orden se
  borra.
- Si dos cierres corren a la vez no debe duplicarse ni chocar (como `tanque_libre`, ec50d24): insertar con
  `on conflict do nothing` sobre un índice único parcial `(tipo, entidad_id) where tipo = 'falta_etiquetado'`.
- Notifica igual que las demás alertas del panel (mismo camino que `liberar`/`pallet`).

### 1.2 Órdenes abiertas

En la misma migración: para cada envasado/fraccionado en `cola`, `activo` o `pausado` con `cantidad > 0` y sin
etiquetado vigente, insertar su etiquetado en `cola` con la cantidad de la orden (idempotente: correrlo dos veces no
duplica). Después de aplicar, una consulta cuenta los creados y lista las abiertas sin cantidad (hoy no hay ninguna).

## 2. Pantallas

- **Nueva orden (envasado y fraccionado)** y **subir PDF de envasado** (`NuevaOrden.tsx`, `SubirEnvasado.tsx`,
  `domain/ordenes.ts`): se quitan los radios «Etiquetado: Sí / No» y el selector de etiqueta. En su lugar, una línea
  de ayuda: «Cada renglón lleva su etiquetado». El renglón deja de mandar `etiqueta_id`.
- **Tarjeta del envasado/fraccionado (Flujo):** con la orden finalizada y el etiquetado pendiente, aviso
  «Falta etiquetado» en la fila de etiquetas (mismo estilo que «Falta firma de liberación»). La tarjeta ya queda en la
  línea hasta que termina el etiquetado; eso no cambia.
- **Alertas del panel:** la alerta `falta_etiquetado` abre la tarjeta de su orden (como `liberar` abre la suya).
- **Cajón «Etiquetas», detalle, Historial, Monitor:** donde aparecía el nombre de la etiqueta, producto y presentación.
- **Lote / detalle del tanque:** «Etiquetado hecho / total» ya suma los etiquetados de sus envasados; ahora siempre
  tendrá datos.
- **DEMO:** el simulador crea etiquetado para todo envasado/fraccionado y genera la alerta igual que la base.

## 3. Pruebas

- **SQL (pgTAP, `supabase/tests/`):**
  - insertar envasado/fraccionado sin `etiqueta_id` crea su etiquetado en cola con la cantidad;
  - cantidad 0/null no crea;
  - finalizar la orden con etiquetado en cola/activo crea una sola alerta `falta_etiquetado`; con etiquetado
    finalizado no crea;
  - finalizar o cancelar el etiquetado borra la alerta;
  - el relleno de abiertas crea uno por orden y no duplica si se corre dos veces;
  - `v_etiquetados` y `v_historial` devuelven filas con `etiqueta_id` null.
- **Front (vitest):** formularios sin «Sí / No»; la tarjeta muestra «Falta etiquetado» con la alerta; la alerta abre
  la tarjeta; el simulador de la DEMO crea etiquetado siempre.
- **Real:** después de aplicar, comprobar que las 25 órdenes abiertas tienen su etiquetado y cargar un envasado nuevo
  de prueba.
