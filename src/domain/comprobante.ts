// Comprobante de Producción (034): qué dato va en qué lugar del PDF original. Puro: recibe los
// fragmentos de pdf.js del original y los datos de la orden, devuelve qué escribir y dónde. La
// posición sale de los rótulos del propio PDF; un rótulo que no está manda su dato a Observaciones.
import { bloquesDe } from './envasadoPdf'
import { agruparPorFila, bloquesDePagina, leerBloque, leerCabecera, leerRenglones, RE_CODIGO, RE_GRANEL, type Fragmento } from './formulaPdf'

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
  /** Lo que no tuvo lugar en el papel (sin rótulo «Observaciones» o porque no entró): va en una hoja anexa. */
  anexo: string[]
  pie: string
  estado: { terminadas: number; total: number }
}

const TAMANO = 9
const INTERLINEA = 11
const MAX_CARACTERES = 95
const MARGEN_INFERIOR = 40
const TOLERANCIA_Y = 2
const ANCHO_PAGINA = 595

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
    if (cod && cant) renglones.push({ codigo: cod.str.trim(), conParentesis: cant.str.trim().startsWith('('), y: cod.y })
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
      if (esFormula || !pares.some((p) => !p.conParentesis)) continue
      const leidas = bloquesDe(pares)
      const esperadas = leidas.length
      // cada producto terminado (sin paréntesis) cierra una orden con lo que lo precede
      const grupos: Renglon[][] = []
      let grupo: Renglon[] = []
      for (const r of renglonesDe(bloque)) {
        grupo.push(r)
        if (!r.conParentesis) {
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

function planInterno(fr: Fragmento[] | null, d: DatosComprobante) {
  const escrituras: Escritura[] = []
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
    // a la derecha de un rótulo, si entra en la página; si no, a Observaciones
    const derechaDe = (re: RegExp, texto: string, fragmentos = fr2): boolean => {
      const r = buscar(fragmentos, re)
      if (!r) return false
      const x = r.x + ancho(r.str.trim()) + 6
      if (x + ancho(texto) > ANCHO_PAGINA - 20) return false
      escribir(x, r.y, texto)
      return true
    }
    const sobreLinea = (r: Fragmento | undefined, prefijo: string, texto: string): boolean => {
      if (!r) return false
      const x = r.x + ancho(prefijo) + 4
      if (x + ancho(texto) > ANCHO_PAGINA - 20) return false
      escribir(x, r.y + 2, texto)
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
      if (venc) escribir(venc.x, venc.y - 12, diaMes(vencimientos[0]))
      else obs.push(`Vencimiento: ${diaMes(vencimientos[0])}`)
    } else if (vencimientos.length > 1) {
      for (const o of g.ordenes) if (o.vencimiento) obs.push(`${o.producto}: vence ${diaMes(o.vencimiento)}`)
    }

    // tabla: lote y pesado de cada renglón; lo que no tiene columna o renglón, a Observaciones
    const colLote = columna(/^Lote$/i)
    const colPesado = columna(/^Pesado$/i)
    for (const o of g.ordenes) {
      const renglones = g.ubicadas.get(o)?.renglones ?? []
      const granel = renglones.find((r) => RE_GRANEL.test(r.codigo) && !r.conParentesis)
      const granelEnv = renglones.find((r) => RE_GRANEL.test(r.codigo) && r.conParentesis)
      if (o.entidad === 'fabricacion' && o.lote && tipoPdf) {
        if (granel && colLote) escribir(colLote.x, granel.y, o.lote)
      }
      if (o.entidad === 'envasado' && o.loteGranel) {
        if (granelEnv && colLote) escribir(colLote.x, granelEnv.y, o.loteGranel)
        else obs.push(`${o.producto}: granel lote ${o.loteGranel}`)
      }
      for (const m of o.mp) {
        const r = renglones.find((x) => x.codigo === m.codigo && x.conParentesis)
        const lote = m.sinLote ? 'Sin lote' : m.lote
        const loteEscrito = !!(r && colLote && lote)
        const pesadoEscrito = !!(r && colPesado && m.pesado)
        if (loteEscrito) escribir(colLote!.x, r!.y, lote!)
        if (pesadoEscrito) escribir(colPesado!.x, r!.y, 'Sí')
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
        if (c.firmante && !sobreLinea(buscar(debajo, /^Firma:/i), 'Firma:', c.firmante)) obs.push(`Controló: ${c.firmante}`)
        sobreLinea(buscar(debajo, /^Fecha:/i), 'Fecha:', fechaHora(c.fecha))
      } else obs.push(`${controles.length > 1 ? `${o.producto} — ` : ''}${lineaControl(c)}`)
    }

    // observaciones propias de cada orden
    for (const o of g.ordenes) {
      if (o.entidad === 'fabricacion') obs.push(...extrasDeFabricacion(o))
      else obs.push(lineaEnvasado(o))
    }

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
  return { escrituras: tipoPdf ? escrituras : [], observaciones: todas, anexo }
}

export function planComprobante(fr: Fragmento[] | null, d: DatosComprobante, generadoAt: Date): PlanComprobante {
  const { escrituras, observaciones, anexo } = planInterno(fr, d)
  const carga = d.cargadoPor || d.cargadoAt
    ? `Cargado${d.cargadoPor ? ` por ${d.cargadoPor}` : ''}${d.cargadoAt ? ` el ${fechaLarga(d.cargadoAt)}` : ''}`
    : 'Cargado a mano'
  return {
    escrituras,
    observaciones,
    anexo,
    pie: `${carga} · Comprobante generado el ${fechaHora(generadoAt.toISOString())}`,
    estado: { terminadas: d.ordenes.filter((o) => o.terminada).length, total: d.ordenes.length },
  }
}
