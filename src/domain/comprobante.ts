// Comprobante de Producción (034): qué dato va en qué lugar del PDF original. Puro: recibe los
// fragmentos de pdf.js del original y los datos de la orden, devuelve qué escribir y dónde. La
// posición sale de los rótulos del propio PDF; un rótulo que no está manda su dato a Observaciones.
import { agruparPorFila, bloquesDePagina, RE_CODIGO, RE_GRANEL, RE_LOTE_HEADER, type Fragmento } from './formulaPdf'

export type Escritura = { pagina: number; x: number; y: number; texto: string; tamano: number }
export type ControlComprobante = {
  ph: number | null
  densidad: number | null
  viscosidad: number | null
  perfumeOk: boolean | null
  perfumeComentario: string | null
  visualOk: boolean | null
  visualComentario: string | null
  observaciones: string | null
  firmante: string | null
  fecha: string // ISO
}
export type OrdenComprobante = {
  entidad: 'fabricacion' | 'envasado' | 'fraccionado'
  id: string
  bloque: number | null
  terminada: boolean
  fin: string | null
  producto: string
  presentacion: string | null
  cantidad: number | null
  litros: number | null
  lote: string | null
  loteGranel: string | null
  vencimiento: string | null // YYYY-MM-DD
  tanque: string | null
  tanqueLimpio: { nombre: string; at: string } | null
  mp: { codigo: string; descripcion?: string; cantidad?: number; lote: string | null; sinLote: boolean; pesado: boolean }[]
  participaciones: { nombre: string; cantidad: number | null; unidad: 'L' | 'kg' | 'u' | null }[]
  control: ControlComprobante | null
  rechazos: { motivo: string; fecha: string }[]
}
export type DatosComprobante = {
  tipo: 'formula' | 'envasado' | 'sin_pdf'
  lote: string | null
  fecha: string | null
  cargadoPor: string | null
  cargadoAt: string | null
  ordenes: OrdenComprobante[]
}
export type PlanComprobante = {
  /** Sobre el original (vacío sin PDF). Incluye las líneas de Observaciones ya ubicadas. */
  escrituras: Escritura[]
  /** Las líneas de Observaciones (partidas y recortadas a su espacio). */
  observaciones: string[]
  pie: string
  estado: { terminadas: number; total: number }
}

const TAMANO = 9
const INTERLINEA = 11
const MAX_CARACTERES = 95
const MARGEN_INFERIOR = 40
const TOLERANCIA_Y = 2

