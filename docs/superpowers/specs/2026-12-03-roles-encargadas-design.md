# Roles de planta: fabricantes, operarias y encargadas — diseño

Fecha: 2026-12-03 · Estado: borrador para revisión del usuario

## Objetivo

Separar quién hace qué en planta:

- **Fabricantes**: usan la tablet de planta, solo para fabricaciones. Pueden estar en varias a la vez.
- **Operarias**: hacen envasado y fraccionado. **No usan ninguna pantalla**; las asigna y registra una encargada.
- **Encargadas**: supervisan desde su propia tablet (usuario compartido) que muestra solo Flujo, Planta,
  Historial y Alertas. Manejan envasados/fraccionados por las operarias y pueden apretar Pausa General.
- **Administradores**: la app completa, como hoy (y ahora también pueden asignar operarias).

El rol de cada persona se elige en Configuración → Operarias (alta, editar rol, desactivar).

Éxito = la tablet de planta solo muestra fabricaciones y fabricantes; un envasado en cola dispara al instante
un aviso a encargadas/administradores; la encargada lo arranca con una o más operarias y lo cierra con la
cantidad de cada una; productividad, tiempos e historial siguen saliendo por operaria.

## Decisiones tomadas con el usuario

| Tema | Decisión |
|---|---|
| Entrada de la encargada | Usuario compartido con rol nuevo `encargada`; al entrar toca su nombre (como la tablet de planta) |
| Aviso al terminar la fabricación | Si el envasado existe: «asigná operarias». Si no: «falta envasado» (lo crea un administrador) |
| Fraccionados | Mismo aviso «sin operaria» que los envasados |
| Operaria de envasado en dos órdenes | No: una sola a la vez (regla `OPERARIA_OCUPADA` actual) |
| Paralelo | Solo fabricantes, solo en fabricaciones |
| Permisos de la encargada | Envasados/fraccionados (asignar, sumar, sacar, pausar, reanudar, finalizar, consumibles) + Pausa General. No crea, edita ni cancela órdenes; no hace el control |
| Mecanismo | Camino 1: ampliar `accion()` (no RPC paralelas) |

## 1. Datos (migración 026)

### 1.1 Rol de la persona

```sql
alter table produccion.operarias
  add column rol text not null default 'operaria'
  check (rol in ('fabricante', 'operaria', 'encargada'));
```

- Las filas existentes quedan como `operaria`. Después de publicar, el administrador marca fabricantes y
  encargadas (hasta entonces la tablet de planta no lista a nadie). Se avisa en el despliegue.
- `grant select (rol)` y `grant update (rol)` para el panel (la política de update ya es solo panel).
- `v_operarias` suma `rol` **al final** (no reordenar columnas de una vista existente).

### 1.2 Usuario «encargada»

- `public.perfiles.rol_produccion` acepta `'encargada'` (si hay check, se amplía).
- `produccion.es_encargada()`: igual que `es_planta()` con `rol_produccion = 'encargada'`.
- `set_rol_usuario` acepta `'encargada'`.
- Políticas de lectura: donde hoy dice `es_panel() or es_planta()`, se suma `es_encargada()`
  (tablas y vistas que usan Flujo, Planta, Historial y Alertas, incluida `alertas` solo lectura).
  La encargada **no** escribe tablas directo: todo por RPC.

### 1.3 Quién registró

```sql
alter table produccion.eventos add column registra_empleado uuid references core.funcionarios (id);
```

Lo completa `accion()` cuando actúa una encargada (su `empleado_id`). `empleado_id` del evento sigue
siendo la operaria por la que se actúa. Para un administrador, `usuario_id` ya identifica quién fue.
`v_historial` suma al final el nombre de quien registró (`registro`), para mostrar «registró: Ana».

## 2. `accion()` (parche con `pg_get_functiondef` + reemplazo de anclas, como en 022)

Nuevo parámetro al final: `p_registra uuid default null` (empleado de la encargada). Como cambia la firma,
se hace `drop function` de la firma vieja y `create` de la nueva, con los mismos grants.

Reglas nuevas:

1. **Rol**: se permite si `es_panel() or es_planta() or es_encargada()`.
2. **Desde la tablet de planta** (`es_planta`, no panel):
   - `p_entidad` debe ser `fabricacion` → si no, `ROL_NO_PERMITIDO`.
   - La persona debe tener `rol = 'fabricante'` → si no, `ROL_NO_PERMITIDO`.
