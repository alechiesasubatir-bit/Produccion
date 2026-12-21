import type { FilaHistorial } from './historial'
import { cantidadEfectiva, type Participacion } from './participaciones'
import { unidadDeProducto } from './unidades'

// Productividad por operaria, mes a mes, en la misma producción (mismo producto; en envasado, misma presentación).
// Cada tramo de una operaria en una orden (participación) trae lo que declaró y sus minutos efectivos
// (sin las pausas de la orden): la tasa es cantidad / hora. Así se compara a cada una consigo misma y con el
// equipo sin mezclar productos que van a distinto ritmo.

// Fabricación (064): se mide por tiempo efectivo. `cantidad` son fabricaciones, `porProduccion` los minutos por
// fabricación (lo que se muestra) y `porHora` las fabricaciones por hora, sin redondear: así comparar, ordenar y
// las flechas siguen con «más es mejor» (tardar menos sube).
export type Celda = { cantidad: number; minutos: number; tramos: number; porHora: number | null; porProduccion?: number | null }
export type FilaProductividad = {
  empleadoId: string
  nombre: string
  meses: (Celda | null)[]
  /** Mes a mes: % de cada mes contra el anterior (null si falta alguno de los dos). */
  variaciones: (number | null)[]
  /** Último mes: % contra la tasa del equipo en ese mes. */
  vsEquipoPct: number | null
}
export type GrupoProductividad = {
  clave: string
  entidad: FilaHistorial['entidad']
  titulo: string
  /** «L/h», «kg/h» o «u/h». */
  unidad: string
  equipo: (Celda | null)[]
  filas: FilaProductividad[]
}

/** Tramos de menos de esto no cuentan: una entrada y salida al toque da tasas absurdas. */
export const MINUTOS_MINIMOS = 5

const mesDe = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Montevideo' }).slice(0, 7)

/** Los `n` meses (YYYY-MM) que terminan en el mes de `hasta` (YYYY-MM-DD), del más viejo al más nuevo. */
export function mesesHasta(hasta: string, n: number): string[] {
  const [a, m] = hasta.split('-').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1))
    return d.toISOString().slice(0, 7)
  })
}

/** Del 1.º del primer mes al último día del último (para cargar el historial). */
export function rangoDeMeses(meses: string[]): { desde: string; hasta: string } {
  const [a, m] = meses[meses.length - 1].split('-').map(Number)
  return { desde: `${meses[0]}-01`, hasta: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) }
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** «nov 26». */
export const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`

const redondear = (n: number) => Math.round(n * 10) / 10
const pct = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : Math.round(((a - b) / b) * 100))
const tasa = (c: Celda | null) => c?.porHora ?? null

function sumar(c: Celda | null, cantidad: number, minutos: number, porTiempo = false): Celda {
  const n = c ?? { cantidad: 0, minutos: 0, tramos: 0, porHora: null }
  n.cantidad += cantidad
  n.minutos += minutos
  n.tramos += 1
  const porHora = n.minutos > 0 ? (n.cantidad / n.minutos) * 60 : null
  n.porHora = porTiempo || porHora === null ? porHora : redondear(porHora)
  if (porTiempo) n.porProduccion = n.cantidad > 0 ? Math.round(n.minutos / n.cantidad) : null
  return n
}

/** «2:30 h»: el tiempo por fabricación (064). */
export const horasMinutos = (min: number) => {
  const m = Math.round(min)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`
}

/** Lo que se exporta de una celda: minutos por fabricación (064) o la tasa por hora. */
export const valorCelda = (c: Celda | null | undefined): number | null => (c ? (c.porProduccion ?? c.porHora) : null)

/** Unidad de los grupos de fabricación: se muestra el tiempo efectivo por fabricación (064). */
export const POR_FABRICACION = 'por fabricación'

// Fabricación terminada de fabricar (las en curso darían tiempos a medias).
const FAB_EN_CURSO = ['cola', 'fabricando', 'pausada', 'cancelada']

type Aporte = {
  clave: string
  entidad: FilaHistorial['entidad']
  titulo: string
  unidad: string
  desde: string
  porTiempo: boolean
  /** A quién se le suma; null: solo al equipo. */
  persona: { id: string; nombre: string } | null
  /** Lo que suma al equipo; null: nada (en fabricación, el equipo cuenta una vez por orden). */
  equipo: { cantidad: number; minutos: number } | null
  propio: { cantidad: number; minutos: number } | null
}

