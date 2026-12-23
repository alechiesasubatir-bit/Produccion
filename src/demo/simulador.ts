// Simulador de planta para la DEMO: una "base de datos" en memoria que avanza sola por minutos
// simulados. Devuelve las mismas vistas que Supabase (v_flujo, v_tanque_estado, …) para que la app
// real las muestre sin cambios. Las transiciones son las del dominio (accionesPosibles).
import { azarCon } from './azar'
import { generarHistorico } from './historico'
import { accionesPosibles, type Accion, type Entidad, type EntidadAccion } from '../domain/acciones'
import type { CodigoError } from '../lib/errores'
import { yaDeclaro } from '../domain/pausaGeneral'
import {
  LITROS_ENV_POR_MIN,
  LITROS_FAB_POR_MIN,
  CODIGOS_INICIALES,
  ETIQUETAS,
  ETIQUETAS_POR_MIN,
  GRANEL_DOCUMENTO,
  OPERARIAS,
  PRESENTACIONES,
  PRODUCTOS,
  PRODUCTOS_FRACCIONADO,
  TANQUES,
  UNIDADES_FRAC_POR_MIN,
  VIDA_UTIL_DEMO,
} from './catalogo'

const MIN = 60_000

// Día (YYYY-MM-DD) en Montevideo (UTC-3), como produccion._hoy_uy().
const diaUy = (ms: number) => new Date(ms - 3 * 60 * MIN).toISOString().slice(0, 10)
// Como produccion._vencimiento_desde(): suma meses y, si el día no existe, queda en fin de mes (31/01 + 1 = 28/02).
function sumarMeses(dia: string, meses: number): string {
  const [a, m, d] = dia.split('-').map(Number)
  const total = a * 12 + (m - 1) + meses
  const anio = Math.floor(total / 12)
  const mes = (total % 12) + 1
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
  return `${anio}-${String(mes).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}
const VENTANA_TERMINADAS = 3 * 60 * MIN

type Base = {
  id: string
  estado: string
  creado: number
  inicio: number | null
  fin: number | null
  efectivos: number
  reanudarEn: number | null
}
type Fab = Base & {
  tanque_id: string | null // null: en cola, el tanque se asigna después (029)
  producto_id: string
  litros: number
  lote: string | null
  origen: 'formula' | 'stock' // stock: granel que ya estaba en el tanque sin pasar por la app
  operaria: string | null
  envasado: number
  vencimiento: string | null
  fecha_formula: string | null
  controlEn: number | null // cuándo la encargada demo controla (solo en en_control)
  minExtra: number // minutos extra de fabricación por controles rechazados
  prioritaria: boolean // «Prioridad alta» al crearla: entra primera en la cola (030)
  ordenCola: number | null // posición en la cola, como fabricaciones.orden_cola
  tanqueLimpioPor: string | null // quién verificó el tanque limpio (034)
  tanqueLimpioAt: number | null
}
// Control para liberación, como produccion.controles.
type Control = {
  id: string
  fabricacion_id: string
  intento: number
  con_parametros: boolean
  ph: number | null
  densidad: number | null
  viscosidad: number | null
  perfume_ok: boolean | null
  perfume_comentario: string | null
  visual_ok: boolean | null
  visual_comentario: string | null
  observaciones: string | null
  resultado: 'aprobado' | 'rechazado'
  firmado_por: string | null
  firmado_empleado: string | null
  firmado_nombre: string
  origen: 'panel' | 'tablet'
  created_at: string
}
// Lo que manda registrar_control (`firmante`: la operaria de la tablet; sin firmante firma el panel).
export type DatosControl = {
  fabricacionId: string
  conParametros?: boolean | null
  ph: number | null
  densidad: number | null
  viscosidad?: number | null
  perfumeOk: boolean | null
  perfumeComentario?: string | null
  visualOk: boolean | null
  visualComentario?: string | null
  observaciones?: string | null
  resultado: string | null
  firmante?: string | null
  vencimiento?: string | null
}
// Materia prima de la fórmula (checklist de la tablet), como produccion.fabricacion_mp.
type Mp = {
  id: string
  fabricacion_id: string
  orden: number
  codigo: string
  descripcion: string
  cantidad: number
  lote: string | null
  pesado: boolean
  cargado_por: string | null
  cargado_at: string | null
}
type Env = Base & {
  fabricacion_id: string | null // null: espera fabricación (envasado cargado desde un PDF sin tanque)
  granel_id: string | null
  presentacion_id: string
  cantidad: number
  hechas: number
  operaria_1: string | null
  operaria_2: string | null
  etiqueta_id: string | null
  lote: string | null // lote del documento
  codigo: string | null
  descripcion: string | null
  litros_granel: number | null
  vencimiento: string | null // solo si la fabricación del tanque no tiene fecha (granel de stock)
}
type Frac = Base & {
  producto_id: string | null
  descripcion: string | null
  presentacion_id: string | null
  cantidad: number
  hechas: number
  lote: string | null
  codigo: string | null
  operaria: string | null
  etiqueta_id: string | null
  vencimiento: string | null
}
// Etiquetado de un envasado/fraccionado, como produccion.etiquetados (nace con toda orden, 062).
type Etq = Base & {
  origen_entidad: 'envasado' | 'fraccionado'
  origen_id: string
  etiqueta_id: string | null
  presentacion_id: string | null
  cantidad: number
  hechas: number
  operaria: string | null
}
// Consumible (envase, tapa, etiqueta…) de un envasado o fraccionado, como produccion.consumibles.
type Consumible = {
  id: string
  entidad: 'envasado' | 'fraccionado'
  entidad_id: string
  orden: number
  codigo: string
  descripcion: string
  cantidad: number
  lote: string | null
  cargado_por: string | null
  cargado_at: string | null
}
// Pausa general (produccion.pausas_generales) y las órdenes que tomó (produccion.pausa_general_ordenes).
type PausaGeneral = { id: string; inicio: number; fin: number | null; iniciada_por: string; terminada_por: string | null }
type PausaOrden = { pausa_id: string; entidad: EntidadAccion; entidad_id: string; estaba: 'en_curso' | 'pausada'; operarias: string[] }
type Evento = { entidad: EntidadAccion; entidad_id: string; accion: string; at: string; empleado_id: string | null; usuario_id: string | null; registra_empleado: string | null; datos: Fila }
type Unidad = 'L' | 'kg' | 'u'
// Tramo de una operaria en una orden, como produccion.participaciones.
type Participacion = {
  id: string
  entidad: EntidadAccion
  entidad_id: string
  empleado_id: string
  desde: string
  hasta: string | null
  cantidad: number | null
  unidad: Unidad | null
  cantidad_corregida: number | null
  corregida_por: string | null
  corregida_at: string | null
  motivo?: string | null
}
// Lo que la tablet declara al salir o finalizar (p_cantidades de accion()).
export type CantidadDeclarada = { empleado_id: string; cantidad: number; unidad: string }

// Usuario de la encargada en la demo (quien corrige cantidades; lo devuelve listar_usuarios).
const ENCARGADA = { id: 'du1', email: 'encargada@demo.local', nombre: 'Encargada Demo', rol: 'sin_acceso', rol_produccion: 'panel', activo: true }

export type ResultadoAccion = { ok: true; fabricacion_cerrada: boolean } | { ok: false; codigo: CodigoError; detalle: string }
export type Rechazo = { ok: false; codigo: CodigoError; detalle: string | null }
export type Fila = Record<string, unknown>

export type Simulador = {
  ahora(): number
  avanzar(minutos: number): void
  consultar(tabla: string): Fila[]
  /** Como la RPC accion(). Sin `empleadoId` es la encargada desde el panel (no exige cantidades). */
  accion(entidad: EntidadAccion, id: string, accion: Accion, empleadoId?: string | null, cantidades?: CantidadDeclarada[] | null, registra?: string | null): ResultadoAccion
  /** Devuelve el id de la fila creada (las tablas con id generado). */
  insertar(tabla: string, datos: Fila): string | null
  /** Como la RPC crear_fabricacion_formula: la fabricación y su checklist de MP, todo o nada. */
  crearFormula(fab: Fila, mp: Fila[]): { ok: true; id: string } | Rechazo
  /** Como la RPC cargar_mp (en la demo no hay PIN real: cualquier operaria puede cargar). */
  cargarMp(mpId: string, lote: string | null, pesado: boolean, empleadoId?: string | null): { ok: true } | Rechazo
  /** Como las RPC agregar_mp / quitar_mp (038): la lista de MP de una fabricación a mano. */
  agregarMp(fabId: string, codigo: string, descripcion: string, cantidad: number): { ok: true; id: string } | Rechazo
  quitarMp(mpId: string): { ok: true } | Rechazo
  /** Como la RPC corregir_cantidad (solo la encargada). */
  corregirCantidad(participacionId: string, cantidad: number, unidad?: string | null): { ok: true } | Rechazo
  /** Como la RPC set_vencimiento (`fecha` como YYYY-MM-DD). */
  setVencimiento(fabId: string, fecha: string | null, empleadoId?: string | null): { ok: true } | Rechazo
  /** Como la RPC set_vencimiento_orden (023): cualquier orden; envasado solo sin fecha del tanque. */
  setVencimientoOrden(entidad: Entidad, id: string, fecha: string | null, empleadoId?: string | null): { ok: true } | Rechazo
  /** Como la RPC listar_usuarios. */
  usuarios(): Fila[]
  /** Como la RPC registrar_control: aprobado → para_envasar; rechazado → fabricando. */
  registrarControl(d: DatosControl): { ok: true; intento: number } | Rechazo
  /** Como la RPC asignar_tanque (029). */
  asignarTanque(fabId: string, tanqueId: string | null): { ok: true } | Rechazo
  /** Como la RPC verificar_tanque_limpio (034). La demo no bloquea iniciar sin verificar (como en 022, no replica esa regla). */
  verificarTanqueLimpio(fabId: string, empleadoId: string): { ok: true } | Rechazo
  /** Como la RPC ordenar_cola (030): todas las fabricaciones en cola, en el orden nuevo. */
  ordenarCola(ids: string[]): { ok: true } | Rechazo
  /** Como la RPC listar_liberadoras. */
  liberadoras(): { id: string; nombre: string }[]
  /** Como la RPC crear_granel_stock: granel que no se fabricó en la app, el tanque queda para envasar. */
  crearGranelStock(d: { tanque_id: string; producto_id: string; litros: number; lote: string | null }): { ok: true; id: string } | Rechazo
  /** Como la RPC crear_envasado_documento (con o sin tanque) y sus consumibles. */
  crearEnvasadoDocumento(env: Fila, consumibles?: Fila[] | null): { ok: true; id: string } | Rechazo
  /** Como la RPC crear_fraccionado_documento. */
  crearFraccionadoDocumento(frac: Fila, consumibles?: Fila[] | null): { ok: true; id: string } | Rechazo
  /** Como la RPC cargar_consumible (sin empleado carga la encargada desde el panel). */
  cargarConsumible(id: string, lote: string | null, empleadoId?: string | null, registra?: string | null): { ok: true } | Rechazo
  /** Update directo de un envasado, validado como el trigger envasados_validar_edicion. */
  editarEnvasado(id: string, cambios: Fila): { ok: true } | Rechazo
  /** Como la RPC pausa_general: pausa todo lo que está en marcha y saca a las operarias con su cantidad. */
  /** `sinCantidad`: fraccionados que se pausan sin declarar cantidad (069). */
  pausaGeneral(cantidades: Fila[] | null, sinCantidad?: string[] | null): { ok: true; pausa_id: string; ordenes: number } | Rechazo
  /** Como la RPC arranque_general: reanuda las elegidas con sus operarias y cierra la pausa. */
  arranqueGeneral(ordenes: Fila[] | null): { ok: true; reanudadas: number } | Rechazo
}

const ABIERTA_FAB = new Set(['cola', 'fabricando', 'pausada', 'en_control', 'para_envasar'])
// Las que ocupan el tanque de verdad (061): varias en cola pueden compartirlo, nunca dos de estas.
const OCUPA_FAB = new Set(['fabricando', 'pausada', 'en_control', 'para_envasar'])
const TAREA_FAB = new Set(['cola', 'fabricando', 'pausada', 'en_control'])
const CORRIENDO = new Set(['fabricando', 'activo'])
const PAUSA = new Set(['pausada', 'pausado'])
const ABIERTA_TAREA = new Set(['cola', 'activo', 'pausado'])
// Orden fijo de la RPC (envasado, fabricacion, fraccionado), para que los rechazos coincidan.
const ORDEN_ENTIDAD: Record<EntidadAccion, number> = { envasado: 1, fabricacion: 2, fraccionado: 3, etiquetado: 4 }
// HH:MM de Montevideo, como to_char(… at time zone 'America/Montevideo', 'HH24:MI').
const HORA_MVD = new Intl.DateTimeFormat('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' })

// `mesesHistorico`: además del día simulado, tareas terminadas de los meses anteriores (solo en v_historial, para KPIs).
export function crearSimulador(opts: {
  inicio: number
  semilla?: number
  calentar?: number
  autonomo?: boolean
  mesesHistorico?: number
}): Simulador {
  const semilla = opts.semilla ?? Date.now()
  const azar = azarCon(semilla)
  const autonomo = opts.autonomo ?? true
  const calentar = opts.calentar ?? 180
  let t = opts.inicio - calentar * MIN
  const historico = opts.mesesHistorico ? generarHistorico({ hasta: t, semilla, meses: opts.mesesHistorico }) : []
  let sec = 0
  let numLote = 2200
  const fabs: Fab[] = []
  const envs: Env[] = []
  const fracs: Frac[] = []
  const etqs: Etq[] = []
  const eventos: Evento[] = []
  const mps: Mp[] = []
  const partes: Participacion[] = []
  const controles: Control[] = []
  const consumibles: Consumible[] = []
  const pausas: PausaGeneral[] = []
  const pausaOrdenes: PausaOrden[] = []
  const etiquetas = ETIQUETAS.map((e, i) => ({ ...e, activo: true, created_at: new Date(opts.inicio - (10 - i) * 24 * 60 * MIN).toISOString() }))
  const codigos = new Map<string, string>(Object.entries(CODIGOS_INICIALES)) // producto_id → código de la fórmula

  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())
  const elegir = <T,>(lista: T[]): T => lista[Math.floor(azar() * lista.length)]
  const entre = (a: number, b: number) => a + Math.floor(azar() * (b - a + 1))
  const nuevoId = (p: string) => `${p}${++sec}`
  const evento = (entidad: EntidadAccion, id: string, accion: string, empleado: string | null = null, datos: Fila = {}, usuario: string | null = null, registra: string | null = null) =>
    eventos.push({ entidad, entidad_id: id, accion, at: new Date(t).toISOString(), empleado_id: empleado, usuario_id: usuario, registra_empleado: registra, datos })

  const producto = (id: string | null) => [...PRODUCTOS, ...PRODUCTOS_FRACCIONADO, GRANEL_DOCUMENTO].find((p) => p.id === id)
  const presentacion = (id: string) => PRESENTACIONES.find((p) => p.id === id)!
  // Presentación opcional (un fraccionado del PDF puede venir sin ella).
  const presOpc = (id: string | null) => (id === null ? undefined : PRESENTACIONES.find((p) => p.id === id))
  const tanque = (id: string) => TANQUES.find((x) => x.id === id)!
  const codigoTanque = (id: string | null) => (id ? tanque(id).codigo : null)
  const fabDe = (id: string) => fabs.find((f) => f.id === id)!
  const fabDeEnv = (e: Env) => (e.fabricacion_id ? fabDe(e.fabricacion_id) : null)
  const vidaUtil = (productoId: string | null) => (productoId ? (VIDA_UTIL_DEMO[productoId] ?? null) : null)
  // El granel de un envasado: el de su fabricación o, sin tanque, el del documento.
  const granelDe = (e: Env) => fabDeEnv(e)?.producto_id ?? e.granel_id

  const abiertas = (entidad: EntidadAccion, id: string) => partes.filter((p) => p.entidad === entidad && p.entidad_id === id && p.hasta === null)
  const nombreOperaria = (id: string) => OPERARIAS.find((o) => o.empleado_id === id)?.nombre ?? 'Operaria'
  const abrirParte = (entidad: EntidadAccion, id: string, empleado: string | null) => {
    if (!empleado || abiertas(entidad, id).some((p) => p.empleado_id === empleado)) return
    partes.push({
      id: nuevoId('dq'), entidad, entidad_id: id, empleado_id: empleado, desde: new Date(t).toISOString(), hasta: null,
      cantidad: null, unidad: null, cantidad_corregida: null, corregida_por: null, corregida_at: null,
    })
  }
  // Quien está en una orden abierta (en marcha o pausada) no está libre para otra. Estar etiquetando no la
  // ocupa para envasar o fraccionar (como la RPC); para etiquetar, cualquier orden abierta la ocupa.
  const ocupadas = (entidad: EntidadAccion) =>
    new Set(partes.filter((p) => p.hasta === null && (entidad === 'etiquetado' || p.entidad !== 'etiquetado')).map((p) => p.empleado_id))
  // Las fabricaciones son de las fabricantes; envasado y fraccionado, de las operarias (la encargada no opera órdenes).
  const operariaLibre = (entidad: EntidadAccion): string | null => {
    const o = ocupadas(entidad)
    const rol = entidad === 'fabricacion' ? 'fabricante' : 'operaria'
    const libres = OPERARIAS.filter((x) => x.rol === rol && !o.has(x.empleado_id))
    return libres.length ? elegir(libres).empleado_id : null
  }
  // Cualquier orden abierta en el tanque (el motor solo crea órdenes en tanques sin nada).
  const fabAbierta = (tanqueId: string) => fabs.find((f) => f.tanque_id === tanqueId && ABIERTA_FAB.has(f.estado))
  // La que ocupa el tanque (061): con ella, las de la cola no se inician.
  const ocupante = (tanqueId: string | null) => (tanqueId === null ? undefined : fabs.find((f) => f.tanque_id === tanqueId && OCUPA_FAB.has(f.estado)))
  const tanqueOcupado = (f: Fab) => f.estado === 'cola' && ocupante(f.tanque_id) !== undefined
  // Lo que muestra el tanque: la que lo ocupa o, si no, la primera de su cola (como v_tanque_estado).
  const contenidoTanque = (tanqueId: string) =>
    ocupante(tanqueId) ??
    fabs.filter((f) => f.tanque_id === tanqueId && f.estado === 'cola')
      .sort((a, b) => (a.ordenCola ?? Infinity) - (b.ordenCola ?? Infinity) || a.creado - b.creado)[0]
  const enProceso = (f: Fab) =>
    envs.filter((e) => e.fabricacion_id === f.id && e.estado !== 'finalizado' && e.estado !== 'cancelado')
      .reduce((s, e) => s + e.hechas * presentacion(e.presentacion_id).litros_equiv, 0)
  const restante = (f: Fab) => Math.max(0, Math.round(f.litros - f.envasado - enProceso(f)))
  const mpDe = (fabId: string) => mps.filter((m) => m.fabricacion_id === fabId)
  const mpCompleta = (m: Mp) => !!m.lote?.trim() && m.pesado
  const mpFaltan = (fabId: string) => mpDe(fabId).filter((m) => !mpCompleta(m)).length

  // Con una pausa general abierta la planta (con empleado) no opera: PAUSA_GENERAL con la hora de inicio.
  const pausaAbierta = () => pausas.find((p) => p.fin === null) ?? null
  const bloqueoPlanta = (empleadoId: string | null): Rechazo | null => {
    const p = empleadoId === null ? null : pausaAbierta()
    return p ? { ok: false, codigo: 'PAUSA_GENERAL', detalle: HORA_MVD.format(p.inicio) } : null
  }

  // ---------- etiquetados (triggers de la 055) ----------
  // Nace con toda orden de cantidad > 0, tenga o no etiqueta (062).
  function crearEtiquetado(origen: 'envasado' | 'fraccionado', x: Env | Frac) {
    if (!(x.cantidad > 0)) return
    etqs.push({
      id: nuevoId('dl'), estado: 'cola', creado: t, inicio: null, fin: null, efectivos: 0, reanudarEn: null,
      origen_entidad: origen, origen_id: x.id, etiqueta_id: x.etiqueta_id, presentacion_id: x.presentacion_id,
      cantidad: x.cantidad, hechas: 0, operaria: null,
    })
  }
  // Sigue a su orden mientras está en cola: la cantidad o la presentación nueva, o la cancelación (059: también
  // cuando la orden se borra).
  function seguirOrden(origen: 'envasado' | 'fraccionado', id: string, cambio: { cantidad?: number; presentacion_id?: string; cancelada?: boolean }) {
    for (const e of etqs) {
      if (e.origen_entidad !== origen || e.origen_id !== id || e.estado !== 'cola') continue
      if (cambio.cancelada) {
        e.estado = 'cancelado'
        e.fin = t
        evento('etiquetado', e.id, 'cancelar')
        continue
      }
      if (cambio.cantidad !== undefined && cambio.cantidad > 0) e.cantidad = cambio.cantidad
      if (cambio.presentacion_id !== undefined) e.presentacion_id = cambio.presentacion_id
    }
  }

  // ---------- altas ----------
  function insertar(tabla: string, d: Fila) {
    const base = { estado: 'cola', creado: t, inicio: null, fin: null, efectivos: 0, reanudarEn: null }
    if (tabla === 'fabricaciones') {
      // nace en cola: puede compartir el tanque con otras (061)
      const tanqueId = d.tanque_id ? String(d.tanque_id) : null
      const f: Fab = {
        ...base,
        id: nuevoId('df'),
        tanque_id: tanqueId,
        producto_id: String(d.producto_id),
        litros: Number(d.litros),
        lote: d.lote ? String(d.lote) : `L-${++numLote}`,
        origen: 'formula',
        operaria: (d.operaria_id as string | null) ?? null,
        envasado: 0,
        vencimiento: (d.vencimiento as string | null) ?? null,
        fecha_formula: (d.fecha_formula as string | null) ?? null,
        controlEn: null,
        minExtra: 0,
        prioritaria: d.prioritaria === true,
        ordenCola: null,
        tanqueLimpioPor: null,
        tanqueLimpioAt: null,
      }
      // como el trigger orden_cola_al_crear: la prioritaria primera, el resto al final
      const posiciones = fabs.filter((x) => x.estado === 'cola' && x.ordenCola !== null).map((x) => x.ordenCola as number)
      f.ordenCola = f.prioritaria
        ? (posiciones.length ? Math.min(...posiciones) : 1) - 1
        : (posiciones.length ? Math.max(...posiciones) : 0) + 1
      fabs.push(f)
      evento('fabricacion', f.id, 'crear')
      return f.id
    } else if (tabla === 'envasados') {
      const e: Env = {
        ...base,
        id: nuevoId('de'),
        fabricacion_id: d.fabricacion_id ? String(d.fabricacion_id) : null,
        granel_id: (d.granel_id as string | null) ?? null,
        presentacion_id: String(d.presentacion_id),
        cantidad: Number(d.cantidad),
        hechas: 0,
        operaria_1: (d.operaria_1 as string | null) ?? null,
        operaria_2: (d.operaria_2 as string | null) ?? null,
        etiqueta_id: (d.etiqueta_id as string | null) ?? null,
        lote: (d.lote as string | null) ?? null,
        codigo: (d.codigo as string | null) ?? null,
        descripcion: (d.descripcion as string | null) ?? null,
        litros_granel: (d.litros_granel as number | null) ?? null,
        vencimiento: null,
      }
      envs.push(e)
      evento('envasado', e.id, 'crear')
      crearEtiquetado('envasado', e)
      return e.id
    } else if (tabla === 'fraccionados') {
      const x: Frac = {
        ...base,
        id: nuevoId('dx'),
        producto_id: (d.producto_id as string | null) ?? null,
        descripcion: (d.descripcion as string | null) ?? null,
        presentacion_id: d.presentacion_id ? String(d.presentacion_id) : null,
        cantidad: Number(d.cantidad),
        hechas: 0,
        lote: (d.lote as string | null) ?? `L-${++numLote}`,
        codigo: (d.codigo as string | null) ?? null,
        operaria: (d.operaria_id as string | null) ?? null,
        etiqueta_id: (d.etiqueta_id as string | null) ?? null,
        vencimiento: null,
      }
      fracs.push(x)
      evento('fraccionado', x.id, 'crear')
      crearEtiquetado('fraccionado', x)
      return x.id
    } else if (tabla === 'etiquetas') {
      const nombre = String(d.nombre ?? '').trim()
      if (etiquetas.some((e) => e.nombre === nombre)) throw new Error('duplicate key value violates unique constraint "etiquetas_nombre_key"')
      etiquetas.push({ id: nuevoId('det'), nombre, activo: d.activo !== false, created_at: new Date(t).toISOString() })
    } else {
      throw new Error(`La demo no guarda en ${tabla}`)
    }
    return null
  }

  function crearFormula(d: Fila, lista: Fila[]): { ok: true; id: string } | Rechazo {
    const lote = String(d.lote ?? '').trim() || null
    if (lote && fabs.some((f) => f.lote === lote && f.estado !== 'cancelada')) {
      return { ok: false, codigo: 'LOTE_DUPLICADO', detalle: lote }
    }
    const tanqueId = d.tanque_id ? String(d.tanque_id) : null
    const productoId = String(d.producto_id ?? '')
    const litros = Number(d.litros)
    const filas = lista.map((m, i) => ({
      orden: i + 1,
      codigo: String(m.codigo ?? '').trim(),
      descripcion: String(m.descripcion ?? '').trim(),
      cantidad: Number(m.cantidad),
    }))
    if (
      (tanqueId !== null && !TANQUES.some((x) => x.id === tanqueId)) ||
      !PRODUCTOS.some((p) => p.id === productoId) ||
      !(litros > 0) ||
      filas.some((m) => !m.codigo || !m.descripcion || !(m.cantidad > 0))
    ) {
      return { ok: false, codigo: 'DATOS_INVALIDOS', detalle: null }
    }
    insertar('fabricaciones', { ...d, lote })
    const f = fabs[fabs.length - 1]
    for (const m of filas) {
      mps.push({ ...m, id: nuevoId('dm'), fabricacion_id: f.id, lote: null, pesado: false, cargado_por: null, cargado_at: null })
    }
    // el producto adopta el código de la fórmula si no tiene y nadie más lo usa
    const cod = String(d.codigo_producto ?? '').trim()
    if (cod && !codigos.has(productoId) && ![...codigos.values()].includes(cod)) codigos.set(productoId, cod)
    return { ok: true, id: f.id }
  }

  const LISTA_EDITABLE = ['cola', 'fabricando', 'pausada']
  function agregarMp(fabId: string, codigo: string, descripcion: string, cantidad: number): { ok: true; id: string } | Rechazo {
    const f = fabs.find((x) => x.id === fabId)
    if (!f) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    if (!LISTA_EDITABLE.includes(f.estado)) return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: null }
    if (!codigo.trim() || !descripcion.trim() || !(cantidad > 0)) return { ok: false, codigo: 'DATOS_INVALIDOS', detalle: null }
    const orden = Math.max(0, ...mpDe(fabId).map((m) => m.orden)) + 1
    const id = nuevoId('dm')
    mps.push({ id, fabricacion_id: fabId, orden, codigo: codigo.trim(), descripcion: descripcion.trim(), cantidad, lote: null, pesado: false, cargado_por: null, cargado_at: null })
    return { ok: true, id }
  }
  function quitarMp(mpId: string): { ok: true } | Rechazo {
    const i = mps.findIndex((x) => x.id === mpId)
    if (i < 0) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    if (!LISTA_EDITABLE.includes(fabDe(mps[i].fabricacion_id).estado)) return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: null }
    if (mps[i].lote || mps[i].pesado) return { ok: false, codigo: 'NO_EDITABLE', detalle: null }
    mps.splice(i, 1)
    return { ok: true }
  }

  function cargarMp(mpId: string, lote: string | null, pesado: boolean, empleadoId: string | null = null): { ok: true } | Rechazo {
    const bloqueo = bloqueoPlanta(empleadoId)
    if (bloqueo) return bloqueo
    const m = mps.find((x) => x.id === mpId)
    if (!m) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    const f = fabDe(m.fabricacion_id)
    if (f.estado !== 'fabricando' && f.estado !== 'pausada') {
      return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: `está en estado ${f.estado.replaceAll('_', ' ')}` }
    }
    m.lote = lote?.trim() || null
    m.pesado = !!pesado
    m.cargado_por = empleadoId ?? f.operaria
    m.cargado_at = new Date(t).toISOString()
    return { ok: true }
  }

  // ---------- envasado y fraccionado desde el PDF ----------
  const rech = (codigo: CodigoError, detalle: string | null = null): Rechazo => ({ ok: false, codigo, detalle })
  const vacio = (x: unknown) => (typeof x === 'string' ? x.trim() : '') === ''
  const textoONulo = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null)

  // Como produccion._consumibles_validos: [{codigo, descripcion, cantidad}] con cantidad > 0 (vacío o null vale).
  function consumiblesValidos(lista: Fila[] | null | undefined): boolean {
    if (lista === null || lista === undefined) return true
    if (!Array.isArray(lista)) return false
    return lista.every(
      (c) => c !== null && typeof c === 'object' && !Array.isArray(c) && !vacio(c.codigo) && !vacio(c.descripcion) && typeof c.cantidad === 'number' && c.cantidad > 0,
    )
  }
  function guardarConsumibles(entidad: 'envasado' | 'fraccionado', id: string, lista: Fila[] | null | undefined) {
    ;(lista ?? []).forEach((c, i) => {
      consumibles.push({
        id: nuevoId('dk'), entidad, entidad_id: id, orden: i + 1, codigo: String(c.codigo).trim(), descripcion: String(c.descripcion).trim(),
        cantidad: Number(c.cantidad), lote: null, cargado_por: null, cargado_at: null,
      })
    })
  }

  function crearGranelStock(d: { tanque_id: string; producto_id: string; litros: number; lote: string | null }): { ok: true; id: string } | Rechazo {
    const tq = TANQUES.find((x) => x.id === d.tanque_id)
    if (!tq || !producto(d.producto_id) || !(d.litros > 0) || d.litros > tq.capacidad_l) return rech('DATOS_INVALIDOS')
    if (ocupante(tq.id)) return rech('TANQUE_OCUPADO')
    const f: Fab = {
      estado: 'para_envasar', creado: t, inicio: t, fin: t, efectivos: 0, reanudarEn: null,
      id: nuevoId('df'), tanque_id: tq.id, producto_id: d.producto_id, litros: Number(d.litros), lote: textoONulo(d.lote), origen: 'stock',
      operaria: null, envasado: 0, vencimiento: null, fecha_formula: null, controlEn: null, minExtra: 0,
      prioritaria: false, ordenCola: null, tanqueLimpioPor: null, tanqueLimpioAt: null,
    }
    fabs.push(f)
    evento('fabricacion', f.id, 'crear')
    return { ok: true, id: f.id }
  }

  function crearEnvasadoDocumento(d: Fila, lista: Fila[] | null = []): { ok: true; id: string } | Rechazo {
    const fabId = d.fabricacion_id ? String(d.fabricacion_id) : null
    const granel = d.granel_id ? String(d.granel_id) : null
    const pres = d.presentacion_id ? String(d.presentacion_id) : null
    const cantidad = d.cantidad === null || d.cantidad === undefined ? NaN : Number(d.cantidad)
    const litros = d.litros_granel === null || d.litros_granel === undefined ? null : Number(d.litros_granel)
    if (
      !granel || !pres || !producto(granel) || !presOpc(pres) || !Number.isInteger(cantidad) || cantidad <= 0 ||
      (litros !== null && !(litros > 0)) || !consumiblesValidos(lista)
    ) {
      return rech('DATOS_INVALIDOS')
    }
    if (fabId) {
      const f = fabs.find((y) => y.id === fabId)
      if (!f) return rech('NO_ENCONTRADO')
      if (!ABIERTA_FAB.has(f.estado)) return rech('TRANSICION_INVALIDA', `la fabricación está en estado ${f.estado.replaceAll('_', ' ')}`)
      if (f.producto_id !== granel) return rech('GRANEL_DISTINTO')
    }
    insertar('envasados', {
      fabricacion_id: fabId, granel_id: granel, presentacion_id: pres, cantidad, lote: textoONulo(d.lote), codigo: textoONulo(d.codigo),
      descripcion: textoONulo(d.descripcion), litros_granel: litros, etiqueta_id: d.etiqueta_id ? String(d.etiqueta_id) : null,
    })
    const e = envs[envs.length - 1]
    guardarConsumibles('envasado', e.id, lista)
    return { ok: true, id: e.id }
  }

  function crearFraccionadoDocumento(d: Fila, lista: Fila[] | null = []): { ok: true; id: string } | Rechazo {
    const prod = d.producto_id ? String(d.producto_id) : null
    const pres = d.presentacion_id ? String(d.presentacion_id) : null
    const cantidad = d.cantidad === null || d.cantidad === undefined ? NaN : Number(d.cantidad)
    if (!Number.isInteger(cantidad) || cantidad <= 0 || (prod && !producto(prod)) || (pres && !presOpc(pres)) || !consumiblesValidos(lista)) {
      return rech('DATOS_INVALIDOS')
    }
    insertar('fraccionados', {
      producto_id: prod, presentacion_id: pres, cantidad, lote: textoONulo(d.lote) ?? '', codigo: textoONulo(d.codigo),
      descripcion: textoONulo(d.descripcion), etiqueta_id: d.etiqueta_id ? String(d.etiqueta_id) : null,
    })
    const x = fracs[fracs.length - 1]
    if (!textoONulo(d.lote)) x.lote = null // un documento sin lote no inventa uno
    guardarConsumibles('fraccionado', x.id, lista)
    return { ok: true, id: x.id }
  }

  function cargarConsumible(id: string, lote: string | null, empleadoId: string | null = null, registra: string | null = null): { ok: true } | Rechazo {
    const bloqueo = bloqueoPlanta(empleadoId)
    if (bloqueo) return bloqueo
    if (empleadoId !== null && !OPERARIAS.some((o) => o.empleado_id === empleadoId)) return rech('OPERARIA_INACTIVA')
    const c = consumibles.find((y) => y.id === id)
    if (!c) return rech('NO_ENCONTRADO')
    const tarea = c.entidad === 'envasado' ? envs.find((e) => e.id === c.entidad_id) : fracs.find((x) => x.id === c.entidad_id)
    if (!tarea) return rech('NO_ENCONTRADO')
    if (tarea.estado !== 'activo' && tarea.estado !== 'pausado') return rech('TRANSICION_INVALIDA', `está en estado ${tarea.estado.replaceAll('_', ' ')}`)
    const en = abiertas(c.entidad, c.entidad_id)
    if (empleadoId !== null && en.length > 0 && !en.some((p) => p.empleado_id === empleadoId)) return rech('NO_PARTICIPA')
    c.lote = textoONulo(lote)
    c.cargado_por = empleadoId ?? ('operaria_1' in tarea ? tarea.operaria_1 : tarea.operaria)
    c.cargado_at = new Date(t).toISOString()
    if (registra) evento(c.entidad, c.entidad_id, 'editar', c.cargado_por, { consumible: c.id }, null, registra)
    return { ok: true }
  }

  // Como el trigger envasados_validar_edicion: cantidad/presentación no se tocan cerrado; el tanque solo en cola,
  // a una fabricación abierta del mismo granel.
  function editarEnvasado(id: string, cambios: Fila): { ok: true } | Rechazo {
    const e = envs.find((y) => y.id === id)
    if (!e) return { ok: true } // un update que no encuentra filas no falla
    const cantidad = 'cantidad' in cambios ? Number(cambios.cantidad) : e.cantidad
    const pres = 'presentacion_id' in cambios ? String(cambios.presentacion_id) : e.presentacion_id
    const fabId = 'fabricacion_id' in cambios ? ((cambios.fabricacion_id as string | null) ?? null) : e.fabricacion_id
    const granel = 'granel_id' in cambios ? ((cambios.granel_id as string | null) ?? null) : e.granel_id
    if ((cantidad !== e.cantidad || pres !== e.presentacion_id) && (e.estado === 'finalizado' || e.estado === 'cancelado')) return rech('NO_EDITABLE')
    if (fabId !== e.fabricacion_id) {
      if (e.estado !== 'cola') return rech('TANQUE_EN_USO')
      if (fabId === null) return rech('SIN_TANQUE')
      const dest = fabs.find((f) => f.id === fabId)
      if (!dest || !ABIERTA_FAB.has(dest.estado)) return rech('TRANSICION_INVALIDA')
      const viejo = e.fabricacion_id ? fabDe(e.fabricacion_id).producto_id : null
      if (dest.producto_id !== (granel ?? viejo)) return rech('GRANEL_DISTINTO')
    }
    if (cantidad !== e.cantidad) seguirOrden('envasado', e.id, { cantidad })
    if (pres !== e.presentacion_id) seguirOrden('envasado', e.id, { presentacion_id: pres })
    e.cantidad = cantidad
    e.presentacion_id = pres
    e.fabricacion_id = fabId
    e.granel_id = granel
    return { ok: true }
  }

  // Como la RPC asignar_tanque (029): solo en cola, a un tanque que alcance (061: aunque esté ocupado), o null para sacarlo.
  function asignarTanque(fabId: string, tanqueId: string | null): { ok: true } | Rechazo {
    const f = fabs.find((x) => x.id === fabId)
    if (!f) return rech('NO_ENCONTRADO')
    if (f.estado !== 'cola') return rech('TRANSICION_INVALIDA')
    if (tanqueId !== null) {
      const tq = TANQUES.find((x) => x.id === tanqueId)
      if (!tq) return rech('DATOS_INVALIDOS')
      if (f.litros > tq.capacidad_l) return { ok: false, codigo: 'CAPACIDAD_EXCEDIDA', detalle: String(tq.capacidad_l) }
    }
    if (tanqueId === f.tanque_id) return { ok: true }
    const antes = codigoTanque(f.tanque_id)
    f.tanque_id = tanqueId
    evento('fabricacion', f.id, 'editar', null, { tanque: { antes, despues: codigoTanque(tanqueId) } }, ENCARGADA.id)
    return { ok: true }
  }

  // Como la RPC verificar_tanque_limpio (034): solo en cola y por una fabricante activa.
  function verificarTanqueLimpio(fabId: string, empleadoId: string): { ok: true } | Rechazo {
    const f = fabs.find((x) => x.id === fabId)
    if (!f) return rech('NO_ENCONTRADO')
    if (f.estado !== 'cola') return rech('TRANSICION_INVALIDA')
    const o = OPERARIAS.find((x) => x.empleado_id === empleadoId)
    if (!o) return rech('OPERARIA_INACTIVA')
    if (o.rol !== 'fabricante') return rech('ROL_NO_PERMITIDO')
    // (061) con el tanque todavía ocupado no hay nada que verificar
    if (tanqueOcupado(f)) return { ok: false, codigo: 'TANQUE_OCUPADO', detalle: codigoTanque(f.tanque_id) }
    f.tanqueLimpioPor = empleadoId
    f.tanqueLimpioAt = t
    return { ok: true }
  }

  // Como la RPC ordenar_cola (030): recibe toda la cola; si no coincide, COLA_CAMBIO.
  function ordenarCola(ids: string[]): { ok: true } | Rechazo {
    const cola = fabs.filter((f) => f.estado === 'cola')
    const distintos = new Set(ids)
    if (ids.length !== cola.length || distintos.size !== ids.length || cola.some((f) => !distintos.has(f.id))) {
      return rech('COLA_CAMBIO')
    }
    ids.forEach((id, i) => {
      const f = cola.find((x) => x.id === id)
      if (f) f.ordenCola = i + 1
    })
    return { ok: true }
  }

  // ---------- pausa general ----------
  const ordenesDe = (entidad: EntidadAccion): Base[] =>
    entidad === 'fabricacion' ? fabs : entidad === 'envasado' ? envs : entidad === 'etiquetado' ? etqs : fracs
  // El envasado/fraccionado de un etiquetado.
  const origenDe = (e: Etq): Env | Frac | undefined =>
    (e.origen_entidad === 'envasado' ? envs : fracs).find((x) => x.id === e.origen_id)
  // Nombre de la orden en los detalles de error, como los concat_ws de la RPC.
  function nombreOrden(entidad: EntidadAccion, x: Base): string {
    if (entidad === 'etiquetado') {
      const e = x as Etq
      const o = origenDe(e)
      return `Etiquetado de ${o ? nombreOrden(e.origen_entidad, o) : ''}`.trim()
    }
    if (entidad === 'fabricacion') {
      const f = x as Fab
      return [producto(f.producto_id)?.nombre, codigoTanque(f.tanque_id)].filter(Boolean).join(' ')
    }
    if (entidad === 'envasado') {
      const e = x as Env
      return [producto(granelDe(e))?.nombre, presOpc(e.presentacion_id)?.nombre].filter(Boolean).join(' ')
    }
    const r = x as Frac
    return [producto(r.producto_id)?.nombre ?? r.descripcion ?? 'fraccionado', presOpc(r.presentacion_id)?.nombre].filter(Boolean).join(' ')
  }

  // El último «pausar» de la orden (073).
  const ultimaPausa = (entidad: EntidadAccion, id: string): string | null =>
    eventos.reduce<string | null>(
      (u, e) => (e.entidad === entidad && e.entidad_id === id && e.accion === 'pausar' && (u === null || e.at > u) ? e.at : u),
      null,
    )

  function pausaGeneral(cantidades: Fila[] | null, sinCantidad: string[] | null = null): { ok: true; pausa_id: string; ordenes: number } | Rechazo {
    if (cantidades !== null && !Array.isArray(cantidades)) return rech('CANTIDAD_REQUERIDA')
    if (pausaAbierta()) return rech('PAUSA_GENERAL_ACTIVA')
    const enAlcance = (['envasado', 'fabricacion', 'fraccionado', 'etiquetado'] as const).flatMap((entidad) =>
      ordenesDe(entidad)
        .filter((x) => (entidad === 'fabricacion' ? x.estado === 'fabricando' || x.estado === 'pausada' : x.estado === 'activo' || x.estado === 'pausado'))
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((x) => ({ entidad, x, ps: abiertas(entidad, x.id).sort((a, b) => a.empleado_id.localeCompare(b.empleado_id)) })),
    )
    // primero se valida todo (todo o nada): envasado/fraccionado exigen la cantidad de cada operaria abierta
    const declarado = new Map<Participacion, { cantidad: number; unidad: Unidad; motivo: string | null }>()
    const yaPausada = new Set<Participacion>()
    for (const { entidad, x, ps } of enAlcance) {
      if (entidad === 'fabricacion') continue
      // 069: el fraccionado tildado sale sin cantidad, como la fabricación
      if (entidad === 'fraccionado' && (sinCantidad ?? []).includes(x.id)) continue
      const ultima = CORRIENDO.has(x.estado) ? null : ultimaPausa(entidad, x.id)
      for (const p of ps) {
        // 073: en una orden ya pausada, quien entró en su última pausa ya declaró: sale sin cantidad
        if (yaDeclaro(p.desde, ultima)) {
          yaPausada.add(p)
          continue
        }
        const c = (cantidades ?? []).find(
          (y) => y !== null && typeof y === 'object' && y.entidad === entidad && y.entidad_id === x.id && y.empleado_id === p.empleado_id,
        )
        if (!c || typeof c.cantidad !== 'number' || !(c.cantidad >= 0) || c.unidad !== 'u') {
          return rech('CANTIDAD_REQUERIDA', `${nombreOperaria(p.empleado_id)} en ${nombreOrden(entidad, x)}`)
        }
        // 0 solo con motivo (como la RPC desde la 021)
        const motivo = c.cantidad === 0 && typeof c.motivo === 'string' && c.motivo.trim() ? c.motivo.trim() : null
        if (c.cantidad === 0 && !motivo) return rech('MOTIVO_REQUERIDO', `${nombreOperaria(p.empleado_id)} en ${nombreOrden(entidad, x)}`)
        declarado.set(p, { cantidad: c.cantidad, unidad: c.unidad, motivo })
      }
    }
    if (enAlcance.length === 0) return rech('SIN_ORDENES')

    const pausa: PausaGeneral = { id: nuevoId('dpg'), inicio: t, fin: null, iniciada_por: ENCARGADA.id, terminada_por: null }
    pausas.push(pausa)
    const datos = { pausa_general: pausa.id }
    for (const { entidad, x, ps } of enAlcance) {
      const corriendo = CORRIENDO.has(x.estado)
      pausaOrdenes.push({ pausa_id: pausa.id, entidad, entidad_id: x.id, estaba: corriendo ? 'en_curso' : 'pausada', operarias: ps.map((p) => p.empleado_id) })
      x.reanudarEn = null // queda pausada hasta el Arranque (o hasta que la encargada la reanude)
      if (corriendo) {
        x.estado = entidad === 'fabricacion' ? 'pausada' : 'pausado'
        evento(entidad, x.id, 'pausar', null, datos, ENCARGADA.id)
      }
      for (const p of ps) {
        const d = declarado.get(p)
        cierre(p, d?.cantidad ?? null, d?.unidad ?? null)
        p.motivo = d?.motivo ?? null
        evento(
          entidad,
          x.id,
          'salir',
          p.empleado_id,
          d
            ? { ...datos, cantidad: d.cantidad, unidad: d.unidad, ...(d.motivo ? { motivo: d.motivo } : {}) }
            : yaPausada.has(p)
              ? { ...datos, ya_pausada: true }
              : entidad === 'fraccionado'
                ? { ...datos, sin_cantidad: true }
                : datos,
          ENCARGADA.id,
        )
      }
    }
    return { ok: true, pausa_id: pausa.id, ordenes: enAlcance.length }
  }

  function arranqueGeneral(ordenes: Fila[] | null): { ok: true; reanudadas: number } | Rechazo {
    const lista = ordenes ?? []
    if (!Array.isArray(lista)) return rech('DATOS_INVALIDOS')
    const pausa = pausaAbierta()
    if (!pausa) return rech('SIN_PAUSA_GENERAL')
    // normalizada en el orden fijo de la RPC, con empleados sin repetir
    const pedidas = lista
      .map((o) => ({
        entidad: String(o?.entidad) as EntidadAccion,
        id: String(o?.entidad_id),
        empleados: [...new Set((Array.isArray(o?.empleados) ? (o.empleados as unknown[]) : []).filter((u): u is string => typeof u === 'string'))].sort(),
      }))
      .sort((a, b) => (ORDEN_ENTIDAD[a.entidad] ?? 9) - (ORDEN_ENTIDAD[b.entidad] ?? 9) || a.id.localeCompare(b.id))

    // 1. validar cada orden
    const vistas = new Set<string>()
    const plan: { entidad: EntidadAccion; x: Base; empleados: string[] }[] = []
    for (const o of pedidas) {
      const k = `${o.entidad}:${o.id}`
      if (vistas.has(k)) return rech('DATOS_INVALIDOS')
      vistas.add(k)
      if (!pausaOrdenes.some((g) => g.pausa_id === pausa.id && g.entidad === o.entidad && g.entidad_id === o.id)) return rech('NO_ENCONTRADO')
      const x = ordenesDe(o.entidad).find((y) => y.id === o.id)
      if (!x) return rech('NO_ENCONTRADO')
      // finalizada o cancelada por la encargada en la noche (o reanudada a mano)
      if (!PAUSA.has(x.estado)) return rech('TRANSICION_INVALIDA', nombreOrden(o.entidad, x))
      if (o.empleados.length === 0) return rech('SIN_OPERARIAS', nombreOrden(o.entidad, x))
      if (o.empleados.some((e) => !OPERARIAS.some((op) => op.empleado_id === e))) return rech('OPERARIA_INACTIVA')
      plan.push({ entidad: o.entidad, x, empleados: o.empleados })
    }

    // 2. una operaria en un solo envasado activo (misma regla que la RPC): contra los activos fuera de la
    // lista (participación abierta, o su operaria_1/2 si no tiene ninguna) y los de la lista ya reanudados
    const reanudados = new Map<string, Set<string>>() // envasado de la lista → quienes quedan en él
    for (const { entidad, x, empleados } of plan) {
      if (entidad !== 'envasado') continue
      const quienes = new Set([...empleados, ...abiertas('envasado', x.id).map((p) => p.empleado_id)])
      for (const q of [...quienes].sort()) {
        const otro = envs.find((v) => {
          if (v.id === x.id) return false
          const ya = reanudados.get(v.id)
          if (ya) return ya.has(q)
          if (v.estado !== 'activo') return false
          const en = abiertas('envasado', v.id)
          return en.some((p) => p.empleado_id === q) || (en.length === 0 && (v.operaria_1 === q || v.operaria_2 === q))
        })
        if (otro) return rech('OPERARIA_OCUPADA', nombreOrden('envasado', otro))
      }
      reanudados.set(x.id, quienes)
    }

    // 3. reanudar cada orden con sus operarias y cerrar la pausa (las que no vinieron quedan pausadas)
    const datos = { pausa_general: pausa.id }
    for (const { entidad, x, empleados } of plan) {
      x.estado = entidad === 'fabricacion' ? 'fabricando' : 'activo'
      x.reanudarEn = null
      evento(entidad, x.id, 'reanudar', null, datos, ENCARGADA.id)
      for (const e of empleados) {
        // la encargada pudo sumarla a mano en la noche: no se duplica
        if (abiertas(entidad, x.id).some((p) => p.empleado_id === e)) continue
        abrirParte(entidad, x.id, e)
        evento(entidad, x.id, 'sumarse', e, datos, ENCARGADA.id)
      }
    }
    pausa.fin = t
    pausa.terminada_por = ENCARGADA.id
    return { ok: true, reanudadas: plan.length }
  }

  // ---------- acciones ----------
  function cerrarSiCorresponde(f: Fab): boolean {
    // como accion(): solo si no quedan otros envasados pendientes de la fabricación
    const pendientes = envs.some((e) => e.fabricacion_id === f.id && ABIERTA_TAREA.has(e.estado))
    if (f.estado === 'para_envasar' && !pendientes && f.envasado >= f.litros - 0.5) {
      f.estado = 'finalizada'
      f.fin = t
      cerrarPartes('fabricacion', f.id)
      evento('fabricacion', f.id, 'finalizar')
      return true
    }
    return false
  }

  function terminarTarea(entidad: EntidadAccion, x: Env | Frac | Etq): boolean {
    x.estado = 'finalizado'
    x.fin = t
    x.hechas = x.cantidad
    if (entidad !== 'envasado') return false
    const e = x as Env
    const f = fabDeEnv(e)
    if (!f) return false
    f.envasado += e.cantidad * presentacion(e.presentacion_id).litros_equiv
    return cerrarSiCorresponde(f)
  }

  const cierre = (p: Participacion, cantidad: number | null, unidad: string | null) => {
    p.hasta = new Date(t).toISOString()
    p.cantidad = cantidad
    p.unidad = (unidad as Unidad | null) ?? null
  }
  // Cierra los tramos abiertos de la orden (con lo declarado por cada operaria, si hay).
  function cerrarPartes(entidad: EntidadAccion, id: string, declarado = new Map<string, CantidadDeclarada>(), solo?: string) {
    for (const p of abiertas(entidad, id)) {
      if (solo && p.empleado_id !== solo) continue
      const d = declarado.get(p.empleado_id)
      cierre(p, d ? d.cantidad : null, d ? d.unidad : null)
    }
  }

  // Un fraccionado sin producto (PDF sin coincidencia) es de polvo: va en kg.
  const unidadDe = (productoId: string | null): Unidad => (productoId === null || producto(productoId)?.tipo === 'polvo' ? 'kg' : 'L')
  // Como la 032: envasado/fraccionado/etiquetado en unidades; la fabricante que sale, en L o kg.
  const unidadDeclaradaDe = (entidad: EntidadAccion, x: Base): Unidad => (entidad === 'fabricacion' ? unidadDe((x as Fab).producto_id) : 'u')
  const cantidadValida = (c: CantidadDeclarada | undefined, entidad: EntidadAccion) =>
    !!c && typeof c.cantidad === 'number' && c.cantidad > 0 &&
    (entidad === 'fabricacion' ? c.unidad === 'L' || c.unidad === 'kg' : c.unidad === 'u')
  const rechazo = (codigo: CodigoError, detalle = ''): ResultadoAccion => ({ ok: false, codigo, detalle })

  function accion(entidad: EntidadAccion, id: string, a: Accion, empleadoId: string | null = null, cantidades: CantidadDeclarada[] | null = null, registra: string | null = null): ResultadoAccion {
    const lista = ordenesDe(entidad)
    const planta = empleadoId !== null
    const bloqueo = bloqueoPlanta(empleadoId)
    if (bloqueo) return rechazo(bloqueo.codigo, bloqueo.detalle ?? '')
    if (!planta && (a === 'sumarse' || a === 'salir')) return rechazo('NO_AUTORIZADO')
    if (planta && !OPERARIAS.some((o) => o.empleado_id === empleadoId)) return rechazo('OPERARIA_INACTIVA')
    const x = lista.find((y) => y.id === id)
    if (!x) return rechazo('NO_ENCONTRADO', id)
    // un envasado en cola que espera fabricación no se inicia ni admite operarias (en otro estado manda la transición)
    if (entidad === 'envasado' && (a === 'iniciar' || a === 'sumarse') && x.estado === 'cola' && (x as Env).fabricacion_id === null) return rechazo('SIN_TANQUE')
    // una fabricación en cola sin tanque no se inicia (029)
    if (entidad === 'fabricacion' && a === 'iniciar' && (x as Fab).tanque_id === null) return rechazo('SIN_TANQUE')
    // varias en cola comparten tanque: se inicia solo con el tanque libre (061)
    if (entidad === 'fabricacion' && a === 'iniciar' && tanqueOcupado(x as Fab)) return rechazo('TANQUE_OCUPADO', codigoTanque((x as Fab).tanque_id) ?? '')
    const fab = entidad === 'fabricacion'
    const enCurso = fab ? x.estado === 'fabricando' || x.estado === 'pausada' : x.estado === 'activo' || x.estado === 'pausado'
    // el etiquetado tiene la misma máquina de estados que el envasado
    const valida = a === 'sumarse' || a === 'salir' ? enCurso : accionesPosibles(entidad === 'etiquetado' ? 'envasado' : entidad, x.estado, 'panel').includes(a)
    if (!valida) return rechazo('TRANSICION_INVALIDA', `${x.estado} → ${a}`)
    let cerrada = false
    // como accion(): no se finaliza la fabricación con materias primas sin lote o sin pesar
    // 5b: el etiquetado se inicia con una operaria (no la elige el panel por su cuenta)
    if (entidad === 'etiquetado' && a === 'iniciar' && !empleadoId && !(x as Etq).operaria) return rechazo('OPERARIA_REQUERIDA')
    if (fab && a === 'finalizar' && x.estado === 'fabricando') {
      const faltan = mpFaltan(x.id)
      if (faltan > 0) return rechazo('MP_INCOMPLETA', String(faltan))
    }

    // participaciones
    const en = abiertas(entidad, id)
    const participa = en.some((p) => p.empleado_id === empleadoId)
    if (a === 'sumarse' && participa) return rechazo('YA_PARTICIPA')
    if (a === 'salir' && !participa) return rechazo('NO_PARTICIPA')
    // como la 033: la última puede dejarla sin terminar (queda pausada y sin nadie)
    const deja = a === 'salir' && en.length === 1
    // reanudar una orden sin nadie desde el panel: entra quien la retoma, que hay que elegir
    const retoma = !planta && a === 'reanudar' && en.length === 0
    if (retoma && !empleadoId) return rechazo(entidad === 'fabricacion' ? 'FABRICANTE_REQUERIDA' : 'OPERARIA_REQUERIDA')
    // desde la tablet solo pausa/reanuda/finaliza quien está en la orden; si no hay nadie, entra quien acciona
    const trabaja = a === 'pausar' || a === 'reanudar' || a === 'finalizar'
    if (planta && trabaja && en.length > 0 && !participa) return rechazo('NO_PARTICIPA')
    const abreQuienAcciona = planta && trabaja && en.length === 0

    // una operaria en un solo envasado activo a la vez (los pausados no bloquean)
    if (entidad === 'envasado' && a === 'iniciar' && fabDeEnv(x as Env)?.estado !== 'para_envasar') return rechazo('TANQUE_NO_LISTO')
    if (entidad === 'envasado' && (a === 'iniciar' || a === 'sumarse' || a === 'reanudar')) {
      const e = x as Env
      const quienes = new Set<string>()
      if (a !== 'reanudar') {
        const q = empleadoId ?? e.operaria_1
        if (q) quienes.add(q)
      } else {
        for (const p of en) quienes.add(p.empleado_id)
        if (empleadoId) quienes.add(empleadoId)
        if (en.length === 0 && e.operaria_1) quienes.add(e.operaria_1)
      }
      for (const q of quienes) {
        const otro = envs.find((o) => o.id !== id && o.estado === 'activo' && abiertas('envasado', o.id).some((p) => p.empleado_id === q))
        if (otro) {
          const nombre = `${producto(granelDe(otro))?.nombre ?? ''} ${presentacion(otro.presentacion_id).nombre}`
          return rechazo('OPERARIA_OCUPADA', nombre.trim())
        }
      }
    }

    // cantidades declaradas: envasado/fraccionado al salir o finalizar (obligatorias solo desde la tablet)
    // y al pausar (072: obligatorias también desde el panel)
    const declarado = new Map<string, CantidadDeclarada>()
    const pausaDeclara = a === 'pausar' && (entidad === 'envasado' || entidad === 'fraccionado')
    if (pausaDeclara) {
      if (cantidades !== null && !Array.isArray(cantidades)) return rechazo('CANTIDAD_REQUERIDA')
      // como en la base, quien acciona desde la tablet sin nadie en la orden también declara
      const deben = abreQuienAcciona && empleadoId ? [empleadoId] : en.map((p) => p.empleado_id)
      for (const q of deben) {
        const c = (cantidades ?? []).find((y) => y.empleado_id === q)
        if (!cantidadValida(c, entidad)) return rechazo('CANTIDAD_REQUERIDA')
        declarado.set(q, c as CantidadDeclarada)
      }
    }
    if (a === 'salir' || a === 'finalizar' || a === 'cancelar') {
      if (cantidades !== null && !Array.isArray(cantidades)) return rechazo('CANTIDAD_REQUERIDA')
      // envasado/fraccionado al salir o finalizar; la fabricación, solo quien sale (032)
      if ((!fab && a !== 'cancelar') || (fab && a === 'salir')) {
        for (const p of en) {
          if (a === 'salir' && p.empleado_id !== empleadoId) continue
          const c = (cantidades ?? []).find((y) => y.empleado_id === p.empleado_id)
          if (!c) {
            if (planta) return rechazo('CANTIDAD_REQUERIDA')
          } else if (!cantidadValida(c, entidad)) {
            return rechazo('CANTIDAD_REQUERIDA')
          } else {
            declarado.set(p.empleado_id, c)
          }
        }
      }
    }

    if (abreQuienAcciona || retoma) abrirParte(entidad, id, empleadoId)
    let quienInicia: string | null = null
    if (a === 'sumarse' || a === 'salir') {
      // no cambian el estado
    } else if (a === 'iniciar') {
      x.estado = fab ? 'fabricando' : 'activo'
      x.inicio ??= t
      const antes = fab ? (x as Fab).operaria : entidad === 'envasado' ? (x as Env).operaria_1 : (x as Frac | Etq).operaria
      const quien = empleadoId ?? operariaLibre(entidad)
      if (fab) (x as Fab).operaria ??= quien
      else if (entidad === 'envasado') (x as Env).operaria_1 ??= quien
      else (x as Frac | Etq).operaria ??= quien
      quienInicia = empleadoId ?? antes ?? quien
      // 4a: el etiquetado no tiene vencimiento
      if (entidad !== 'etiquetado') vencimientoAlIniciar(entidad, x, empleadoId)
      // la demo no exige la verificación, pero el comprobante la muestra: si nadie la cargó, la hace quien inicia
      if (fab && (x as Fab).tanqueLimpioAt === null) {
        ;(x as Fab).tanqueLimpioAt = t
        ;(x as Fab).tanqueLimpioPor = quienInicia
      }
    } else if (a === 'pausar') {
      x.estado = fab ? 'pausada' : 'pausado'
      x.reanudarEn = t + entre(6, 18) * MIN
      if (pausaDeclara) {
        // 072: cada tramo se cierra con lo declarado y se abre otro: siguen en la orden y vuelven al reanudar
        const siguen = abiertas(entidad, id).map((p) => p.empleado_id)
        cerrarPartes(entidad, id, declarado)
        for (const q of siguen) abrirParte(entidad, id, q)
      }
    } else if (a === 'reanudar') {
      x.estado = fab ? 'fabricando' : 'activo'
      x.reanudarEn = null
    } else if (a === 'finalizar') {
      if (fab && x.estado === 'para_envasar') {
        x.estado = 'finalizada' // cierre manual con merma
        x.fin = t
        cerrada = true
      } else if (fab) {
        x.estado = 'en_control'
      } else {
        // las participaciones se cierran antes: terminarTarea puede cerrar también la fabricación
        cerrarPartes(entidad, id, declarado)
        cerrada = terminarTarea(entidad, x as Env | Frac | Etq)
      }
    } else {
      x.estado = fab ? 'cancelada' : 'cancelado'
      x.fin = t
      // el etiquetado que todavía espera en cola se cancela con su orden
      if (entidad === 'envasado' || entidad === 'fraccionado') seguirOrden(entidad, id, { cancelada: true })
    }

    if (a === 'iniciar') abrirParte(entidad, id, quienInicia)
    else if (a === 'sumarse') abrirParte(entidad, id, empleadoId)
    else if (a === 'salir') {
      cerrarPartes(entidad, id, declarado, empleadoId ?? undefined)
      if (deja && CORRIENDO.has(x.estado)) {
        // el tiempo efectivo se corta acá y no se reanuda sola: espera que alguien la retome
        x.estado = fab ? 'pausada' : 'pausado'
        x.reanudarEn = null
        evento(entidad, id, 'pausar', empleadoId, { deja: true }, null, registra)
      }
    }
    else if (a === 'finalizar' || a === 'cancelar') cerrarPartes(entidad, id, declarado)

    const propia = declarado.get(empleadoId as string)
    const datos: Fila =
      a === 'salir' && propia
        ? { cantidad: propia.cantidad, unidad: propia.unidad }
        : (a === 'finalizar' || pausaDeclara) && declarado.size
          ? { cantidades: [...declarado.values()].map((c) => ({ empleado_id: c.empleado_id, cantidad: c.cantidad, unidad: c.unidad })) }
          : {}
    evento(entidad, id, a, empleadoId, datos, null, registra)
    return { ok: true, fabricacion_cerrada: cerrada }
  }

  function corregirCantidad(participacionId: string, cantidad: number, unidad: string | null = null): { ok: true } | Rechazo {
    if (!(cantidad > 0) || (unidad !== null && unidad !== 'L' && unidad !== 'kg' && unidad !== 'u')) return { ok: false, codigo: 'CANTIDAD_REQUERIDA', detalle: null }
    const p = partes.find((y) => y.id === participacionId)
    if (!p) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    if (p.hasta === null) return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: 'la participación sigue abierta' }
    const orden = ordenesDe(p.entidad).find((y) => y.id === p.entidad_id)
    const uni = (unidad as Unidad | null) ?? p.unidad ?? (orden ? unidadDeclaradaDe(p.entidad, orden) : 'L')
    evento(p.entidad, p.entidad_id, 'corregir', null, {
      participacion_id: p.id, empleado_id: p.empleado_id, antes: p.cantidad_corregida ?? p.cantidad, despues: cantidad, unidad: uni,
    }, ENCARGADA.id)
    p.cantidad_corregida = cantidad
    p.unidad = uni
    p.corregida_por = ENCARGADA.id
    p.corregida_at = new Date(t).toISOString()
    return { ok: true }
  }

  // Como el bloque 4a de accion() (023): sin fecha efectiva, la pone el plazo del producto. La demo no
  // bloquea sin plazo (el motor inicia órdenes sin operaria; la tablet demo igual pide la fecha).
  function vencimientoAlIniciar(entidad: Entidad, x: Base, empleadoId: string | null) {
    const f = entidad === 'fabricacion' ? (x as Fab) : entidad === 'envasado' ? fabDeEnv(x as Env) : null
    const efectiva =
      entidad === 'fraccionado'
        ? (x as Frac).vencimiento
        : entidad === 'envasado'
          ? (f?.vencimiento ?? (x as Env).vencimiento)
          : (x as Fab).vencimiento
    const meses = vidaUtil(entidad === 'fraccionado' ? (x as Frac).producto_id : (f?.producto_id ?? null))
    if (efectiva !== null || meses === null) return
    const fecha = sumarMeses(diaUy(t), meses)
    ;(x as Fab | Env | Frac).vencimiento = fecha
    evento(entidad, x.id, 'editar', empleadoId, { vencimiento: { antes: null, despues: fecha }, auto: true, meses })
  }

  function setVencimientoOrden(entidad: Entidad, id: string, fecha: string | null, empleadoId: string | null = null): { ok: true } | Rechazo {
    if (entidad === 'fabricacion') return setVencimiento(id, fecha, empleadoId)
    if (!fecha) return { ok: false, codigo: 'DATOS_INVALIDOS', detalle: null }
    if (empleadoId !== null && !OPERARIAS.some((o) => o.empleado_id === empleadoId)) return { ok: false, codigo: 'OPERARIA_INACTIVA', detalle: null }
    const x = (entidad === 'envasado' ? envs : fracs).find((y) => y.id === id) as Env | Frac | undefined
    if (!x) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    if (x.estado === 'finalizado' || x.estado === 'cancelado') return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: `está en estado ${x.estado}` }
    if (entidad === 'envasado' && fabDeEnv(x as Env)?.vencimiento) return { ok: false, codigo: 'NO_EDITABLE', detalle: null }
    const en = abiertas(entidad, id)
    if (empleadoId !== null && en.length > 0 && !en.some((p) => p.empleado_id === empleadoId)) return { ok: false, codigo: 'NO_PARTICIPA', detalle: null }
    evento(entidad, id, 'editar', empleadoId, { vencimiento: { antes: x.vencimiento, despues: fecha } })
    x.vencimiento = fecha
    return { ok: true }
  }

  function setVencimiento(fabId: string, fecha: string | null, empleadoId: string | null = null): { ok: true } | Rechazo {
    if (!fecha) return { ok: false, codigo: 'DATOS_INVALIDOS', detalle: null }
    if (empleadoId !== null && !OPERARIAS.some((o) => o.empleado_id === empleadoId)) return { ok: false, codigo: 'OPERARIA_INACTIVA', detalle: null }
    const f = fabs.find((y) => y.id === fabId)
    if (!f) return { ok: false, codigo: 'NO_ENCONTRADO', detalle: null }
    if (f.estado === 'finalizada' || f.estado === 'cancelada') return { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: `está en estado ${f.estado}` }
    const en = abiertas('fabricacion', fabId)
    if (empleadoId !== null && en.length > 0 && !en.some((p) => p.empleado_id === empleadoId)) return { ok: false, codigo: 'NO_PARTICIPA', detalle: null }
    evento('fabricacion', fabId, 'editar', empleadoId, { vencimiento: { antes: f.vencimiento, despues: fecha } })
    f.vencimiento = fecha
    return { ok: true }
  }

  const MOTIVOS_PERFUME = ['olor débil, falta esencia', 'olor distinto al patrón']
  const MOTIVOS_VISUAL = ['aspecto turbio', 'color más claro que el patrón', 'se ven partículas']

  function registrarControl(d: DatosControl): { ok: true; intento: number } | Rechazo {
    const no = (codigo: CodigoError, detalle: string | null = null): Rechazo => ({ ok: false, codigo, detalle })
    // sin firmante firma la encargada desde el panel; en la tablet firma la operaria de la sesión (025)
    const operaria = d.firmante ? OPERARIAS.find((o) => o.empleado_id === d.firmante) : null
    if (d.firmante && !operaria) return no('OPERARIA_INACTIVA')
    const origen = operaria ? 'tablet' : 'panel'
    const f = fabs.find((y) => y.id === d.fabricacionId)
    if (!f) return no('NO_ENCONTRADO')
    if (f.estado !== 'en_control') return no('TRANSICION_INVALIDA', `está en estado ${f.estado.replaceAll('_', ' ')}`)
    // Igual que registrar_control (028): sin el tilde general no hay valores; con él, todo es opcional.
    const con = d.conParametros ?? true
    const ph = con ? (d.ph ?? null) : null
    const densidad = con ? (d.densidad ?? null) : null
    const viscosidad = con ? (d.viscosidad ?? null) : null
    const perfumeOk = con ? d.perfumeOk : null
    const visualOk = con ? d.visualOk : null
    const limpio = (x: string | null | undefined) => x?.trim() || null
    const perfume = perfumeOk === false ? limpio(d.perfumeComentario) : null
    const visual = visualOk === false ? limpio(d.visualComentario) : null
    const obs = limpio(d.observaciones)
    if (
      (d.resultado !== 'aprobado' && d.resultado !== 'rechazado') ||
      (perfumeOk === false && !perfume) ||
      (visualOk === false && !visual) ||
      (d.resultado === 'rechazado' && perfumeOk !== false && visualOk !== false && !obs) || // rechazar exige un motivo
      (ph !== null && !(ph >= 0 && ph <= 14)) ||
      (densidad !== null && !(densidad > 0)) ||
      (viscosidad !== null && !(viscosidad > 0))
    ) {
      return no('DATOS_INVALIDOS')
    }
    const intento = Math.max(0, ...controles.filter((c) => c.fabricacion_id === f.id).map((c) => c.intento)) + 1
    const c: Control = {
      id: nuevoId('dc'), fabricacion_id: f.id, intento, con_parametros: con, ph, densidad, viscosidad,
      perfume_ok: perfumeOk, perfume_comentario: perfume, visual_ok: visualOk, visual_comentario: visual, observaciones: obs,
      resultado: d.resultado, firmado_por: operaria ? null : ENCARGADA.id, firmado_empleado: operaria?.empleado_id ?? null,
      firmado_nombre: operaria?.nombre ?? ENCARGADA.nombre, origen, created_at: new Date(t).toISOString(),
    }
    controles.push(c)
    f.controlEn = null
    if (d.resultado === 'aprobado') {
      // 051: la fecha cargada al liberar (el motor de la DEMO aprueba sin fecha: no replica el bloqueo)
      if (!f.vencimiento && d.vencimiento) {
        evento('fabricacion', f.id, 'editar', null, { vencimiento: { antes: null, despues: d.vencimiento } }, ENCARGADA.id)
        f.vencimiento = d.vencimiento
      }
      f.estado = 'para_envasar'
    } else {
      f.estado = 'fabricando'
      f.fin = null
      f.minExtra += 5 + (intento % 3) * 5 // retrabajo: unos minutos más de fabricación
    }
    const motivo = [perfumeOk === false && `perfume No OK (${perfume})`, visualOk === false && `visual No OK (${visual})`, obs].filter(Boolean).join('; ')
    evento('fabricacion', f.id, d.resultado === 'aprobado' ? 'aprobar' : 'rechazar', operaria?.empleado_id ?? null, { control_id: c.id, intento, motivo }, ENCARGADA.id)
    return { ok: true, intento }
  }

  // La encargada demo controla las fabricaciones que llevan un rato en control: aprueba ~85 %.
  function encargadaControla() {
    for (const f of fabs) {
      if (f.estado !== 'en_control') continue
      f.controlEn ??= t + entre(15, 45) * MIN
      if (f.controlEn > t) continue
      const polvo = producto(f.producto_id)?.tipo === 'polvo'
      const rechaza = azar() >= 0.85
      const malo = rechaza ? entre(0, 2) : -1 // 0 perfume, 1 visual, 2 los dos
      registrarControl({
        fabricacionId: f.id,
        conParametros: true,
        ph: polvo ? null : entre(65, 85) / 10,
        densidad: polvo ? null : entre(100, 110) / 100,
        viscosidad: polvo ? null : entre(300, 1500),
        perfumeOk: malo !== 0 && malo !== 2,
        perfumeComentario: malo === 0 || malo === 2 ? elegir(MOTIVOS_PERFUME) : null,
        visualOk: malo !== 1 && malo !== 2,
        visualComentario: malo === 1 || malo === 2 ? elegir(MOTIVOS_VISUAL) : null,
        observaciones: rechaza ? 'Se vuelve a ajustar y se controla de nuevo' : null,
        resultado: rechaza ? 'rechazado' : 'aprobado',
      })
    }
  }

  // ---------- un minuto de planta ----------
  // Al terminar sola, lo que falta declarar se reparte entre quienes siguen en la orden.
  function repartirRestante(entidad: EntidadAccion, x: Env | Frac | Etq): Map<string, CantidadDeclarada> {
    const en = abiertas(entidad, x.id)
    const yaDeclarado = partes
      .filter((p) => p.entidad === entidad && p.entidad_id === x.id && p.hasta !== null)
      .reduce((suma, p) => suma + (p.cantidad_corregida ?? p.cantidad ?? 0), 0)
    // en unidades (032)
    const resto = Math.max(en.length, Math.round(x.cantidad - yaDeclarado))
    const unidad = unidadDeclaradaDe(entidad, x)
    const porCabeza = Math.max(1, Math.floor(resto / Math.max(1, en.length)))
    return new Map(
      en.map((p, i) => [p.empleado_id, { empleado_id: p.empleado_id, cantidad: i === en.length - 1 ? Math.max(1, resto - porCabeza * i) : porCabeza, unidad }]),
    )
  }

  // Alguna operaria libre se suma a una orden en marcha; y quien no es la última sale declarando lo que hizo.
  function equipo() {
    for (const [entidad, lista] of [['fabricacion', fabs], ['envasado', envs], ['fraccionado', fracs]] as const) {
      for (const x of lista as Base[]) {
        if (!CORRIENDO.has(x.estado)) continue
        const en = abiertas(entidad, x.id)
        if (en.length >= 1 && en.length < 3 && azar() < 0.012) {
          const libre = operariaLibre(entidad)
          if (libre) accion(entidad, x.id, 'sumarse', libre)
        } else if (en.length >= 2 && azar() < 0.02) {
          const sale = en[en.length - 1].empleado_id
          // quien sale declara lo que hizo: la fabricante en L/kg, la operaria en unidades (032)
          const cantidad =
            entidad === 'fabricacion'
              ? Math.max(1, Math.round((x as Fab).litros * (0.1 + azar() * 0.2)))
              : Math.max(1, Math.round((x as Env | Frac).hechas * (0.2 + azar() * 0.3)))
          accion(entidad, x.id, 'salir', sale, [{ empleado_id: sale, cantidad, unidad: unidadDeclaradaDe(entidad, x) }])
        }
      }
    }
  }

  function progreso() {
    for (const f of fabs) {
      if (f.estado !== 'fabricando') continue
      f.efectivos += 1
      // con fórmula, no se da por terminada hasta completar el checklist de MP
      if ((f.efectivos - f.minExtra) * LITROS_FAB_POR_MIN >= f.litros && mpFaltan(f.id) === 0) {
        f.estado = 'en_control'
        cerrarPartes('fabricacion', f.id)
        evento('fabricacion', f.id, 'finalizar', f.operaria)
      }
    }
    for (const e of envs) {
      if (e.estado !== 'activo') continue
      e.efectivos += 1
      e.hechas = Math.min(e.cantidad, e.hechas + LITROS_ENV_POR_MIN / presentacion(e.presentacion_id).litros_equiv)
      if (e.hechas >= e.cantidad) {
        cerrarPartes('envasado', e.id, repartirRestante('envasado', e))
        terminarTarea('envasado', e)
        evento('envasado', e.id, 'finalizar', e.operaria_1)
      }
    }
    for (const x of fracs) {
      if (x.estado !== 'activo') continue
      x.efectivos += 1
      x.hechas = Math.min(x.cantidad, x.hechas + UNIDADES_FRAC_POR_MIN)
      if (x.hechas >= x.cantidad) {
        cerrarPartes('fraccionado', x.id, repartirRestante('fraccionado', x))
        terminarTarea('fraccionado', x)
        evento('fraccionado', x.id, 'finalizar', x.operaria)
      }
    }
    // el etiquetado va al ritmo de su orden: no pasa de lo que ya salió de ella (si sigue abierta)
    for (const x of etqs) {
      if (x.estado !== 'activo') continue
      x.efectivos += 1
      const o = origenDe(x)
      const tope = o && ABIERTA_TAREA.has(o.estado) ? Math.min(x.cantidad, o.hechas) : x.cantidad
      x.hechas = Math.max(x.hechas, Math.min(tope, x.hechas + ETIQUETAS_POR_MIN))
      if (x.hechas >= x.cantidad) {
        cerrarPartes('etiquetado', x.id, repartirRestante('etiquetado', x))
        terminarTarea('etiquetado', x)
        evento('etiquetado', x.id, 'finalizar', x.operaria)
      }
    }
  }

  function piloto() {
    // retomar pausas vencidas
    for (const [entidad, lista] of [['fabricacion', fabs], ['envasado', envs], ['fraccionado', fracs], ['etiquetado', etqs]] as const) {
      for (const x of lista as Base[]) {
        if (PAUSA.has(x.estado) && x.reanudarEn !== null && x.reanudarEn <= t) accion(entidad, x.id, 'reanudar')
      }
    }
    // arrancar lo que está en cola si hay quien
    // siempre queda al menos una orden esperando en la cola (salvo de vez en cuando)
    const enCola = fabs.filter((f) => f.estado === 'cola')
    for (const f of enCola) {
      if (enCola.filter((x) => x.estado === 'cola').length > 1 || azar() < 0.01) {
        if (azar() < 0.1 && operariaLibre('fabricacion')) accion('fabricacion', f.id, 'iniciar')
      }
    }
    for (const e of envs) if (e.estado === 'cola' && e.fabricacion_id && azar() < 0.3 && operariaLibre('envasado')) accion('envasado', e.id, 'iniciar')
    for (const x of fracs) if (x.estado === 'cola' && azar() < 0.15 && operariaLibre('fraccionado')) accion('fraccionado', x.id, 'iniciar')
    // el etiquetado arranca cuando su orden ya está saliendo (o terminó), con la primera operaria libre.
    // Sin sorteos: el piloto de etiquetados no toca el azar del resto de la planta.
    for (const x of etqs) {
      const o = x.estado === 'cola' ? origenDe(x) : undefined
      if (!o || (o.estado !== 'activo' && o.estado !== 'finalizado')) continue
      const ocup = ocupadas('etiquetado')
      const quien = OPERARIAS.find((y) => y.rol === 'operaria' && !ocup.has(y.empleado_id))
      if (quien) accion('etiquetado', x.id, 'iniciar', quien.empleado_id)
    }
    // la operaria va completando el checklist de MP (lote + pesado), de a una
    // (sin MP pendientes no se consume azar: las fabricaciones a mano siguen igual que antes)
    for (const f of fabs) {
      if (f.estado !== 'fabricando') continue
      const m = mpDe(f.id).find((x) => !mpCompleta(x))
      if (m && azar() < 0.3) cargarMp(m.id, `${m.codigo}-${entre(1000, 9999)}`, true)
    }
    equipo()
    encargadaControla()
    // alguna pausa de vez en cuando
    for (const f of fabs) if (f.estado === 'fabricando' && azar() < 0.006) accion('fabricacion', f.id, 'pausar')
    for (const e of envs) {
      if (e.estado !== 'activo' || azar() >= 0.006) continue
      // 072: al pausar, cada una declara lo hecho hasta ahí
      const en = abiertas('envasado', e.id)
      const parte = Math.max(1, Math.round(e.cantidad / 4 / Math.max(1, en.length)))
      accion('envasado', e.id, 'pausar', null, en.map((p) => ({ empleado_id: p.empleado_id, cantidad: parte, unidad: 'u' })))
    }
    // tanques listos: cargar el envasado de lo que falta
    for (const f of fabs) {
      // el granel de stock se envasa solo desde un PDF o a mano: el piloto no lo toca
      if (f.estado !== 'para_envasar' || f.origen === 'stock' || envs.some((e) => e.fabricacion_id === f.id && ABIERTA_TAREA.has(e.estado))) continue
      const falta = f.litros - f.envasado
      if (falta <= 0.5) {
        cerrarSiCorresponde(f)
        continue
      }
      if (azar() > 0.25) continue
      const p = elegir(PRESENTACIONES.filter((x) => x.nombre !== '1kg'))
      const litros = falta > 900 && azar() < 0.5 ? Math.round(falta / 2) : falta
      // todos llevan etiquetado (062); uno de cada dos además nombra una etiqueta del catálogo
      const etiqueta = envs.length % 2 === 0 ? etiquetas[(envs.length / 2) % etiquetas.length].id : null
      insertar('envasados', { fabricacion_id: f.id, presentacion_id: p.id, cantidad: Math.max(1, Math.ceil(litros / p.litros_equiv)), etiqueta_id: etiqueta })
    }
    // tanques libres: nueva orden
    for (const tq of TANQUES) {
      if (fabAbierta(tq.id) || azar() > 0.1) continue
      const litros = Math.round((tq.capacidad_l * (0.55 + azar() * 0.35)) / 50) * 50
      insertar('fabricaciones', { tanque_id: tq.id, producto_id: elegir(PRODUCTOS).id, litros })
    }
    // fraccionado: siempre una o dos en marcha
    const fraccionando = fracs.filter((x) => ABIERTA_TAREA.has(x.estado)).length
    if (fraccionando === 0 || (fraccionando < 2 && azar() < 0.06)) {
      const p = elegir(PRODUCTOS_FRACCIONADO)
      insertar('fraccionados', { producto_id: p.id, presentacion_id: 'dr6', cantidad: entre(8, 24) * 10 })
    }
  }

  function avanzar(minutos: number) {
    for (let i = 0; i < minutos; i++) {
      progreso()
      // con la planta en pausa general el piloto no hace nada (ni pausas, ni controles, ni altas)
      if (autonomo && !pausaAbierta()) piloto()
      t += MIN
    }
  }

  // ---------- vistas ----------
  const visible = (x: Base, terminado: string) => x.estado !== terminado || (x.fin ?? 0) >= t - VENTANA_TERMINADAS

  // jsonb `operarias` de las vistas: quienes están trabajando ahora en la orden.
  const operariasDe = (entidad: EntidadAccion, id: string) =>
    abiertas(entidad, id).map((p) => ({ empleado_id: p.empleado_id, nombre: nombreOperaria(p.empleado_id), desde: p.desde }))
  const nombreEtiqueta = (id: string | null) => etiquetas.find((e) => e.id === id)?.nombre ?? null
  const controlesDe = (fabId: string) => controles.filter((c) => c.fabricacion_id === fabId)
  // control_intento: el que viene (controles hechos + 1); control_rechazo: motivo del último rechazo mientras se retrabaja.
  const estadoControl = (f: Fab) => {
    const hechos = controlesDe(f.id)
    const ultimo = hechos[hechos.length - 1]
    const rechazar = [...eventos].reverse().find((e) => e.entidad === 'fabricacion' && e.entidad_id === f.id && e.accion === 'rechazar')
    const motivo =
      (f.estado === 'fabricando' || f.estado === 'pausada') && ultimo?.resultado === 'rechazado'
        ? ((rechazar?.datos.motivo as string | undefined) ?? null)
        : null
    return { control_intento: hechos.length + 1, control_rechazo: motivo }
  }

  const consumiblesDe = (entidad: 'envasado' | 'fraccionado', id: string) =>
    consumibles.filter((c) => c.entidad === entidad && c.entidad_id === id)

  function vFlujo(): Fila[] {
    const filas: Fila[] = []
    for (const f of fabs) {
      if (f.estado === 'cancelada' || !visible(f, 'finalizada')) continue
      const p = producto(f.producto_id)
      filas.push({
        entidad: 'fabricacion', id: f.id, estado: f.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: codigoTanque(f.tanque_id), presentacion: null, cantidad: null, peso_presentacion: null, litros: f.litros, lote: f.lote,
        descripcion: null, operaria_1: f.operaria, operaria_2: null, listo: true, inicio: iso(f.inicio),
        min_efectivos: f.inicio === null ? null : f.efectivos, corriendo: f.estado === 'fabricando',
        created_at: iso(f.creado), fin: iso(f.fin), fabricacion_id: null, litros_restantes: restante(f),
        operarias: operariasDe('fabricacion', f.id), etiqueta: null, ...estadoControl(f), lote_doc: null, granel_id: null, origen: f.origen,
        orden_cola: f.ordenCola, prioritaria: f.prioritaria, vencimiento: f.vencimiento, asignadas: [], tanque_ocupado: tanqueOcupado(f),
      })
    }
    for (const e of envs) {
      if (e.estado === 'cancelado' || !visible(e, 'finalizado')) continue
      // sin tanque (esperando fabricación): el producto y los litros salen del documento
      const f = fabDeEnv(e)
      const p = producto(granelDe(e))
      const pr = presentacion(e.presentacion_id)
      filas.push({
        entidad: 'envasado', id: e.id, estado: e.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: f ? codigoTanque(f.tanque_id) : null, presentacion: pr.nombre, cantidad: e.cantidad, peso_presentacion: pr.litros_equiv,
        litros: f ? e.cantidad * pr.litros_equiv : e.litros_granel,
        lote: f?.lote ?? null, descripcion: e.descripcion, operaria_1: e.operaria_1, operaria_2: e.operaria_2, listo: f?.estado === 'para_envasar',
        inicio: iso(e.inicio), min_efectivos: e.inicio === null ? null : e.efectivos, corriendo: e.estado === 'activo',
        created_at: iso(e.creado), fin: iso(e.fin), fabricacion_id: f?.id ?? null, litros_restantes: f ? restante(f) : null,
        operarias: operariasDe('envasado', e.id), etiqueta: nombreEtiqueta(e.etiqueta_id),
        control_intento: null, control_rechazo: null, lote_doc: e.lote, granel_id: granelDe(e), origen: null,
        orden_cola: null, prioritaria: false, vencimiento: f?.vencimiento ?? e.vencimiento, asignadas: [], tanque_ocupado: false,
      })
    }
    for (const x of fracs) {
      if (x.estado === 'cancelado' || !visible(x, 'finalizado')) continue
      const p = producto(x.producto_id)
      const pr = presOpc(x.presentacion_id)
      filas.push({
        entidad: 'fraccionado', id: x.id, estado: x.estado, producto: p?.nombre ?? x.descripcion, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: null, presentacion: pr?.nombre ?? null, cantidad: x.cantidad, peso_presentacion: pr?.litros_equiv ?? null, litros: pr ? x.cantidad * pr.litros_equiv : null, lote: x.lote,
        descripcion: x.descripcion, operaria_1: x.operaria, operaria_2: null, listo: true, inicio: iso(x.inicio),
        min_efectivos: x.inicio === null ? null : x.efectivos, corriendo: x.estado === 'activo', created_at: iso(x.creado),
        fin: iso(x.fin), fabricacion_id: null, litros_restantes: null,
        operarias: operariasDe('fraccionado', x.id), etiqueta: nombreEtiqueta(x.etiqueta_id),
        control_intento: null, control_rechazo: null, lote_doc: x.lote, granel_id: null, origen: null,
        orden_cola: null, prioritaria: false, vencimiento: x.vencimiento, asignadas: [], tanque_ocupado: false,
      })
    }
    return filas.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  }

  function vTanques(): Fila[] {
    return TANQUES.map((tq) => {
      const f = contenidoTanque(tq.id)
      const vacio = {
        tanque_id: tq.id, codigo: tq.codigo, capacidad_l: tq.capacidad_l, orden: tq.orden, estado: 'libre',
        fabricacion_id: null, producto_id: null, producto: null, color: null, litros: null, litros_restantes: null, producto_tipo: null,
        envasado_id: null, operaria_id: null, inicio: null,
      }
      if (!f) return vacio
      const p = producto(f.producto_id)
      const abiertos = envs.filter((e) => e.fabricacion_id === f.id && ABIERTA_TAREA.has(e.estado))
      const activo = abiertos.find((e) => e.estado === 'activo')
      const pausado = abiertos.find((e) => e.estado === 'pausado')
      // como v_tanque_estado: el activo, si no el pausado, si no el primero en cola (por creación)
      const enCola = abiertos.filter((e) => e.estado === 'cola').sort((x, y) => x.creado - y.creado)[0]
      const env = activo ?? pausado ?? enCola ?? null
      const estado =
        f.estado !== 'para_envasar' ? f.estado : activo ? 'envasando' : pausado ? 'env_pausado' : abiertos.length ? 'cola_env' : 'para_envasar'
      return {
        ...vacio, estado, fabricacion_id: f.id, producto_id: f.producto_id, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        litros: f.litros, litros_restantes: restante(f), envasado_id: env?.id ?? null,
        operaria_id: env?.operaria_1 ?? f.operaria, inicio: iso(env?.inicio ?? f.inicio),
      }
    })
  }

  function vTareas(): Fila[] {
    const filas: Fila[] = []
    for (const f of fabs) {
      // sin tanque la tablet no la ve (029)
      if (!TAREA_FAB.has(f.estado) || f.tanque_id === null) continue
      const p = producto(f.producto_id)
      const mp = mpDe(f.id)
      filas.push({
        entidad: 'fabricacion', id: f.id, estado: f.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: codigoTanque(f.tanque_id), presentacion: null, cantidad: null, litros: f.litros, lote: f.lote,
        descripcion: null, operaria_1: f.operaria, operaria_2: null, listo: true, inicio: iso(f.inicio),
        min_efectivos: f.inicio === null ? null : f.efectivos, corriendo: f.estado === 'fabricando', created_at: iso(f.creado),
        mp_total: mp.length, mp_completas: mp.filter(mpCompleta).length,
        operarias: operariasDe('fabricacion', f.id), etiqueta: null, vencimiento: f.vencimiento, ...estadoControl(f),
        lote_doc: null, consumibles_total: 0, consumibles_con_lote: 0, vida_util_meses: vidaUtil(f.producto_id),
        orden_cola: f.ordenCola, prioritaria: f.prioritaria, tanque_ocupado: tanqueOcupado(f),
      })
    }
    for (const e of envs) {
      // sin tanque no es tarea de planta
      const f = fabDeEnv(e)
      if (!ABIERTA_TAREA.has(e.estado) || !f || f.tanque_id === null) continue
      const p = producto(f.producto_id)
      const cons = consumiblesDe('envasado', e.id)
      filas.push({
        entidad: 'envasado', id: e.id, estado: e.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: codigoTanque(f.tanque_id), presentacion: presentacion(e.presentacion_id).nombre, cantidad: e.cantidad,
        litros: f.litros, lote: f.lote, descripcion: e.descripcion, operaria_1: e.operaria_1, operaria_2: e.operaria_2,
        listo: f.estado === 'para_envasar', inicio: iso(e.inicio), min_efectivos: e.inicio === null ? null : e.efectivos,
        corriendo: e.estado === 'activo', created_at: iso(e.creado), mp_total: 0, mp_completas: 0,
        operarias: operariasDe('envasado', e.id), etiqueta: nombreEtiqueta(e.etiqueta_id), vencimiento: f.vencimiento ?? e.vencimiento,
        control_intento: null, control_rechazo: null,
        lote_doc: e.lote, consumibles_total: cons.length, consumibles_con_lote: cons.filter((c) => c.lote !== null).length,
        vida_util_meses: vidaUtil(f.producto_id),
        orden_cola: null, prioritaria: false, tanque_ocupado: false,
      })
    }
    for (const x of fracs) {
      if (!ABIERTA_TAREA.has(x.estado)) continue
      const p = producto(x.producto_id)
      const cons = consumiblesDe('fraccionado', x.id)
      filas.push({
        entidad: 'fraccionado', id: x.id, estado: x.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: null, presentacion: presOpc(x.presentacion_id)?.nombre ?? null, cantidad: x.cantidad, litros: null,
        lote: x.lote, descripcion: x.descripcion, operaria_1: x.operaria, operaria_2: null, listo: true, inicio: iso(x.inicio),
        min_efectivos: x.inicio === null ? null : x.efectivos, corriendo: x.estado === 'activo', created_at: iso(x.creado),
        mp_total: 0, mp_completas: 0,
        operarias: operariasDe('fraccionado', x.id), etiqueta: nombreEtiqueta(x.etiqueta_id), vencimiento: x.vencimiento,
        control_intento: null, control_rechazo: null,
        lote_doc: x.lote, consumibles_total: cons.length, consumibles_con_lote: cons.filter((c) => c.lote !== null).length,
        vida_util_meses: vidaUtil(x.producto_id),
        orden_cola: null, prioritaria: false, tanque_ocupado: false,
      })
    }
    return filas
  }

  // Minutos de un tramo sin las pausas de la orden (pausar → reanudar/finalizar/cancelar), como _minutos_participacion.
  function minutosParte(p: Participacion): number {
    const desde = Date.parse(p.desde)
    const hasta = p.hasta === null ? t : Date.parse(p.hasta)
    const evs = eventos.filter((e) => e.entidad === p.entidad && e.entidad_id === p.entidad_id)
    let pausas = 0
    for (const e of evs) {
      if (e.accion !== 'pausar') continue
      const ini = Date.parse(e.at)
      const cierra = evs.find((y) => ['reanudar', 'finalizar', 'cancelar'].includes(y.accion) && Date.parse(y.at) > ini)
      const fin = cierra ? Date.parse(cierra.at) : t
      pausas += Math.max(0, Math.min(hasta, fin) - Math.max(desde, ini))
    }
    return Math.round((Math.max(0, hasta - desde - pausas) / MIN) * 10) / 10
  }
  const participacionesDe = (entidad: EntidadAccion, id: string) =>
    partes
      .filter((p) => p.entidad === entidad && p.entidad_id === id)
      .map((p) => ({
        empleado_id: p.empleado_id, nombre: nombreOperaria(p.empleado_id), desde: p.desde, hasta: p.hasta,
        cantidad: p.cantidad, unidad: p.unidad, cantidad_corregida: p.cantidad_corregida, motivo: p.motivo ?? null, minutos: minutosParte(p),
      }))

  // jsonb `consumibles` de v_historial: con quién cargó el lote y cuándo.
  const consumiblesHistorial = (entidad: 'envasado' | 'fraccionado', id: string) =>
    consumiblesDe(entidad, id).map((c) => ({
      codigo: c.codigo, descripcion: c.descripcion, cantidad: c.cantidad, lote: c.lote,
      cargado_nombre: c.cargado_por ? nombreOperaria(c.cargado_por) : null, cargado_at: c.cargado_at,
    }))

  function vHistorial(): Fila[] {
    const dia = (ms: number) => new Date(ms - 3 * 60 * MIN).toISOString().slice(0, 10) // Montevideo, UTC-3
    const tiempos = (x: Base) => {
      const brutos = x.inicio === null ? null : Math.round(((x.fin ?? t) - x.inicio) / MIN)
      return {
        min_brutos: brutos, min_pausa: brutos === null ? null : Math.max(0, brutos - x.efectivos),
        min_efectivos: x.inicio === null ? null : x.efectivos,
      }
    }
    // Quién registró: el primer evento de la orden con registra_empleado.
    const registro = (entidad: EntidadAccion, id: string) => {
      const e = eventos.find((y) => y.entidad === entidad && y.entidad_id === id && y.registra_empleado)
      return e?.registra_empleado ? nombreOperaria(e.registra_empleado) : null
    }
    // Como _pausas (058): cada pausar hasta el próximo reanudar/finalizar/cancelar; hasta null si sigue.
    const pausasDe = (entidad: EntidadAccion, id: string) => {
      const evs = eventos.filter((y) => y.entidad === entidad && y.entidad_id === id).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      return evs
        .filter((y) => y.accion === 'pausar')
        .map((y) => ({
          desde: y.at,
          hasta: evs.find((z) => ['reanudar', 'finalizar', 'cancelar'].includes(z.accion) && Date.parse(z.at) > Date.parse(y.at))?.at ?? null,
        }))
    }
    const filas: Fila[] = historico.map((h) => ({ ...h, pausas: [] }))
    for (const f of fabs) {
      const p = producto(f.producto_id)
      filas.push({
        entidad: 'fabricacion', id: f.id, estado: f.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null, tanque_codigo: codigoTanque(f.tanque_id),
        presentacion: null, cantidad: null, litros: f.litros, litros_equiv: null, lote: f.lote, descripcion: null,
        operaria_1: f.operaria, operaria_1_nombre: f.operaria ? nombreOperaria(f.operaria) : null, operaria_2: null, operaria_2_nombre: null,
        inicio: iso(f.inicio), fin: iso(f.fin), created_at: iso(f.creado), ...tiempos(f), dia: dia(f.fin ?? f.inicio ?? f.creado),
        participaciones: participacionesDe('fabricacion', f.id), etiqueta: null,
        controles: controlesDe(f.id).map(({ id: _id, fabricacion_id: _f, firmado_por: _p, firmado_empleado: _e, ...c }) => c),
        lote_doc: null, consumibles: [], origen: f.origen, registro: registro('fabricacion', f.id),
        documento_id: null, documento_bloque: null,
        tanque_limpio_nombre: f.tanqueLimpioPor ? nombreOperaria(f.tanqueLimpioPor) : null, tanque_limpio_at: iso(f.tanqueLimpioAt),
        pausas: pausasDe('fabricacion', f.id),
      })
    }
    for (const e of envs) {
      const f = fabDeEnv(e)
      const p = producto(granelDe(e))
      const pr = presentacion(e.presentacion_id)
      filas.push({
        entidad: 'envasado', id: e.id, estado: e.estado, producto: p?.nombre ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null, tanque_codigo: f ? codigoTanque(f.tanque_id) : null,
        presentacion: pr.nombre, cantidad: e.cantidad, litros: e.cantidad * pr.litros_equiv, litros_equiv: pr.litros_equiv, lote: f?.lote ?? null, descripcion: e.descripcion,
        operaria_1: e.operaria_1, operaria_1_nombre: e.operaria_1 ? nombreOperaria(e.operaria_1) : null,
        operaria_2: e.operaria_2, operaria_2_nombre: e.operaria_2 ? nombreOperaria(e.operaria_2) : null,
        inicio: iso(e.inicio), fin: iso(e.fin), created_at: iso(e.creado), ...tiempos(e), dia: dia(e.fin ?? e.inicio ?? e.creado),
        participaciones: participacionesDe('envasado', e.id), etiqueta: nombreEtiqueta(e.etiqueta_id), controles: [],
        lote_doc: e.lote, consumibles: consumiblesHistorial('envasado', e.id), origen: null, registro: registro('envasado', e.id),
        documento_id: null, documento_bloque: null, tanque_limpio_nombre: null, tanque_limpio_at: null,
        pausas: pausasDe('envasado', e.id),
      })
    }
    for (const x of fracs) {
      const p = producto(x.producto_id)
      const pr = presOpc(x.presentacion_id)
      filas.push({
        entidad: 'fraccionado', id: x.id, estado: x.estado, producto: p?.nombre ?? x.descripcion, color: p?.color ?? null, producto_tipo: p?.tipo ?? null, tanque_codigo: null,
        presentacion: pr?.nombre ?? null, cantidad: x.cantidad, litros: pr ? x.cantidad * pr.litros_equiv : null, litros_equiv: pr?.litros_equiv ?? null, lote: x.lote, descripcion: x.descripcion,
        operaria_1: x.operaria, operaria_1_nombre: x.operaria ? nombreOperaria(x.operaria) : null, operaria_2: null, operaria_2_nombre: null,
        inicio: iso(x.inicio), fin: iso(x.fin), created_at: iso(x.creado), ...tiempos(x), dia: dia(x.fin ?? x.inicio ?? x.creado),
        participaciones: participacionesDe('fraccionado', x.id), etiqueta: nombreEtiqueta(x.etiqueta_id), controles: [],
        lote_doc: x.lote, consumibles: consumiblesHistorial('fraccionado', x.id), origen: null, registro: registro('fraccionado', x.id),
        documento_id: null, documento_bloque: null, tanque_limpio_nombre: null, tanque_limpio_at: null,
        pausas: pausasDe('fraccionado', x.id),
      })
    }
    // Etiquetados (058): producto, tanque y lote de la orden de origen, como la fila del origen; sin litros.
    for (const x of etqs) {
      const o = origenDe(x)
      const env = x.origen_entidad === 'envasado' ? (o as Env | undefined) : undefined
      const frac = x.origen_entidad === 'fraccionado' ? (o as Frac | undefined) : undefined
      const fab = env ? fabDeEnv(env) : undefined
      const p = producto(env ? granelDe(env) : (frac?.producto_id ?? null))
      const pr = presOpc(x.presentacion_id) ?? (env ? presentacion(env.presentacion_id) : presOpc(frac?.presentacion_id ?? null))
      filas.push({
        entidad: 'etiquetado', id: x.id, estado: x.estado, producto: p?.nombre ?? frac?.descripcion ?? null, color: p?.color ?? null, producto_tipo: p?.tipo ?? null,
        tanque_codigo: fab ? codigoTanque(fab.tanque_id) : null,
        presentacion: pr?.nombre ?? null, cantidad: x.cantidad, litros: null, litros_equiv: null,
        lote: env ? (fab?.lote ?? null) : (frac?.lote ?? null), descripcion: null,
        operaria_1: x.operaria, operaria_1_nombre: x.operaria ? nombreOperaria(x.operaria) : null, operaria_2: null, operaria_2_nombre: null,
        inicio: iso(x.inicio), fin: iso(x.fin), created_at: iso(x.creado), ...tiempos(x), dia: dia(x.fin ?? x.inicio ?? x.creado),
        participaciones: participacionesDe('etiquetado', x.id), etiqueta: nombreEtiqueta(x.etiqueta_id), controles: [],
        lote_doc: env ? env.lote : (frac?.lote ?? null), consumibles: [], origen: null, registro: registro('etiquetado', x.id),
        documento_id: null, documento_bloque: null, tanque_limpio_nombre: null, tanque_limpio_at: null,
        pausas: pausasDe('etiquetado', x.id),
      })
    }
    return filas
  }

  // Como la vista v_etiquetados (056): datos de la orden de origen; las terminadas, hasta 2 días.
  function vEtiquetados(): Fila[] {
    const filas: Fila[] = []
    for (const x of etqs) {
      if (!ABIERTA_TAREA.has(x.estado) && !(x.estado === 'finalizado' && (x.fin ?? 0) >= t - 2 * 24 * 60 * MIN)) continue
      const o = origenDe(x)
      const env = x.origen_entidad === 'envasado' ? (o as Env | undefined) : undefined
      const frac = x.origen_entidad === 'fraccionado' ? (o as Frac | undefined) : undefined
      const p = producto(env ? granelDe(env) : (frac?.producto_id ?? null))
      const ps = participacionesDe('etiquetado', x.id)
      const nombreProd = p?.nombre ?? frac?.descripcion ?? null
      const nombrePres = presOpc(x.presentacion_id)?.nombre ?? null
      // como la 062: sin etiqueta, «producto · presentación»
      const etiqueta = nombreEtiqueta(x.etiqueta_id) ?? ([nombreProd, nombrePres].filter(Boolean).join(' · ') || 'Etiquetado')
      filas.push({
        id: x.id, estado: x.estado, origen_entidad: x.origen_entidad, origen_id: x.origen_id, etiqueta,
        producto: nombreProd, color: p?.color ?? null, presentacion: nombrePres,
        lote: env ? (env.lote ?? fabDeEnv(env)?.lote ?? null) : (frac?.lote ?? null), cantidad: x.cantidad,
        hecho: ps.filter((y) => y.hasta !== null).reduce((s, y) => s + (y.cantidad_corregida ?? y.cantidad ?? 0), 0),
        inicio: iso(x.inicio), fin: iso(x.fin), created_at: iso(x.creado), min_efectivos: x.inicio === null ? null : x.efectivos,
        corriendo: x.estado === 'activo', operarias: operariasDe('etiquetado', x.id), asignadas: [], participaciones: ps,
      })
    }
    return filas
  }

  function consultar(tabla: string): Fila[] {
    switch (tabla) {
      case 'v_flujo':
        return vFlujo()
      case 'v_tanque_estado':
        return vTanques()
      case 'v_tareas':
        return vTareas()
      case 'v_historial':
        return vHistorial()
      case 'etiquetas':
        return etiquetas.map((e) => ({ ...e }))
      case 'participaciones':
        return partes.map((p) => ({ ...p }))
      case 'controles':
        return controles.map((c) => ({ ...c }))
      case 'consumibles':
        return consumibles.map((c) => ({ ...c }))
      case 'fraccionados':
        return fracs.map((x) => ({
          id: x.id, lote: x.lote, codigo: x.codigo, estado: x.estado, producto_id: x.producto_id, presentacion_id: x.presentacion_id,
          cantidad: x.cantidad, etiqueta_id: x.etiqueta_id, vencimiento: x.vencimiento,
        }))
      case 'etiquetados':
        return etqs.map((x) => ({
          id: x.id, origen_entidad: x.origen_entidad, origen_id: x.origen_id, etiqueta_id: x.etiqueta_id, presentacion_id: x.presentacion_id,
          cantidad: x.cantidad, estado: x.estado, operaria_id: x.operaria, inicio: iso(x.inicio), fin: iso(x.fin), created_at: iso(x.creado),
        }))
      case 'fabricacion_mp':
        return mps.map((m) => ({ ...m }))
      case 'fabricaciones':
        return fabs.map((f) => ({
          id: f.id, tanque_id: f.tanque_id, producto_id: f.producto_id, litros: f.litros, lote: f.lote, estado: f.estado,
          operaria_id: f.operaria, vencimiento: f.vencimiento, fecha_formula: f.fecha_formula, created_at: iso(f.creado), origen: f.origen,
          prioritaria: f.prioritaria, orden_cola: f.ordenCola,
        }))
      case 'v_operarias':
        return OPERARIAS.map((o) => ({ ...o, foto_url: null, activo: true }))
      case 'v_nombres_operarias':
        return OPERARIAS.map((o) => ({ empleado_id: o.empleado_id, nombre: o.nombre }))
      case 'productos':
        return [...PRODUCTOS, ...PRODUCTOS_FRACCIONADO, GRANEL_DOCUMENTO].map((p) => ({
          ...p, codigo: codigos.get(p.id) ?? null, litros_hora_std: null, vida_util_meses: vidaUtil(p.id), activo: true,
        }))
      case 'presentaciones':
        return PRESENTACIONES.map((p) => ({ ...p, activo: true }))
      case 'tanques':
        return TANQUES.map((x) => ({ ...x, activo: true }))
      case 'v_tiempos_estandar':
        return [
          ...PRODUCTOS.map((p) => ({ entidad: 'fabricacion', clave: p.nombre, velocidad: LITROS_FAB_POR_MIN, muestras: 12, litros_hora_std: null })),
          ...PRESENTACIONES.map((p) => ({ entidad: 'envasado', clave: p.nombre, velocidad: LITROS_ENV_POR_MIN / p.litros_equiv, muestras: 12, litros_hora_std: null })),
        ]
      case 'eventos':
        return eventos.map((e) => ({ ...e }))
      case 'pausas_generales':
        return pausas.map((p) => ({ ...p, inicio: iso(p.inicio), fin: iso(p.fin) }))
      case 'pausa_general_ordenes':
        return pausaOrdenes.map((g) => ({ ...g, operarias: [...g.operarias] }))
      case 'envasados':
        return envs.map((e) => ({
          id: e.id, fabricacion_id: e.fabricacion_id, presentacion_id: e.presentacion_id, cantidad: e.cantidad, estado: e.estado, etiqueta_id: e.etiqueta_id,
          granel_id: e.granel_id, lote: e.lote, codigo: e.codigo, descripcion: e.descripcion, litros_granel: e.litros_granel,
          vencimiento: e.vencimiento,
          presentaciones: { litros_equiv: presentacion(e.presentacion_id).litros_equiv },
        }))
      case 'v_etiquetados':
        return vEtiquetados()
      default:
        return []
    }
  }

  // Estado inicial: casi todos los tanques con una orden, y la planta "calentada" unas horas.
  if (autonomo) {
    // T-03 arranca siempre con un polvo, para que se vea la bolsa ziplock.
    const polvos = PRODUCTOS.filter((p) => p.tipo === 'polvo')
    // Granel de stock listo para envasar: lo que sugiere el tanque al subir el PDF de envasado de la demo.
    crearGranelStock({ tanque_id: GRANEL_DOCUMENTO.tanque_id, producto_id: GRANEL_DOCUMENTO.id, litros: GRANEL_DOCUMENTO.litros, lote: GRANEL_DOCUMENTO.lote })
    TANQUES.forEach((tq, i) => {
      if (fabAbierta(tq.id)) return
      const forzado = i === 2
      if (forzado || azar() < 0.85) {
        const litros = Math.round((tq.capacidad_l * (0.55 + azar() * 0.35)) / 50) * 50
        insertar('fabricaciones', { tanque_id: tq.id, producto_id: elegir(forzado ? polvos : PRODUCTOS).id, litros })
      }
    })
    avanzar(calentar)
    // Siempre arranca con alguna fabricación esperando control (para que se vea el estado desde el primer cuadro).
    if (!fabs.some((f) => f.estado === 'en_control')) {
      const f = fabs.find((x) => x.estado === 'fabricando' && mpFaltan(x.id) === 0) ?? fabs.find((x) => x.estado === 'cola')
      if (f) {
        if (f.estado === 'cola') accion('fabricacion', f.id, 'iniciar')
        accion('fabricacion', f.id, 'finalizar')
      }
    }
  }

  return {
    ahora: () => t, avanzar, consultar, accion, insertar, crearFormula, cargarMp, agregarMp, quitarMp, corregirCantidad, setVencimiento, setVencimientoOrden,
    usuarios: () => [{ ...ENCARGADA }],
    registrarControl,
    liberadoras: () => [{ id: ENCARGADA.id, nombre: ENCARGADA.nombre }],
    crearGranelStock, crearEnvasadoDocumento, crearFraccionadoDocumento, cargarConsumible, editarEnvasado,
    pausaGeneral, arranqueGeneral, asignarTanque, ordenarCola, verificarTanqueLimpio,
  }
}
