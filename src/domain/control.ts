import type { Database } from '../lib/database.types'
import { parsearCantidad } from './tareas'

// Parámetros de liberación. `conParametros` es el tilde general: sin él no se guarda ningún valor.
// Con el tilde, todos los valores son opcionales para cualquier producto (provisorio, ver migración 028).
export type FormControl = {
  conParametros: boolean
  ph: string
  densidad: string
  viscosidad: string
  perfumeOk: boolean | null
  perfumeComentario: string
  visualOk: boolean | null
  visualComentario: string
  observaciones: string
}

export type ControlHistorial = {
  intento: number
  resultado: 'aprobado' | 'rechazado'
  con_parametros: boolean
  ph: number | null
  densidad: number | null
  viscosidad: number | null
  perfume_ok: boolean | null
  perfume_comentario: string | null
  visual_ok: boolean | null
  visual_comentario: string | null
  observaciones: string | null
  firmado_nombre: string | null
  origen: 'panel' | 'tablet'
  created_at: string
}

export const FORM_CONTROL_VACIO: FormControl = {
  conParametros: false,
  ph: '',
  densidad: '',
  viscosidad: '',
  perfumeOk: null,
  perfumeComentario: '',
  visualOk: null,
  visualComentario: '',
  observaciones: '',
}

// El pH admite 0, que parsearCantidad rechaza (pide > 0).
export const parsearPh = (texto: string): number | null => (/^0([.,]0*)?$/.test(texto.trim()) ? 0 : parsearCantidad(texto))

export const FALTA_MOTIVO_RECHAZO = 'Para rechazar, marcá qué está mal o escribí una observación.'

// Lo que cuenta del formulario: sin el tilde general, ningún valor ni punto OK / No OK.
function efectivo(f: FormControl): FormControl {
  return f.conParametros ? f : { ...FORM_CONTROL_VACIO, observaciones: f.observaciones }
}

// Nada es obligatorio: un valor cargado tiene que ser válido y un No OK pide su comentario.
// Con `resultado = 'rechazado'` exige un motivo: algo No OK o una observación (igual que registrar_control).
export function validarControl(
  form: FormControl,
  resultado: 'aprobado' | 'rechazado' = 'aprobado',
): Partial<Record<keyof FormControl, string>> {
  const f = efectivo(form)
  const e: Partial<Record<keyof FormControl, string>> = {}
  if (f.ph.trim() !== '') {
    const ph = parsearPh(f.ph)
    if (ph === null || ph > 14) e.ph = 'El pH va de 0 a 14.'
  }
  if (f.densidad.trim() !== '' && parsearCantidad(f.densidad) === null) e.densidad = 'La densidad tiene que ser mayor a 0.'
  if (f.viscosidad.trim() !== '' && parsearCantidad(f.viscosidad) === null) e.viscosidad = 'La viscosidad tiene que ser mayor a 0.'
  if (f.perfumeOk === false && f.perfumeComentario.trim() === '') e.perfumeComentario = 'Explicá qué está mal.'
  if (f.visualOk === false && f.visualComentario.trim() === '') e.visualComentario = 'Explicá qué está mal.'
  if (resultado === 'rechazado' && !hayNoOk(f) && f.observaciones.trim() === '') e.observaciones = FALTA_MOTIVO_RECHAZO
  return e
}

const numero = (texto: string, parsear: (t: string) => number | null) => (texto.trim() === '' ? null : parsear(texto))

// Los campos de registrar_control a partir del formulario (tablet y panel).
export function datosControl(form: FormControl) {
  const f = efectivo(form)
  return {
    conParametros: f.conParametros,
    ph: numero(f.ph, parsearPh),
    densidad: numero(f.densidad, parsearCantidad),
    viscosidad: numero(f.viscosidad, parsearCantidad),
    perfumeOk: f.perfumeOk,
    perfumeComentario: f.perfumeComentario,
    visualOk: f.visualOk,
    visualComentario: f.visualComentario,
    observaciones: f.observaciones,
  }
}

export const hayNoOk = (f: Pick<FormControl, 'perfumeOk' | 'visualOk'>): boolean => f.perfumeOk === false || f.visualOk === false

// Mismo formato que el motivo del evento en registrar_control (SQL).
export function motivoRechazo(c: {
  perfumeOk: boolean | null
  perfumeComentario: string
  visualOk: boolean | null
  visualComentario: string
  observaciones: string
}): string {
  const partes: string[] = []
  if (c.perfumeOk === false) partes.push(`perfume No OK (${c.perfumeComentario.trim()})`)
  if (c.visualOk === false) partes.push(`visual No OK (${c.visualComentario.trim()})`)
  if (c.observaciones.trim()) partes.push(c.observaciones.trim())
  return partes.join('; ')
}

export type ParametrosEnviados = Database['produccion']['Tables']['parametros_enviados']['Row']

const aTexto = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

/** Lo que envió la fabricante, para precargar el formulario (al reenviar o al aprobar). */
export function formDeParametros(p: ParametrosEnviados): FormControl {
  return {
    conParametros: p.con_parametros,
    ph: aTexto(p.ph),
    densidad: aTexto(p.densidad),
    viscosidad: aTexto(p.viscosidad),
    perfumeOk: p.perfume_ok,
    perfumeComentario: p.perfume_comentario ?? '',
    visualOk: p.visual_ok,
    visualComentario: p.visual_comentario ?? '',
    observaciones: p.observaciones ?? '',
  }
}

