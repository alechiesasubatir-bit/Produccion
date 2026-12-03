# Roles de planta (fabricantes, operarias, encargadas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La tablet de planta queda solo para fabricantes y fabricaciones; las encargadas, desde su propia tablet (Flujo, Planta, Historial, Alertas), asignan y registran el envasado/fraccionado de las operarias; el rol de cada persona se edita en Configuración → Operarias.

**Architecture:** Una migración (026) agrega `operarias.rol`, el rol de usuario `encargada` (`es_encargada()`), `eventos.registra_empleado`, el parámetro `p_registra` de `accion()` con las reglas por rol, y la alerta `sin_operaria` con trigger para que aparezca al instante. En el front, `PanelApp` gana un modo `encargada` (ruta `/encargada`, contexto `ModoPanel`) que limita pestañas y botones; el detalle del Flujo suma «Asignar / Sumar / Sacar operaria» para envasado y fraccionado; la tablet filtra fabricantes y fabricaciones.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía `execute_sql`), React 19 + TypeScript + Vite, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-roles-encargadas-design.md`

## Global Constraints

- Esquema `produccion`, proyecto Supabase Plataforma `iyqufnmpjkyfzspujwyf`. Migración: `supabase/migrations/20261203000026_produccion_roles.sql`.
- `accion()` nunca lanza errores de negocio: devuelve `{ok:false, codigo, detalle}`.
- `accion()` se parchea con `pg_get_functiondef` + reemplazo de anclas que deben aparecer **exactamente una vez** (patrón de la 022). Como cambia la firma: capturar la definición, `drop function produccion.accion(text, uuid, text, uuid, text, jsonb)`, crear la nueva con `p_registra uuid default null` al final, re-otorgar `execute` a `authenticated` (revocar de `public, anon`).
- Columnas nuevas de vistas existentes van **al final** (`v_operarias.rol`, `v_historial.registro`).
- Valores exactos: roles de persona `'fabricante' | 'operaria' | 'encargada'` (default `'operaria'`); rol de usuario `'encargada'`; código `ROL_NO_PERMITIDO`; tipo de alerta `'sin_operaria'`; columna `eventos.registra_empleado uuid references core.funcionarios (id)`.
- Textos de alerta: `Envasado de <producto> <presentación> (<tanque>) en cola: asigná operarias.` / `Fraccionado de <producto> <presentación> en cola: asigná operarias.`
- Sin hex fuera de `src/ui/tokens.css` (lo vigila `sinHex.test`). Sin tooltips: la info siempre visible.
- Repo público: nunca datos reales en fixtures.
- Tests SQL: bundle = migración 026 + `supabase/tests/_fixtures.sql` + test, cerrado con un `DO` que hace `raise exception` con el resumen de `_tap` (rollback forzado). `execute_sql` con DDL pide confirmación del conector que vence en 2 min. Bundles ≤ ~82 KB. No correr en horario de planta (toman locks).
- No aplicar la migración a producción ni publicar sin OK explícito del usuario. Migración primero, front después, nunca en paralelo.

## Review Focus

1. **Persona sin rol de fabricante en la tablet** (todas arrancan `operaria`): la tablet debe mostrar un vacío que explique «Nadie marcado como fabricante: pedile al administrador que lo marque en Configuración → Operarias», no una lista vacía muda. → Task 9.
2. **Encargada desactivada o cambiada de rol con la sesión abierta**: `accion()` devuelve `NO_AUTORIZADO`; el front vuelve a «¿Quién sos?» en vez de mostrar un error genérico. → Task 7.
3. **Asignar varias operarias y falla la segunda** (`OPERARIA_OCUPADA` por carrera): la orden queda iniciada con la primera, el aviso nombra a quien no entró y el diálogo no se cierra. → Task 8.
4. **Cambiar el rol de una fabricante que tiene una fabricación en curso**: no se rompe nada; puede salir/finalizar lo propio (la regla de rol aplica al `iniciar`/`sumarse`, no a `salir`/`pausar`/`finalizar` de lo ya tomado). → Task 2.
5. **Pausa General activa**: la encargada no puede asignar ni finalizar (`PAUSA_GENERAL`), el aviso lo dice con la hora; el administrador sí puede. → Task 2 y Task 8.

---

### Task 1: Migración 026 — roles, usuario encargada, `registra_empleado`

**Files:**
- Create: `supabase/migrations/20261203000026_produccion_roles.sql` (sección 1)
- Modify: `supabase/tests/_fixtures.sql`
- Create: `supabase/tests/roles.test.sql`

**Interfaces:**
- Produces: `produccion.operarias.rol`; `produccion.es_encargada() returns boolean`; `public.perfiles.rol_produccion` admite `'encargada'`; `set_rol_usuario(p_usuario, p_rol)` admite `'encargada'`; `v_operarias.rol` (al final); `produccion.eventos.registra_empleado`. Fixtures: E1 Laura Paz = `fabricante`, E2 Rosa Díaz = `operaria`, nuevo E4 `…e4` «Marta Sol» = `encargada`, nuevo E5 `…e5` «Inés Gil» = `operaria`; usuario `U_ENC` `…a4` (`test-encargada@prodcontrol.test`) con `rol_produccion = 'encargada'`.

- [ ] **Step 1: Write the failing test** `roles.test.sql` (sección esquema), aserciones:
  - `has_column('produccion','operarias','rol')`; insert con `rol='jefa'` → `throws_ok` 23514.
  - Como `U_ENC` (`set local role authenticated; set local request.jwt.claims = '{"sub":"…a4"}'`): `es_encargada()` = true, `es_panel()` = false, `es_planta()` = false; `select count(*) from produccion.v_flujo` no da error; `select rol from produccion.v_operarias where empleado_id = '…e4'` = `'encargada'`.
  - Como `U_PANEL`: `set_rol_usuario('…a3', 'encargada')` no lanza; como `U_ENC`: lanza `NO_AUTORIZADO`.
  - Como `U_ENC`: `insert into produccion.envasados …` → `throws_ok` (no escribe tablas directo).
  - `has_column('produccion','eventos','registra_empleado')`.
- [ ] **Step 2:** Correr bundle (026 vacía + fixtures + test). Esperado: falla por columnas/función inexistentes.
- [ ] **Step 3: Implementar sección 1 de la 026.** `es_encargada()` copia `es_planta()` con `'encargada'`, mismos grants. Si `perfiles` tiene check de `rol_produccion`, ampliarlo. `set_rol_usuario`: `create or replace` con la lista `('panel','planta','encargada')`. Políticas: para cada política de `select` cuyo `using` contenga `es_planta()` (listarlas con `select … from pg_policies where schemaname='produccion'`), recrearla sumando `or (select produccion.es_encargada())`. Vistas `security_invoker` heredan. `grant select (rol) on produccion.operarias to authenticated; grant update (rol) on produccion.operarias to authenticated;` (la política de update ya es solo panel). `v_operarias`: `create or replace view` con `o.rol` al final.
- [ ] **Step 4:** Actualizar `_fixtures.sql` (roles de E1/E2, E4, E5, `U_ENC`) y correr el bundle. Esperado: todo `ok`.
- [ ] **Step 5: Commit** `feat(db): rol de las operarias y usuario encargada (026, parte 1)`.

### Task 2: Migración 026 — `accion()` por rol y `p_registra`

**Files:**
- Modify: `supabase/migrations/20261203000026_produccion_roles.sql` (sección 2)
- Modify: `supabase/tests/roles.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces: `produccion.accion(p_entidad text, p_id uuid, p_accion text, p_empleado_id uuid default null, p_pin text default null, p_cantidades jsonb default null, p_registra uuid default null) returns jsonb`; código `ROL_NO_PERMITIDO`; `cargar_consumible(p_id, p_lote, p_empleado_id, p_registra uuid default null)`; `pausa_general`/`arranque_general` aceptan `es_encargada()`.

