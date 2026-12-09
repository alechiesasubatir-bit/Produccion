# Pallet disponible — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin y encargada declaran pallets (unidades) de un envasado/fraccionado, con aviso, retiro, edición (admin), etiqueta 10 × 10 cm y registro en el Historial.

**Architecture:** Migración 039: tabla `pallets` + RPC `declarar_pallet` / `retirar_pallet` / `editar_pallet` + alerta `pallet` (una por orden con los pendientes). Front: `BotonPallet` (opción C, SVG+CSS), sección `PalletsOrden` en el detalle, chip en las tarjetas del Flujo/Monitor, Alertas «Ver pallets», etiqueta PDF con pdf-lib, sección «Pallets» en `FichaOrden`. Nada en la DEMO (`modoDemo`).

**Tech Stack:** Postgres/Supabase, React + TS, pdf-lib, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-pallet-disponible-design.md`

## Global Constraints

- Plataforma; `apply_migration` solo con OK del usuario. RPCs `{ok:false, codigo, detalle}`.
- Encargada: `p_registra` encargada activa, si no `NO_AUTORIZADO`. `editar_pallet` solo `es_panel()`.
- Estados de la orden para declarar: `activo`, `pausado`, `finalizado`.
- Etiqueta: 10 × 10 cm = 283,46 × 283,46 pt.
- En la DEMO (`modoDemo`) no se renderiza nada de pallets.
- Bidones si `producto_tipo` es `liquido` o `denso`; cajas en `polvo` o sin tipo.

## Review Focus

1. **Declarar en una orden cancelada o en cola** → `TRANSICION_INVALIDA`. Test Task 1.
2. **Retirar el último pendiente** → alerta borrada; chip desaparece. Tests Task 1 y 4.
3. **Editar unidades de un pallet retirado** → no recrea la alerta. Test Task 1.
4. **Encargada intenta editar** → sin botón y `NO_AUTORIZADO` en la base. Tests Task 1 y 3.
5. **Etiqueta con descripción larga** → se achica o parte sin salirse de los 10 cm. Test Task 2.

---

### Task 1: Migración 039 y test SQL

**Files:** Create `supabase/migrations/20261209000039_produccion_pallets.sql`, `supabase/tests/pallets.test.sql`.

**Produces:** tabla `produccion.pallets(id, entidad, entidad_id, numero, unidades, declarado_por, declarado_empleado, declarado_at, retirado_at, retirado_por, retirado_empleado)`; `declarar_pallet(p_entidad text, p_id uuid, p_unidades int, p_registra uuid default null)` → `{ok, id, numero, suma, cantidad_orden}`; `retirar_pallet(p_id uuid, p_registra uuid default null)`; `editar_pallet(p_id uuid, p_unidades int)`; alerta `pallet` con texto `format('Pallet disponible: %s · lote %s · %s pallet(s) (%s u).', titulo, lote, n, suma)` (singular «1 pallet»); push «Pallet disponible»; Realtime en `pallets`.

- [ ] Test (fixtures): declarar envasado activo como panel → ok, numero 1, alerta con «1 pallet (120 u)»; segundo → numero 2, alerta «2 pallets (240 u)» y `leida=false`; encargada sin/con `p_registra`; planta → `NO_AUTORIZADO`; orden en cola → `TRANSICION_INVALIDA`; 0 u → `DATOS_INVALIDOS`; suma mayor que la orden se declara (devuelve suma y cantidad); retirar 1 → alerta «1 pallet»; retirar de nuevo → `SIN_CAMBIOS`; retirar el último → sin alerta; editar como encargada → `NO_AUTORIZADO`; editar como panel un retirado → ok, evento `editar` con `pallet`, sin alerta nueva; fraccionado también.
- [ ] RED → migración → bundle con rollback → verde → commit `feat(db): pallets disponibles (039)`.

### Task 2: Front base y etiqueta

**Files:** `src/lib/acciones.ts` (+test: `declararPallet({ entidad, id, unidades, registra? })`, `retirarPallet({ id, registra? })`, `editarPallet({ id, unidades })`), `src/lib/errores.ts` (+test `SIN_CAMBIOS`), `src/lib/database.types.ts` (tabla y RPC), `src/domain/alertas.ts` (`pallet` → «Pallet disponible»), `src/panel/alertas/Alertas.tsx` (+test «Ver pallets» → `?orden=<entidad>:<id>`), `src/panel/datosPallets.ts` (`palletsDe(entidad, id)`, `palletsPendientes()`), `src/domain/etiquetaPallet.ts` (+test: `datosEtiqueta(orden, pallet)` → `{ titulo, lote, unidades, numero, fecha, tipo }`), `src/panel/etiquetaPallet.ts` (+test: `generarEtiquetaPallet(datos): Promise<Uint8Array>` 1 página 283,46 pt, textos presentes; título largo achicado dentro del ancho).

- [ ] Tests RED → implementar → `npx vitest run src/lib src/domain src/panel/alertas src/panel/etiquetaPallet.test.ts` verde → commit `feat(panel): acciones, alerta y etiqueta de pallets`.

### Task 3: Botón y pallets de la orden

**Files:** Create `src/ui/BotonPallet.tsx` (+css; props `{ tipo: 'bidones' | 'cajas'; titulo?: string; unidades?: number; onClick?: () => void; chico?: boolean }`), `src/panel/PalletsOrden.tsx` (+test). Modify `src/panel/DetalleFlujo.tsx` (sección «Pallets» para envasado/fraccionado activo/pausado/finalizado, oculta en DEMO), `src/panel/TarjetaLote.tsx` (BotonPallet chico por fila que abre el detalle del miembro).

**PalletsOrden:** botón → diálogo «¿Cuántas unidades tiene el pallet?» (entero > 0) → si suma con los no retirados + nuevo > cantidad: «Suman X u y la orden es de Y u» + «Declarar igual» → `declararPallet` → abre la etiqueta (`generarEtiquetaPallet` → blob → nueva pestaña). Lista: Nº, unidades, declaró/cuándo, estado; «Retirado» (pendientes), «Editar unidades» (solo admin), «Etiqueta».

- [ ] Tests RED (BotonPallet bidones/cajas y reducir movimiento; declarar normal y con aviso de exceso; encargada sin «Editar unidades» y con `registra`; retirar; editar; etiqueta) → implementar → vitest + `tsc -b` → commit `feat(panel): declarar, retirar y editar pallets con su etiqueta`.

### Task 4: Flujo, Monitor e Historial

**Files:** `src/panel/Flujo.tsx`, `src/panel/TarjetaFlujo.tsx`, `src/panel/TarjetaLote.tsx`, `src/panel/monitor/Monitor.tsx` (chip `BotonPallet chico` con unidades pendientes por orden, desde `useRealtime('pallets', palletsPendientes, ['pallets'])`), `src/panel/historial/FichaOrden.tsx` (sección «Pallets» con «Etiqueta»). Tests: `flujo.test.tsx`, `monitor.test.tsx`, `historial.test.tsx`.

- [ ] Tests RED (chip con «240 u» y desaparece sin pendientes; lote suma sus miembros; Monitor sin botón; ficha lista pallets y reimprime; DEMO sin chip) → implementar → suite completa + `tsc -b` → commit `feat(flujo): pallets pendientes en el Flujo, el Monitor y el Historial`.

### Task 5: Publicación

- [ ] Revisión de la rama → OK del usuario → `apply_migration` 039 → verificar → merge → push/deploy (usuario).
