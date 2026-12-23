import { db } from '../lib/supabase'
import { listarUsuarios } from './config/datosPersonas'
import type { Entidad, EntidadAccion } from '../domain/acciones'
import { declaradoPorOperaria, type Unidad } from '../domain/participaciones'
import type { EventoRecorrido } from '../domain/recorrido'
import type { ControlHistorial } from '../domain/control'
import { tituloTarea } from '../domain/tareas'
import type { EnvasadoAsociado } from './CancelarFabricacion'

export type { EventoRecorrido }
export type DatosFabricacion = { lote: string | null; vencimiento: string | null }

// Lote y vencimiento de la fabricación en curso, para mostrarlos en el detalle del tanque.
export async function cargarFabricacion(fabricacionId: string): Promise<DatosFabricacion | null> {
  const { data, error } = await db.from('fabricaciones').select('lote, vencimiento').eq('id', fabricacionId).maybeSingle()
  if (error) throw error
  return data
}

// Eventos de una fabricación y de sus envasados, con el nombre de quién los hizo.
export async function cargarRecorrido(fabricacionId: string): Promise<EventoRecorrido[]> {
  const envasados = await db.from('envasados').select('id').eq('fabricacion_id', fabricacionId)
  if (envasados.error) throw envasados.error
  return eventosDe([fabricacionId, ...(envasados.data ?? []).map((e) => e.id)])
}

// Envasados cargados sobre una fabricación, para preguntar al cancelarla si se cancelan también.
export async function cargarEnvasadosDeFabricacion(fabricacionId: string): Promise<EnvasadoAsociado[]> {
  const { data, error } = await db.from('v_flujo').select('*').eq('entidad', 'envasado').eq('fabricacion_id', fabricacionId)
  if (error) throw error
  return (data ?? []).map((e) => ({ id: e.id, estado: e.estado, texto: tituloTarea(e) }))
}

// Recorrido de cualquier orden: la fabricación con sus envasados; el envasado o fraccionado, solo.
export function cargarRecorridoOrden(entidad: EntidadAccion, id: string): Promise<EventoRecorrido[]> {
  return entidad === 'fabricacion' ? cargarRecorrido(id) : eventosDe([id])
}

async function eventosDe(ids: string[]): Promise<EventoRecorrido[]> {
  const [eventos, operarias] = await Promise.all([
    db.from('eventos').select('at, accion, empleado_id, usuario_id, entidad, datos').in('entidad_id', ids).order('at'),
    db.from('v_nombres_operarias').select('empleado_id, nombre'),
  ])
  if (eventos.error) throw eventos.error
  const nombres = new Map((operarias.data ?? []).map((o) => [o.empleado_id, o.nombre]))
  const lista = eventos.data ?? []

  // Nombres de quienes usaron el panel (solo si hay correcciones o ediciones de encargada).
  let usuarios = new Map<string, string | null>()
  if (lista.some((e) => e.usuario_id && !e.empleado_id)) {
    const us = await listarUsuarios().catch(() => [])
    usuarios = new Map(us.map((u) => [u.id, u.nombre]))
  }

  return lista.map((e) => {
    const datos = e.datos as { empleado_id?: string } | null
    return {
      at: e.at,
      accion: e.accion,
      entidad: e.entidad,
      quien: (e.empleado_id && nombres.get(e.empleado_id)) || 'Encargada',
      sujeto: (datos?.empleado_id && nombres.get(datos.empleado_id)) || null,
      usuario: (e.usuario_id && usuarios.get(e.usuario_id)) || null,
      datos: e.datos,
    }
  })
}

export type ParticipacionFila = {
  id: string
  empleado_id: string
  nombre: string
  desde: string
  hasta: string | null
  cantidad: number | null
  unidad: Unidad | null
  cantidad_corregida: number | null
  corregida_at: string | null
  corregida_por_nombre: string | null
  /** Por qué la cantidad es 0 (Pausa General). */
  motivo?: string | null
}

// Tramos de las operarias en una orden, con sus nombres y el de quien corrigió.
// Lo ya declarado por cada operaria en sus tramos cerrados de la orden (072: al pausar se declara solo el tramo).
export async function cargarDeclarado(entidad: EntidadAccion, id: string): Promise<Record<string, number>> {
  const { data, error } = await db
    .from('participaciones')
    .select('empleado_id, hasta, cantidad, cantidad_corregida')
    .eq('entidad', entidad as Entidad)
    .eq('entidad_id', id)
  if (error) throw error
  return declaradoPorOperaria(data ?? [])
}