- [ ] **Step 1: Tests que fallan** (en `roles.test.sql`, cada caso con su usuario y `is(accion(...)->>'codigo', …)`):
  - Tablet (`U_TABLET`) + E1 fabricante: `iniciar` fabricación A → ok; `iniciar` fabricación B (otra, otro tanque de fixture) → ok (paralelo).
  - Tablet + E2 operaria: `iniciar` fabricación → `ROL_NO_PERMITIDO`.
  - Tablet + E1: `iniciar` envasado → `ROL_NO_PERMITIDO`.
  - Tablet + E1 con fabricación en curso, E1 pasado a `operaria` por el panel: `pausar` y `finalizar` su fabricación → ok (Review Focus 4).
  - Encargada (`U_ENC`) sin `p_registra`: `iniciar` envasado por E2 → `NO_AUTORIZADO`. Con `p_registra = E2` (no encargada) → `NO_AUTORIZADO`.
  - Encargada con `p_registra = E4`: `iniciar` envasado por E2 → ok, y `select registra_empleado from produccion.eventos where entidad_id = <env> and accion = 'iniciar'` = E4; `participaciones` abierta a nombre de E2. `sumarse` E5 → ok. `iniciar` otro envasado por E2 → `OPERARIA_OCUPADA`.
  - Encargada: `iniciar` envasado por E1 (fabricante) → `ROL_NO_PERMITIDO`; `cancelar` envasado → `ROL_NO_PERMITIDO`; cualquier acción sobre fabricación → `ROL_NO_PERMITIDO`.
  - Encargada: `finalizar` sin `p_cantidades` → `CANTIDAD_REQUERIDA`.
  - Pausa General abierta (insertarla como en `pausa_general.test.sql`): encargada `iniciar` → `PAUSA_GENERAL`; panel `iniciar` envasado con `p_empleado_id = E5` → ok.
  - Encargada `cargar_consumible` con `p_registra = E4` → ok; `pausa_general('[]')` como encargada → no `NO_AUTORIZADO`.
