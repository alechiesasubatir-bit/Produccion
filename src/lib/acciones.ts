import type { Accion, Entidad, EntidadAccion } from '../domain/acciones'
import type { CantidadOrden, OrdenArranque } from '../domain/pausaGeneral'
import type { Cantidad, Unidad } from '../domain/participaciones'
import type { Consumible, TipoSM } from '../domain/sobranteMerma'
import { mensajeError, type CodigoError } from './errores'
import { db } from './supabase'

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; codigo: CodigoError; texto: string; detalle?: string }

// El detalle de la respuesta de accion() (p. ej. «Lavandina 5 L» en OPERARIA_OCUPADA), para quien lo cuente a su modo.
function conDetalle(err: unknown): { detalle?: string } {
  const d = err && typeof err === 'object' ? ((err as Record<string, unknown>).detalle ?? (err as Record<string, unknown>).details) : null
  return typeof d === 'string' && d ? { detalle: d } : {}
}

type Respuesta = { ok?: boolean; fabricacion_cerrada?: boolean } | null

// Las RPC de produccion no lanzan errores de negocio: devuelven {ok:false, codigo, detalle}.
// Acá se unifican con los errores de PostgREST y de red en un solo formato.
async function llamar(
  nombre:
    | 'accion'
    | 'cargar_mp'
    | 'corregir_cantidad'
    | 'set_vencimiento_orden'
    | 'registrar_control'
    | 'pausa_general'
    | 'arranque_general'
    | 'asignar_tanque'
    | 'ordenar_cola'
    | 'verificar_tanque_limpio'
    | 'borrar_envasados_excedidos'
    | 'enviar_parametros'
    | 'agregar_mp'
    | 'quitar_mp'
    | 'declarar_pallet'
    | 'retirar_pallet'
    | 'editar_pallet'
    | 'borrar_pallet'
    | 'adjudicar_pallet'
    | 'cargar_aporte'
    | 'cerrar_pallet_abierto'
    | 'editar_aporte'
    | 'borrar_aporte'
    | 'registrar_sobrante_merma'
    | 'editar_sobrante_merma'
    | 'borrar_sobrante_merma'
    | 'declarar_macrosoft'
    | 'guardar_articulo'
    | 'guardar_consumibles'
    | 'asignar_en_espera'
    | 'quitar_asignacion',
  args: Record<string, unknown>,
): Promise<Respuesta | Resultado> {
  try {
    const { data, error } = await db.rpc(nombre, args as never)
    if (error) return { ok: false, ...mensajeError(error), ...conDetalle(error) }
    const r = data as Respuesta
    if (!r?.ok) return { ok: false, ...mensajeError(r), ...conDetalle(r) }
    return r
  } catch (e) {
    return { ok: false, ...mensajeError(e) }
  }
}

