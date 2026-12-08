# Envasados que no coinciden con el granel — diseño

Fecha: 2026-12-08 · Migración: 036

## Objetivo

Que nunca se envase más de lo que hay en el granel. Si los envasados cargados para un lote suman más que
el granel, no se pueden iniciar; admin y encargadas lo ven en Alertas y en el Flujo, borran los envasados
sin iniciar y el admin carga el correcto.

## Decisiones del usuario

| Tema | Decisión |
| --- | --- |
| Qué se traba | **Iniciar** los envasados del lote. Cargarlos sigue permitido (queda registro y alerta) |
| Tolerancia | Ninguna: comparación exacta |
| Envasar en partes | Se permite. **Pasarse** traba siempre; **quedar corto** no traba (puede faltar otra parte) |
| Quién anula | Administrador **y** encargada |
| Qué es anular | **Borrar** los envasados (no quedan como cancelados) |

Quedar corto no necesita nada nuevo: `accion()` ya cierra la fabricación sola recién cuando lo envasado y
finalizado cubre todo el granel (auto-cierre de 006, vigente).

## 1. La regla (base)

### 1.1 Grupo y suma

- **Con fabricación**: envasados con el mismo `fabricacion_id` y `estado <> 'cancelado'`.
  Granel = `fabricaciones.litros` (kg en polvos).
- **Granel de stock sin fabricación** (`fabricacion_id is null`): mismo `granel_id` y `lote`.
  Granel = `max(litros_granel)` del grupo; si ninguno tiene `litros_granel`, no se controla.
- Suma = Σ `cantidad × presentaciones.litros_equiv` (en polvos `litros_equiv` ya es kg por unidad).
- Exceso = suma > granel (numeric exacto, sin margen).

Función interna `produccion._exceso_granel(p_envasado uuid) returns jsonb`: `null` si no hay exceso;
si lo hay, `{suma, granel, unidad, lote, fabricacion_id}` (unidad `kg` si el producto es polvo, si no `L`).

### 1.2 Bloqueo en `accion()`

Al `iniciar` un envasado (desde panel, planta o encargada), si `_exceso_granel(id)` no es null →
`{ok:false, codigo:'GRANEL_EXCEDIDO', detalle:{suma, granel, unidad, lote}}` (sin `raise`, como el resto de
códigos). `reanudar` no se controla: lo que ya arrancó antes de la regla sigue.

Se parchea `accion()` con `pg_get_functiondef` + reemplazo de una ancla (como 022), no copia entera.

### 1.3 Alerta `granel_excedido`

- `alertas_tipo_check` suma `'granel_excedido'`.
- Con fabricación: `entidad='fabricacion'`, `entidad_id` = la fabricación. Sin fabricación:
  `entidad='envasado'`, `entidad_id` = el envasado más antiguo del grupo.
- Texto: «Los envasados del lote 18015 (Agua Lavandina) suman 1050 L y el granel es 1000 L.»
- Trigger `after insert or update of cantidad, presentacion_id, fabricacion_id, granel_id, lote, estado
  or delete on envasados` → `produccion._revisar_granel(...)` para el grupo viejo y el nuevo: borra la
  alerta si ya no hay exceso; si hay, la crea (`on conflict do nothing`) o actualiza el texto.
- Se crea aunque haya Pausa General abierta (es un error de carga, no de tiempos).
- `revisar_alertas()` no la toca.
- Push: `_push_alerta` suma la etiqueta «No coincide con el granel».

### 1.4 RPC `borrar_envasados_excedidos(p_fabricacion uuid, p_registra uuid default null)`

- Permiso: `es_panel()`, o `es_encargada()` con `p_registra` encargada activa (si no, `NO_AUTORIZADO`).
- Si el grupo no tiene exceso → `{ok:false, codigo:'SIN_EXCESO'}` (alguien ya lo arregló).
- Borra los envasados del grupo en estado `cola` (los de partes ya trabajadas quedan), con sus
  consumibles, participaciones, alertas y eventos.
- Registra un evento en la fabricación: `accion='editar'`,
  `datos={"envasados_borrados":[{presentacion, cantidad}], "motivo":"granel_excedido"}`, con
  `empleado_id = p_registra` y `usuario_id = auth.uid()`.
- Devuelve `{ok:true, borrados:n}`.
- Para granel de stock sin fabricación, una variante con `p_envasado` (cualquier envasado del grupo).
  Una sola función con `p_entidad text, p_id uuid, p_registra uuid default null`.
- Si un `produccion.documentos` queda sin envasados ni fabricaciones que lo usen, se borra la fila
  (el PDF en Storage queda; no se puede borrar por SQL).

## 2. Front

- **Errores** (`src/lib/errores.ts`): `GRANEL_EXCEDIDO` → «Los envasados de este lote suman 1050 L y el
  granel es 1000 L. Hay que borrarlos y cargar el envasado correcto.»; `SIN_EXCESO` → «Ya está corregido.»
- **Subir envasado / cargar a mano** (`SubirEnvasado.tsx`): en la vista previa, por fabricación elegida,
  «Suman X L · granel Y L» y, si se pasa (contando los envasados ya cargados de esa fabricación), aviso
  rojo «Se pasa del granel: no se van a poder iniciar». No impide guardar. Cálculo en
  `src/domain/granel.ts` (puro, con tests).
- **Flujo**: chip rojo «No coincide con el granel» en la tarjeta de la fabricación y en las de sus
  envasados (dato: alerta `granel_excedido` abierta para esa fabricación). En el detalle, botón
  **«Borrar envasados sin iniciar»** → confirmación con la lista (presentación × cantidad, total) →
  RPC → toast. Visible para panel y encargada.
- **Alertas**: la nueva alerta abre el detalle de la fabricación (como `falta_envasado`).
- **Tablet de planta**: al tocar Iniciar de un envasado trabado muestra el mensaje de `GRANEL_EXCEDIDO`.
- **Tipos** (`database.types.ts`): firma de la RPC nueva.
- **DEMO**: el simulador no replica la regla (como 022/031).

## 3. Errores

| Código | Cuándo | Mensaje |
| --- | --- | --- |
| `GRANEL_EXCEDIDO` | iniciar un envasado de un grupo que se pasa | ver arriba |
| `SIN_EXCESO` | borrar cuando ya no hay exceso | «Ya está corregido.» |
| `NO_AUTORIZADO` | encargada sin `p_registra` válido / planta | «Volvé a elegir quién sos» |

## 4. Pruebas

- **SQL** `supabase/tests/granel_excedido.test.sql`: exacto inicia; corto inicia; pasado → `GRANEL_EXCEDIDO`
  y alerta con el texto; corregir la cantidad borra la alerta; polvo en kg; granel de stock sin
  fabricación; borrar como panel y como encargada (con y sin `p_registra`); planta no puede borrar;
  los envasados ya iniciados no se borran; queda el evento en la fabricación; `SIN_EXCESO`.
- **Vitest**: `domain/granel.ts`; aviso en la vista previa de SubirEnvasado; chip en el Flujo; botón y
  confirmación en el detalle; mensajes de error.

## 5. Fuera de alcance

Fraccionados; margen de tolerancia; borrar el PDF de Storage; la DEMO.
