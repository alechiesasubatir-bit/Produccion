# Pallet cerrado y pallet abierto — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que las cantidades de envasado y fraccionado se carguen solo en pallets cerrados o abiertos, y que pausar, finalizar, sacar y la Pausa General muestren un resumen sin pedir números.

**Architecture:** La migración 078 agrega `pallets_abiertos` y `pallet_aportes`; cada aporte es un tramo de `participaciones`, como los pallets desde la 075, así que nivel de tanque, Historial y Productividad no cambian. El front manda 0 por operaria a `accion()` y `pausa_general()`, que no se tocan. Al finalizar, un trigger cierra los pallets abiertos.

**Tech Stack:** Postgres (Supabase, esquema `produccion`), pgTAP, React 19, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-pallet-abierto-design.md`

## Global Constraints

- Repo público: sin nombres, lotes ni cantidades reales en código, tests o commits.
- `accion()` y `pausa_general()` no se modifican.
- Textos exactos: «Pallet cerrado», «Pallet abierto», «Cerrar pallet», «¿Y ahora?», «Seguir», «Pausar», «Finalizar», «Falta cargar algo». La palabra «suelto» desaparece del panel.
- Etiquetado y fabricación no cambian. En `modoDemo` y en la app de planta (`src/planta/MisTareas.tsx`) sigue `DeclararCantidad`.
- La encargada firma toda escritura con `registra`; ante `NO_AUTORIZADO` se llama `modo.olvidar()`.
- Uso en tablet: botones de al menos 44 px.
- Formato: comillas simples, sin punto y coma, 140 columnas.
- Aplicar la migración, push y deploy: solo con OK del usuario, fuera del horario de planta, y **la base antes que el front**.

## Review Focus

1. Doble toque o reintento tras un corte: el aporte se guarda una sola vez (Tareas 1 y 3).
2. Dos tablets: una agrega cuando la otra ya cerró el pallet → «Ese pallet ya se cerró», sin tocar tramos (Tarea 1).
3. Orden finalizada sin operarias desde el panel del administrador: el pallet abierto igual se cierra (Tarea 1).
4. Cargar a nombre de una operaria que ya salió mientras otra sigue trabajando: el tramo de la que trabaja no cambia (Tareas 1 y 2).
5. Falla la lectura de pallets al abrir el resumen: se avisa y se puede pausar igual (Tarea 4).

---

### Task 1: Migración 078 y pgTAP

**Files:**
- Create: `supabase/migrations/20261230000078_produccion_pallet_abierto.sql`
- Create: `supabase/tests/pallet_abierto.test.sql`

**Interfaces — Produces** (todas devuelven jsonb `{ok, codigo?, detalle?}`):
- `produccion.cargar_aporte(p_id uuid, p_abierto uuid, p_entidad text, p_entidad_id uuid, p_unidades int, p_empleado uuid default null, p_registra uuid default null)` → `{ok, id, abierto, total, empleado_id}`
- `produccion.cerrar_pallet_abierto(p_id uuid, p_registra uuid default null)` → `{ok, id, numero, unidades}` (`id` = pallet)
- `produccion.editar_aporte(p_id uuid, p_unidades int, p_registra uuid default null)`
- `produccion.borrar_aporte(p_id uuid, p_registra uuid default null)`
- Código nuevo: `PALLET_CERRADO`. Existentes: `NO_AUTORIZADO`, `NO_ENCONTRADO`, `DATOS_INVALIDOS`, `TRANSICION_INVALIDA`, `PALLET_SIN_OPERARIA`.

- [ ] **Paso 1: pgTAP que falla.** Mismo armado que `pallet_de_operaria.test.sql` (ids `…78xx`; E2 y E5 trabajando, E1 no pasó, una tercera que ya salió). Aserciones:
  - E2 aporta 75 y E5 28 al mismo abierto → `total` 103; tramos cerrados de 75 y 28; ambas con un tramo nuevo abierto.
  - Repetir el mismo `p_id` → `ok` y el total sigue en 103, sin tramos nuevos.
  - Con dos trabajando y sin `p_empleado` → `PALLET_SIN_OPERARIA`; con E1 → `PALLET_SIN_OPERARIA`.
  - Aporte a nombre de la que ya salió → tramo con `desde = hasta`; los tramos abiertos de E2 y E5 no cambian. Lo mismo con `declarar_pallet`.
  - Unidades 0 → `DATOS_INVALIDOS`; orden en cola o cancelada → `TRANSICION_INVALIDA`; abierto de otra orden → `DATOS_INVALIDOS`.
  - Cerrar → fila en `pallets` con `unidades` 103, `empleado_id` y `participacion_id` null, `retirado_at` no null, y su fila en `drive_envios`. Con un solo aportante, `empleado_id` es el de ella.
  - Cerrar otra vez → mismo `id`, un solo pallet. Aportar después → `PALLET_CERRADO` y ningún tramo cambia.
  - `editar_aporte` 28→30 en uno cerrado → tramo 30 y `pallets.unidades` 105.
  - `editar_pallet` y `adjudicar_pallet` sobre uno de aportes → `TRANSICION_INVALIDA`.
  - `borrar_aporte` del único aporte de un abierto → se borra el abierto; el tramo queda en 0 con motivo «Pallet borrado».
  - `borrar_pallet` de uno de aportes → todos sus tramos en 0 (o borrados si eran instantáneos), sin filas en `pallets_abiertos` ni `pallet_aportes`.
  - `update envasados set estado = 'finalizado'` con dos abiertos → dos pallets cerrados, con números correlativos.
  - Encargada sin `p_registra` → `NO_AUTORIZADO`; rol planta no lee `pallet_aportes`.
- [ ] **Paso 2: tablas.**

```sql
create table produccion.pallets_abiertos (
  id uuid primary key,
  entidad text not null check (entidad in ('envasado', 'fraccionado')),
  entidad_id uuid not null,
  abierto_at timestamptz not null default now(),
  pallet_id uuid unique references produccion.pallets(id) on delete cascade
);
create table produccion.pallet_aportes (
  id uuid primary key,
  pallet_abierto_id uuid not null references produccion.pallets_abiertos(id) on delete cascade,
  empleado_id uuid not null references produccion.operarias(empleado_id),
  participacion_id uuid references produccion.participaciones(id) on delete set null,
  unidades int not null check (unidades > 0),
  creado_at timestamptz not null default now(),
  creado_por uuid references auth.users(id),
  creado_empleado uuid references core.funcionarios(id)
);
```

  Índices en `(entidad, entidad_id)`, `pallet_abierto_id` y `participacion_id`. RLS, policy de lectura y `grant select` iguales a `pallets` (039). Agregar ambas a `supabase_realtime`.
- [ ] **Paso 3: ayudas internas**, sin execute para `public, anon, authenticated`:
  - `_tramo_pallet(p_entidad, p_id, p_empleado, p_unidades) returns uuid`: el bloque de tramos de `declarar_pallet` (075), extraído. `declarar_pallet` pasa a usarlo.
  - `_anular_tramo_pallet(p_participacion uuid)`: el bloque de `borrar_pallet` (075): borra el instantáneo o lo deja en 0 con motivo «Pallet borrado».
  - `_duena_pallet(p_entidad, p_id, p_empleado) returns uuid`: si `p_empleado` pasó por la orden, ella; si es null y `_candidatas_pallet` da una sola, esa; si no, null.
  - `_cerrar_abierto(p_id uuid, p_registra uuid) returns uuid`: inserta en `pallets` como `declarar_pallet` (número, retirado al declarar, push) con la suma de aportes, y completa `pallet_id`.
- [ ] **Paso 4: RPC.** Orden dentro de `cargar_aporte`: permiso → lock con `_orden_pallet(…, true)` → si `p_id` ya existe, devolver lo guardado → estado en activo, pausado o finalizado → unidades → abierto de la misma orden y sin `pallet_id` → dueña → crear el abierto si falta → tramo → aporte. El lock va antes de mirar `p_id`: dos envíos simultáneos quedan en fila. Editar y borrar registran un evento `editar` como `editar_pallet`.
- [ ] **Paso 5: trigger** `cerrar_abiertos` `after update of estado` en `envasados` y `fraccionados`, `when (new.estado = 'finalizado' and old.estado is distinct from 'finalizado')`: llama a `_cerrar_abierto` por cada abierto de la orden, en orden de `abierto_at`.
- [ ] **Paso 6: reescribir** `declarar_pallet`, `editar_pallet`, `borrar_pallet` y `adjudicar_pallet` a partir de su definición vigente. Antes, comparar con `pg_get_functiondef` que la base coincide con la 075. Mismas firmas; `revoke`/`grant` como la 075.
- [ ] **Paso 7: correr contra la base** dentro de `begin … rollback` (078 + `_fixtures.sql` + test, con el `DO` final que hace `raise exception` con el resumen). **Pedir OK y horario al usuario antes:** toma locks de tablas reales. Correr también `pallets.test.sql` y `pallet_de_operaria.test.sql`. Esperado: 0 fallas.
- [ ] **Paso 8: commit** `feat(pallets): pallet abierto con aportes por operaria (078)`

### Task 2: Dominio y datos

**Files:**
- Create: `src/domain/palletAbierto.ts`, `src/domain/palletAbierto.test.ts`
- Modify: `src/domain/quienesPallet.ts`, `src/domain/quienesPallet.test.ts`, `src/panel/datosPallets.ts`, `src/lib/acciones.ts`, `src/lib/acciones.test.ts`, `src/lib/errores.ts`, `src/lib/database.types.ts`

**Interfaces — Produces:**

```ts
// domain/palletAbierto.ts
export type Aporte = { id: string; empleado_id: string; unidades: number; creado_at: string }
export type PalletAbierto = { id: string; entidad_id: string; abierto_at: string; pallet_id: string | null; aportes: Aporte[] }
export const totalAbierto: (p: PalletAbierto) => number
export type ResumenOperaria = { empleado_id: string; nombre: string; cerradas: number; abiertas: number; sinPallet: number; sinCargarDesde: string | null }
export function resumenOperarias(p: { operarias: OperariaEnOrden[]; pallets: PalletDeOperaria[]; abiertos: PalletAbierto[]; declarado: Record<string, number>; ahora: number }): ResumenOperaria[]
export function textoResumen(r: ResumenOperaria): string
// domain/quienesPallet.ts (candidatasPallet se reemplaza)
export function opcionesDuena(tramos: TramoNombre[]): { trabajando: Candidata[]; otras: Candidata[]; porDefecto: string | null }
// datosPallets.ts: `abiertosDe` trae abiertos y cerrados con aportes; pallet_id los distingue
export function abiertosDe(entidad: 'envasado' | 'fraccionado', ids: string[]): Promise<PalletAbierto[]>
// lib/acciones.ts
export function cargarAporte(p: { id: string; abierto: string; entidad: 'envasado' | 'fraccionado'; ordenId: string; unidades: number; empleado?: string; registra?: string }): Promise<Resultado<{ total: number }>>
export function cerrarPalletAbierto(p: { id: string; registra?: string }): Promise<Resultado<{ id: string; numero: number; unidades: number }>>
export function editarAporte(p: { id: string; unidades: number; registra?: string }): Promise<Resultado>
export function borrarAporte(p: { id: string; registra?: string }): Promise<Resultado>
```

  `PalletDeOperaria` = `Pick<Pallet, 'id' | 'empleado_id' | 'participacion_id' | 'unidades'>`.

- [ ] **Paso 1: tests que fallan.**
  - `totalAbierto` con 75 y 28 → 103.
  - `resumenOperarias`: pallet propio de 103 y aporte de 40 abierto → `cerradas` 103, `abiertas` 40. Un pallet cerrado de aportes 75 + 28 reparte 75 y 28, sin contarlo dos veces. `declarado` 150 con 143 en pallets → `sinPallet` 7, nunca negativo.
  - `sinCargarDesde`: tramo abierto hace 11 min → su `desde`; hace 9 min → `null`.
  - `textoResumen` → `103 u cerradas · 40 u en pallet abierto`; sin nada → `sin cargar nada desde las 11:56`.
  - `opcionesDuena`: una trabajando y otra que salió → `porDefecto` la que trabaja y la otra en `otras`; dos trabajando → `porDefecto` null; nadie trabajando y pasó una sola → ella.
  - `cargarAporte` manda `p_id`, `p_abierto`, `p_entidad`, `p_entidad_id`, `p_unidades`, y `p_empleado`/`p_registra` solo si vienen.
  - `PALLET_CERRADO` → «Ese pallet ya se cerró.»
- [ ] **Paso 2:** `npx vitest run src/domain/palletAbierto.test.ts src/domain/quienesPallet.test.ts src/lib/acciones.test.ts src/lib/errores.test.ts` → FAIL.
- [ ] **Paso 3:** implementar, con los tipos de las dos tablas y las cuatro RPC en `database.types.ts`.
- [ ] **Paso 4:** mismo comando → PASS; `npm run typecheck` sin errores.
- [ ] **Paso 5: commit** `feat(pallets): dominio y acciones del pallet abierto`

### Task 3: Cuadros de pallet en la orden

**Files:**
- Create: `src/panel/ElegirDuena.tsx`, `src/panel/PalletAbiertoItem.tsx`, `src/panel/YAhora.tsx`
- Modify: `src/panel/PalletsOrden.tsx`, `src/panel/palletsOrden.test.tsx`, `src/ui/BotonPallet.tsx`, `src/ui/botonPallet.test.tsx`, `src/panel/estilos/flujo.css`

**Interfaces:**
- Consumes: Tarea 2.
- Produces: `<PalletsOrden fila habilitado onAccion?: (a: 'pausar' | 'finalizar') => void />`; `BotonPallet` con `variante?: 'cerrado' | 'abierto'` (por defecto `'cerrado'`); `<ElegirDuena opciones valor onCambio />`.

- [ ] **Paso 1: tests que fallan** (y los que buscan «Pallet disponible» pasan a «Pallet cerrado»):
  - `el pallet abierto muestra cómo queda antes de confirmar`: abierto con 75, escribir 28 → «Ya tiene 75 u. Con esto queda en 103 u: contalo y verificá».
  - `avisa si pasa del pallet cerrado más grande`: cerrado de 103, abierto 75 + 103 → aviso visible y se puede guardar igual.
  - `reintentar usa el mismo id`: la primera llamada a `cargarAporte` falla, la segunda va con igual `id` y `abierto`; tras un éxito, el siguiente aporte usa otro.
  - `con un abierto, Pallet cerrado pregunta si es ese`: «¿Es el que estaba abierto con 75 u?»; Sí → cerrar ese; No → formulario de siempre.
  - `Cerrar pallet con unidades`: llama `cargarAporte` y después `cerrarPalletAbierto`; vacío → solo cierra; si falla el aporte, no cierra.
  - `¿Y ahora?` aparece al guardar con la orden activa: «Pausar» llama `onAccion('pausar')`, «Seguir» lo cierra; con la orden pausada no aparece.
  - `se puede cargar a nombre de quien ya salió`: «Es de otra operaria» muestra a las demás.
  - `editar y borrar un aporte`; el pallet cerrado de aportes muestra a cada una con sus unidades y no ofrece «Editar unidades» del total.
  - Encabezado «281 de 400 u», con lo declarado sin pallet incluido.
- [ ] **Paso 2:** `npx vitest run src/panel/palletsOrden.test.tsx src/ui/botonPallet.test.tsx` → FAIL.
- [ ] **Paso 3:** implementar. `id` y `abierto` salen de `crypto.randomUUID()` y se guardan en un ref hasta el éxito. Recargar con `useCambios` sobre `pallets`, `pallets_abiertos`, `pallet_aportes` y `participaciones`. El ícono del abierto es el mismo pallet con menos carga.
- [ ] **Paso 4:** mismo comando → PASS.
- [ ] **Paso 5: commit** `feat(pallets): cuadros Pallet cerrado y Pallet abierto`

### Task 4: Pausar, Finalizar y Sacar con resumen

**Files:**
- Create: `src/panel/ResumenCarga.tsx`, `src/panel/resumenCarga.test.tsx`
- Modify: `src/panel/GestionOperarias.tsx`, `src/panel/DetalleFlujo.tsx`, `src/panel/DetalleTanque.tsx`, `src/panel/TarjetaLote.tsx`, `src/panel/SobranteAlFinalizar.tsx`
- Test: `gestionOperarias`, `detalleEnvasado`, `detalleTanqueEnvasado`, `modoEncargada`, `sobranteAlFinalizar` y `tarjetaLote` (`src/panel/*.test.tsx`)

**Interfaces:**
- Consumes: `resumenOperarias`, `textoResumen`, `abiertosDe`, `onAccion` de `PalletsOrden`.
- Produces: `<ResumenCarga titulo boton filas error onConfirmar onFalta />`; `useGestionOperarias` suma `onFaltaCargar?: () => void`, y `ejecutar(a, { desdePallet?: boolean })`.

- [ ] **Paso 1: tests que fallan.**
  - Pausar un envasado: diálogo «¿Pausar la orden?» sin ningún `textbox`; confirmar llama `accionPorOperaria` con `cantidad: 0, unidad: 'u'` por cada operaria.
  - Finalizar y Sacar: igual, con «¿Finalizar la orden?» y «¿Sacar a [nombre]?»; Sacar lista solo a la que se va.
  - «Falta cargar algo» no llama a la base y ejecuta `onFaltaCargar`.
  - `desdePallet` con una sola operaria → sin diálogo; con dos → diálogo.
  - Si falla la lectura de pallets: «No se pudo leer lo cargado», y Pausar sigue disponible.
  - `DIFERENCIA_SIN_DECLARAR` muestra «Falta cargar algo» además de declarar sobrante o merma.
  - Si la acción falla viniendo de un pallet: «El pallet quedó guardado. No se pudo pausar: …», con «Reintentar».
  - El etiquetado sigue mostrando `DeclararCantidad` al finalizar.
- [ ] **Paso 2:** `npx vitest run` con esos archivos → FAIL.
- [ ] **Paso 3:** implementar. En `modoDemo` se conserva el paso `cantidad` actual. `onFaltaCargar`: en `DetalleFlujo` lleva la vista a la sección Pallets; en `TarjetaLote` y `DetalleTanque`, que no tienen los cuadros, abre el detalle de la orden.
- [ ] **Paso 4:** mismo comando → PASS.
- [ ] **Paso 5: commit** `feat(panel): pausar, finalizar y sacar muestran un resumen, sin pedir cantidades`

### Task 5: Pausa General con resumen

**Files:**
- Modify: `src/panel/PausaGeneral.tsx`, `src/panel/datosPausaGeneral.ts`, `src/domain/pausaGeneral.ts`
- Test: `src/panel/pausaGeneral.test.tsx`, `src/domain/pausaGeneral.test.ts`

**Interfaces:**
- Consumes: `resumenOperarias`, `textoResumen`, `abiertosDe`.
- Produces: `cargarResumenPausa(ordenes: { entidad: string; id: string; operarias: OperariaEnOrden[] }[]): Promise<Map<string, ResumenOperaria[]>>`, que reemplaza a `cargarYaDeclarado`; `pideCantidad` pasa a ser verdadero solo para `etiquetado`.

- [ ] **Paso 1: tests que fallan.**
  - Con envasados y fraccionados en marcha no hay campos de texto; «Confirmar pausa» está habilitado y manda 0 por cada operaria.
  - A quien ya declaró en la última pausa (073) no se le manda cantidad.
  - Un etiquetado sigue pidiendo sus unidades y bloquea hasta cargarlas.
  - «Pausar sin declarar cantidad» ya no aparece y `pausaGeneral` se llama con un solo argumento.
  - La operaria sin cargas muestra «sin cargar nada desde las HH:MM».
  - En `modoDemo` se conserva la carga de cantidades.
- [ ] **Paso 2:** `npx vitest run src/panel/pausaGeneral.test.tsx src/domain/pausaGeneral.test.ts` → FAIL.
- [ ] **Paso 3:** implementar. Las tarjetas siguen abriendo la orden (`onIr`), que es donde se carga lo que falta.
- [ ] **Paso 4:** mismo comando → PASS.
- [ ] **Paso 5: commit** `feat(pausa general): resumen por operaria, sin cantidades`

### Task 6: Historial y textos

**Files:**
- Modify: `src/panel/historial/PalletsFicha.tsx`, `src/panel/historial/PalletsHistorial.tsx`, `src/panel/DuenaPallet.tsx`, `src/panel/TarjetaFlujo.tsx`, `src/panel/TarjetaLote.tsx`, `src/panel/TarjetaTanque.tsx`
- Test: `src/panel/historial/palletsFicha.test.tsx`, `src/panel/historial/palletsHistorial.test.tsx`

**Interfaces — Consumes:** `abiertosDe`, y la presentación de aportes de la Tarea 3.

- [ ] **Paso 1: tests que fallan.** Un pallet de aportes muestra «[Operaria A] 75 u · [Operaria B] 28 u», no «Sin adjudicar»; se edita por aporte; ningún texto dice «suelto».
- [ ] **Paso 2:** `npx vitest run src/panel/historial` → FAIL.
- [ ] **Paso 3:** implementar y revisar con `grep -rniE "suelto|pallet disponible" src`: solo quedan los textos de aviso push y alertas, y la app de planta y la DEMO si los usan.
- [ ] **Paso 4:** mismo comando → PASS.
- [ ] **Paso 5: commit** `feat(historial): pallets con aportes de varias operarias`

### Task 7: Verificación y publicación

- [ ] **Paso 1:** `npm run typecheck`, `npm run lint`, `npm run build` y Vitest completo en dos mitades (`--shard=1/2` y `--shard=2/2`, `--pool=threads --maxWorkers=2 --testTimeout=20000`, excluyendo `.claude/**`). Esperado: 0 fallas.
- [ ] **Paso 2:** capturas de la orden, el resumen y la Pausa General en 1280×800 (tablet) y 390 px, para que el usuario las mire.
- [ ] **Paso 3:** con OK del usuario y fuera del horario de planta: aplicar la 078 y verificarla en la base (tablas, funciones, triggers, publicación Realtime).
- [ ] **Paso 4:** con la base verificada: squash a `main`, push y `gh workflow run deploy.yml -R alechiesasubatir-bit/Produccion --ref main`, con OK del usuario.
- [ ] **Paso 5:** prueba con el usuario sobre una orden real: abrir un pallet, agregar con otra operaria, cerrarlo, ver la etiqueta en Drive, pausar y finalizar.