export async function ejecutarAccion(p: {
  entidad: EntidadAccion
  id: string
  accion: Accion
  empleadoId: string
  registra?: string
  cantidades?: Cantidad[]
}): Promise<Resultado<{ fabricacionCerrada: boolean }>> {
  const r = await llamar('accion', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_accion: p.accion,
    p_empleado_id: p.empleadoId,
    ...(p.registra && { p_registra: p.registra }),
    ...(p.cantidades && {
      p_cantidades: p.cantidades.map((c) => ({ empleado_id: c.empleadoId, cantidad: c.cantidad, unidad: c.unidad })),
    }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, fabricacionCerrada: !!(r as Respuesta)?.fabricacion_cerrada }
}

// Carga lote/pesado de una MP de la fórmula (tablet con la operaria elegida, o el panel).
export async function guardarMp(p: {
  id: string
  lote: string
  pesado: boolean
  empleadoId?: string
}): Promise<Resultado> {
  const r = await llamar('cargar_mp', {
    p_mp_id: p.id,
    p_lote: p.lote,
    p_pesado: p.pesado,
    p_empleado_id: p.empleadoId,
  })
  return r && 'codigo' in r ? r : { ok: true }
}

// Acción sobre una orden de envasado, fraccionado o etiquetado hecha por una operaria; `registra` es quien la anota
// (la encargada que la carga en nombre de la operaria). El panel no manda `registra`: usa accionPanel.
export function accionPorOperaria(p: {
  entidad: 'envasado' | 'fraccionado' | 'etiquetado'
  id: string
  accion: 'iniciar' | 'sumarse' | 'salir' | 'pausar' | 'reanudar' | 'finalizar'
  empleadoId: string
  registra?: string
  cantidades?: Cantidad[]
  /** Salir con 0: por qué no llegó a hacer nada (070). */
}): Promise<Resultado<{ fabricacionCerrada: boolean }>> {
  return ejecutarAccion(p)
}

// Acción del panel: acciona sin operaria (accion() lo permite a es_panel()). `registra` es la encargada
// que firma cuando el panel está en modo encargada.
export async function accionPanel(p: {
  entidad: EntidadAccion
  id: string
  accion: Accion
  registra?: string
}): Promise<Resultado<{ fabricacionCerrada: boolean }>> {
  const r = await llamar('accion', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_accion: p.accion,
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, fabricacionCerrada: !!(r as Respuesta)?.fabricacion_cerrada }
}

// Corrige la cantidad declarada por una operaria (solo el panel).
export async function corregirCantidad(p: {
  participacionId: string
  cantidad: number
  unidad?: Unidad
}): Promise<Resultado> {
  const r = await llamar('corregir_cantidad', {
    p_participacion_id: p.participacionId,
    p_cantidad: p.cantidad,
    p_unidad: p.unidad,
  })
  return r && 'codigo' in r ? r : { ok: true }
}

// Carga o corrige el vencimiento de cualquier orden (tablet con operaria, o el panel). En envasado
// solo si la fabricación del tanque no tiene fecha (si no, NO_EDITABLE).
export async function setVencimientoOrden(p: {
  entidad: Entidad
  id: string
  fecha: string
  empleadoId?: string
  /** La encargada que firma (068: solo fraccionados). */
  registra?: string
}): Promise<Resultado> {
  const r = await llamar('set_vencimiento_orden', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_fecha: p.fecha,
    p_empleado_id: p.empleadoId,
    ...(p.registra && { p_registra: p.registra }),
  })
  return r && 'codigo' in r ? r : { ok: true }
}

