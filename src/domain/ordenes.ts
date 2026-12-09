// Datos insertables de cada orden (columnas con grant de insert para el panel, migración 005).
export type NuevaFabricacion = {
  /** '' = sin elegir todavía; SIN_TANQUE = queda en cola y el tanque se asigna después (029). */
  tanque_id: string
  producto_id: string
  litros: number
  lote: string
  operaria_id: string | null
  /** Opcional en la carga manual (YYYY-MM-DD). */
  vencimiento?: string | null
  /** «Prioridad alta»: entra primera en la cola (030). Solo al crearla. */
  prioritaria?: boolean
}
// Fabricación creada desde la fórmula leída del PDF: suma vencimiento (opcional: '' = sin cargar,
// se pide en la tablet al iniciar), fecha de la fórmula y el código de producto.
export type NuevaFabricacionFormula = NuevaFabricacion & {
  vencimiento: string
  fecha_formula: string
  codigo_producto: string
  /** PDF original guardado (034) y el lugar de esta fórmula en él (orden de lectura). */
  documento_id?: string | null
  documento_bloque?: number | null
}
export type NuevoEnvasado = {
  fabricacion_id: string
  presentacion_id: string
  cantidad: number
  /** Solo del formulario: no se inserta. */
  etiquetar: boolean
  etiqueta_id: string | null
  operaria_1: string | null
  operaria_2: string | null
}
export type NuevoFraccionado = {
  tipo: string
  descripcion: string
  producto_id: string | null
  presentacion_id: string | null
  cantidad: number
  lote: string
  /** Solo del formulario: no se inserta. */
  etiquetar: boolean
  etiqueta_id: string | null
  operaria_id: string | null
}

// Envasado/fraccionado creado desde la hoja del PDF. El tanque (fabricacion_id) es opcional:
// sin él queda «esperando fabricación». granel_id sale de crear_granel_stock (granel de stock).
export type NuevoEnvasadoDocumento = {
  fabricacion_id: string | null
  granel_id: string | null
  presentacion_id: string
  cantidad: number
  lote: string
  codigo: string
  descripcion: string
  litros_granel: number | null
  etiqueta_id: string | null
  documento_id?: string | null
  documento_bloque?: number | null
}
export type NuevoFraccionadoDocumento = {
  producto_id: string | null
  presentacion_id: string | null
  cantidad: number
  lote: string
  codigo: string
  descripcion: string
  etiqueta_id: string | null
  documento_id?: string | null
  documento_bloque?: number | null
}

type Errores<T> = Partial<Record<keyof T, string>>

const ENTERO = 'Tiene que ser un número entero mayor a 0.'
const ETIQUETA = 'Elegí una etiqueta.'
const entero = (n: number) => Number.isInteger(n) && n > 0

const litros = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

/** Valor del selector de tanque para «queda en cola, el tanque se elige después» (029). */
export const SIN_TANQUE = 'sin-tanque'

/** Lo que se guarda en fabricaciones.tanque_id. */
export const tanqueParaGuardar = (id: string): string | null => (id === SIN_TANQUE || id === '' ? null : id)

/** Código del tanque de una fabricación abierta, o «Sin tanque» si sigue en cola sin uno (029). */
export const tanqueDe = (datos: { tanques: { tanque_id: string; codigo: string }[] } | null | undefined, tanqueId: string | null): string =>
  (tanqueId && datos?.tanques.find((t) => t.tanque_id === tanqueId)?.codigo) || 'Sin tanque'

export function validarFabricacion(
  d: NuevaFabricacion,
  ctx: { capacidad: number | null; tanqueLibre: boolean },
): Errores<NuevaFabricacion> {
  const e: Errores<NuevaFabricacion> = {}
  const sinTanque = d.tanque_id === SIN_TANQUE
  if (!d.tanque_id) e.tanque_id = 'Elegí un tanque o dejala sin tanque.'
  else if (!sinTanque && !ctx.tanqueLibre) e.tanque_id = 'Ese tanque no está libre.'
  if (!d.producto_id) e.producto_id = 'Elegí un producto.'
  if (!(d.litros > 0)) e.litros = 'Tiene que ser mayor a 0.'
  else if (!sinTanque && ctx.capacidad !== null && d.litros > ctx.capacidad) e.litros = `Máximo ${litros(ctx.capacidad)} L.`
  return e
}

