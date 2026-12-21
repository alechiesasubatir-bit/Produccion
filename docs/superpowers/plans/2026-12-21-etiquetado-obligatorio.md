# Etiquetado obligatorio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo envasado y fraccionado lleva su etiquetado (sin «Sí / No» ni etiqueta elegida); si la orden se finaliza con el etiquetado pendiente, la tarjeta dice «Falta etiquetado» y hay una alerta hasta que se termina.

**Architecture:** Dos migraciones: 062 saca la condición del trigger de creación (055), vuelve opcional `etiquetados.etiqueta_id`, ajusta las vistas y rellena las órdenes abiertas; 063 agrega la alerta `falta_etiquetado` con triggers que la crean y la borran. El front quita los radios de los formularios, muestra el aviso derivándolo de los datos (orden finalizada + etiquetado pendiente) y la DEMO imita a la base.

**Tech Stack:** Postgres (Supabase, schema `produccion`), pgTAP por `execute_sql`, React + TypeScript + Vite, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-21-etiquetado-obligatorio-design.md`

## Global Constraints

- Proyecto Supabase «Plataforma» (`iyqufnmpjkyfzspujwyf`), schema `produccion`. Las migraciones se aplican por `execute_sql` (schema_migrations no las registra) y DDL pide confirmación del conector: avisar al usuario antes de cada corrida.
- Tests SQL: `begin;` + migraciones nuevas + `supabase/tests/_fixtures.sql` + el test, salida en `_tap`, cerrar con un `DO` que haga `raise exception` con el conteo (rollback forzado). Conteos globales: restar una línea base (la base real tiene datos).
- Funciones nuevas: `language plpgsql security definer set search_path = ''` y `revoke execute … from public, anon, authenticated`, como 055/061.
- Parches a funciones/vistas existentes: por ancla con `pg_temp._parche` (copiar el de 061); cada ancla exactamente una vez.
- Textos de UI exactos: «Falta etiquetado» (aviso y etiqueta de la alerta), «Cada renglón lleva su etiquetado» (ayuda en formularios).
- Repo público: no commitear fórmulas ni datos reales.
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Publicar: push a main + `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main` (cuenta alechiesasubatir-bit), solo con el OK del usuario.

## Review Focus

- Orden finalizada cuando su etiquetado **ya** está finalizado → no debe aparecer alerta ni aviso. (Task 2, test 3)
- El admin cancela el etiquetado después de la alerta → la alerta se va y la tarjeta sale de la línea. (Task 2, test 5)
- Se borra un envasado en cola (su etiquetado en cola se cancela por 059) → no queda alerta huérfana. (Task 2, test 6)
- Tests SQL existentes que suponen «envasado sin etiqueta = sin etiquetado» o cuentan alertas por tipo → ahora fallan; hay que actualizarlos, no la lógica. (Task 1, step 6; Task 2, step 6)
- Relleno corrido dos veces, u orden con un etiquetado ya cancelado → no duplica; una orden con etiquetado cancelado no recibe otro. (Task 1, test 6)

---

### Task 1: Migración 062 — el etiquetado se crea siempre

**Files:**
- Create: `supabase/migrations/20261221000062_produccion_etiquetado_obligatorio.sql`
- Create: `supabase/tests/etiquetado_obligatorio.test.sql`
- Modify: `supabase/tests/etiquetado_crear.test.sql` (caso 2 «sin etiqueta: sin etiquetado» pasa a esperar 1)
- Modify: `src/lib/database.types.ts` (`etiquetados.etiqueta_id: string | null` en Row/Insert/Update)

**Interfaces:**
- Produces: `produccion.etiquetados.etiqueta_id` nullable; trigger `etiquetado_desde_orden` crea con `cantidad > 0` sin mirar etiqueta; `v_etiquetados.etiqueta` nunca null; `v_historial` incluye etiquetados con `etiqueta_id` null.

- [ ] **Step 1: Escribir `etiquetado_obligatorio.test.sql`** (mismo encabezado que `etiquetado_crear.test.sql`; ids `…0062xx`). Aserciones:
  1. envasado sin `etiqueta_id`, 120 u, en cola → `count=1`, `estado='cola'`, `cantidad=120`, `etiqueta_id is null`.
  2. fraccionado sin `etiqueta_id`, 8 u → 1 etiquetado, `cantidad=8`.
  3. envasado con `cantidad = 0` → 0 etiquetados (si el check de la tabla lo impide, omitir este caso y anotarlo).
  4. `crear_envasado_documento` sin `etiqueta_id` (como el caso 4 de `etiquetado_crear`) → 1 etiquetado.
  5. `v_etiquetados` devuelve la fila del caso 1 con `etiqueta = 'Producto fixture · Presentación fixture'` (los nombres de `_fixtures.sql` para `…d1`/`…f1`), y `v_historial` trae una fila `tipo` etiquetado para ese id.
  6. Relleno: insertar (con el trigger deshabilitado: `alter table … disable trigger etiquetado_desde_orden`) un envasado en cola, uno activo, uno finalizado y uno en cola con un etiquetado `cancelado` propio; volver a habilitar; ejecutar `produccion._rellenar_etiquetados()` dos veces → el de cola y el activo tienen exactamente 1 etiquetado `cola` con la cantidad de la orden; el finalizado 0; el del cancelado sigue con solo el cancelado; la segunda corrida devuelve 0.

- [ ] **Step 2: Correr el test sin la migración → falla** (casos 1, 2, 4, 5, 6).

- [ ] **Step 3: Escribir la migración 062**
  - `alter table produccion.etiquetados alter column etiqueta_id drop not null;`
  - `create or replace function produccion._etiquetado_desde_orden()`: igual a 055 sin `new.etiqueta_id is not null and`; sigue insertando `new.etiqueta_id` (puede ser null).
  - `v_etiquetados`: `join produccion.etiquetas e` → `left join`; columna `etiqueta` = `coalesce(e.nombre, nullif(concat_ws(' · ', o.producto, coalesce(pe.nombre, o.presentacion)), ''), 'Etiquetado')`. Reescribir con parche por ancla sobre `pg_get_viewdef` (dos anclas).
  - `v_historial`: parche de la rama de etiquetados `join produccion.etiquetas et on et.id = g.etiqueta_id` → `left join …` (ancla única; verificar en `pg_get_viewdef` el texto real, que Postgres reescribe como `JOIN produccion.etiquetas et ON ((et.id = g.etiqueta_id))`).
  - `produccion._rellenar_etiquetados() returns integer`: inserta para cada envasado/fraccionado en `('cola','activo','pausado')` con `cantidad > 0` y **sin ningún** etiquetado (de cualquier estado) un etiquetado `cola` con `presentacion_id`, `cantidad` y `etiqueta_id` de la orden; devuelve cuántos insertó. Revocado a public/anon/authenticated.
  - Al final: `select produccion._rellenar_etiquetados();`

- [ ] **Step 4: Correr el test nuevo → pasa.**

- [ ] **Step 5: Actualizar `etiquetado_crear.test.sql` caso 2** → espera `1` con mensaje «envasado sin etiqueta: también tiene etiquetado (062)».

- [ ] **Step 6: Correr toda la suite `supabase/tests/*.test.sql` con 062** y corregir los tests que contaban etiquetados o asumían que un envasado sin etiqueta no tiene. No cambiar la migración para hacerlos pasar salvo que el fallo muestre un error real.

- [ ] **Step 7: Actualizar `database.types.ts`** (`etiqueta_id` nullable) y `src/domain/ordenes.ts`/`simulador.ts` tipos `Etiquetado.etiqueta_id: string | null`; `npx tsc -b` sin errores.

- [ ] **Step 8: Commit** `feat(etiquetado): todo envasado y fraccionado lleva su etiquetado (062)`

---

### Task 2: Migración 063 — alerta «Falta etiquetado»

**Files:**
- Create: `supabase/migrations/20261221000063_produccion_alerta_falta_etiquetado.sql`
- Create: `supabase/tests/falta_etiquetado.test.sql`

**Interfaces:**
- Consumes: 062 (todo envasado/fraccionado tiene etiquetado).
- Produces: alerta `tipo = 'falta_etiquetado'`, `entidad` = `'envasado' | 'fraccionado'`, `entidad_id` = id de la orden; título push «Falta etiquetado».

- [ ] **Step 1: Escribir `falta_etiquetado.test.sql`** (begin + 062 + 063 + fixtures). Aserciones:
  1. finalizar un envasado con su etiquetado en cola → 1 alerta `falta_etiquetado`, `entidad='envasado'`, `entidad_id` = el envasado, texto contiene el lote.
  2. lo mismo con el etiquetado `activo` y con un fraccionado → 1 alerta cada uno.
  3. finalizar un envasado cuyo etiquetado ya está `finalizado` → 0 alertas.
  4. finalizar el etiquetado del caso 1 → la alerta del caso 1 desaparece.
  5. cancelar el etiquetado del fraccionado del caso 2 → su alerta desaparece.
  6. borrar un envasado en cola (etiquetado en cola) → 0 alertas para ese id; finalizar y luego borrar otro con alerta (si el borrado de finalizados está permitido) → su alerta desaparece.
  7. finalizar dos veces / update que no cambia estado → sigue habiendo 1 alerta (no duplica, no falla).

- [ ] **Step 2: Correr → falla.**

- [ ] **Step 3: Escribir la migración 063**
  - `alertas_tipo_check`: lista de 061 + `'falta_etiquetado'`.
  - `produccion._falta_etiquetado_orden()` trigger `after update of estado` en `envasados` y `fraccionados` (`tg_argv[0]` = entidad), `when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')`: si existe etiquetado del origen en `('cola','activo','pausado')`, `insert into produccion.alertas (tipo, entidad, entidad_id, texto) values ('falta_etiquetado', tg_argv[0], new.id, v_texto) on conflict (tipo, entidad_id) do nothing`. `v_texto` = `format('%s%s: terminó y falta el etiquetado.', <etiqueta de v_etiquetados para ese origen>, case when lote then format(' (lote %s)', lote) else '' end)`.
  - `produccion._falta_etiquetado_cerrar()` trigger `after update of estado on produccion.etiquetados when (new.estado in ('finalizado','cancelado'))`: si no queda etiquetado del mismo origen en `('cola','activo','pausado')`, `delete from produccion.alertas where tipo = 'falta_etiquetado' and entidad_id = new.origen_id`.
  - Trigger `after delete` en `envasados` y `fraccionados`: borra la alerta `falta_etiquetado` de `old.id`.
  - `_push_alerta`: parche como en 061, agregar `when 'falta_etiquetado' then 'Falta etiquetado'` después de `tanque_libre`.

- [ ] **Step 4: Correr → pasa.**

- [ ] **Step 5: Correr `liberacion_firma`, `tanque_ocupado_en_cola`, `avisos` y `etiquetado_*`** con 062+063 → pasan (comprueban la lista de tipos y `_push_alerta`).

- [ ] **Step 6: Correr toda la suite SQL** y corregir tests que cuenten alertas totales al finalizar envasados (restar línea base o filtrar por tipo).

- [ ] **Step 7: Commit** `feat(etiquetado): alerta «Falta etiquetado» al terminar la orden sin etiquetar (063)`

---

### Task 3: Formularios sin «Sí / No»

**Files:**
- Modify: `src/domain/ordenes.ts` (quitar `etiquetar` y la validación `ETIQUETA` en 129/154; `etiqueta_id` deja de estar en los borradores)
- Modify: `src/panel/NuevaOrden.tsx` (bloques 527–568 envasado y 643–684 fraccionado; 48–61 valores iniciales; 190–192)
- Modify: `src/panel/SubirEnvasado.tsx` (28–29, 98–99, 267, 277, 343, ~515–545)
- Test: `src/domain/ordenes.test.ts`, `src/panel/nuevaOrden.test.tsx`, `src/panel/subirEnvasado.test.tsx`, `src/panel/datosEnvasadoDoc.test.ts`

**Interfaces:**
- Produces: los inserts y la RPC `crear_envasado_documento` ya no mandan `etiqueta_id`.

- [ ] **Step 1: Tests que fallan:**
  - `nuevaOrden.test.tsx`: en envasado y en fraccionado no existe `getByRole('group', { name: 'Etiquetado' })` ni el radio «Sí»; `getByText('Cada renglón lleva su etiquetado')` está; el insert enviado no tiene clave `etiqueta_id`.
  - `subirEnvasado.test.tsx`: cada renglón muestra la ayuda y no tiene radios de etiquetado; el payload de cada renglón no tiene `etiqueta_id`.
  - `ordenes.test.ts`: quitar/ajustar los casos de «elegí una etiqueta».
- [ ] **Step 2: `npx vitest run src/domain/ordenes.test.ts src/panel/nuevaOrden.test.tsx src/panel/subirEnvasado.test.tsx src/panel/datosEnvasadoDoc.test.ts` → fallan.**
- [ ] **Step 3: Implementar:** quitar campos, radios, selector y validación; poner `<p className="ayuda">Cada renglón lleva su etiquetado</p>` donde estaba el fieldset. `datos.etiquetas` deja de cargarse en NuevaOrden si nada más lo usa.
- [ ] **Step 4: Mismos tests → pasan; `npx tsc -b` sin errores.**
- [ ] **Step 5: Commit** `feat(etiquetado): los formularios ya no preguntan si se etiqueta`

---

### Task 4: «Falta etiquetado» en la tarjeta y en Alertas

**Files:**
- Modify: `src/panel/TarjetaFlujo.tsx:151` (aviso junto a «Falta firma de liberación»)
- Modify: `src/panel/estilos/flujo.css` (`.tf-falta-etq`, mismo molde que `.tf-esperando` con `--etapa-pausado-*`)
- Modify: `src/domain/alertas.ts` (`falta_etiquetado: 'Falta etiquetado'` en `ETIQUETAS`)
- Modify: `src/panel/alertas/Alertas.tsx:11` (`'falta_etiquetado'` en `CON_ORDEN`)
- Modify: `src/planta/TarjetaTarea.tsx:194` (la línea «Sin etiquetar» ya no es verdad: mostrar `Etiqueta: …` solo si hay, si no nada)
- Test: `src/panel/flujo.test.tsx`, `src/panel/alertas/alertas.test.tsx`, test de `TarjetaTarea` existente

**Interfaces:**
- Consumes: `pendiente(e: Etiquetado): boolean` de `src/domain/etiquetado.ts`; la tarjeta ya recibe `etiquetados`.

- [ ] **Step 1: Tests que fallan:**
  - `flujo.test.tsx`: envasado `estado: 'finalizado'` con un etiquetado en cola → `getByText('Falta etiquetado')`; con el etiquetado `finalizado` → `queryByText('Falta etiquetado')` null; envasado `activo` con etiquetado en cola → null.
  - `alertas.test.tsx`: alerta `falta_etiquetado` de un envasado muestra «Falta etiquetado» y al tocarla navega a `?orden=envasado:<id>` (sin `&liberar=1`).
  - test de TarjetaTarea: tarea sin etiqueta → no aparece «Sin etiquetar».
- [ ] **Step 2: Correrlos → fallan.**
- [ ] **Step 3: Implementar:** en TarjetaFlujo `const faltaEtiquetado = fila.estado === 'finalizado' && etiquetados.some(pendiente)` y `{faltaEtiquetado && <span className="tf-falta-etq">Falta etiquetado</span>}`; lo demás según Files.
- [ ] **Step 4: Correrlos → pasan.**
- [ ] **Step 5: Commit** `feat(etiquetado): aviso y alerta «Falta etiquetado»`

---

### Task 5: DEMO

**Files:**
- Modify: `src/demo/simulador.ts:350-370` (creación del etiquetado) y el cierre de envasado/fraccionado y de etiquetado (alertas)
- Test: `src/demo/simulador.test.ts`, `src/demo/fetchDemo.test.ts`

- [ ] **Step 1: Tests que fallan en `simulador.test.ts`:**
  - insertar un envasado sin `etiqueta_id` con cantidad 40 → hay 1 etiquetado en cola con cantidad 40.
  - finalizar ese envasado → hay 1 alerta `falta_etiquetado` con `entidad_id` del envasado; finalizar el etiquetado → la alerta ya no está.
- [ ] **Step 2: Correr → fallan.**
- [ ] **Step 3: Implementar:** quitar `!x.etiqueta_id ||` de la condición de 353; agregar la alerta al finalizar la orden y quitarla al cerrar/cancelar el etiquetado o borrar la orden, como 063. La etiqueta mostrada sale como en `v_etiquetados` (nombre o «producto · presentación»).
- [ ] **Step 4: `npx vitest run src/demo` → pasa.**
- [ ] **Step 5: Commit** `feat(demo): etiquetado siempre y alerta «Falta etiquetado»`

---

### Task 6: Verificación completa, aplicar y publicar

- [ ] **Step 1:** `npx vitest run` completo y `npx tsc -b` → todo verde (el test de Artículos «mostrar todo» falla a veces por límite de tiempo: si falla solo ese, correrlo aislado).
- [ ] **Step 2:** `npm run build` → sin errores.
- [ ] **Step 3: Con OK del usuario**, aplicar 062 en la base real por `execute_sql`. Verificar: `select count(*) from produccion.etiquetados` = 25 (24 envasados + 1 fraccionado abiertos al 2026-12-21; si cambió, igual a las abiertas con cantidad > 0) y ninguna abierta sin etiquetado.
- [ ] **Step 4: Con OK**, aplicar 063. Verificar que `alertas_tipo_check` incluye `falta_etiquetado` y que no se crearon alertas (ninguna orden se finalizó).
- [ ] **Step 5: Con OK**, push a main y `gh workflow run deploy.yml …`; esperar el deploy y comprobar en el Flujo que las tarjetas abiertas muestran la franja «🏷 Etiquetado».
- [ ] **Step 6:** actualizar la memoria `prodcontrol-infra.md` (062/063 aplicadas, commit desplegado).