/**
 * Lo que suma cada orden. Envasado, fraccionado y etiquetado: cada tramo, a la operaria y al equipo.
 * Fabricación (064): a cada fabricante sus minutos en la orden como una fabricación; al equipo, el tiempo
 * efectivo de la orden (o, si no está, la suma de los tramos) como una fabricación.
 */
function* aportes(filas: FilaHistorial[]): Generator<Aporte> {
  for (const f of filas) {
    if (f.entidad !== 'fabricacion') continue
    if (f.origen === 'stock' || FAB_EN_CURSO.includes(f.estado)) continue
    const tramos = (f.participaciones ?? []).filter((p) => p.hasta !== null && p.minutos >= MINUTOS_MINIMOS)
    if (tramos.length === 0) continue
    const { clave: base, titulo } = produccion(f)
    const comun = { clave: `${base}|${POR_FABRICACION}`, entidad: f.entidad, titulo, unidad: POR_FABRICACION, desde: tramos[0].desde, porTiempo: true }
    const porPersona = new Map<string, { nombre: string; minutos: number }>()
    for (const p of tramos) {
      const o = porPersona.get(p.empleado_id) ?? { nombre: p.nombre, minutos: 0 }
      o.minutos += p.minutos
      porPersona.set(p.empleado_id, o)
    }
    const total = tramos.reduce((s, p) => s + p.minutos, 0)
    yield { ...comun, persona: null, equipo: { cantidad: 1, minutos: f.min_efectivos ?? total }, propio: null }
    for (const [id, o] of porPersona) yield { ...comun, persona: { id, nombre: o.nombre }, equipo: null, propio: { cantidad: 1, minutos: o.minutos } }
  }
  for (const { clave, entidad, titulo, unidad, cantidad, p } of tramosDeProduccion(filas)) {
    const c = { cantidad, minutos: p.minutos }
    yield { clave, entidad, titulo, unidad, desde: p.desde, porTiempo: false, persona: { id: p.empleado_id, nombre: p.nombre }, equipo: c, propio: c }
  }
}

function produccion(f: FilaHistorial): { clave: string; titulo: string } {
  // El etiquetado se mide en un solo grupo: etiquetar va al mismo ritmo sea cual sea el producto.
  if (f.entidad === 'etiquetado') return { clave: 'etiquetado', titulo: 'Etiquetado' }
  const producto = f.producto ?? f.descripcion ?? '?'
  if (f.entidad === 'fabricacion') return { clave: `fabricacion|${producto}`, titulo: `Fabricación · ${producto}` }
  if (f.entidad === 'envasado')
    return { clave: `envasado|${producto}|${f.presentacion ?? ''}`, titulo: `Envasado · ${producto} ${f.presentacion ?? ''}`.trim() }
  const nombre = f.descripcion ?? producto
  return { clave: `fraccionado|${nombre}`, titulo: `Fraccionado · ${nombre}` }
}

type TramoProduccion = { clave: string; entidad: FilaHistorial['entidad']; titulo: string; unidad: string; cantidad: number; p: Participacion }

/** Cada tramo cerrado y válido de las filas, ya con su producción (clave/título/unidad) y su cantidad en esa unidad. */
function* tramosDeProduccion(filas: FilaHistorial[]): Generator<TramoProduccion> {
  for (const f of filas) {
    if (f.estado === 'cancelada' || f.estado === 'cancelado') continue
    // la fabricación se mide por tiempo (064): va por aportes()
    if (f.entidad === 'fabricacion') continue
    // Envasado: en unidades de la presentación si se sabe cuántos litros lleva cada una.
    const porUnidad = f.entidad === 'envasado' && f.litros_equiv && f.litros_equiv > 0 ? f.litros_equiv : null
    for (const p of f.participaciones ?? []) {
      const c = cantidadEfectiva(p)
      if (p.hasta === null || c === null || c <= 0 || p.minutos < MINUTOS_MINIMOS) continue
      const unidadProducto = unidadDeProducto(f.producto_tipo)
      // El etiquetado (058) se declara en unidades; lo que no esté en u no entra.
      const unidadTramo = p.unidad ?? (f.entidad === 'etiquetado' ? 'u' : unidadProducto)
      if (f.entidad === 'etiquetado' && unidadTramo !== 'u') continue
      // Desde la 032 envasado y fraccionado ya se declaran en unidades; lo viejo en L se pasa a u si se puede.
      const declaradoEnU = unidadTramo === 'u'
      const enUnidades = declaradoEnU || (porUnidad !== null && unidadTramo === unidadProducto)
      const unidad = enUnidades ? 'u/h' : `${unidadTramo}/h`
      const { clave: base, titulo } = produccion(f)
      const cantidad = declaradoEnU ? c : enUnidades ? c / (porUnidad as number) : c
      yield { clave: `${base}|${unidad}`, entidad: f.entidad, titulo, unidad, cantidad, p }
    }
  }
}

