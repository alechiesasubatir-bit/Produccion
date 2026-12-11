# Asignar operarias en espera (migración 047)

Fecha: 2026-12-11 · Estado: aprobado en chat, pendiente de revisión escrita

## Para qué

La encargada (o el admin) planifica quién envasa o fracciona lo que viene. Hoy, en «Asignar operarias»,
las que están trabajando en otra orden salen en gris y no se pueden elegir. Desde ahora sí se pueden
elegir: la orden queda **en espera** de ellas y se puede iniciar cuando terminan lo suyo.

Las operarias de envasado/fraccionado **no usan tablet ni PC**: todo lo hacen la encargada o el admin
desde el panel (o el modo encargada).

## Decisiones del usuario

| Pregunta | Decisión |
|---|---|
| ¿Quién puede iniciar una orden con asignadas? | Solo con las asignadas. Admin/encargada pueden cambiar o quitar la asignación. |
| Si se eligen libres y ocupadas juntas | No arranca: queda en espera («espera a todas»). |
| ¿Se inicia cuando solo una asignada quedó libre? | Sí, con las libres; las demás siguen asignadas y se suman cuando se liberan. |
| ¿Cómo se entera la encargada? | En el panel + alerta + aviso push al celular (admin y encargadas). |
| ¿Arranque automático? | No: siempre lo inicia una persona del panel. |
| Órdenes en espera por operaria | Una sola a la vez; asignarla a otra le quita la anterior (con aviso). |

## Reglas

1. **Libre / ocupada** = la regla actual de `OPERARIA_OCUPADA`: ocupada si tiene participación abierta
   en un envasado o fraccionado en estado `activo` (lo pausado no ocupa).
2. **Elegir en «Asignar operarias»** (orden en `cola`, `activo` o `pausado`):
   - todas las elegidas libres → como hoy (`iniciar` + `sumarse`, o `sumarse`);
   - alguna ocupada, orden en `cola` → `asignar_en_espera` con **todas** las elegidas; no se inicia;
   - alguna ocupada, orden ya iniciada → las libres se suman ya; las ocupadas quedan en espera.
3. **Iniciar con asignadas**: en `cola` con asignaciones, `accion('iniciar')` solo acepta una
   asignada; con otra persona → `NO_ASIGNADA` (detalle: nombres asignados). `sumarse` no se restringe.
4. **Limpieza**: al `iniciar`/`sumarse` una asignada se borra su asignación. Al pasar la orden a
   `finalizado`/`cancelado`, o al borrarse, se borran todas las suyas.
5. **Una por operaria**: `asignaciones.empleado_id` único. `asignar_en_espera` mueve a la operaria si
   estaba en otra orden; el front lo avisa antes de confirmar («Ana estaba asignada a …»).
6. **Alerta `operaria_libre`**: cuando una asignada pasa de ocupada a libre y su orden sigue en
   `cola`/`activo`/`pausado` → alerta en esa orden: «Ana quedó libre: puede iniciar <orden>» (en cola)
   o «… puede sumarse a <orden>» (iniciada). Una alerta por operaria y orden; se borra sola al borrarse la
   asignación. El trigger `push_alerta` existente manda el aviso (título «Operaria libre»).
   Se revisa cuando: se cierra una participación (`hasta` pasa a no nulo) o un envasado/fraccionado
   sale de `activo`. También al crear la asignación, si la operaria ya está libre no se alerta (la
   encargada la está viendo).
7. **Pausa General**: no toca asignaciones. El Arranque no cambia de comportamiento.

## Base — migración 047

- `produccion.asignaciones`: `id`, `entidad` (`envasado`|`fraccionado`), `entidad_id`, `empleado_id`
  (FK operarias, **unique**), `asignada_por` (auth.users), `registra_empleado` (encargada, nullable),
  `created_at`. RLS: lectura `es_panel() or es_encargada()`; escritura solo por RPC. En Realtime.
- `asignar_en_espera(p_entidad, p_id, p_empleados uuid[], p_registra uuid default null) → jsonb`:
  panel o encargada; orden en `cola`/`activo`/`pausado`; cada empleada activa con rol `operaria`
  (`ROL_NO_PERMITIDO`); reemplaza el conjunto de la orden (las que no vienen se quitan); devuelve
  `{ok, movidas: [{empleado_id, desde_entidad, desde_id}]}`. Lista vacía = quitar todas.
- `quitar_asignacion(p_empleado uuid) → jsonb`: panel o encargada.
- `accion()` parcheada con ancla (como 022/026): chequeo `NO_ASIGNADA` en `iniciar` y borrado de la
  asignación al `iniciar`/`sumarse`.
- Triggers: limpieza al cerrar/cancelar (update de estado en envasados/fraccionados) y on delete;
  revisión de libres (participaciones `hasta`, envasados/fraccionados saliendo de `activo`).
- `alertas_tipo_check` suma `operaria_libre`; `_push_alerta` con su título.
- `v_flujo`: columna nueva al final `asignadas jsonb` = `[{empleado_id, nombre, ocupada_en}]`
  (`ocupada_en` = título de la orden activa donde está, o null).
- Tests pgTAP (`asignaciones.test.sql`): reemplazo del conjunto, movida entre órdenes, permisos
  (planta → `NO_AUTORIZADO`), rol, `NO_ASIGNADA`, inicio con asignada borra la suya, alerta al quedar
  libre (finalizar, salir, pausar), sin alerta si sigue ocupada en otra, limpieza al finalizar/cancelar/borrar.

## Panel

- `candidatasDe`: además de `ocupadaEn`, `asignadaEn` (otra orden en espera).
- `AsignarOperarias`: las ocupadas se pueden marcar (siguen mostrando «en Envasado T-03»). Pie:
  «Quedará en espera de Ana» si hay ocupadas elegidas; aviso si alguna se mueve de otra espera.
- `asignar.ts`: decide entre iniciar/sumar ya o `asignar_en_espera`, según la regla 2.
- Orden en cola con asignadas: el diálogo de Iniciar lista solo las asignadas (libres marcadas,
  ocupadas en gris); botones «Cambiar asignación» y «Quitar asignación» en el detalle.
- Tarjeta (Flujo, TarjetaLote, Monitor) y detalle: chip «Espera a: Ana (en Envasado T-03), Rosa»;
  cuando hay alguna libre, «Lista: Ana libre».
- Orden iniciada con asignadas pendientes: botón «Sumar a Rosa» cuando Rosa está libre.
- Alertas: `operaria_libre` con su texto y enlace a la orden (como las demás).
- **DEMO**: sin cambios (las ocupadas siguen deshabilitadas; `asignadas` vacío en el simulador).
- `database.types.ts` a mano: tabla, RPCs y columna nueva.

## Fuera de alcance

- Arranque automático de la orden.
- Varias órdenes en espera por operaria (una cola personal).
- Asignar fabricantes en espera (las fabricaciones ya tienen su propia asignación).
