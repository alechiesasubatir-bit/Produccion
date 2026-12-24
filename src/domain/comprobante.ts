// Comprobante de Producción (034): qué dato va en qué lugar del PDF original. Puro: recibe los
// fragmentos de pdf.js del original y los datos de la orden, devuelve qué escribir y dónde. La
// posición sale de los rótulos del propio PDF; un rótulo que no está manda su dato a Observaciones.
import { bloquesDe, esCierre } from './envasadoPdf'
import { faltanConsumibles, totalesConsumibles, type RenglonSM } from './sobranteMerma'
import { agruparPorFila, bloquesDePagina, leerBloque, leerCabecera, leerRenglones, RE_CODIGO, RE_GRANEL, type Fragmento } from './formulaPdf'

export type Escritura = { pagina: number; x: number; y: number; texto: string; tamano: number }
/** Un trazo recto del original (en coordenadas del PDF): de él salen las casillas en blanco. */
export type Segmento = { pagina: number; x1: number; y1: number; x2: number; y2: number }
export type Caja = { x0: number; y0: number; x1: number; y1: number }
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
  /** Imagen de la firma de quien liberó (037); null en las liberaciones viejas o si no se pudo bajar. */
  firma?: { bytes: Uint8Array; tipo: 'jpg' | 'png' } | null
}

/** Dónde va la imagen de la firma sobre el original (rectángulo con la base en `y`). */
export type LugarFirma = { pagina: number; x: number; y: number; ancho: number; alto: number; ordenId: string }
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
  /** Sobrante y merma de envasados y fraccionados (042). */
  sobranteMerma?: RenglonSM[]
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
  /** Lo que no tuvo lugar en el papel (sin rótulo «Observaciones» o porque no entró): va en una hoja anexa. */
  anexo: string[]
  /** Firmas de liberación a dibujar sobre el original (037). */
  firmas?: LugarFirma[]
  pie: string
  estado: { terminadas: number; total: number }
  /** Hoja «Sobrante / Merma» al final (042); null si ninguna orden tiene renglones. */
  hojaSM?: LineaHoja[] | null
}
/** Una línea de la hoja Sobrante / Merma: texto o tres columnas (código / artículo / cantidad). */
export type LineaHoja = { texto: string; negrita?: boolean; columnas?: [string, string, string] }

const TAMANO = 9
const INTERLINEA = 11
const MAX_CARACTERES = 95
const MARGEN_INFERIOR = 40
const TOLERANCIA_Y = 2
const ANCHO_PAGINA = 595