export async function cargarParticipaciones(entidad: EntidadAccion, id: string): Promise<ParticipacionFila[]> {
  // participaciones.entidad admite 'etiquetado' (053); el tipo de la tabla sigue con EntidadEvento.
  const { data, error } = await db.from('participaciones').select('*').eq('entidad', entidad as Entidad).eq('entidad_id', id).order('desde')
  if (error) throw error
  const filas = data ?? []
  if (filas.length === 0) return []
  const corrigieron = [...new Set(filas.map((f) => f.corregida_por).filter((x): x is string => !!x))]
  const [operarias, perfiles] = await Promise.all([
    db.from('v_nombres_operarias').select('empleado_id, nombre'),
    corrigieron.length ? listarUsuarios().catch(() => []) : Promise.resolve([]),
  ])
  if (operarias.error) throw operarias.error
  const nombres = new Map((operarias.data ?? []).map((o) => [o.empleado_id, o.nombre]))
  const quienes = new Map(perfiles.map((u) => [u.id, u.nombre]))
  return filas.map((f) => ({
    id: f.id,
    empleado_id: f.empleado_id,
    nombre: nombres.get(f.empleado_id) ?? 'Operaria',
    desde: f.desde,
    hasta: f.hasta,
    cantidad: f.cantidad,
    unidad: f.unidad,
    cantidad_corregida: f.cantidad_corregida,
    corregida_at: f.corregida_at,
    corregida_por_nombre: f.corregida_por ? (quienes.get(f.corregida_por) || 'Encargada') : null,
    motivo: f.motivo ?? null,
  }))
}

// MP cargadas por cada operaria en una fabricación (empleado_id → cantidad de líneas).
export async function cargarMpPorOperaria(fabricacionId: string): Promise<Map<string, number>> {
  const { data, error } = await db.from('fabricacion_mp').select('cargado_por').eq('fabricacion_id', fabricacionId)
  if (error) throw error
  const cuenta = new Map<string, number>()
  for (const f of data ?? []) if (f.cargado_por) cuenta.set(f.cargado_por, (cuenta.get(f.cargado_por) ?? 0) + 1)
  return cuenta
}

// Órdenes anteriores a las participaciones: las operarias están en la propia orden.
export async function cargarOperariasLegacy(entidad: Entidad, id: string): Promise<string[]> {
  const tabla = entidad === 'fabricacion' ? 'fabricaciones' : entidad === 'envasado' ? 'envasados' : 'fraccionados'
  const campos = entidad === 'envasado' ? 'operaria_1, operaria_2' : 'operaria_id'
  const [orden, operarias] = await Promise.all([
    db.from(tabla).select(campos).eq('id', id).maybeSingle(),
    db.from('v_nombres_operarias').select('empleado_id, nombre'),
  ])
  if (orden.error) throw orden.error
  if (operarias.error) throw operarias.error
  const fila = (orden.data ?? {}) as Record<string, string | null>
  const nombres = new Map((operarias.data ?? []).map((o) => [o.empleado_id, o.nombre]))
  return [fila.operaria_1, fila.operaria_2, fila.operaria_id].filter((x): x is string => !!x).map((x) => nombres.get(x) ?? 'Operaria')
}

// Litros que debería sumar un envasado: cantidad × litros de la presentación.
// Unidades pedidas en un envasado o fraccionado: lo esperado de lo que declaran (032).
export async function cargarCantidadOrden(entidad: 'envasado' | 'fraccionado', id: string): Promise<number | null> {
  const { data, error } = await db
    .from(entidad === 'envasado' ? 'envasados' : 'fraccionados')
    .select('cantidad')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data as { cantidad: number } | null)?.cantidad ?? null
}

// Todos los controles de una fabricación, del primer intento al último.
export async function cargarControles(fabricacionId: string): Promise<ControlHistorial[]> {
  const { data, error } = await db
    .from('controles')
    .select(
      'intento, resultado, con_parametros, ph, densidad, viscosidad, perfume_ok, perfume_comentario, visual_ok, visual_comentario, observaciones, firmado_nombre, origen, created_at',
    )
    .eq('fabricacion_id', fabricacionId)
    .order('intento')
  if (error) throw error
  return data ?? []
}