- [ ] **Step 2:** Correr bundle. Esperado: fallan (firma sin `p_registra`, sin `ROL_NO_PERMITIDO`).
- [ ] **Step 3: Implementar sección 2** (patrón 022, anclas tomadas de la definición vigente en la base — leerla con `pg_get_functiondef` antes de elegirlas):
  - Declarar `v_enc boolean := produccion.es_encargada();`. Paso 1 «Rol»: `if not (v_panel or v_planta or v_enc)`.
  - Tras el paso 1, bloque nuevo «1a. Rol por pantalla»:
    - `v_enc and not v_panel`: `p_registra` debe existir en `operarias` con `rol='encargada'` y `activo` (si no → `NO_AUTORIZADO`); `p_entidad` en envasado/fraccionado y `p_accion <> 'cancelar'` (si no → `ROL_NO_PERMITIDO`); `p_empleado_id` obligatorio (si no → `NO_AUTORIZADO`).
    - `v_planta and not v_panel`: `p_entidad = 'fabricacion'` (si no → `ROL_NO_PERMITIDO`); en `iniciar`/`sumarse` la persona debe ser `fabricante` (si no → `ROL_NO_PERMITIDO`).
    - Cualquiera (panel incluido): en envasado/fraccionado, `iniciar`/`sumarse` con `p_empleado_id` exige `rol='operaria'` (si no → `ROL_NO_PERMITIDO`).
  - Pausa General (paso 1b) y cantidades obligatorias: donde hoy dice `not v_panel` ya cubre a la encargada (no tocar); verificarlo con los tests.
  - `OPERARIA_OCUPADA`: el `select` que busca «otra orden abierta» se limita a envasados/fraccionados cuando `p_entidad = 'fabricacion'` (una fabricante solo tiene fabricaciones; las de envasado no pueden estar en fabricaciones por la regla de rol).
  - Todos los `insert into produccion.eventos` de `accion()` suman `registra_empleado = p_registra` (cambiar la lista de columnas y valores en cada ancla).
  - `drop` + `create` + grants según Global Constraints. `cargar_consumible` y `pausa_general`/`arranque_general`: mismo patrón de parche, sumar `es_encargada()` a su chequeo de rol (`cargar_consumible` además valida `p_registra` como arriba).
