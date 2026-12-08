# Envasados que no coinciden con el granel — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que no se pueda iniciar un envasado cuando los envasados de su lote suman más que el granel; aviso en Alertas y Flujo, y borrado de los envasados sin iniciar (admin y encargada).

**Architecture:** Toda la regla vive en la base (migración 036): función `_exceso_granel`, trigger que mantiene la alerta `granel_excedido`, parche de `accion()` (código `GRANEL_EXCEDIDO`) y RPC `borrar_envasados_excedidos`. El front solo muestra: mensajes, chip y botón en el Flujo a partir de las alertas (ya en Realtime), y el aviso existente de la vista previa de Subir envasado.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía execute_sql), React + TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-granel-excedido-design.md`

## Global Constraints

- Proyecto Supabase **Plataforma** (`iyqufnmpjkyfzspujwyf`), esquema `produccion`. Es producción: `apply_migration` solo con OK explícito del usuario en el turno.
- `accion()` no lanza errores de negocio: dentro usa `raise exception using errcode = 'PC001', message = '<CODIGO>', detail = ...` y el handler lo devuelve como `{ok:false, codigo, detalle}`.
- Parchar `accion()` con `pg_get_functiondef` + `replace` de una ancla + `execute` (patrón de 022), nunca copiarla entera. Si la ancla no aparece exactamente una vez → `raise exception`.
- Comparación **exacta** (sin margen). Pasarse traba; quedar corto no.
- Encargada: `p_registra` debe ser operaria `rol='encargada'`, activa, funcionario `estado <> 'baja'`; si no, `NO_AUTORIZADO`.
- Repo público: nada de fórmulas reales en fixtures.
- Prettier, si se usa: `--single-quote --no-semi --print-width 140`.
- La DEMO no replica la regla.
- Textos en español rioplatense, como el resto de la app.

## Review Focus

1. **Cambiar la cantidad o presentación de un envasado ya cargado** (EditarEnvasado / `corregir_cantidad`) → la alerta debe aparecer o irse sola. Test en Task 1 (update de `cantidad`).
2. **Mover un envasado a otra fabricación** (`fabricacion_id` cambia) → hay que revisar el grupo viejo y el nuevo. Test en Task 1.
3. **Cancelar un envasado** del grupo que se pasa → deja de contar; si con eso coincide, la alerta se va. Test en Task 1.
4. **Partes anteriores ya finalizadas** cuentan en la suma (la base y la vista previa deben coincidir). Test en Task 1 y en Task 4.
5. **Dos personas tocan «Borrar» a la vez** → la segunda recibe `SIN_EXCESO`, no un error. Test en Task 1 (segunda llamada).

---

### Task 1: Migración 036 en la base (regla, alerta, bloqueo, RPC) con su test SQL

**Files:**
- Create: `supabase/migrations/20261208000036_produccion_granel_excedido.sql`
- Create: `supabase/tests/granel_excedido.test.sql`

**Interfaces:**
- Produces:
  - `produccion._exceso_granel(p_envasado uuid) returns jsonb` — `null` sin exceso; si no, `{"suma":numeric,"granel":numeric,"unidad":"L"|"kg","lote":text,"fabricacion_id":uuid|null,"grupo":uuid}` (`grupo` = fabricación, o el envasado más antiguo del grupo de stock).
  - Alerta `alertas.tipo = 'granel_excedido'` (`entidad 'fabricacion'` + id de la fabricación, o `entidad 'envasado'` + id del más antiguo del grupo de stock). Texto exacto: `format('Los envasados del lote %s (%s) suman %s %s y el granel es %s %s.', lote, producto, suma, unidad, granel, unidad)` con números sin ceros de más (`trim_scale`).
  - `accion(...)` iniciar envasado con exceso → `{ok:false, codigo:'GRANEL_EXCEDIDO', detalle:'suman 1050 L y el granel es 1000 L'}`.
  - `produccion.borrar_envasados_excedidos(p_entidad text, p_id uuid, p_registra uuid default null) returns jsonb` → `{ok:true, borrados:int}` o `{ok:false, codigo}` con `NO_AUTORIZADO | SIN_EXCESO | NO_ENCONTRADO`. `p_entidad` ∈ `'fabricacion' | 'envasado'`. Grant execute a `authenticated`.

- [ ] **Step 1: Escribir el test SQL** `supabase/tests/granel_excedido.test.sql` con el mismo formato que `supabase/tests/iniciar_con_persona.test.sql` (usa `_fixtures.sql`: Lavandina-test, 5L-test, T-TEST). Casos (cada uno con `is`/`ok` de pgTAP):
  1. Fabricación 100 L, envasado 20 × 5L-test (=100) → `accion('envasado', id, 'iniciar', operaria)` → `ok = true`.
  2. Fabricación 100 L, 10 × 5L-test (=50, corto) → inicia `ok`.
  3. Fabricación 100 L, 21 × 5L-test (=105) → `codigo = 'GRANEL_EXCEDIDO'`, `detalle = 'suman 105 L y el granel es 100 L'`; existe 1 alerta `granel_excedido` con `entidad_id` = la fabricación y texto `'Los envasados del lote <lote> (Lavandina-test) suman 105 L y el granel es 100 L.'`.
  4. `update envasados set cantidad = 20` → la alerta desaparece; `cantidad = 22` → vuelve.
  5. Dos envasados (12 + 12 × 5L) sobre 100 L → alerta; cancelar uno (`estado='cancelado'`) → alerta se va.
  6. Mover un envasado de la fab A (excedida) a la fab B (`update fabricacion_id`) → A sin alerta, B con alerta si se pasa.
  7. Parte anterior finalizada: 15 × 5L `finalizado` + nuevo 6 × 5L en cola sobre 100 L → `GRANEL_EXCEDIDO`.
  8. Polvo: producto tipo `polvo`, fabricación 50 kg, presentación con `litros_equiv = 1` × 60 → detalle con `kg`.
  9. Stock sin fabricación: dos envasados `granel_id` + mismo `lote`, `litros_granel = 100`, 12 × 5L cada uno → alerta con `entidad='envasado'`; sin `litros_granel` → sin alerta.
  10. `borrar_envasados_excedidos('fabricacion', fab, null)` como panel → `ok`, `borrados` = los en `cola`; el `activo`/`finalizado` sigue; alerta borrada; existe evento `editar` en la fabricación con `datos->>'motivo' = 'granel_excedido'`.
  11. Segunda llamada igual → `codigo = 'SIN_EXCESO'`.
  12. Como encargada (`set local request.jwt.claims` como en `roles.test.sql`) sin `p_registra` → `NO_AUTORIZADO`; con `p_registra` encargada activa → `ok`, evento con `empleado_id = p_registra`.
  13. Como planta → `NO_AUTORIZADO`.
  14. Con Pausa General abierta, crear un exceso → la alerta se crea igual.

- [ ] **Step 2: Correr el test sin la migración y ver que falla.** Bundle = `_fixtures.sql` + test + `DO $$ begin raise exception '%', (select string_agg(...) from _tap); end $$;` vía `execute_sql` (≤60 KB). Esperado: error de función inexistente / fallas en `_tap`.

- [ ] **Step 3: Escribir la migración** `20261208000036_produccion_granel_excedido.sql`:
  - `alertas_tipo_check` = los 6 tipos actuales + `'granel_excedido'`.
  - `_exceso_granel` (security definer, `search_path = ''`), según spec §1.1. Envasados del grupo: `estado <> 'cancelado'`.
  - `_revisar_granel(p_fabricacion uuid, p_granel uuid, p_lote text)`: recalcula el grupo; sin exceso → delete de la alerta; con exceso → `insert … on conflict (tipo, entidad_id) do update set texto = excluded.texto`. No mira la Pausa General.
  - Trigger `envasados_revisar_granel after insert or update of cantidad, presentacion_id, fabricacion_id, granel_id, lote, litros_granel, estado or delete on produccion.envasados for each row` → llama `_revisar_granel` con `old` y con `new` (si difieren).
  - Parche de `accion()`: ancla `    -- (034) Una fabricación no se inicia sin verificar que el tanque está limpio`; insertar antes:
    `if p_entidad = 'envasado' and p_accion = 'iniciar' and produccion._exceso_granel(p_id) is not null then raise exception using errcode='PC001', message='GRANEL_EXCEDIDO', detail = format('suman %s %s y el granel es %s %s', …); end if;`
    Verificar que el handler existente propaga `detail` a `detalle` (como `MP_INCOMPLETA`); si no, ajustar el detalle en la misma ancla.
  - `borrar_envasados_excedidos` según spec §1.4: permisos, `SIN_EXCESO`, lock `for update` de los envasados del grupo (dos clics simultáneos → el segundo ve `SIN_EXCESO`), borra consumibles/participaciones/alertas/eventos de los envasados en `cola` y luego los envasados, evento `editar` en la fabricación (`datos = {"motivo":"granel_excedido","envasados_borrados":[{"presentacion":…,"cantidad":…}]}`; para stock, el evento va en `entidad='envasado'` del más antiguo que quede, o se omite si no queda ninguno), borra `documentos` huérfanos.
  - `_push_alerta`: `create or replace` sumando `when 'granel_excedido' then 'No coincide con el granel'`.
  - `revoke … from public, anon; grant execute … to authenticated` en la RPC; las `_` internas sin grant.

- [ ] **Step 4: Correr migración + fixtures + test en un solo bundle con rollback forzado.** Esperado: todos `ok`, 0 fallas. No queda nada aplicado (el `raise` final revierte). Avisar al usuario antes: el conector pide confirmación con DDL.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261208000036_produccion_granel_excedido.sql supabase/tests/granel_excedido.test.sql
git commit -m "feat(db): envasados que se pasan del granel no se inician (036)"
```

