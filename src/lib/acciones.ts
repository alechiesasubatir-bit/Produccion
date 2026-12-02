import type { Accion, Entidad } from '../domain/acciones'
import type { CantidadOrden, OrdenArranque } from '../domain/pausaGeneral'
import type { Cantidad, Unidad } from '../domain/participaciones'
import { mensajeError, type CodigoError } from './errores'
import { db } from './supabase'

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; codigo: CodigoError; texto: string }

type Respuesta = { ok?: boolean; fabricacion_cerrada?: boolean } | null

// Las RPC de produccion no lanzan errores de negocio: devuelven {ok:false, codigo, detalle}.
// Acá se unifican con los errores de PostgREST y de red en un solo formato.
async function llamar(
  nombre:
    | 'accion'
    | 'cargar_mp'
    | 'cargar_consumible'
    | 'corregir_cantidad'
    | 'set_vencimiento'
    | 'set_vencimiento_orden'
    | 'registrar_control'
    | 'pausa_general'
    | 'arranque_general',
  args: Record<string, unknown>,
): Promise<Respuesta | Resultado> {
  try {
    const { data, error } = await db.rpc(nombre, args as never)
    if (error) return { ok: false, ...mensajeError(error) }
    const r = data as Respuesta
    if (!r?.ok) return { ok: false, ...mensajeError(r) }
    return r
  } catch (e) {
    return { ok: false, ...mensajeError(e) }
  }
}

export async function ejecutarAccion(p: {
  entidad: Entidad
  id: string
  accion: Accion
  empleadoId: string
  cantidades?: Cantidad[]
}): Promise<Resultado<{ fabricacionCerrada: boolean }>> {
  const r = await llamar('accion', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_accion: p.accion,
    p_empleado_id: p.empleadoId,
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

// Carga el lote de un consumible (envase, tapa, etiqueta…) de un envasado o fraccionado.
export async function guardarConsumible(id: string, lote: string, empleadoId?: string): Promise<Resultado> {
  const r = await llamar('cargar_consumible', { p_id: id, p_lote: lote, p_empleado_id: empleadoId })
  return r && 'codigo' in r ? r : { ok: true }
}

// Acción de la encargada: el panel acciona sin operaria (accion() lo permite a es_panel()).
export async function accionPanel(p: {
  entidad: Entidad
  id: string
  accion: Accion
}): Promise<Resultado<{ fabricacionCerrada: boolean }>> {
  const r = await llamar('accion', { p_entidad: p.entidad, p_id: p.id, p_accion: p.accion })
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

// Carga o corrige el vencimiento de una fabricación (tablet con operaria, o el panel).
export async function setVencimiento(p: {
  fabricacionId: string
  fecha: string
  empleadoId?: string
}): Promise<Resultado> {
  const r = await llamar('set_vencimiento', {
    p_fab_id: p.fabricacionId,
    p_fecha: p.fecha,
    p_empleado_id: p.empleadoId,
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
}): Promise<Resultado> {
  const r = await llamar('set_vencimiento_orden', {
    p_entidad: p.entidad,
    p_id: p.id,
    p_fecha: p.fecha,
    p_empleado_id: p.empleadoId,
  })
  return r && 'codigo' in r ? r : { ok: true }
}

// Registra el control de una fabricación en_control: aprobada pasa a para_envasar, rechazada vuelve a fabricando.
// Desde la tablet va con `firmante` (la liberadora elegida); desde el panel firma el usuario logueado.
export async function registrarControl(p: {
  fabricacionId: string
  ph: number | null
  densidad: number | null
  perfumeOk: boolean
  perfumeComentario: string
  visualOk: boolean
  visualComentario: string
  observaciones: string
  resultado: 'aprobado' | 'rechazado'
  firmante?: string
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
    ...(p.firmante && { p_firmante: p.firmante }),
  })
  if (r && 'codigo' in r) return r
  return { ok: true, intento: Number((r as { intento?: number } | null)?.intento ?? 0) }
}

// Quiénes pueden firmar un control desde la tablet. Lanza si falla (el que llama muestra mensajeError).
export async function listarLiberadoras(): Promise<{ id: string; nombre: string }[]> {
  const { data, error } = await db.rpc('listar_liberadoras')
  if (error) throw error
  return (data ?? []) as { id: string; nombre: string }[]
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
      ...(c.cantidad === 0 && c.motivo ? { motivo: c.motivo } : {}),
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