- [ ] **Step 4:** Correr bundle. Esperado: todo `ok`.
- [ ] **Step 5: Commit** `feat(db): accion() por rol, encargada registra por la operaria (026, parte 2)`.

### Task 3: Migración 026 — alerta `sin_operaria` al instante e historial

**Files:**
- Modify: `supabase/migrations/20261203000026_produccion_roles.sql` (sección 3)
- Modify: `supabase/tests/roles.test.sql`

**Interfaces:**
- Produces: `produccion._avisos_asignacion(p_entidad text, p_id uuid) returns void` (security definer); triggers `avisos_asignacion` en `fabricaciones`, `envasados`, `fraccionados` (`after insert or update of estado`); `revisar_alertas()` incluye `sin_operaria`; `v_historial.registro text` (nombre de `registra_empleado`, al final).

- [ ] **Step 1: Tests que fallan:**
  - Crear un envasado en cola (como panel) → existe `alertas` con `tipo='sin_operaria'`, `entidad_id` = ese envasado, `texto` empieza con `Envasado de Lavandina-test 5L-test (T-TEST) en cola`.
  - Encargada lo inicia → la alerta ya no existe.
  - Crear fraccionado en cola → alerta `sin_operaria`; panel lo cancela → no existe.
  - Fabricación pasa a `para_envasar` (vía `registrar_control` aprobado) sin envasado → existe `falta_envasado` sin esperar al cron.
  - Encargada lee `alertas` → ve las filas; `v_historial` del envasado iniciado tiene `registro = 'Marta Sol'`.
- [ ] **Step 2:** Correr bundle. Esperado: fallan.
- [ ] **Step 3: Implementar.** `alertas_tipo_check` suma `'sin_operaria'`. `_avisos_asignacion` borra/crea las alertas `sin_operaria` (envasado/fraccionado en `cola`) y `falta_envasado` (fabricación `para_envasar` sin envasados; para un envasado nuevo, re-evalúa su `fabricacion_id`) de esa sola fila, `on conflict (tipo, entidad_id) do nothing`. `revisar_alertas()` (parche por ancla): sumar el borrado y el insert de `sin_operaria` con la misma lógica (barrido de respaldo). `v_historial`: `create or replace` con `registro` al final (join a `core.funcionarios` por `eventos.registra_empleado`).
- [ ] **Step 4:** Correr bundle. Esperado: todo `ok`.
- [ ] **Step 5: Commit** `feat(db): aviso sin_operaria al instante y quién registró en el historial (026, parte 3)`.

### Task 4: Adaptar los tests SQL existentes

**Files:**
- Modify: `supabase/tests/tablet.test.sql`, `participaciones.test.sql`, `pausa_general.test.sql`, `envasado_documento.test.sql`, `rpc.test.sql`, `control.test.sql`, `rls.test.sql`, `vistas.test.sql`, `alerta_control.test.sql`, `vida_util.test.sql`, `estado.test.sql`, `panel.test.sql`, `formula_mp.test.sql`, `mp_sin_lote.test.sql`, `analisis.test.sql`