---

### Task 2: Front — mensajes, tipo de alerta y acción de borrar

**Files:**
- Modify: `src/lib/errores.ts` (+ `src/lib/errores.test.ts`)
- Modify: `src/domain/alertas.ts` (etiqueta)
- Modify: `src/lib/database.types.ts` (tipo de alerta + RPC)
- Modify: `src/lib/acciones.ts` (+ `src/lib/acciones.test.ts`)
- Modify: `src/panel/alertas/Alertas.tsx` (+ `src/panel/alertas/alertas.test.tsx`)

**Interfaces:**
- Consumes: RPC y códigos de Task 1.
- Produces: `borrarEnvasadosExcedidos(p: { entidad: 'fabricacion' | 'envasado'; id: string; registra?: string }): Promise<Resultado<{ borrados: number }>>` en `src/lib/acciones.ts`.

- [ ] **Step 1: Tests que fallan**
  - `errores.test.ts`: `mensajeError({codigo:'GRANEL_EXCEDIDO', detalle:'suman 105 L y el granel es 100 L'})` → `'Los envasados de este lote suman 105 L y el granel es 100 L. Hay que borrarlos y cargar el envasado correcto.'`; `SIN_EXCESO` → `'Ya está corregido.'`.
  - `acciones.test.ts`: `borrarEnvasadosExcedidos({entidad:'fabricacion', id:'f1', registra:'e1'})` llama `rpc('borrar_envasados_excedidos', {p_entidad:'fabricacion', p_id:'f1', p_registra:'e1'})`; sin `registra` no manda `p_registra`.
  - `alertas.test.tsx`: alerta `granel_excedido` muestra etiqueta «No coincide con el granel» y botón **«Corregir»** que navega a `?orden=fabricacion:<id>` (igual que «Asignar» de `sin_operaria`).
