# Liberación aprobada por personas habilitadas, con firma — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La fabricante envía los parámetros; solo admin/encargadas con firma cargada aprueban o rechazan, avisadas por una alerta; la firma (imagen) va al Comprobante.

**Architecture:** Migración 037: tablas `firmas` y `parametros_enviados`, bucket privado `firmas`, RPC `enviar_parametros`, `guardar_firma`/`quitar_firma`, `registrar_control` reescrita (habilitadas + `p_registra`), alerta `liberar`. Front: tablet envía; panel/encargada aprueban desde `DialogoControl` precargado; Configuración → Firmas; el comprobante descarga la firma y la estampa con pdf-lib.

**Tech Stack:** Postgres/Supabase (plpgsql, Storage, pgTAP vía execute_sql), React + TS, Vitest, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-08-liberacion-con-firma-design.md`

## Global Constraints

- Proyecto **Plataforma** (`iyqufnmpjkyfzspujwyf`), esquema `produccion`; `apply_migration` solo con OK del usuario.
- RPCs de negocio devuelven `{ok:false, codigo, detalle}`, no lanzan.
- **Ruling del plan:** los parámetros enviados van en `produccion.parametros_enviados` (una fila por fabricación), no como control `pendiente`: así `controles` (intento, Historial, comprobante, `v_flujo.control_intento`) no cambia.
- Habilitada = firma con `activo`: panel por `perfil_id = auth.uid()`; encargada por `empleado_id = p_registra` (encargada activa).
- Firma: JPG o PNG ≤ 1 MB; cada carga es un archivo nuevo (`<firma_id>/<epoch>.<ext>`), nunca se borra.
- Repo público: nada de firmas reales en fixtures (usar una PNG chiquita generada).

## Review Focus

1. **Encargada sin firma** (está en «¿Quién sos?» pero no tiene JPG) → ve los parámetros, sin Aprobar/Rechazar, con el aviso. Test Task 4.
2. **La fabricante reenvía** los parámetros antes de que los aprueben → reemplaza los anteriores, una sola alerta. Test Task 1.
3. **La fabricación sale de `en_control` por otro camino** (cancelación) → se borran la alerta `liberar` y los parámetros enviados. Test Task 1.
4. **Firma cambiada después de aprobar** → el comprobante usa el archivo guardado en el control, no el actual. Test Task 5.
5. **Firma que no se puede bajar** (archivo faltante) → el comprobante sale igual, con el nombre. Test Task 5.

---

### Task 1: Migración 037 y su test SQL

**Files:** Create `supabase/migrations/20261208000037_produccion_liberacion_firma.sql`, `supabase/tests/liberacion_firma.test.sql`.

**Interfaces (Produces):**
- `produccion.firmas(id uuid pk, perfil_id uuid null → auth.users, empleado_id uuid null → produccion.operarias, nombre text not null, archivo text not null, activo bool default true, actualizada_at timestamptz)`; check `num_nonnulls(perfil_id, empleado_id) = 1`; únicos parciales por `perfil_id` y por `empleado_id`. RLS: select `es_panel() or es_encargada()`; sin insert/update directos (solo RPC).
- Bucket `firmas` (privado). Policies en `storage.objects`: select `bucket_id='firmas' and (es_panel() or es_encargada())`; insert `bucket_id='firmas' and es_panel()`.
- `produccion.parametros_enviados(fabricacion_id uuid pk → fabricaciones, con_parametros bool, ph, densidad, viscosidad numeric, perfume_ok bool, perfume_comentario text, visual_ok bool, visual_comentario text, observaciones text, cargado_empleado uuid, cargado_at timestamptz default now())`. RLS select: `es_panel() or es_encargada() or es_planta()`. En Realtime.
- `controles.firma_archivo text` (nueva).
- `guardar_firma(p_perfil uuid, p_empleado uuid, p_nombre text, p_archivo text) returns jsonb` — `es_panel`; upsert por persona; `DATOS_INVALIDOS` si no es exactamente uno, si el perfil no es panel/admin o el empleado no es encargada. `quitar_firma(p_id uuid)` → `activo=false`.
- `enviar_parametros(p_fab_id uuid, p_ph numeric, p_densidad numeric, p_perfume_ok boolean, p_perfume_comentario text, p_visual_ok boolean, p_visual_comentario text, p_observaciones text, p_viscosidad numeric, p_con_parametros boolean, p_empleado uuid) returns jsonb` — solo `es_planta()`; fabricación `en_control` (si no `TRANSICION_INVALIDA`); `p_empleado` fabricante activa (`OPERARIA_INACTIVA` / `ROL_NO_PERMITIDO`); mismas validaciones de valores que hoy (`DATOS_INVALIDOS`); upsert en `parametros_enviados`; alerta `liberar` con `format('%s · lote %s · tanque %s: lista para liberar.', producto, coalesce(lote,'sin número'), tanque)` (`on conflict do update texto`). Evento `editar` con `{"parametros_enviados": true}` y `empleado_id`.
- `registrar_control(...mismos 12 params..., p_registra uuid default null)` — `drop function` de la firma vieja + `create`. Rol: `es_panel()` o `es_encargada()`; planta → `ROL_NO_PERMITIDO`. Firmante: panel → `auth.uid()` + firma activa por `perfil_id`; encargada → `p_registra` encargada activa (si no `NO_AUTORIZADO`) + firma activa por `empleado_id`. Sin firma → `SIN_FIRMA`. Resto igual a hoy (validaciones, intento, estados, evento) más: `firma_archivo` = archivo de la firma, `firmado_empleado = p_registra` en encargada (`origen='tablet'`), borra `parametros_enviados` y la alerta `liberar` de esa fabricación.
- Trigger en `fabricaciones` `after update of estado` cuando sale de `en_control` → borra `parametros_enviados` y alerta `liberar`.
- `alertas_tipo_check` + `'liberar'`; `_push_alerta` + `when 'liberar' then 'Lista para liberar'`.

- [ ] **Step 1:** Test SQL (formato de `control.test.sql`, `_fixtures.sql`): enviar como planta con fabricante → ok, fila y alerta; reenviar → una fila y una alerta, valores nuevos; enviar con operaria (no fabricante) → `ROL_NO_PERMITIDO`; fabricación `fabricando` → `TRANSICION_INVALIDA`; registrar_control desde planta → `ROL_NO_PERMITIDO`; panel sin firma → `SIN_FIRMA`; `guardar_firma` del panel (como panel) → ok; panel aprueba → `para_envasar`, `firma_archivo` guardado, fila y alerta borradas; encargada sin `p_registra` → `NO_AUTORIZADO`; encargada con firma rechaza con observación → `fabricando`, `firmado_empleado`; cancelar una fabricación en control → alerta y fila borradas; `guardar_firma` como encargada → `NO_AUTORIZADO`; RLS: planta no lee `firmas`.
- [ ] **Step 2:** RED con consulta mínima (no existen `enviar_parametros`, `firmas`).
- [ ] **Step 3:** Migración.
- [ ] **Step 4:** Bundle migración + fixtures + test con rollback forzado → todos ok (avisar al usuario: DDL pide confirmación).
- [ ] **Step 5:** Commit `feat(db): liberación por personas habilitadas con firma (037)`.

### Task 2: Front base — acciones, errores, alertas

**Files:** `src/lib/acciones.ts` (+test), `src/lib/errores.ts` (+test), `src/domain/alertas.ts`, `src/lib/database.types.ts`, `src/panel/alertas/Alertas.tsx` (+test).

**Produces:** `enviarParametros(p: { fabricacionId: string; empleadoId: string } & DatosControl): Promise<Resultado>`; `registrarControl` acepta `registra?: string` (→ `p_registra`); `SIN_FIRMA` → «Para liberar necesitás tu firma cargada en Configuración → Firmas.»; etiqueta `liberar` → «Lista para liberar»; Alertas: botón **«Liberar»** que navega a `?orden=fabricacion:<id>&liberar=1`.

- [ ] Steps: tests RED (rpc con nombres exactos; texto de error; etiqueta y botón) → implementar → `npx vitest run src/lib src/panel/alertas` verde → commit `feat(panel): acciones y alerta de liberación`.

### Task 3: Tablet — «Enviar a liberación»

**Files:** `src/ui/FormularioControl.tsx` (modo `enviar`), `src/planta/MisTareas.tsx`, `src/planta/PlantaApp.tsx` (parámetros enviados en vivo), `src/planta/TarjetaTarea.tsx`; tests `src/planta/control.test.tsx`.

**Interfaces:** `FormularioControl` recibe `onEnviar?: (f) => Promise<Resultado>`; con `onEnviar` muestra solo **«Enviar a liberación»** (sin Aprobar/Rechazar) y puede venir con `inicial?: FormControl`. Tarjeta en control con parámetros enviados: texto «Esperando liberación» y el botón dice «Volver a enviar parámetros».

- [ ] Steps: tests RED (no hay Aprobar; Enviar llama `enviarParametros` con la fabricante de la sesión; reabrir precarga lo enviado; texto «Esperando liberación») → implementar → `npx vitest run src/planta src/ui` verde → e2e `planta.spec.ts` «parámetros de liberación» adaptado (envía; `controlesRegistrados` vacío, `parametrosEnviados` 1) → commit `feat(planta): la fabricante envía los parámetros a liberación`.

### Task 4: Panel y encargada — aprobar con firma; Configuración → Firmas

**Files:** Create `src/panel/config/Firmas.tsx` (+ `firmas.test.tsx`), `src/panel/datosFirmas.ts` (cargar firmas, ¿tengo firma?, subir imagen + `guardar_firma`, `quitar_firma`). Modify `src/panel/config/Configuracion.tsx` (sección `firmas`), `src/panel/DialogoControl.tsx` (precarga de `parametros_enviados`; con firma → Aprobar/Rechazar con `registra` en modo encargada; sin firma → aviso y sin botones), `src/panel/DetalleFlujo.tsx` (la encargada también ve «Parámetros de liberación»), `src/panel/Flujo.tsx`/`TarjetaFlujo.tsx` (chip «Esperando liberación» por alerta `liberar`; `?liberar=1` abre el diálogo).

**Interfaces:** `miFirma(modo): Promise<{ id: string; nombre: string } | null>`; `subirFirma(p: { firmaId?: string; perfil?: string; empleado?: string; nombre: string; archivo: File }): Promise<Resultado>` (valida tipo `image/jpeg|image/png` y ≤ 1 MB antes de subir: «La firma tiene que ser JPG o PNG de hasta 1 MB.»).

- [ ] Steps: tests RED (Firmas: lista, agregar con usuario o encargada, validación de archivo, quitar con confirmación; DialogoControl: precarga, con firma aprueba con/sin `registra`, sin firma muestra el aviso; encargada ve el botón en el detalle; chip «Esperando liberación») → implementar → vitest verde + `tsc -b` → commit `feat(panel): aprobar la liberación con firma y Configuración → Firmas`.

### Task 5: Comprobante con la imagen de la firma

**Files:** `src/panel/comprobante/datosComprobante.ts` (+test), `src/domain/comprobante.ts`, `src/panel/comprobante/generarPdf.ts` (+test).

**Interfaces:** el control del comprobante suma `firmaImagen: Uint8Array | null` y `firmaTipo: 'jpg' | 'png' | null`; `datosComprobante` consulta `controles.select('fabricacion_id, intento, firma_archivo')` del control aprobado y baja el archivo de `storage.from('firmas')` (si falla: null, sin error). `generarPdf`: con imagen, `embedJpg/embedPng` escalada a 14 pt de alto en el lugar del renglón «Firma:» (original y formato armado), nombre y fecha debajo en 6 pt; sin imagen, el nombre como hoy.

- [ ] Steps: tests RED (datos con firma → bytes; descarga que falla → null; usa `firma_archivo` del control aunque la firma actual sea otra; generarPdf con imagen llama `embedPng` y dibuja; sin imagen escribe el nombre) → implementar → vitest verde → commit `feat(comprobante): la firma de quien liberó en el PDF`.

### Task 6: Publicación

- [ ] Revisión de toda la rama → OK del usuario → `apply_migration` 037 → verificar → merge squash → push/deploy (usuario) → cargar las firmas reales en Configuración → Firmas.