- [ ] **Step 1:** Correr cada bundle (026 + fixtures + test) y anotar fallas.
- [ ] **Step 2:** Por cada falla de envasado/fraccionado desde `U_TABLET`: pasar ese tramo a `U_ENC` con `p_registra = E4` y operarias E2/E5. Fallas de conteo de alertas por la nueva `sin_operaria`: restar la línea base o filtrar por tipo. No cambiar lo que el test prueba.
- [ ] **Step 3:** Correr todos. Esperado: 0 fallas en los 16 archivos (incluido `roles`).
- [ ] **Step 4: Commit** `test(db): los tests de envasado actúan como encargada`.

### Task 5: Front — tipos, roles y acciones

**Files:**
- Modify: `src/lib/database.types.ts`, `src/auth/rol.ts`, `src/auth/rol.test.ts`, `src/domain/acciones.ts`, `src/domain/acciones.test.ts`, `src/lib/acciones.ts`, `src/lib/acciones.test.ts`, `src/lib/errores.ts`, `src/lib/errores.test.ts`

**Interfaces:**
- Produces: `type Rol = 'panel' | 'planta' | 'encargada'`; `type RolPersona = 'fabricante' | 'operaria' | 'encargada'` (en `src/domain/roles.ts`, nuevo, con `ROLES_PERSONA: { valor: RolPersona; texto: string }[]` = Fabricante/Operaria/Encargada); `accionesPosibles(entidad, estado, rol: 'panel' | 'planta' | 'encargada')`; `ejecutarAccion({…, registra?: string})` manda `p_registra`; `guardarConsumible(id, lote, empleadoId?, registra?)`; `accionPorOperaria(p: {entidad: 'envasado'|'fraccionado'; id; accion: 'iniciar'|'sumarse'|'salir'|'pausar'|'reanudar'|'finalizar'; empleadoId: string; registra?: string; cantidades?: Cantidad[]})`; `CodigoError` suma `ROL_NO_PERMITIDO`.

- [ ] **Step 1: Tests que fallan:**
  - `rolDePerfil({rol:'empleado', rol_produccion:'encargada', activo:true})` = `'encargada'`; admin con `rol_produccion='encargada'` sigue `'panel'`.
  - `accionesPosibles('envasado','cola','encargada')` = `['iniciar']`; `('envasado','activo','encargada')` = `['pausar','finalizar']`; `('fabricacion','fabricando','encargada')` = `[]`.
  - `ejecutarAccion({…, registra:'e4'})` llama `rpc('accion', …p_registra:'e4')`.
  - `mensajeError({codigo:'ROL_NO_PERMITIDO'}).texto` = `'Eso no se puede hacer desde acá.'`.
- [ ] **Step 2:** `npx vitest run src/auth src/domain/acciones src/lib` → fallan.
- [ ] **Step 3:** Implementar. Tipos a mano en `database.types.ts`: `operarias.rol`, `v_operarias.rol`, `eventos.registra_empleado`, `v_historial.registro`, `accion.Args.p_registra?`, `cargar_consumible.Args.p_registra?`. `accionPorOperaria` = `ejecutarAccion` con nombre explícito (el panel no manda `registra`).
- [ ] **Step 4:** Correr. Esperado: PASS.
- [ ] **Step 5: Commit** `feat: tipos y acciones con rol encargada`.

### Task 6: Configuración — rol de las personas y usuario encargada

**Files:**
- Modify: `src/panel/config/Operarias.tsx`, `src/panel/config/datosPersonas.ts`, `src/panel/config/Usuarios.tsx`, `src/panel/config/personas.test.tsx`

**Interfaces:**
- Consumes: `RolPersona`, `ROLES_PERSONA` (Task 5).
- Produces: `OperariaConfig.rol: RolPersona`; `cambiarRol(empleadoId: string, rol: RolPersona): Promise<{error: unknown}>`; `altaOperaria({…, rol})`; `setRol(usuario, rol: 'panel'|'planta'|'encargada'|null)`.