export function productividadMensual(filas: FilaHistorial[], meses: string[]): GrupoProductividad[] {
  const indice = new Map(meses.map((m, i) => [m, i]))
  const grupos = new Map<
    string,
    { base: Omit<GrupoProductividad, 'equipo' | 'filas'>; equipo: (Celda | null)[]; personas: Map<string, { nombre: string; meses: (Celda | null)[] }> }
  >()

  for (const { clave, entidad, titulo, unidad, desde, porTiempo, persona, equipo, propio } of aportes(filas)) {
    const i = indice.get(mesDe(desde))
    if (i === undefined) continue
    const g = grupos.get(clave) ?? { base: { clave, entidad, titulo, unidad }, equipo: meses.map(() => null), personas: new Map() }
    if (equipo) g.equipo[i] = sumar(g.equipo[i], equipo.cantidad, equipo.minutos, porTiempo)
    if (persona && propio) {
      const o = g.personas.get(persona.id) ?? { nombre: persona.nombre, meses: meses.map(() => null) }
      o.meses[i] = sumar(o.meses[i], propio.cantidad, propio.minutos, porTiempo)
      g.personas.set(persona.id, o)
    }
    grupos.set(clave, g)
  }

  const ultimo = meses.length - 1
  return [...grupos.values()]
    .map(({ base, equipo, personas }) => ({
      ...base,
      equipo,
      filas: [...personas.entries()]
        .map(([empleadoId, o]) => ({
          empleadoId,
          nombre: o.nombre,
          meses: o.meses,
          variaciones: o.meses.map((c, i) => (i === 0 ? null : pct(tasa(c), tasa(o.meses[i - 1])))),
          vsEquipoPct: pct(tasa(o.meses[ultimo]), tasa(equipo[ultimo])),
        }))
        // Las del último mes primero, de la más rápida a la más lenta; después el resto por nombre.
        .sort((a, b) => (tasa(b.meses[ultimo]) ?? -1) - (tasa(a.meses[ultimo]) ?? -1) || a.nombre.localeCompare(b.nombre)),
    }))
    .sort((a, b) => b.equipo.reduce((s, c) => s + (c?.tramos ?? 0), 0) - a.equipo.reduce((s, c) => s + (c?.tramos ?? 0), 0))
}

/** Menos de esto en un mes: el número sirve de referencia, no para sacar conclusiones. */
export const MINUTOS_CONFIABLES = 60

export type RankingOperaria = {
  empleadoId: string
  nombre: string
  /** % contra el equipo en el último mes, promediado por las horas de cada producción. */
  pct: number
  minutos: number
  producciones: number
}

export type ResumenProductividad = {
  /** Horas medidas en el último mes y en el anterior (todas las producciones). */
  horas: number
  horasAntes: number
  /** Producciones con datos en el último mes. */
  producciones: number
  operarias: number
  /** Operaria × producción que subieron / bajaron más de 5 % contra el mes anterior (con datos suficientes). */
  mejoraron: number
  empeoraron: number
  ranking: RankingOperaria[]
}

const confiable = (c: Celda | null) => !!c && c.minutos >= MINUTOS_CONFIABLES

/**
 * Lo que se lee de un vistazo arriba de las tablas. El ranking compara a cada operaria con el equipo
 * en cada producción y lo promedia por horas: así no se mezclan productos que van a distinto ritmo.
 */
export function resumenProductividad(grupos: GrupoProductividad[], meses: string[]): ResumenProductividad {
  const u = meses.length - 1
  let minutos = 0
  let minutosAntes = 0
  let producciones = 0
  let mejoraron = 0
  let empeoraron = 0
  const personas = new Map<string, { nombre: string; suma: number; minutos: number; producciones: number }>()
  const activas = new Set<string>()

  for (const g of grupos) {
    minutos += g.equipo[u]?.minutos ?? 0
    minutosAntes += g.equipo[u - 1]?.minutos ?? 0
    if (g.equipo[u]) producciones++
    for (const f of g.filas) {
      const c = f.meses[u]
      if (c) activas.add(f.empleadoId)
      const v = f.variaciones[u]
      if (v !== null && confiable(c) && confiable(f.meses[u - 1] ?? null)) {
        if (v > 5) mejoraron++
        else if (v < -5) empeoraron++
      }
      if (f.vsEquipoPct === null || !confiable(c)) continue
      const p = personas.get(f.empleadoId) ?? { nombre: f.nombre, suma: 0, minutos: 0, producciones: 0 }
      p.suma += f.vsEquipoPct * c!.minutos
      p.minutos += c!.minutos
      p.producciones++
      personas.set(f.empleadoId, p)
    }
  }

  return {
    horas: Math.round(minutos / 6) / 10,
    horasAntes: Math.round(minutosAntes / 6) / 10,
    producciones,
    operarias: activas.size,
    mejoraron,
    empeoraron,
    ranking: [...personas.entries()]
      .map(([empleadoId, p]) => ({ empleadoId, nombre: p.nombre, pct: Math.round(p.suma / p.minutos), minutos: p.minutos, producciones: p.producciones }))
      .sort((a, b) => b.pct - a.pct || a.nombre.localeCompare(b.nombre)),
  }
}