- [ ] **Step 2: Correr** `npx vitest run src/lib src/panel/alertas` → FAIL.
- [ ] **Step 3: Implementar** (códigos en `CodigoError` + `TEXTOS`; `granel_excedido: 'No coincide con el granel'` en `ETIQUETAS`; unión de `tipo` en `database.types.ts` y la función en `Functions`; botón «Corregir» para `granel_excedido`).
- [ ] **Step 4: Correr** `npx vitest run src/lib src/panel/alertas` → PASS.
- [ ] **Step 5: Commit** `feat(panel): mensajes y alerta de envasados que se pasan del granel`.

---

### Task 3: Flujo — chip y «Borrar envasados sin iniciar»

**Files:**
- Modify: `src/panel/Flujo.tsx` (carga las alertas con `useAlertas` y arma el set)
- Modify: `src/panel/TarjetaFlujo.tsx` (chip)
- Modify: `src/panel/DetalleFlujo.tsx` (aviso + botón + confirmación)
- Test: `src/panel/flujo.test.tsx`, `src/panel/detalleEnvasado.test.tsx`

**Interfaces:**
- Consumes: `borrarEnvasadosExcedidos` (Task 2), `useAlertas` (`src/panel/alertas/useAlertas.ts`), `useModoPanel`.
- Produces: helper puro `excedidos(alertas: Alerta[]): Set<string>` en `src/domain/alertas.ts` (ids `entidad_id` de alertas `granel_excedido`) y `filaExcedida(fila: FilaFlujo, set: Set<string>): boolean` (fabricación: `set.has(fila.id)`; envasado: `set.has(fila.fabricacion_id ?? '')` o `set.has(fila.id)`).