// Aprueba o rechaza la liberación de una fabricación en_control: aprobada pasa a para_envasar,
// rechazada vuelve a fabricando. Solo personas habilitadas (con firma, 037): el panel firma con su
// usuario; la encargada con `registra`. Sin `conParametros` no se guarda ningún valor (028).
export async function registrarControl(p: {
  fabricacionId: string
  conParametros: boolean
  ph: number | null
  densidad: number | null
  viscosidad: number | null
  perfumeOk: boolean | null
  perfumeComentario: string
  visualOk: boolean | null
  visualComentario: string
  observaciones: string
  resultado: 'aprobado' | 'rechazado'
  registra?: string
  /** YYYY-MM-DD. Aprobar sin fecha de vencimiento previa la exige (051); se guarda con la aprobación. */
  vencimiento?: string
}): Promise<Resultado<{ intento: number }>> {
  const r = await llamar('registrar_control', {
    p_fab_id: p.fabricacionId,
    p_ph: p.ph,
    p_densidad: p.densidad,
    p_perfume_ok: p.perfumeOk,
    p_perfume_comentario: p.perfumeComentario,
    p_visual_ok: p.visualOk,
    p_visual_comentario: p.visualComentario,
    p_observaciones: p.observaciones,
    p_resultado: p.resultado,
    p_viscosidad: p.viscosidad,
    p_con_parametros: p.conParametros,
    ...(p.registra && { p_registra: p.registra }),
    ...(p.vencimiento && { p_vencimiento: p.vencimiento }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, intento: Number((r as { intento?: number } | null)?.intento ?? 0) }
}

// Le pone, cambia o saca (null) el tanque a una fabricación en cola. Solo el administrador (029).
// Desde la tablet va la fabricante (`empleadoId`, 071): solo asigna o cambia, no deja sin tanque.
export async function asignarTanque(fabricacionId: string, tanqueId: string | null, empleadoId?: string): Promise<Resultado> {
  const r = await llamar('asignar_tanque', { p_fab_id: fabricacionId, p_tanque_id: tanqueId, ...(empleadoId && { p_empleado_id: empleadoId }) })
  return r && 'codigo' in r ? r : { ok: true }
}

// La fabricante confirma que el tanque está limpio (034): obligatorio para iniciar la fabricación.
export async function verificarTanqueLimpio(fabricacionId: string, empleadoId: string): Promise<Resultado> {
  const r = await llamar('verificar_tanque_limpio', { p_fab: fabricacionId, p_empleado: empleadoId })
  return r && 'codigo' in r ? r : { ok: true }
}

// Deja la cola de fabricaciones en este orden (todas las en cola, la primera arriba). Solo el
// administrador (030). Si la cola cambió mientras se arrastraba: COLA_CAMBIO.
export async function ordenarCola(ids: string[]): Promise<Resultado> {
  const r = await llamar('ordenar_cola', { p_ids: ids })
  return r && 'codigo' in r ? r : { ok: true }
}

// Pausa General: pausa todas las órdenes en marcha; las cantidades son las de las operarias que salen.
export async function pausaGeneral(cantidades: CantidadOrden[]): Promise<Resultado<{ pausaId: string }>> {
  const r = await llamar('pausa_general', {
    p_cantidades: cantidades.map((c) => ({
      entidad: c.entidad,
      entidad_id: c.id,
      empleado_id: c.empleadoId,
      cantidad: c.cantidad,
      unidad: c.unidad,
    })),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, pausaId: String((r as { pausa_id?: string } | null)?.pausa_id ?? '') }
}

// Arranque: levanta la pausa general y reanuda las órdenes marcadas con sus operarias.
export async function arranqueGeneral(ordenes: OrdenArranque[]): Promise<Resultado> {
  const args = {
    p_ordenes: ordenes.map((o) => ({ entidad: o.entidad, entidad_id: o.id, empleados: o.empleados })),
  }
  try {
    const { data, error } = await db.rpc('arranque_general', args as never)
    if (error) return { ok: false, ...mensajeError(error) }
    const r = data as { ok?: boolean; codigo?: string; detalle?: string } | null
    if (!r?.ok) {
      // Una orden marcada se cerró durante la noche: el texto genérico de accion() no sirve acá.
      if (r?.codigo === 'TRANSICION_INVALIDA' && r.detalle) {
        return { ok: false, codigo: 'TRANSICION_INVALIDA', texto: `${r.detalle} se cerró durante la noche.` }
      }
      // Los textos de accion() le hablan a la operaria; acá lee la encargada.
      if (r?.codigo === 'OPERARIA_INACTIVA') {
        return { ok: false, codigo: 'OPERARIA_INACTIVA', texto: 'Una de las operarias elegidas ya no está activa.' }
      }
      if (r?.codigo === 'OPERARIA_OCUPADA') {
        return {
          ok: false,
          codigo: 'OPERARIA_OCUPADA',
          texto: r.detalle
            ? `Una operaria elegida ya está en otro envasado (${r.detalle}).`
            : 'Una operaria elegida ya está en otro envasado.',
        }
      }
      return { ok: false, ...mensajeError(r) }
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, ...mensajeError(e) }
  }
}

// Borra los envasados sin iniciar de un lote que se pasa del granel (036). Admin o encargada (con
// `registra`, la encargada que lo hace). `entidad`: la fabricación, o un envasado del grupo de stock.
export async function borrarEnvasadosExcedidos(p: {
  entidad: 'fabricacion' | 'envasado'
  id: string
  registra?: string
}): Promise<Resultado<{ borrados: number }>> {
  const r = await llamar('borrar_envasados_excedidos', {
    p_entidad: p.entidad,
    p_id: p.id,
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, borrados: Number((r as { borrados?: number } | null)?.borrados ?? 0) }
}

export type DatosParametros = {
  conParametros: boolean
  ph: number | null
  densidad: number | null
  viscosidad: number | null
  perfumeOk: boolean | null
  perfumeComentario: string
  visualOk: boolean | null
  visualComentario: string
  observaciones: string
}

// Envía los parámetros a firma (037): la fabricante desde la tablet; desde el panel o la encargada, quien no
// tiene firma (040, empleadoId opcional). Avisa «Falta firma de liberación» a quienes firman.
export async function enviarParametros(p: { fabricacionId: string; empleadoId?: string } & DatosParametros): Promise<Resultado> {
  const r = await llamar('enviar_parametros', {
    p_fab_id: p.fabricacionId,
    p_ph: p.ph,
    p_densidad: p.densidad,
    p_perfume_ok: p.perfumeOk,
    p_perfume_comentario: p.perfumeComentario,
    p_visual_ok: p.visualOk,
    p_visual_comentario: p.visualComentario,
    p_observaciones: p.observaciones,
    p_viscosidad: p.viscosidad,
    p_con_parametros: p.conParametros,
    p_empleado: p.empleadoId ?? null,
  })
  return r && 'codigo' in r ? r : { ok: true }
}

// Materias primas de una fabricación (038): el administrador las carga a mano o corrige la lista.
export async function agregarMp(p: { fabricacionId: string; codigo: string; descripcion: string; cantidad: number }): Promise<Resultado> {
  const r = await llamar('agregar_mp', { p_fab: p.fabricacionId, p_codigo: p.codigo, p_descripcion: p.descripcion, p_cantidad: p.cantidad })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function quitarMp(id: string): Promise<Resultado> {
  const r = await llamar('quitar_mp', { p_id: id })
  return r && 'codigo' in r ? r : { ok: true }
}

// Pallets disponibles (039): admin o encargada (con `registra`) declaran y retiran, editan y borran (066, 067).
// `pallet`: id que genera quien llama; repetirlo no duplica (078): vuelve el que ya estaba guardado.
export async function declararPallet(p: {
  pallet: string
  entidad: 'envasado' | 'fraccionado'
  id: string
  unidades: number
  registra?: string
  /** 075: de qué operaria es; sin ella la base la elige si hay una sola (si no, PALLET_SIN_OPERARIA). */
  empleado?: string
}): Promise<Resultado<{ id: string; numero: number; unidades: number; empleado: string; suma: number; cantidadOrden: number; declaradoAt: string }>> {
  const r = await llamar('declarar_pallet', {
    p_pallet: p.pallet,
    p_entidad: p.entidad,
    p_id: p.id,
    p_unidades: p.unidades,
    ...(p.registra && { p_registra: p.registra }),
    ...(p.empleado && { p_empleado: p.empleado }),
  })
  if (r && 'codigo' in r) return r
  const d = r as unknown as { id: string; numero: number; unidades: number; empleado_id: string; suma: number; cantidad_orden: number; declarado_at: string }
  return {
    ok: true,
    id: d.id,
    numero: Number(d.numero),
    unidades: Number(d.unidades),
    empleado: d.empleado_id,
    suma: Number(d.suma),
    cantidadOrden: Number(d.cantidad_orden),
    declaradoAt: d.declarado_at,
  }
}

export async function retirarPallet(p: { id: string; registra?: string }): Promise<Resultado> {
  const r = await llamar('retirar_pallet', { p_id: p.id, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function editarPallet(p: { id: string; unidades: number; registra?: string }): Promise<Resultado> {
  const r = await llamar('editar_pallet', { p_id: p.id, p_unidades: p.unidades, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}

// 075: pone a nombre de una operaria un pallet anterior a la 075 (solo el nombre, no cambia cantidades).
export async function adjudicarPallet(p: { id: string; empleado: string; registra?: string }): Promise<Resultado> {
  const r = await llamar('adjudicar_pallet', { p_id: p.id, p_empleado: p.empleado, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function borrarPallet(p: { id: string; registra?: string }): Promise<Resultado> {
  const r = await llamar('borrar_pallet', { p_id: p.id, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}


// Pallet abierto (078): lo que agrega cada operaria. `id` y `abierto` los genera quien llama: repetir el mismo
// envío (doble toque, corte de red) no duplica (devuelve en `unidades` lo que ya estaba guardado), y un `abierto` nuevo empieza un pallet.
export async function cargarAporte(p: {
  id: string
  abierto: string
  entidad: 'envasado' | 'fraccionado'
  ordenId: string
  unidades: number
  empleado?: string
  registra?: string
}): Promise<Resultado<{ total: number; unidades: number; empleado: string }>> {
  const r = await llamar('cargar_aporte', {
    p_id: p.id,
    p_abierto: p.abierto,
    p_entidad: p.entidad,
    p_entidad_id: p.ordenId,
    p_unidades: p.unidades,
    ...(p.empleado && { p_empleado: p.empleado }),
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  const d = r as unknown as { total: number; unidades: number; empleado_id: string }
  return { ok: true, total: Number(d.total), unidades: Number(d.unidades), empleado: d.empleado_id }
}

export async function cerrarPalletAbierto(p: { id: string; registra?: string }): Promise<Resultado<{ id: string; numero: number; unidades: number }>> {
  const r = await llamar('cerrar_pallet_abierto', { p_id: p.id, ...(p.registra && { p_registra: p.registra }) })
  if (r && 'codigo' in r) return r
  const d = r as unknown as { id: string; numero: number; unidades: number }
  return { ok: true, id: d.id, numero: Number(d.numero), unidades: Number(d.unidades) }
}

export async function editarAporte(p: { id: string; unidades: number; registra?: string }): Promise<Resultado> {
  const r = await llamar('editar_aporte', { p_id: p.id, p_unidades: p.unidades, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function borrarAporte(p: { id: string; registra?: string }): Promise<Resultado> {
  const r = await llamar('borrar_aporte', { p_id: p.id, ...(p.registra && { p_registra: p.registra }) })
  return r && 'codigo' in r ? r : { ok: true }
}

// Sobrante y merma (042): planta (operaria que participó), admin o encargada (con `registra`) cargan;
// solo el admin edita o borra. Artículos y consumibles: admin o encargada.
export async function registrarSobranteMerma(p: {
  entidad: 'envasado' | 'fraccionado'
  id: string
  tipo: TipoSM
  renglones: { articulo: string; unidades: number }[]
  registra?: string
}): Promise<Resultado<{ ids: string[] }>> {
  const r = await llamar('registrar_sobrante_merma', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_tipo: p.tipo,
    p_renglones: p.renglones,
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, ids: ((r as unknown as { ids?: string[] }).ids ?? []) }
}

/** Declara renglones a Macrosoft (050): la base arma el TXT y los marca en la misma transacción. */
export async function declararMacrosoft(p: { tipo: TipoSM; ids: string[] }): Promise<Resultado<{ id: string; archivo: string; contenido: string }>> {
  const r = await llamar('declarar_macrosoft', { p_tipo: p.tipo, p_ids: p.ids })
  if (r && 'codigo' in r) return r
  const d = r as unknown as { id: string; archivo: string; contenido: string }
  return { ok: true, id: d.id, archivo: d.archivo, contenido: d.contenido }
}

export async function editarSobranteMerma(p: { id: string; unidades: number }): Promise<Resultado> {
  const r = await llamar('editar_sobrante_merma', { p_id: p.id, p_unidades: p.unidades })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function borrarSobranteMerma(id: string): Promise<Resultado> {
  const r = await llamar('borrar_sobrante_merma', { p_id: id })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function guardarArticulo(p: {
  codigo: string
  descripcion: string
  presentacion?: string | null
  contenido?: number | null
  productoBase?: string | null
  activo: boolean
  registra?: string
}): Promise<Resultado> {
  const r = await llamar('guardar_articulo', {
    p_codigo: p.codigo,
    p_descripcion: p.descripcion,
    p_presentacion: p.presentacion ?? null,
    p_contenido: p.contenido ?? null,
    p_producto_base: p.productoBase ?? null,
    p_activo: p.activo,
    ...(p.registra && { p_registra: p.registra }),
  })
  return r && 'codigo' in r ? r : { ok: true }
}

export async function guardarConsumibles(p: {
  articulo: string
  consumibles: Consumible[]
  registra?: string
}): Promise<Resultado<{ completados: number }>> {
  const r = await llamar('guardar_consumibles', {
    p_articulo: p.articulo,
    p_consumibles: p.consumibles,
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, completados: Number((r as unknown as { completados?: number }).completados ?? 0) }
}

// Operarias asignadas a una orden en espera (047): una operaria espera en una sola orden por carril (057: envasado/
// fraccionado por un lado, etiquetado por otro); asignarla a otra orden del mismo carril la mueve.
export async function asignarEnEspera(p: {
  entidad: 'envasado' | 'fraccionado' | 'etiquetado'
  id: string
  empleados: string[]
  registra?: string
}): Promise<Resultado<{ movidas: { empleado_id: string; entidad: string; entidad_id: string }[] }>> {
  const r = await llamar('asignar_en_espera', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_empleados: p.empleados,
    ...(p.registra && { p_registra: p.registra }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, movidas: (r as unknown as { movidas?: { empleado_id: string; entidad: string; entidad_id: string }[] }).movidas ?? [] }
}

// `entidad`: la de la orden de la que se la saca; solo se quita la espera de ese carril (057). Sin ella, todas.
export async function quitarAsignacion(p: {
  empleadoId: string
  entidad?: 'envasado' | 'fraccionado' | 'etiquetado'
  registra?: string
}): Promise<Resultado> {
  const r = await llamar('quitar_asignacion', {
    p_empleado: p.empleadoId,
    ...(p.registra && { p_registra: p.registra }),
    ...(p.entidad && { p_entidad: p.entidad }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true }
}