export type Periodo = { desde: string; hasta: string }
export type FilaComparada = {
  empleadoId: string
  nombre: string
  a: Celda | null
  b: Celda | null
  /** Tasa de A contra la del equipo en A. */
  vsEquipoPct: number | null
  /** B contra A (null si falta alguno). */
  variacionPct: number | null
  pocaMuestra: boolean
}
export type GrupoComparado = {
  clave: string
  entidad: FilaHistorial['entidad']
  titulo: string
  unidad: string
  equipoA: Celda | null
  equipoB: Celda | null
  filas: FilaComparada[]
}

const diaDe = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Montevideo' })
const enPeriodo = (dia: string, p: Periodo) => dia >= p.desde && dia <= p.hasta

/**
 * Compara operarias entre un período A y, opcionalmente, un período B. El equipo cuenta a todas las operarias;
 * `operarias` solo decide qué filas y qué producciones se muestran.
 */
export function productividadComparada(filas: FilaHistorial[], a: Periodo, b: Periodo | null, operarias: string[] | null): GrupoComparado[] {
  type Persona = { nombre: string; a: Celda | null; b: Celda | null }
  const grupos = new Map<string, { base: Omit<GrupoComparado, 'equipoA' | 'equipoB' | 'filas'>; equipoA: Celda | null; equipoB: Celda | null; personas: Map<string, Persona> }>()

  for (const { clave, entidad, titulo, unidad, desde, porTiempo, persona, equipo, propio } of aportes(filas)) {
    const dia = diaDe(desde)
    const enA = enPeriodo(dia, a)
    const enB = !!b && enPeriodo(dia, b)
    if (!enA && !enB) continue
    const g = grupos.get(clave) ?? { base: { clave, entidad, titulo, unidad }, equipoA: null, equipoB: null, personas: new Map() }
    if (equipo && enA) g.equipoA = sumar(g.equipoA, equipo.cantidad, equipo.minutos, porTiempo)
    if (equipo && enB) g.equipoB = sumar(g.equipoB, equipo.cantidad, equipo.minutos, porTiempo)
    if (persona && propio) {
      const o = g.personas.get(persona.id) ?? { nombre: persona.nombre, a: null, b: null }
      if (enA) o.a = sumar(o.a, propio.cantidad, propio.minutos, porTiempo)
      if (enB) o.b = sumar(o.b, propio.cantidad, propio.minutos, porTiempo)
      g.personas.set(persona.id, o)
    }
    grupos.set(clave, g)
  }

  const elegidas = operarias ? new Set(operarias) : null
  return [...grupos.values()]
    .map(({ base, equipoA, equipoB, personas }) => ({
      ...base,
      equipoA,
      equipoB,
      filas: [...personas.entries()]
        .filter(([id]) => !elegidas || elegidas.has(id))
        .map(([empleadoId, o]): FilaComparada => ({
          empleadoId,
          nombre: o.nombre,
          a: o.a,
          b: o.b,
          vsEquipoPct: pct(tasa(o.a), tasa(equipoA)),
          variacionPct: pct(tasa(o.b), tasa(o.a)),
          pocaMuestra: (!!o.a && o.a.minutos < MINUTOS_CONFIABLES) || (!!b && !!o.b && o.b.minutos < MINUTOS_CONFIABLES),
        }))
        .sort((x, y) => (tasa(y.a) ?? -1) - (tasa(x.a) ?? -1) || x.nombre.localeCompare(y.nombre)),
    }))
    .filter((g) => g.filas.length > 0)
    .sort((x, y) => (y.equipoA?.tramos ?? 0) + (y.equipoB?.tramos ?? 0) - (x.equipoA?.tramos ?? 0) - (x.equipoB?.tramos ?? 0))
}