3. **Desde la encargada** (`es_encargada`, no panel):
   - `p_registra` obligatorio, debe ser una encargada activa (`rol='encargada'`) → si no, `NO_AUTORIZADO`.
   - `p_entidad` en `envasado`/`fraccionado` → si no, `ROL_NO_PERMITIDO`.
   - `p_accion` en `iniciar`, `sumarse`, `salir`, `pausar`, `reanudar`, `finalizar` (no `cancelar`).
   - `p_empleado_id` = la operaria por la que actúa (obligatorio, como en planta).
   - Bloqueada por Pausa General igual que la planta (las operarias están paradas).
   - Cantidades obligatorias en `salir`/`finalizar`, igual que planta (cero solo con motivo).
4. **Desde el panel**: puede iniciar/sumar/sacar en envasado y fraccionado indicando `p_empleado_id`
   (hoy ya puede sumar). No queda bloqueado por la Pausa General (como hoy).
5. **Operaria asignada a envasado/fraccionado**: debe tener `rol = 'operaria'` → si no, `ROL_NO_PERMITIDO`.
6. **`OPERARIA_OCUPADA`**: se omite solo si la entidad es `fabricacion` y la persona es fabricante; en ese caso
   el chequeo de «ya trabaja en otra» mira solo envasados/fraccionados (que una fabricante no tiene).
   Para operarias de envasado sigue igual (una sola orden a la vez).
7. Los eventos que inserta `accion()` llevan `registra_empleado = p_registra`.

`cargar_consumible` (consumibles de envasado/fraccionado) acepta también a la encargada (con `p_registra`).
`pausa_general` / `arranque_general` aceptan `es_encargada()` (hoy panel y planta).
`registrar_control` no cambia: sigue siendo panel o planta (fabricante de la sesión).

### 2.1 Iniciar con varias operarias

El front llama `iniciar` con la primera operaria y `sumarse` con cada una de las demás, en orden. Si una
falla (ej.: `OPERARIA_OCUPADA` por carrera), la orden ya quedó iniciada con las anteriores: el front lo
muestra («No pude sumar a X: está en Envasado T-03») y deja el detalle abierto para corregir.

## 3. Avisos

- Nuevo tipo de alerta **`sin_operaria`**: envasado o fraccionado en `cola`. Texto:
  «Envasado de Detergente 5 L (T-05) en cola: asigná operarias» /
  «Fraccionado de Pulidor 500 g en cola: asigná operarias». Se resuelve cuando sale de `cola`.
- **`falta_envasado`** (ya existe) cubre «la fabricación está lista y no tiene envasado»: lo resuelve un
  administrador subiendo el PDF.
- **Al instante**: un trigger `after insert or update of estado` en `fabricaciones`, `envasados` y
  `fraccionados` crea/borra las alertas `sin_operaria` y `falta_envasado` de esa fila (una función chica
  `produccion._avisos_asignacion(entidad, id)`; misma lógica que `revisar_alertas`, que también la gana para
  el barrido de cada 10 min). Las demás alertas siguen con el cron.
- Las ven encargadas y administradores en **Alertas** con el sonido actual. Tocar el aviso abre el detalle
  de la orden en el Flujo.

## 4. Front

### 4.1 Rutas y acceso

- `rolDePerfil` devuelve `'encargada'`; `Inicio` redirige a `/encargada`.
- `/encargada/*` = `PanelApp` con `modo="encargada"`:
  - Antes de nada, pantalla **«¿Quién sos?»** con las encargadas activas (reusa el estilo de
    `QuienTrabaja`). Inactividad → vuelve a esa pantalla (`useInactividad`, mismo plazo que la tablet).
  - Barra: «Encargada: Ana» + Salir. Pestañas: Flujo, Planta, Historial, Alertas. Botón de Pausa General.
  - Sin Nueva orden, Configuración, Productividad, Monitor, Tablet; en el detalle, sin Editar, Cancelar,
    Cargar envasado ni Control. Fabricaciones: solo lectura.
- `RequireRol` admite `encargada` para `/encargada`.
- Configuración → Usuarios: el selector de rol suma «Encargada».

### 4.2 Configuración → Operarias