- [ ] **Step 1: Tests que fallan** (`personas.test.tsx`):
  - La tabla tiene columna «Rol» con un `combobox` por fila (accessible name `Rol de <nombre>`) con el valor actual; cambiarlo a «Fabricante» llama `update({rol:'fabricante'})` para ese `empleado_id` y recarga.
  - El alta tiene select «Rol» con «Operaria» elegido por defecto y lo manda en el insert.
  - Usuarios: el select de rol ofrece «Encargada (tablet)» y lo manda como `'encargada'`; la opción `panel` se lee «Panel (administración)».
- [ ] **Step 2:** `npx vitest run src/panel/config` → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(config): rol de cada persona y usuario de encargadas`.

### Task 7: Modo encargada — ruta, «¿Quién sos?» y pantallas limitadas

**Files:**
- Create: `src/panel/modo.tsx`, `src/panel/QuienSoy.tsx`, `src/panel/modoEncargada.test.tsx`
- Modify: `src/App.tsx`, `src/auth/RequireRol.tsx` (sin cambio de firma: `rol: Rol`), `src/panel/PanelApp.tsx`, `src/panel/Flujo.tsx`, `src/panel/DetalleFlujo.tsx`, `src/panel/Tanques.tsx` (o donde viva «Usar T-xx»), `src/panel/estilos/<área>.css`

**Interfaces:**
- Consumes: `Rol` (Task 5), `useInactividad` de `src/planta/useInactividad.ts`, `Avatar`/estilo de `QuienTrabaja`.
- Produces: `type ModoPanel = { modo: 'admin' } | { modo: 'encargada'; encargada: { empleado_id: string; nombre: string }; olvidar: () => void }`; `ModoPanelProvider`, `useModoPanel(): ModoPanel` (default `{modo:'admin'}`); `PanelApp({ base, demo, modo?: 'admin' | 'encargada' })`.

- [ ] **Step 1: Tests que fallan** (`modoEncargada.test.tsx`, con los mocks de `PanelApp.test.tsx`):
  - `PanelApp modo="encargada" base="/encargada"`: primero muestra «¿Quién sos?» con solo las `v_operarias` de `rol='encargada'`.
  - Tras elegir «Marta Sol»: barra con «Encargada: Marta Sol» y botón «Cambiar»; pestañas exactamente Flujo, Planta, Historial, Alertas; está el botón de Pausa General; no están «+ Nueva orden», KPIs, Configuración, Monitor, Tablet ni DEMO.
  - En el detalle de una fabricación: sin botones de acción ni «Cargar envasado», «Editar», «Controlar».
  - Una acción que devuelve `NO_AUTORIZADO` vuelve a «¿Quién sos?» (Review Focus 2).
  - Sin uso por `INACTIVIDAD_MS` (mismo valor que la tablet; exportarlo si no lo está) vuelve a «¿Quién sos?».
- [ ] **Step 2:** `npx vitest run src/panel/modoEncargada` → fallan.
- [ ] **Step 3:** Implementar. `App.tsx`: `Inicio` redirige `encargada` → `/encargada`; ruta `/encargada/*` con `RequireRol rol="encargada"` y `PanelApp base="/encargada" modo="encargada"`. `PESTANAS` gana `enEncargada: boolean` (Flujo, Planta, Historial, Alertas). Los componentes que esconden cosas leen `useModoPanel()`; el detalle usa `accionesPosibles(…, modo === 'encargada' ? 'encargada' : 'panel')`.
- [ ] **Step 4:** Correr. Esperado: PASS; `npx vitest run src/panel` sin regresiones.
- [ ] **Step 5: Commit** `feat: tablet de encargadas con Flujo, Planta, Historial y Alertas`.

### Task 8: Detalle de envasado/fraccionado — asignar, sumar, sacar, finalizar

**Files:**
- Create: `src/panel/AsignarOperarias.tsx`, `src/panel/asignarOperarias.test.tsx`
- Modify: `src/panel/DetalleFlujo.tsx`, `src/panel/Flujo.tsx`, `src/panel/TarjetaFlujo.tsx`, `src/panel/datosTanque.ts` (si hace falta listar operarias libres)

**Interfaces:**
- Consumes: `accionPorOperaria`, `guardarConsumible` (Task 5); `useModoPanel` (Task 7); `DeclararCantidad` (`src/planta/DeclararCantidad.tsx`: `personas, unidadInicial, titulo, onConfirmar(c: Cantidad[]), onCancelar`); `ChecklistConsumibles` (`entidad, entidadId, empleadoId, habilitado`); `v_tareas.operarias` / `v_flujo` para saber quién está ocupada y dónde.
- Produces: `AsignarOperarias({ titulo, operarias: { empleado_id; nombre; ocupadaEn: string | null }[], multiple: boolean, onConfirmar(ids: string[]), onCancelar })`; función `asignar(fila, ids, registra?) : Promise<{ok: true} | {ok: false; texto: string}>` en `src/panel/asignar.ts` (iniciar con `ids[0]`, `sumarse` con el resto en orden; corta en la primera falla y devuelve `No pude sumar a <nombre>: <texto>`).

- [ ] **Step 1: Tests que fallan:**
  - `asignar`: con `[e2, e5]` llama `iniciar(e2)` y luego `sumarse(e5)`; si `sumarse` devuelve `OPERARIA_OCUPADA` con detalle `Envasado T-03`, devuelve `{ok:false, texto:'No pude sumar a Inés Gil: ya está en Envasado T-03.'}` (Review Focus 3).
  - Detalle de envasado en cola (admin y encargada): botón «Asignar operarias» (no «Iniciar»); el diálogo lista solo `rol='operaria'` activas, las ocupadas deshabilitadas con «en Envasado T-03» visible; confirmar con 2 elegidas llama `asignar` con `registra` = encargada (en admin, sin `registra`).
  - Envasado activo: «Sumar operaria» (diálogo de una), «Sacar operaria» → elegir a quién → `DeclararCantidad` de esa persona → `salir` con su cantidad; «Finalizar» → `DeclararCantidad` con todas las que siguen → `finalizar` con las cantidades; checklist de consumibles visible con `empleadoId` = primera operaria en la orden y `registra`.
  - Envasado pausado: «Reanudar» y «Sumar/Sacar operaria».
  - Respuesta `PAUSA_GENERAL` muestra el texto de `mensajeError` con la hora (Review Focus 5).
- [ ] **Step 2:** `npx vitest run src/panel/asignarOperarias src/panel/flujo` → fallan.
- [ ] **Step 3:** Implementar. En `DetalleFlujo`, para envasado/fraccionado el `iniciar` de `accionesPosibles` se reemplaza por «Asignar operarias»; `pausar`/`reanudar` siguen por `accionPorOperaria` con la primera operaria activa de la orden como `empleadoId`.
- [ ] **Step 4:** Correr. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(flujo): la encargada asigna, suma y saca operarias del envasado`.

### Task 9: Tablet de planta — solo fabricantes y fabricaciones

**Files:**
- Modify: `src/planta/PlantaApp.tsx`, `src/planta/QuienTrabaja.tsx`, `src/domain/tareas.ts`, `src/domain/tareas.test.ts`, `src/planta/MisTareas.tsx`, `src/planta/planta.test.tsx`, `src/planta/tareas.test.tsx`

- [ ] **Step 1: Tests que fallan:**
  - `clasificarTareas` ignora envasados y fraccionados (las 4 listas solo tienen fabricaciones); una fabricante con dos fabricaciones propias las tiene ambas en `mias`.
  - «¿Quién trabaja?» lista solo `rol='fabricante'`; sin ninguna muestra «Nadie está marcado como fabricante. Pedile a un administrador que lo marque en Configuración → Operarias.» (Review Focus 1).
  - En Mis tareas no aparece el checklist de consumibles.
- [ ] **Step 2:** `npx vitest run src/planta src/domain/tareas` → fallan.
- [ ] **Step 3:** Implementar (sacar `llevaConsumibles` y su render de `MisTareas`).
- [ ] **Step 4:** Correr. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(planta): la tablet es de las fabricantes`.

### Task 10: Alertas abren la orden; Historial muestra quién registró

**Files:**
- Modify: `src/panel/alertas/Alertas.tsx`, `src/panel/alertas/alertas.test.tsx`, `src/domain/alertas.ts`, `src/panel/Flujo.tsx`, `src/panel/TarjetaFlujo.tsx`, `src/panel/historial/Historial.tsx` (+ su test), `src/domain/historial.ts`

**Interfaces:**
- Produces: Flujo abre el detalle si la URL trae `?orden=<entidad>:<id>` (`TarjetaFlujo` prop `abrirAlMontar?: boolean`); `Alertas` usa `useModoPanel`/`base` para navegar.

- [ ] **Step 1: Tests que fallan:**
  - Alerta `sin_operaria` muestra «Asignar» que navega a `<base>?orden=envasado:<id>`; `falta_envasado` sigue con su botón actual.
  - Flujo con `?orden=envasado:x` abre el detalle de esa tarjeta.
  - Historial: un evento con `registro='Marta Sol'` muestra «registró: Marta Sol».
- [ ] **Step 2:** Correr → fallan.
- [ ] **Step 3:** Implementar (etiqueta legible del tipo `sin_operaria` = «Sin operaria» en `domain/alertas.ts`).
- [ ] **Step 4:** Correr. Esperado: PASS.
- [ ] **Step 5: Commit** `feat: el aviso lleva a la orden y el historial dice quién registró`.

### Task 11: DEMO

**Files:**
- Modify: `src/demo/catalogo.ts`, `src/demo/simulador.ts`, `src/demo/fetchDemo.ts`, `src/demo/motor.ts` (si elige operarias), y sus tests

- [ ] **Step 1: Test que falla:** `v_operarias` de la demo trae `rol` (al menos 2 fabricantes, 3 operarias, 1 encargada); `fetchDemo` acepta `p_registra` sin romper; el motor solo pone fabricantes en fabricaciones y operarias en envasado/fraccionado.
- [ ] **Step 2:** `npx vitest run src/demo` → falla.
- [ ] **Step 3:** Implementar lo mínimo (sin replicar `ROL_NO_PERMITIDO`).
- [ ] **Step 4:** `npx vitest run` completo → PASS.
- [ ] **Step 5: Commit** `feat(demo): roles en las operarias simuladas`.

### Task 12: e2e, verificación completa y publicación (con OK del usuario)

**Files:**
- Modify: `e2e/planta.spec.ts`, `e2e/panel.spec.ts`, `e2e/mocks.ts` (los que usan envasado desde la tablet)

- [ ] **Step 1:** `npx playwright test --workers=1` y ajustar los que tomaban envasados en la tablet. Esperado: todo verde.
- [ ] **Step 2:** `npx vitest run`, `npx tsc -b`, `npm run lint`, `npm run build` → sin errores.
- [ ] **Step 3:** Pedir OK al usuario. Aplicar 026 con `apply_migration`; verificar: `select prosrc like '%ROL_NO_PERMITIDO%' from pg_proc where proname='accion'` = true, una sola firma de `accion`, `select count(*) from produccion.operarias where rol is null` = 0.
- [ ] **Step 4:** Recién después: merge squash a `main`, `gh auth switch -u alechiesasubatir-bit`, push, `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`, volver a `achiesa77-ctrl`; esperar el deploy OK.
- [ ] **Step 5:** Avisar al usuario los pasos manuales: marcar fabricantes y encargadas en Configuración → Operarias; crear/asignar el usuario «Encargada (tablet)» en Configuración → Usuarios.
