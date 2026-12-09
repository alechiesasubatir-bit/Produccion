# Materias primas obligatorias en fabricaciones a mano — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ninguna fabricación se finaliza sin materias primas; las a mano se crean con su lista y el administrador puede completarla.

**Architecture:** Migración 038: parche de `accion()` por ancla (`SIN_MP`) + RPC `agregar_mp` / `quitar_mp`. Front: sección de MP en Nueva orden (fabricación a mano) y alta/baja en `TablaMp`.

**Tech Stack:** Postgres/Supabase (plpgsql, pgTAP vía execute_sql), React + TS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-mp-en-ordenes-a-mano-design.md`

## Global Constraints

- Plataforma (`iyqufnmpjkyfzspujwyf`); `apply_migration` solo con OK del usuario.
- Parche de `accion()`: ancla `    -- 5. Participación` (debe aparecer una sola vez; si no, `raise`); insertar antes el chequeo `SIN_MP`.
- RPCs de negocio devuelven `{ok:false, codigo, detalle}`.
- Repo público: nada de fórmulas reales.

## Review Focus

1. **Fabricación pausada con MP incompletas** → no se finaliza desde pausada (no hay transición), solo se valida al finalizar desde fabricando. Sin test nuevo (transición ya cubierta).
2. **Quitar la única MP** de una orden en curso → queda sin MP y `finalizar` responde `SIN_MP`. Test Task 1.
3. **Nueva orden con filas vacías o cantidad 0** → no deja crear. Test Task 2.
4. **Una MP falla al crear** → la orden queda y se avisa. Test Task 2.
5. **Encargada en TablaMp** → no ve Agregar/Quitar. Test Task 3.

---

### Task 1: Migración 038 y tests SQL

**Files:** Create `supabase/migrations/20261209000038_produccion_mp_a_mano.sql`, `supabase/tests/mp_a_mano.test.sql`. Modify `supabase/tests/_fixtures.sql` (trigger `pg_temp._mp_de_prueba` after insert on fabricaciones: una MP `TEST-MP` / `MP de prueba` / 1 / lote `L-TEST` / pesado), `supabase/tests/formula_mp.test.sql` y `supabase/tests/mp_sin_lote.test.sql` (al empezar: `drop trigger _test_mp_de_prueba on produccion.fabricaciones;`).

**Produces:** `agregar_mp(p_fab uuid, p_codigo text, p_descripcion text, p_cantidad numeric) returns jsonb` → `{ok, id}`; `quitar_mp(p_id uuid) returns jsonb`; código `SIN_MP` desde `accion()`.

- [ ] Test SQL (apaga el trigger de prueba): sin MP finalizar → `SIN_MP`; `agregar_mp` como planta y como encargada → `NO_AUTORIZADO`; panel en fabricación en control → `TRANSICION_INVALIDA`; código vacío / cantidad 0 → `DATOS_INVALIDOS`; panel agrega → ok, `orden` = 1 y luego 2, evento `editar` con `mp_agregada`; con MP sin lote → `MP_INCOMPLETA`; `quitar_mp` con lote → `NO_EDITABLE`; quitar la sin lote → ok y luego finalizar → `SIN_MP`; con MP completa → finaliza.
- [ ] RED (las RPC no existen) → migración → bundle migración + fixtures + test con rollback → verde. Además, correr `control.test.sql` con la migración para ver que el trigger de prueba mantiene verdes los tests que finalizan (avisar al usuario: DDL).
- [ ] Commit `feat(db): materias primas obligatorias para finalizar y alta/baja a mano (038)`.

### Task 2: Front base y Nueva orden

**Files:** `src/lib/errores.ts` (+test: `SIN_MP`, `NO_EDITABLE` ya existe), `src/lib/database.types.ts` (RPCs), `src/lib/acciones.ts` (+test: `agregarMp({ fabricacionId, codigo, descripcion, cantidad })`, `quitarMp(id)`), `src/domain/ordenes.ts` (+test: `validarMpManual(filas)` → error si no hay ninguna o alguna incompleta / cantidad ≤ 0), `src/panel/NuevaOrden.tsx` (+ `nuevaOrden.test.tsx`), `src/panel/datosOrden.ts` (`crearOrden` de fabricación con `mp`: tras el insert llama `agregarMp` por fila; devuelve `{ id, avisoMp?: string }`).

- [ ] Tests RED: errores y acciones; `validarMpManual`; NuevaOrden: sin MP el botón muestra «Cargá al menos una materia prima.» y no crea; con 2 filas crea y llama `agregarMp` 2 veces con los datos; si una falla, la orden queda creada y aparece el aviso.
- [ ] Implementar → `npx vitest run src/lib src/domain src/panel/nuevaOrden.test.tsx` verde, `tsc -b` limpio → commit `feat(panel): Nueva orden a mano con materias primas`.

### Task 3: Completar MP desde el detalle (TablaMp)

**Files:** `src/panel/TablaMp.tsx` (+ `tablaMp.test.tsx`).

- [ ] Tests RED: administrador con fabricación en cola/fabricando/pausada ve «Agregar materia prima» (código, descripción, cantidad, Guardar) → llama `agregarMp` y recarga; «Quitar» solo en filas sin lote ni pesado → `quitarMp`; fabricación en control o terminada: sin botones; encargada: sin botones.
- [ ] Implementar → vitest verde → commit `feat(panel): agregar y quitar materias primas desde el detalle`.

### Task 4: Publicación

- [ ] Revisión de toda la rama → OK del usuario → `apply_migration` 038 → verificar → merge squash → push/deploy (usuario) → completar las MP de la 4548 desde el detalle.