- Columna **Rol** en la tabla con un `<select>` (Fabricante / Operaria / Encargada) que guarda al cambiar.
- El alta pide el rol (por defecto Operaria).
- `datosPersonas`: `listarOperarias` trae `rol`; nueva `cambiarRol(empleadoId, rol)`.

### 4.3 Detalle de envasado/fraccionado en el Flujo (encargada y administrador)

| Estado | Acciones |
|---|---|
| cola | **Asignar operarias**: lista de operarias activas (`rol='operaria'`), las ocupadas en gris con «en Envasado T-03»; elegir una o más → confirmar → `iniciar` + `sumarse` |
| activo | **Sumar operaria**, **Sacar operaria** (pide su cantidad), **Pausar**, **Finalizar** (cantidad de cada operaria que sigue), consumibles |
| pausado | **Reanudar**, sumar/sacar operaria |

Se reaprovechan `DeclararCantidad` y `ChecklistConsumibles` de la tablet y la sección `OperariasOrden`.
El panel no cambia `accionesPosibles` para fabricaciones; para envasado/fraccionado el `iniciar` pasa a
abrir «Asignar operarias». Para la encargada se agrega el rol `'encargada'` a `accionesPosibles`
(sin `cancelar`, sin acciones de fabricación).

Historial: columna/leyenda «registró: Ana» cuando el evento tiene `registra_empleado`.

### 4.4 Tablet de planta

- «¿Quién trabaja?» lista solo `rol='fabricante'`.
- «Mis tareas» muestra solo fabricaciones: en cola (tomar), en curso de otras (sumarse), propias
  (varias a la vez), en control (control). Se quitan envasados, fraccionados y su checklist de consumibles
  de la tablet.

### 4.5 DEMO

El simulador acepta el parámetro nuevo y el rol de las operarias (las de la demo: algunas fabricantes,
algunas operarias, una encargada) lo mínimo para no romperse. Sigue mostrando la vista de administrador;
no se replica `ROL_NO_PERMITIDO`.

## 5. Errores

| Código | Cuándo | Texto para el usuario |
|---|---|---|
| `ROL_NO_PERMITIDO` | rol de la persona o de la pantalla no admite esa acción | «Eso no se puede hacer desde acá» / «X no es operaria de envasado» |
| `OPERARIA_OCUPADA` | ya existe | «X ya está en Envasado T-03» |
| `NO_AUTORIZADO` | encargada sin `p_registra` válido | «Volvé a elegir quién sos» (y vuelve a «¿Quién sos?») |

`accion()` sigue devolviendo `{ok:false, codigo, detalle}` sin lanzar errores de negocio.

## 6. Pruebas

- **SQL (pgTAP)** `roles.test.sql`: tablet con fabricante ok / con operaria → `ROL_NO_PERMITIDO`;
  tablet sobre envasado → `ROL_NO_PERMITIDO`; fabricante en dos fabricaciones ok; operaria en dos envasados
  → `OPERARIA_OCUPADA`; encargada inicia por operaria (evento con `registra_empleado`); encargada sin
  `p_registra` → `NO_AUTORIZADO`; encargada cancelar / fabricación → rechazo; Pausa General bloquea a la
  encargada; alerta `sin_operaria` aparece al crear el envasado y se borra al iniciar; `falta_envasado`
  aparece al pasar a `para_envasar` sin envasado. Volver a correr `participaciones`, `pausa_general`,
  `envasado_documento`, `rpc` y `control` (fixtures: la operaria de prueba pasa a fabricante y se suma una
  operaria de envasado).
- **Vitest**: `rolDePerfil`, `accionesPosibles('encargada')`, Operarias (columna Rol), Asignar operarias,
  QuienTrabaja/MisTareas filtrando, PanelApp en modo encargada (pestañas visibles).
- **e2e**: ajustar los que usan envasado desde la tablet; agregar uno de la demo si cambia lo visible.

## 7. Despliegue

1. Aplicar 026 (con OK del usuario) y verificar (`prosrc` de `accion` con `ROL_NO_PERMITIDO`).
2. Recién después: merge, push, `gh workflow run deploy.yml`.
3. El usuario marca en Configuración → Operarias quiénes son fabricantes y encargadas, y en
   Configuración → Usuarios crea/asigna el usuario de la tablet de encargadas.

## Fuera de alcance

- Usuarios individuales por encargada.
- Que la encargada cree, edite o cancele órdenes o haga el control.
- Una persona con más de un rol.