// Fabricación desde el PDF: lo de validarFabricacion + lote y fecha (si el PDF no los trajo),
// vencimiento posterior a la fecha de la fórmula y lote sin otra fabricación abierta.
export function validarFabricacionFormula(
  d: NuevaFabricacionFormula,
  ctx: { capacidad: number | null; tanqueLibre: boolean; loteExiste: boolean },
): Errores<NuevaFabricacionFormula> {
  const e: Errores<NuevaFabricacionFormula> = validarFabricacion(d, ctx)
  if (!d.lote.trim()) e.lote = 'Poné el lote'
  else if (ctx.loteExiste) e.lote = `Ya existe una fabricación con el lote ${d.lote.trim()}`
  if (!d.fecha_formula) e.fecha_formula = 'Poné la fecha de la fórmula'
  // El vencimiento es opcional al cargar: si falta, la operaria lo pone en la tablet al iniciar.
  if (d.vencimiento && d.fecha_formula && d.vencimiento <= d.fecha_formula) {
    e.vencimiento = 'El vencimiento tiene que ser posterior a la fecha de la fórmula'
  }
  return e
}

export function validarEnvasado(
  d: NuevoEnvasado,
  ctx: { litrosRestantes: number | null; litrosEquiv: number | null },
): { errores: Errores<NuevoEnvasado>; advertencia: string | null } {
  const e: Errores<NuevoEnvasado> = {}
  if (!d.fabricacion_id) e.fabricacion_id = 'Elegí la fabricación a envasar.'
  if (!d.presentacion_id) e.presentacion_id = 'Elegí una presentación.'
  if (!entero(d.cantidad)) e.cantidad = ENTERO
  if (d.operaria_2 && d.operaria_2 === d.operaria_1) e.operaria_2 = 'Elegí otra operaria.'
  if (d.etiquetar && !d.etiqueta_id) e.etiqueta_id = ETIQUETA

  return { errores: e, advertencia: advertenciaSinAsignar(d.cantidad, ctx.litrosEquiv, ctx.litrosRestantes) }
}

/** Aviso (no bloquea) si el envasado usa más litros de los que quedan sin asignar en la fabricación. */
export function advertenciaSinAsignar(cantidad: number, litrosEquiv: number | null, litrosRestantes: number | null): string | null {
  if (!entero(cantidad) || litrosRestantes === null || litrosEquiv === null) return null
  const usa = cantidad * litrosEquiv
  return usa > litrosRestantes
    ? `Quedan ${litros(litrosRestantes)} L sin asignar en la fabricación y esta orden usa ${litros(usa)} L. Se pasa del granel: no se va a poder iniciar.`
    : null
}

export function validarEnvasadoDocumento(d: NuevoEnvasadoDocumento): Errores<NuevoEnvasadoDocumento> {
  const e: Errores<NuevoEnvasadoDocumento> = {}
  if (!d.presentacion_id) e.presentacion_id = 'Elegí una presentación.'
  if (!entero(d.cantidad)) e.cantidad = ENTERO
  return e
}

export function validarFraccionado(d: NuevoFraccionado): Errores<NuevoFraccionado> {
  const e: Errores<NuevoFraccionado> = {}
  if (!d.tipo.trim()) e.tipo = 'Indicá el tipo.'
  if (!entero(d.cantidad)) e.cantidad = ENTERO
  if (d.etiquetar && !d.etiqueta_id) e.etiqueta_id = ETIQUETA
  return e
}

// ---------- materias primas de una fabricación a mano (038) ----------

export type MpManual = { codigo: string; descripcion: string; cantidad: number }

/** null si sirve; si no, el mensaje. Sin MP no se puede finalizar, así que se cargan al crearla. */
export function validarMpManual(filas: MpManual[]): string | null {
  if (filas.length === 0) return 'Cargá al menos una materia prima.'
  const incompleta = filas.some((f) => !f.codigo.trim() || !f.descripcion.trim() || !(f.cantidad > 0))
  return incompleta ? 'Completá código, descripción y cantidad (mayor que 0) de cada materia prima.' : null
}