// ---------- formato ----------
const TZ = 'America/Montevideo'
const parte = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-UY', { timeZone: TZ, hour12: false, ...o }).format(new Date(iso))
// día y mes siempre con dos cifras (Intl en es-UY da «4/12» sin el año, aunque se pida 2-digit)
const dos = (iso: string, o: Intl.DateTimeFormatOptions) => parte(iso, o).padStart(2, '0')
const fechaCorta = (iso: string) => `${dos(iso, { day: 'numeric' })}/${dos(iso, { month: 'numeric' })}` // 04/12
const hora = (iso: string) => parte(iso, { hour: '2-digit', minute: '2-digit' }) // 08:30
const fechaLarga = (iso: string) => parte(iso, { day: '2-digit', month: '2-digit', year: 'numeric' }) // 21/10/2026
const fechaHora = (iso: string) => `${fechaLarga(iso)} ${hora(iso)}`
const diaMes = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` // YYYY-MM-DD → dd/mm/aaaa
const num = (n: number) => new Intl.NumberFormat('es-UY', { maximumFractionDigits: 3, useGrouping: false }).format(n)
const okNo = (v: boolean | null) => (v === null ? '—' : v ? 'OK' : 'No OK')
// Anchos de Helvetica (AFM, milésimas del tamaño) para ASCII 32–126: con esto se sabe cuánto ocupa un
// texto sin cargar la fuente. Las letras acentuadas miden como su base.
const AFM =
  '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,' +
  '1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,' +
  '333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'
const ANCHOS = AFM.split(',').map(Number)
const OTROS: Record<string, number> = { '·': 278, '…': 1000, '—': 1000, '–': 556, 'º': 365, 'ª': 370, '°': 400 }
const anchoLetra = (c: string): number => {
  const k = c.charCodeAt(0)
  if (k >= 32 && k <= 126) return ANCHOS[k - 32]
  if (OTROS[c] !== undefined) return OTROS[c]
  const base = c.normalize('NFD')[0]
  return base !== c && base.charCodeAt(0) <= 126 ? anchoLetra(base) : 556
}
/** Ancho en puntos de un texto en Helvetica a ese tamaño. */
export const anchoTexto = (s: string, tamano: number) => ([...s].reduce((a, c) => a + anchoLetra(c), 0) * tamano) / 1000
const TAMANO_ROTULO = 10
const tamanoDe = (f: Fragmento) => f.tamano ?? TAMANO_ROTULO
const finDe = (f: Fragmento) => f.x + (f.ancho ?? anchoTexto(f.str.trim(), tamanoDe(f)))
// lo de antes, para los PDF sin casillas: ancho del texto que se escribe, a 9
const anchoA9 = (s: string) => anchoTexto(s, TAMANO)

// ---------- casillas del original ----------
const TOL = 0.8
const esVertical = (s: Segmento) => Math.abs(s.x1 - s.x2) < TOL && Math.abs(s.y1 - s.y2) >= 4
const esHorizontal = (s: Segmento) => Math.abs(s.y1 - s.y2) < TOL && Math.abs(s.x1 - s.x2) >= 4
const entre = (v: number, a: number, b: number) => v >= Math.min(a, b) - TOL && v <= Math.max(a, b) + TOL

/** Las casillas cerradas de una fila: entre dos verticales que cruzan `y`, con una horizontal arriba y otra abajo.
 * Solo cuentan las casillas cuyo borde izquierdo está en [desde, hasta] (el derecho puede quedar más allá).
 * Devuelve de izquierda a derecha. */
export function casillasEnFila(segs: Segmento[], pagina: number, y: number, desde: number, hasta: number): Caja[] {
  const delaPagina = segs.filter((s) => s.pagina === pagina)
  const xs: number[] = []
  for (const s of delaPagina) {
    if (!esVertical(s) || !entre(y, s.y1, s.y2) || s.x1 < desde) continue
    if (!xs.some((x) => Math.abs(x - s.x1) < 1.2)) xs.push(s.x1)
  }
  xs.sort((a, b) => a - b)
  const horizontales = delaPagina.filter(esHorizontal)
  const borde = (x: number, arriba: boolean) => {
    const ys = horizontales
      .filter((h) => entre(x, h.x1, h.x2) && (arriba ? h.y1 > y : h.y1 < y) && Math.abs(h.y1 - y) < 30)
      .map((h) => h.y1)
    return ys.length ? (arriba ? Math.min(...ys) : Math.max(...ys)) : null
  }
  const cajas: Caja[] = []
  for (let i = 0; i + 1 < xs.length; i++) {
    const [a, b] = [xs[i], xs[i + 1]]
    if (a > hasta) break
    if (b - a < 6 || b - a > 220) continue
    // cerrada: el techo y el piso tienen que cruzar toda la casilla (no una línea suelta de al lado)
    const techo = borde(a + 1.5, true)
    const piso = borde(a + 1.5, false)
    if (techo === null || piso === null || borde(b - 1.5, true) !== techo || borde(b - 1.5, false) !== piso) continue
    cajas.push({ x0: a, x1: b, y0: piso, y1: techo })
  }
  return cajas
}

/** Las casillas pegadas una a la otra desde la primera (una casilla partida en varias, como la del lote). */
const contiguas = (cajas: Caja[]): Caja[] => {
  const out: Caja[] = []
  for (const c of cajas) {
    if (out.length && Math.abs(c.x0 - out[out.length - 1].x1) > 1.2) break
    out.push(c)
  }
  return out
}

/** La casilla en blanco que sigue a un rótulo, en su misma línea (puede venir partida en varias). */
export function casillaDerechaDe(segs: Segmento[], r: Fragmento): Caja[] {
  const fin = finDe(r)
  return contiguas(casillasEnFila(segs, r.pagina, r.y + 3, fin - 6, fin + 70).filter((c) => c.x0 >= fin - 6))
}

/** Escribe un texto dentro de una casilla: centrado en alto, achicado para que entre y, si hace falta y hay
 * alto, en dos renglones. Nunca se sale de la casilla (en último caso se recorta con «…»). */
export function encajar(
  c: Caja,
  texto: string,
  o: { tamano?: number; minimo?: number; centrar?: boolean; margen?: number } = {},
): { x: number; y: number; texto: string; tamano: number }[] {
  const tamano = o.tamano ?? TAMANO
  const minimo = o.minimo ?? 5.5
  const margen = o.margen ?? 2.5
  const ancho = c.x1 - c.x0 - 2 * margen
  const alto = c.y1 - c.y0
  const entra = (t: string, tam: number) => anchoTexto(t, tam) <= ancho + 0.01
  const tamParaAncho = (t: string) => Math.min(tamano, (tamano * ancho) / Math.max(anchoTexto(t, tamano), 0.01))
  let lineas = [texto]
  let tam = Math.max(minimo, tamParaAncho(texto))
  // en dos renglones solo si en uno quedaría demasiado chico y en dos entra en alto
  if (tam < tamano * 0.75) {
    // se corta en un « · » si hay (y el separador no queda colgando); si no, entre palabras
    const sep = texto.includes(' · ') ? ' · ' : ' '
    const partes = texto.split(sep)
    let mejor: { l: string[]; t: number } | null = null
    for (let k = 1; k < partes.length; k++) {
      const l = [partes.slice(0, k).join(sep), partes.slice(k).join(sep)]
      const t = Math.min(tamParaAncho(l[0]), tamParaAncho(l[1]), (alto - 5) / 2.1)
      if (!mejor || t > mejor.t) mejor = { l, t }
    }
    if (mejor && mejor.t > tam + 0.3 && mejor.t >= minimo) {
      lineas = mejor.l
      tam = mejor.t
    }
  }
  tam = Math.min(tam, lineas.length === 1 ? (alto - 2) / 0.95 : (alto - 5) / 2.1)
  // si aun así no entra, se recorta
  lineas = lineas.map((l) => {
    if (entra(l, tam)) return l
    let r = l
    while (r.length > 1 && !entra(`${r}…`, tam)) r = r.slice(0, -1)
    return `${r.trimEnd()}…`
  })
  const paso = tam * 1.1
  const cap = tam * 0.72
  const centro = (c.y0 + c.y1) / 2
  const r1 = (v: number) => Math.round(v * 10) / 10
  return lineas.map((l, i) => {
    const y = centro - cap / 2 + ((lineas.length - 1) / 2 - i) * paso
    const x = o.centrar ? (c.x0 + c.x1 - anchoTexto(l, tam)) / 2 : c.x0 + margen
    return { x: r1(x), y: r1(y), texto: l, tamano: r1(tam) }
  })
}

/** Un código en una casilla partida en cuadritos: una letra por cuadrito. Si sobran hasta 3 letras, las
 * últimas van juntas (más chicas) en el último cuadrito; si sobran más, todo junto en la casilla entera. */
function enCuadritos(cajas: Caja[], texto: string) {
  const letras = [...texto.trim()]
  const n = cajas.length
  if (n > 1 && letras.length <= n + 2) {
    const cada = letras.length <= n ? letras : [...letras.slice(0, n - 1), letras.slice(n - 1).join('')]
    return cada.flatMap((l, i) => (l.trim() ? encajar(cajas[i], l, { centrar: true, margen: 0.5 }) : []))
  }
  const toda = { x0: cajas[0].x0, x1: cajas[cajas.length - 1].x1, y0: cajas[0].y0, y1: cajas[0].y1 }
  return encajar(toda, texto)
}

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
type Renglon = { codigo: string; conParentesis: boolean; cantidad: number; y: number }
/** Una orden del PDF: su página, los fragmentos de su comprobante (para los rótulos) y sus renglones. */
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
    if (cod && cant)
      renglones.push({
        codigo: cod.str.trim(),
        conParentesis: cant.str.trim().startsWith('('),
        cantidad: Number(cant.str.replace(/[(),\s]/g, '')),
        y: cod.y,
      })
  }
  return renglones
}

/** Las órdenes del PDF con el MISMO criterio que leerFormulas / leerEnvasados (de ahí sale documento_bloque):
 * qué bloque cuenta y cuántas órdenes trae lo deciden ellos; acá solo se ubican los renglones. Si la ubicación
 * no coincide con esa lectura, la orden queda sin renglones (sus datos van a Observaciones). */
function ordenesDelPdf(fr: Fragmento[], tipo: 'formula' | 'envasado'): OrdenPdf[] {
  const ordenes: OrdenPdf[] = []
  const paginas = [...new Set(fr.map((f) => f.pagina))].sort((a, b) => a - b)
  for (const pagina of paginas) {
    for (const bloque of bloquesDePagina(fr.filter((f) => f.pagina === pagina))) {
      if (tipo === 'formula') {
        if (leerBloque(bloque)) ordenes.push({ pagina, fragmentos: bloque, renglones: renglonesDe(bloque) })
        continue
      }
      const pares = leerCabecera(bloque) ? leerRenglones(bloque) : null
      if (!pares) continue
      const esFormula = pares.some((p) => RE_GRANEL.test(p.codigo) && !p.conParentesis)
      if (esFormula || !pares.some(esCierre)) continue
      const leidas = bloquesDe(pares)
      const esperadas = leidas.length
      // cada producto terminado (sin paréntesis) cierra una orden con lo que lo precede
      const grupos: Renglon[][] = []
      let grupo: Renglon[] = []
      for (const r of renglonesDe(bloque)) {
        grupo.push(r)
        if (esCierre(r)) {
          grupos.push(grupo)
          grupo = []
        }
      }
      // cada grupo ubicado tiene que cerrar con el mismo producto que leyó el alta; si no, sin renglones
      for (let k = 0; k < esperadas; k++) {
        const g = grupos[k]
        const coincide = grupos.length === esperadas && g && g[g.length - 1].codigo === leidas[k].producto.codigo
        ordenes.push({ pagina, fragmentos: bloque, renglones: coincide ? g : [] })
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

const mpTexto = (m: OrdenComprobante['mp'][number], lote: boolean, pesado: boolean) => {
  const partes = [lote ? (m.sinLote ? 'sin lote' : m.lote ? `lote ${m.lote}` : null) : null, pesado && m.pesado ? 'pesado' : null].filter(Boolean)
  return partes.length ? `MP ${m.codigo}: ${partes.join(', ')}` : null
}

const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))]
const tanqueLimpioTexto = (t: { nombre: string; at: string }) => `Sí · ${t.nombre} · ${fechaCorta(t.at)} ${hora(t.at)}`

/** Observaciones sin ubicar (para la plantilla sin PDF). */
export function textoObservaciones(d: DatosComprobante): string[] {
  return planInterno(null, d).observaciones
}

// ---------- plan ----------
type Grupo = { pagina: number; fragmentos: Fragmento[]; ordenes: OrdenComprobante[]; ubicadas: Map<OrdenComprobante, OrdenPdf> }

function planInterno(fr: Fragmento[] | null, d: DatosComprobante, segs: Segmento[] = []) {
  const escrituras: Escritura[] = []
  const firmas: LugarFirma[] = []
  const tipoPdf = d.tipo === 'sin_pdf' || !fr ? null : d.tipo
  const ordenesPdf = tipoPdf && fr ? ordenesDelPdf(fr, tipoPdf) : []

  // Cada comprobante del PDF (bloque con su «LOTE Nº») se completa con sus propias órdenes y rótulos.
  const grupos: Grupo[] = []
  const sueltas: OrdenComprobante[] = []
  for (const o of d.ordenes) {
    const u = o.bloque !== null ? ordenesPdf[o.bloque] : undefined
    if (!u) {
      sueltas.push(o)
      continue
    }
    let g = grupos.find((x) => x.fragmentos === u.fragmentos)
    if (!g) grupos.push((g = { pagina: u.pagina, fragmentos: u.fragmentos, ordenes: [], ubicadas: new Map() }))
    g.ordenes.push(o)
    g.ubicadas.set(o, u)
  }
  // las órdenes sin lugar en el PDF (o sin PDF) se cuentan en el primer comprobante, o solas
  if (grupos.length === 0) grupos.push({ pagina: 1, fragmentos: [], ordenes: sueltas, ubicadas: new Map() })
  else grupos[0].ordenes.push(...sueltas)

  const todas: string[] = []
  const anexo: string[] = []
  for (const g of grupos) {
    const obs: string[] = []
    const fr2 = tipoPdf ? g.fragmentos : []
    const escribir = (x: number, y: number, texto: string) =>
      escrituras.push({ pagina: g.pagina, x: Math.round(x), y: Math.round(y), texto, tamano: TAMANO })
    const enCaja = (partes: { x: number; y: number; texto: string; tamano: number }[]) =>
      partes.forEach((p) => escrituras.push({ pagina: g.pagina, ...p }))
    // en la casilla en blanco que sigue al rótulo; sin casilla, a su derecha si entra en la página; si no, a Observaciones
    const derechaDe = (re: RegExp, texto: string, fragmentos = fr2): boolean => {
      const r = buscar(fragmentos, re)
      if (!r) return false
      const cajas = casillaDerechaDe(segs, r)
      if (cajas.length) {
        const toda = { ...cajas[0], x1: cajas[cajas.length - 1].x1 }
        enCaja(encajar(toda, texto))
        return true
      }
      const x = finDe(r) + 6
      if (x + anchoA9(texto) > ANCHO_PAGINA - 20) return false
      escribir(x, r.y, texto)
      return true
    }
    // sobre la raya de «Nombre:____»: entre el fin del rótulo y el fin de la raya, achicado si hace falta
    const sobreLinea = (r: Fragmento | undefined, prefijo: string, texto: string): boolean => {
      if (!r) return false
      const tam = tamanoDe(r)
      const x0 = r.x + anchoTexto(prefijo, tam) + 2
      const x1 = finDe(r)
      if (x1 - x0 < 20) return false
      const [p] = encajar({ x0, x1, y0: r.y, y1: r.y + 12 }, texto, { margen: 1 })
      escrituras.push({ pagina: g.pagina, x: p.x, y: Math.round(r.y + 2), texto: p.texto, tamano: p.tamano })
      return true
    }
    const columna = (re: RegExp) => {
      const codigoHeader = buscar(fr2, /^C.digo/i)
      return codigoHeader ? fr2.find((f) => re.test(f.str.trim()) && Math.abs(f.y - codigoHeader.y) <= TOLERANCIA_Y) : undefined
    }

    // vencimiento del comprobante (si sus órdenes difieren, cada una en Observaciones)
    const vencimientos = unicos(g.ordenes.map((o) => o.vencimiento))
    const venc = buscar(fr2, /^VENCIMIENTO/i)
    if (vencimientos.length === 1) {
      const fecha = diaMes(vencimientos[0])
      const cajas = venc ? casillaDerechaDe(segs, venc) : []
      // la casilla viene partida en día | mes | año
      if (cajas.length === 3) fecha.split('/').forEach((parte, i) => enCaja(encajar(cajas[i], parte, { centrar: true, margen: 1 })))
      else if (cajas.length) enCaja(encajar({ ...cajas[0], x1: cajas[cajas.length - 1].x1 }, fecha, { centrar: true }))
      else if (venc) escribir(venc.x, venc.y - 12, fecha)
      else obs.push(`Vencimiento: ${fecha}`)
    } else if (vencimientos.length > 1) {
      for (const o of g.ordenes) if (o.vencimiento) obs.push(`${o.producto}: vence ${diaMes(o.vencimiento)}`)
    }

    // tabla: lote y pesado de cada renglón; lo que no tiene columna o renglón, a Observaciones
    const colLote = columna(/^Lote$/i)
    const colPesado = columna(/^Pesado$/i)
    const colDeposito = columna(/^Dep.sito$/i)
    // las casillas del renglón: los cuadritos del lote (desde un poco antes del título hasta «Pesado») y la de pesado
    const cuadritosLote = (y: number) =>
      colLote ? contiguas(casillasEnFila(segs, g.pagina, y + 3, colLote.x - 30, (colPesado?.x ?? colLote.x + 140) - 2)) : []
    const casillaPesado = (y: number) =>
      colPesado ? casillasEnFila(segs, g.pagina, y + 3, colPesado.x - 10, colDeposito ? colDeposito.x : colPesado.x + 60)[0] : undefined
    const escribirLote = (y: number, texto: string) => {
      const cajas = cuadritosLote(y)
      if (cajas.length) enCaja(enCuadritos(cajas, texto))
      else escribir(colLote!.x, y, texto)
    }
    const escribirPesado = (y: number) => {
      const c = casillaPesado(y)
      if (c) enCaja(encajar(c, 'Sí', { centrar: true }))
      else escribir(colPesado!.x, y, 'Sí')
    }
    for (const o of g.ordenes) {
      const renglones = g.ubicadas.get(o)?.renglones ?? []
      const granel = renglones.find((r) => RE_GRANEL.test(r.codigo) && !r.conParentesis)
      const granelEnv = renglones.find((r) => RE_GRANEL.test(r.codigo) && r.conParentesis)
      if (o.entidad === 'fabricacion' && o.lote && tipoPdf) {
        if (granel && colLote) escribirLote(granel.y, o.lote)
      }
      if (o.entidad === 'envasado' && o.loteGranel) {
        if (granelEnv && colLote) escribirLote(granelEnv.y, o.loteGranel)
        else obs.push(`${o.producto}: granel lote ${o.loteGranel}`)
      }
      for (const m of o.mp) {
        const r = renglones.find((x) => x.codigo === m.codigo && x.conParentesis)
        const lote = m.sinLote ? 'Sin lote' : m.lote
        const loteEscrito = !!(r && colLote && lote)
        const pesadoEscrito = !!(r && colPesado && m.pesado)
        if (loteEscrito) escribirLote(r!.y, lote!)
        if (pesadoEscrito) escribirPesado(r!.y)
        const resto = mpTexto(m, !loteEscrito, !pesadoEscrito)
        if (resto) obs.push(resto)
      }
    }

    // tanque destinado y tanque limpio
    const tanques = unicos(g.ordenes.map((o) => o.tanque))
    if (tanques.length && !derechaDe(/^Tanque destinado/i, tanques.join(', '))) obs.push(`Tanque: ${tanques.join(', ')}`)
    const limpios = unicos(g.ordenes.map((o) => (o.tanqueLimpio ? tanqueLimpioTexto(o.tanqueLimpio) : null)))
    if (limpios.length && !derechaDe(/^Verificaci.n de Tanque Limpio/i, limpios.join(' / '))) obs.push(`Tanque limpio: ${limpios.join(' / ')}`)

    // elaborado y control (fabricación)
    const fabs = g.ordenes.filter((o) => o.entidad === 'fabricacion')
    const nombres = unicos(fabs.flatMap((o) => o.participaciones.map((p) => p.nombre)))
    if (nombres.length && !sobreLinea(buscar(fr2, /^Nombre:/i), 'Nombre:', nombres.join(' · '))) obs.push(`Elaboró: ${nombres.join(' · ')}`)
    // un solo control por comprobante en el papel; si hay más de uno (o no hay rótulos), a Observaciones
    const controles = g.ordenes.filter((o) => o.control)
    const controlado = buscar(fr2, /^Controlado/i)
    const debajo = controlado ? fr2.filter((f) => f.y < controlado.y).sort((a, b) => b.y - a.y) : []
    const hayRotulos = !!(buscar(fr2, /^pH$/i) && controlado && buscar(debajo, /^Firma:/i))
    for (const o of controles) {
      const c = o.control!
      if (hayRotulos && controles.length === 1) {
        if (c.ph !== null) derechaDe(/^pH$/i, num(c.ph))
        if (c.densidad !== null) derechaDe(/^Densidad$/i, num(c.densidad))
        derechaDe(/^Perfume$/i, okNo(c.perfumeOk))
        derechaDe(/^Visual$/i, okNo(c.visualOk))
        const raya = buscar(debajo, /^Firma:/i)
        const x0 = raya ? raya.x + anchoTexto('Firma:', tamanoDe(raya)) + 2 : 0
        // sin raya escrita (o muy corta) no hay dónde poner la imagen: el nombre, como antes
        const ancho = raya ? Math.min(finDe(raya) - x0, 140) : 0
        if (c.firma && raya && ancho >= 20) {
          // la imagen sobre la raya y el nombre chico debajo (037)
          firmas.push({ pagina: g.pagina, x: x0, y: raya.y - 1, ancho, alto: 16, ordenId: o.id })
          if (c.firmante) escrituras.push({ pagina: g.pagina, x: x0, y: Math.round(raya.y - 8), texto: c.firmante, tamano: 6 })
        } else if (c.firmante && !sobreLinea(raya, 'Firma:', c.firmante)) obs.push(`Controló: ${c.firmante}`)
        sobreLinea(buscar(debajo, /^Fecha:/i), 'Fecha:', fechaHora(c.fecha))
      } else obs.push(`${controles.length > 1 ? `${o.producto} — ` : ''}${lineaControl(c)}`)
    }

    // observaciones propias de cada orden
    for (const o of g.ordenes) {
      if (o.entidad === 'fabricacion') obs.push(...extrasDeFabricacion(o))
      else obs.push(lineaEnvasado(o))
    }
    if (g.ordenes.some((o) => o.sobranteMerma?.length)) obs.push('Ver hoja Sobrante / Merma')

    // ubicación: desde «Observaciones» hacia abajo hasta el rótulo siguiente; lo que no entra, a la hoja anexa
    let lineas = obs.flatMap((t) => partirLineas(t, MAX_CARACTERES))
    const rotulo = tipoPdf ? buscar(fr2, /^Observaciones/i) : undefined
    if (tipoPdf && !rotulo) {
      anexo.push(...lineas)
      lineas = []
    } else if (rotulo) {
      const bajo = fr2.filter((f) => f.y < rotulo.y - TOLERANCIA_Y).map((f) => f.y)
      const tope = bajo.length ? Math.max(...bajo) + 12 : MARGEN_INFERIOR
      const entran = Math.max(1, Math.floor((rotulo.y - 14 - tope) / INTERLINEA) + 1)
      if (lineas.length > entran) {
        const visibles = lineas.slice(0, entran - 1)
        visibles.push('Sigue en la hoja anexa…')
        anexo.push(...lineas.slice(entran - 1))
        lineas = visibles
      }
      lineas.forEach((l, i) => escribir(rotulo.x, rotulo.y - 14 - i * INTERLINEA, l))
    }
    todas.push(...lineas)
  }
  return { escrituras: tipoPdf ? escrituras : [], firmas: tipoPdf ? firmas : [], observaciones: todas, anexo }
}

const ETIQUETA_SM = { sobrante: 'Sobrante', merma: 'Merma' } as const

/** La hoja «Sobrante / Merma» (042): por orden sus renglones, y al final los consumibles totales y lo que falta. */
export function hojaSobranteMerma(d: DatosComprobante): LineaHoja[] | null {
  const conSM = d.ordenes.filter((o) => o.sobranteMerma?.length)
  if (conSM.length === 0) return null
  const h: LineaHoja[] = []
  for (const o of conSM) {
    // `producto` ya trae la presentación cuando viene de la base («Pino 5 L»)
    const nombre = o.presentacion && !o.producto.endsWith(o.presentacion) ? `${o.producto} ${o.presentacion}` : o.producto
    h.push({ texto: `Lote ${o.lote ?? '—'} · ${nombre}`, negrita: true })
    for (const tipo of ['sobrante', 'merma'] as const) {
      const rs = o.sobranteMerma!.filter((r) => r.tipo === tipo)
      if (rs.length === 0) continue
      h.push({ texto: ETIQUETA_SM[tipo], negrita: true })
      for (const r of rs) h.push({ texto: '', columnas: [r.articulo_codigo, r.descripcion, num(r.unidades)] })
    }
  }
  const todos = conSM.flatMap((o) => o.sobranteMerma!)
  const totales = totalesConsumibles(todos)
  const faltan = faltanConsumibles(todos)
  if (totales.length || faltan.length) h.push({ texto: 'Consumibles', negrita: true })
  for (const tipo of ['sobrante', 'merma'] as const) {
    const ts = totales.filter((t) => t.tipo === tipo)
    if (ts.length === 0) continue
    h.push({ texto: ETIQUETA_SM[tipo], negrita: true })
    for (const t of ts) h.push({ texto: '', columnas: [t.codigo, t.descripcion, num(t.cantidad)] })
  }
  for (const r of faltan) h.push({ texto: `Falta consumible: ${r.articulo_codigo} ${r.descripcion}` })
  return h
}

export function planComprobante(fr: Fragmento[] | null, d: DatosComprobante, generadoAt: Date, segmentos: Segmento[] = []): PlanComprobante {
  const { escrituras, firmas, observaciones, anexo } = planInterno(fr, d, segmentos)
  const carga = d.cargadoPor || d.cargadoAt
    ? `Cargado${d.cargadoPor ? ` por ${d.cargadoPor}` : ''}${d.cargadoAt ? ` el ${fechaLarga(d.cargadoAt)}` : ''}`
    : 'Cargado a mano'
  return {
    escrituras,
    firmas,
    observaciones,
    anexo,
    pie: `${carga} · Comprobante generado el ${fechaHora(generadoAt.toISOString())}`,
    estado: { terminadas: d.ordenes.filter((o) => o.terminada).length, total: d.ordenes.length },
    hojaSM: hojaSobranteMerma(d),
  }
}