// ---------- formato ----------
const TZ = 'America/Montevideo'
const parte = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-UY', { timeZone: TZ, hour12: false, ...o }).format(new Date(iso))
const fechaCorta = (iso: string) => parte(iso, { day: '2-digit', month: '2-digit' }) // 21/10
const hora = (iso: string) => parte(iso, { hour: '2-digit', minute: '2-digit' }) // 08:30
const fechaLarga = (iso: string) => parte(iso, { day: '2-digit', month: '2-digit', year: 'numeric' }) // 21/10/2026
const fechaHora = (iso: string) => `${fechaLarga(iso)} ${hora(iso)}`
const diaMes = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` // YYYY-MM-DD → dd/mm/aaaa
const num = (n: number) => new Intl.NumberFormat('es-UY', { maximumFractionDigits: 3, useGrouping: false }).format(n)
const okNo = (v: boolean | null) => (v === null ? '—' : v ? 'OK' : 'No OK')
// Ancho aproximado de un texto en Helvetica 9 (alcanza para no pisar el rótulo).
const ancho = (s: string) => s.length * 4.4

export function partirLineas(texto: string, maxCaracteres: number): string[] {
  const lineas: string[] = []
  let actual = ''
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    const candidata = actual ? `${actual} ${palabra}` : palabra
    if (candidata.length <= maxCaracteres) actual = candidata
    else {
      if (actual) lineas.push(actual)
      actual = palabra.length > maxCaracteres ? palabra.slice(0, maxCaracteres) : palabra
    }
  }
  if (actual) lineas.push(actual)
  return lineas
}

// ---------- lectura del original ----------
type Renglon = { codigo: string; conParentesis: boolean; y: number }
type OrdenPdf = { pagina: number; fragmentos: Fragmento[]; renglones: Renglon[] }

const RE_CANTIDAD = /^\(?[\d,]+\.\d+\)?$/
const buscar = (fr: Fragmento[], re: RegExp) => fr.find((f) => re.test(f.str.trim()))

function renglonesDe(bloque: Fragmento[]): Renglon[] {
  const codigoHeader = buscar(bloque, /^C.digo/i)
  if (!codigoHeader) return []
  const filas = agruparPorFila(bloque.filter((f) => f.y < codigoHeader.y - TOLERANCIA_Y).sort((a, b) => b.y - a.y))
  const renglones: Renglon[] = []
  for (const fila of filas) {
    const cod = fila.find((f) => RE_CODIGO.test(f.str.trim()) && Math.abs(f.x - codigoHeader.x) <= 10)
    const cant = fila.find((f) => RE_CANTIDAD.test(f.str.trim()))
    if (cod && cant) renglones.push({ codigo: cod.str.trim(), conParentesis: cant.str.trim().startsWith('('), y: cod.y })
  }
  return renglones
}

/** Las órdenes del PDF en el mismo orden que leerFormulas / leerEnvasados (documento_bloque). */
function ordenesDelPdf(fr: Fragmento[], tipo: 'formula' | 'envasado'): OrdenPdf[] {
  const ordenes: OrdenPdf[] = []
  const paginas = [...new Set(fr.map((f) => f.pagina))].sort((a, b) => a - b)
  for (const pagina of paginas) {
    for (const bloque of bloquesDePagina(fr.filter((f) => f.pagina === pagina))) {
      const renglones = renglonesDe(bloque)
      if (!renglones.length || !buscar(bloque, RE_LOTE_HEADER)) continue
      const esFormula = renglones.some((r) => RE_GRANEL.test(r.codigo) && !r.conParentesis)
      if (tipo === 'formula') {
        if (esFormula) ordenes.push({ pagina, fragmentos: bloque, renglones })
        continue
      }
      if (esFormula || !renglones.some((r) => !r.conParentesis)) continue
      // envasado: cada producto terminado (sin paréntesis) cierra una orden con lo que lo precede
      let grupo: Renglon[] = []
      for (const r of renglones) {
        grupo.push(r)
        if (!r.conParentesis) {
          ordenes.push({ pagina, fragmentos: bloque, renglones: grupo })
          grupo = []
        }
      }
    }
  }
  return ordenes
}

// ---------- textos ----------
function lineaControl(c: ControlComprobante): string {
  const partes = [
    c.ph !== null ? `pH ${num(c.ph)}` : null,
    c.densidad !== null ? `Densidad ${num(c.densidad)}` : null,
    `Perfume ${okNo(c.perfumeOk)}`,
    `Visual ${okNo(c.visualOk)}`,
    c.firmante ? `Controló ${c.firmante} el ${fechaHora(c.fecha)}` : null,
  ]
  return partes.filter(Boolean).join(' · ')
}

function extrasDeFabricacion(o: OrdenComprobante): string[] {
  const t: string[] = []
  const c = o.control
  if (c?.viscosidad != null) t.push(`Viscosidad: ${num(c.viscosidad)}`)
  if (c?.perfumeComentario) t.push(`Perfume: ${c.perfumeComentario}`)
  if (c?.visualComentario) t.push(`Visual: ${c.visualComentario}`)
  if (c?.observaciones) t.push(`Control: ${c.observaciones}`)
  for (const r of o.rechazos) t.push(`Rechazo ${fechaCorta(r.fecha)} ${hora(r.fecha)}: ${r.motivo}`)
  for (const p of o.participaciones) if (p.cantidad !== null) t.push(`${p.nombre} dejó la fabricación: ${num(p.cantidad)} ${p.unidad ?? 'L'}`)
  return t
}

function lineaEnvasado(o: OrdenComprobante): string {
  if (!o.terminada) return `${o.producto}: pendiente`
  const conCantidad = o.participaciones.filter((p) => p.cantidad !== null)
  const total = conCantidad.reduce((s, p) => s + (p.cantidad ?? 0), 0)
  const quienes = conCantidad.map((p) => `${p.nombre} ${num(p.cantidad ?? 0)} ${p.unidad ?? 'u'}`).join(' · ')
  const partes = [`${o.producto}: ${num(total)} u`, quienes || null, o.fin ? `terminado ${fechaCorta(o.fin)} ${hora(o.fin)}` : null]
  return partes.filter(Boolean).join(' — ')
}

const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))]
const tanqueLimpioTexto = (t: { nombre: string; at: string }) => `Sí · ${t.nombre} · ${fechaCorta(t.at)} ${hora(t.at)}`

/** Observaciones sin ubicar (para la plantilla sin PDF y como base del original). */
export function textoObservaciones(d: DatosComprobante): string[] {
  return planInterno(null, d).observacionesTexto
}

// ---------- plan ----------
function planInterno(fr: Fragmento[] | null, d: DatosComprobante) {
  const escrituras: Escritura[] = []
  const obs: string[] = []
  const tipoPdf = d.tipo === 'sin_pdf' || !fr ? null : d.tipo
  const ordenesPdf = tipoPdf && fr ? ordenesDelPdf(fr, tipoPdf) : []
  const primera = ordenesPdf[0]
  const todos = fr ?? []
  const pagina = primera?.pagina ?? 1
  const enPagina = todos.filter((f) => f.pagina === pagina)
  // en puntos enteros: los PDF traen decimales y medio punto no se ve
  const escribir = (x: number, y: number, texto: string, pag = pagina) =>
    escrituras.push({ pagina: pag, x: Math.round(x), y: Math.round(y), texto, tamano: TAMANO })
  // a la derecha de un rótulo (misma línea), o debajo de él
  const derechaDe = (re: RegExp, texto: string, fragmentos = enPagina): boolean => {
    const r = buscar(fragmentos, re)
    if (!r) return false
    escribir(r.x + ancho(r.str.trim()) + 6, r.y, texto)
    return true
  }
  const sobreLinea = (r: Fragmento | undefined, prefijo: string, texto: string): boolean => {
    if (!r) return false
    escribir(r.x + ancho(prefijo) + 4, r.y + 2, texto)
    return true
  }

  const columna = (fragmentos: Fragmento[], re: RegExp) => {
    const codigoHeader = buscar(fragmentos, /^C.digo/i)
    return fragmentos.find((f) => re.test(f.str.trim()) && codigoHeader && Math.abs(f.y - codigoHeader.y) <= TOLERANCIA_Y)
  }
  const ubicada = (o: OrdenComprobante) => (o.bloque !== null && tipoPdf ? ordenesPdf[o.bloque] : undefined)

  // vencimiento (uno para el comprobante; si difieren, cada orden en Observaciones)
  const vencimientos = unicos(d.ordenes.map((o) => o.vencimiento))
  const venc = buscar(enPagina, /^VENCIMIENTO/i)
  if (vencimientos.length === 1) {
    if (tipoPdf && venc) escribir(venc.x, venc.y - 12, diaMes(vencimientos[0]))
    else obs.push(`Vencimiento: ${diaMes(vencimientos[0])}`)
  } else if (vencimientos.length > 1) {
    for (const o of d.ordenes) if (o.vencimiento) obs.push(`${o.producto}: vence ${diaMes(o.vencimiento)}`)
  }

  // tabla: lote y pesado de cada renglón
  for (const o of d.ordenes) {
    const u = ubicada(o)
    if (!u) continue
    const colLote = columna(u.fragmentos, /^Lote$/i)
    const colPesado = columna(u.fragmentos, /^Pesado$/i)
    for (const r of u.renglones) {
      if (RE_GRANEL.test(r.codigo) && !r.conParentesis) {
        if (colLote && o.lote) escribir(colLote.x, r.y, o.lote, u.pagina)
      } else if (RE_GRANEL.test(r.codigo)) {
        if (colLote && o.loteGranel) escribir(colLote.x, r.y, o.loteGranel, u.pagina)
      } else {
        const mp = o.mp.find((m) => m.codigo === r.codigo)
        if (!mp) continue
        const lote = mp.sinLote ? 'Sin lote' : mp.lote
        if (colLote && lote) escribir(colLote.x, r.y, lote, u.pagina)
        if (colPesado && mp.pesado) escribir(colPesado.x, r.y, 'Sí', u.pagina)
      }
    }
  }

  // tanque destinado y tanque limpio
  const tanques = unicos(d.ordenes.map((o) => o.tanque))
  if (tanques.length && !(tipoPdf && derechaDe(/^Tanque destinado/i, tanques.join(', ')))) obs.push(`Tanque: ${tanques.join(', ')}`)
  const limpios = unicos(d.ordenes.map((o) => (o.tanqueLimpio ? tanqueLimpioTexto(o.tanqueLimpio) : null)))
  if (limpios.length && !(tipoPdf && derechaDe(/^Verificaci.n de Tanque Limpio/i, limpios.join(' / ')))) {
    obs.push(`Tanque limpio: ${limpios.join(' / ')}`)
  }

  // elaborado y control (fabricación)
  const fabs = d.ordenes.filter((o) => o.entidad === 'fabricacion')
  const nombres = unicos(fabs.flatMap((o) => o.participaciones.map((p) => p.nombre)))
  if (nombres.length && !(tipoPdf && sobreLinea(buscar(enPagina, /^Nombre:/i), 'Nombre:', nombres.join(' · ')))) {
    obs.push(`Elaboró: ${nombres.join(' · ')}`)
  }
  for (const o of d.ordenes) {
    const c = o.control
    if (!c) continue
    const controlado = buscar(enPagina, /^Controlado/i)
    const debajo = controlado ? enPagina.filter((f) => f.y < controlado.y).sort((a, b) => b.y - a.y) : []
    const enPdf =
      tipoPdf &&
      buscar(enPagina, /^pH$/i) &&
      controlado &&
      buscar(debajo, /^Firma:/i)
    if (enPdf) {
      if (c.ph !== null) derechaDe(/^pH$/i, num(c.ph))
      if (c.densidad !== null) derechaDe(/^Densidad$/i, num(c.densidad))
      derechaDe(/^Perfume$/i, okNo(c.perfumeOk))
      derechaDe(/^Visual$/i, okNo(c.visualOk))
      if (c.firmante) sobreLinea(buscar(debajo, /^Firma:/i), 'Firma:', c.firmante)
      sobreLinea(buscar(debajo, /^Fecha:/i), 'Fecha:', fechaHora(c.fecha))
    } else obs.push(lineaControl(c))
  }

  // observaciones propias de cada orden
  for (const o of d.ordenes) {
    if (o.entidad === 'fabricacion') obs.push(...extrasDeFabricacion(o))
    else obs.push(lineaEnvasado(o))
  }

  // ubicación de Observaciones: desde su rótulo hacia abajo, hasta el rótulo siguiente
  let lineas = obs.flatMap((t) => partirLineas(t, MAX_CARACTERES))
  const rotulo = tipoPdf ? buscar(enPagina, /^Observaciones/i) : undefined
  if (rotulo) {
    const debajo = enPagina.filter((f) => f.y < rotulo.y - TOLERANCIA_Y).map((f) => f.y)
    const tope = debajo.length ? Math.max(...debajo) + 12 : MARGEN_INFERIOR
    const entran = Math.max(1, Math.floor((rotulo.y - 14 - tope) / INTERLINEA) + 1)
    if (lineas.length > entran) {
      lineas = lineas.slice(0, entran)
      const ultima = lineas[entran - 1]
      lineas[entran - 1] = `${ultima.slice(0, MAX_CARACTERES - 1)}…`
    }
    lineas.forEach((l, i) => escribir(rotulo.x, rotulo.y - 14 - i * INTERLINEA, l))
  }
  return { escrituras: tipoPdf ? escrituras : [], observaciones: lineas, observacionesTexto: obs }
}

export function planComprobante(fr: Fragmento[] | null, d: DatosComprobante, generadoAt: Date): PlanComprobante {
  const { escrituras, observaciones } = planInterno(fr, d)
  const carga =
    d.tipo === 'sin_pdf'
      ? 'Cargado a mano'
      : `Cargado${d.cargadoPor ? ` por ${d.cargadoPor}` : ''}${d.cargadoAt ? ` el ${fechaLarga(d.cargadoAt)}` : ''}`
  return {
    escrituras,
    observaciones,
    pie: `${carga} · Comprobante generado el ${fechaHora(generadoAt.toISOString())}`,
    estado: { terminadas: d.ordenes.filter((o) => o.terminada).length, total: d.ordenes.length },
  }
}