- [ ] **Step 1: Tests que fallan**
  - `alertas.test.ts` (domain): `excedidos` solo toma `granel_excedido`; `filaExcedida` para fab y envasado.
  - `flujo.test.tsx`: con una alerta `granel_excedido` de la fabricación F, la tarjeta de F y la de su envasado muestran «No coincide con el granel».
  - `detalleEnvasado.test.tsx`: en el detalle de F excedida aparece el aviso con el texto de la alerta y el botón «Borrar envasados sin iniciar»; al tocarlo, confirmación que lista los envasados de F en `cola` (`presentacion × cantidad`) y el total; «Borrar» llama `borrarEnvasadosExcedidos({entidad:'fabricacion', id:F})`; en modo encargada la llamada lleva `registra` = empleado de la encargada. Sin alerta, no hay botón. En fila de envasado excedido, el botón actúa sobre su `fabricacion_id` (o sobre el envasado si es stock).
- [ ] **Step 2: Correr** `npx vitest run src/panel/flujo.test.tsx src/panel/detalleEnvasado.test.tsx src/domain/alertas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** El chip usa el estilo de alerta existente (rojo); el botón NO se apaga para la encargada (excepción a la línea `if (esEncargada) …` de `DetalleFlujo`). Al terminar: `onCambio()` y aviso «Se borraron N envasados. Cargá el envasado correcto.» (encargada: «… Avisá a un administrador para cargar el correcto.»).
- [ ] **Step 4: Correr** los mismos tests → PASS; `npx tsc --noEmit` limpio.
- [ ] **Step 5: Commit** `feat(flujo): chip y borrado de envasados que se pasan del granel`.

---

### Task 4: Vista previa de Subir envasado alineada con la base

**Files:**
- Modify: `src/panel/datosOrden.ts:132-147` (`asignados` cuenta también `finalizado`)
- Modify: `src/domain/ordenes.ts:138` (`advertenciaSinAsignar`, texto)
- Test: `src/domain/ordenes.test.ts`, `src/panel/datosOrden.test.ts`

**Interfaces:**
- Consumes: nada nuevo. (El spec pedía `domain/granel.ts`; el aviso ya existe en `advertenciaSinAsignar`, se reutiliza.)

- [ ] **Step 1: Tests que fallan**
  - `ordenes.test.ts`: `advertenciaSinAsignar(21, 5, 100)` → `'Quedan 100 L sin asignar en la fabricación y esta orden usa 105 L. Se pasa del granel: no se va a poder iniciar.'`; `(20, 5, 100)` → `null`.
  - `datosOrden.test.ts`: con un envasado `finalizado` de 75 L sobre una fabricación de 100 L, `sinAsignar = 25`.
- [ ] **Step 2: Correr** `npx vitest run src/domain/ordenes.test.ts src/panel/datosOrden.test.ts` → FAIL.
- [ ] **Step 3: Implementar**: estados `['cola','activo','pausado','finalizado']` en la consulta de `abiertos`; texto nuevo. Revisar `NuevaOrden` y `EditarEnvasado`, que usan el mismo `sinAsignar`: deben seguir pasando sus tests.
- [ ] **Step 4: Correr** `npx vitest run` completo → PASS; `npx tsc --noEmit` limpio.
- [ ] **Step 5: Commit** `fix(envasado): la vista previa cuenta las partes ya envasadas`.

---

### Task 5: Publicación

- [ ] **Step 1:** Revisión de toda la rama (`superpowers:requesting-code-review`).
- [ ] **Step 2:** Pedir OK al usuario → `apply_migration` 036 en Plataforma.
- [ ] **Step 3:** Verificar en la base: `prosrc` de `accion` contiene `GRANEL_EXCEDIDO`; existe `borrar_envasados_excedidos`; `alertas_tipo_check` incluye `granel_excedido`; `_push_alerta` con la etiqueta. Correr de nuevo `granel_excedido.test.sql` (bundle con rollback).
- [ ] **Step 4:** Merge squash a `main`. El push y el deploy los corre el usuario con `!` (`gh auth switch -u alechiesasubatir-bit`, `git push`, `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`, volver a `achiesa77-ctrl`). Nunca en paralelo con la migración: primero la base, después el front.
- [ ] **Step 5:** Confirmar `version.json` publicado nuevo y actualizar la memoria del proyecto.
