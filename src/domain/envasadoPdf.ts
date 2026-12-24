// Lee las hojas de «Movimientos de Produccion — Fabrica Envasado»: una secuencia de bloques
// (granel opcional + consumibles + producto terminado). Reutiliza la grilla de formulaPdf.
import {
  RE_GRANEL,
  RE_LOTE_HEADER,
  RE_SUFIJO_GRANEL,
  bloquesDePagina,
  leerCabecera,
  leerRenglones,
  type Fragmento,
  type Par,
} from './formulaPdf'

export type Consumible = { codigo: string; descripcion: string; cantidad: number }
export type BloqueDocumento = {
  tipo: 'envasado' | 'fraccionado'
  granel: { codigo: string; nombre: string; litros: number } | null // null en fraccionado
  producto: { codigo: string; descripcion: string; cantidad: number }
  presentacion: string | null // nombre normalizado tipo '1.5L', '500g' o null
  consumibles: Consumible[]
}
export type DocumentoEnvasado = { lote: string; fecha: string; bloques: BloqueDocumento[] }

const ERROR_FORMATO = 'Este PDF no tiene el formato de una hoja de envasado. Cargá la orden a mano.'

// Cada medida se busca primero con «x» delante («Limpiador x 5 L»); si no está, suelta («Recarga Difusor
// 500 mL», «Recarga 30mL»): la forma con «x» manda cuando aparecen las dos («x 100 mL ( Rinde 3 L)»).
// Suelta, el número no puede venir pegado a una letra, a otro número ni a una barra («BactiPro2000»).
const CON_X = String.raw`\bx\s*`
const SUELTA = String.raw`(?<![\w.,/])`
const medida = (cantidad: string, unidad: string) => (antes: string) => new RegExp(String.raw`${antes}(${cantidad})\s*(?:${unidad})(?![a-z])`, 'i')
const DECIMAL = String.raw`\d+(?:[.,]\d+)?`
const LITROS = medida(DECIMAL, 'l|lts?|litros?')
const KILOS = medida(String.raw`1\/2|1\/4|${DECIMAL}`, 'kg|kgs|kilos?')
const GRAMOS = medida(String.raw`\d+`, 'g|gr|grs|gramos?')
const ML = medida(DECIMAL, 'ml|cc|cm3')
const UNIDADES = medida(String.raw`\d+`, 'u|un|unid|unidades?')
const RE_LITROS = [LITROS(CON_X), LITROS(SUELTA)] as const
const RE_KILOS = [KILOS(CON_X), KILOS(SUELTA)] as const
const RE_GRAMOS = [GRAMOS(CON_X), GRAMOS(SUELTA)] as const
const RE_ML = [ML(CON_X), ML(SUELTA)] as const
// «5x50g»: paquete de N unidades de M gramos.
const RE_PACK = /\b(\d+)\s*x\s*(\d+)\s*(?:g|gr|grs|gramos?)(?![a-z])/i
// Las unidades solo con «x»: un número suelto con «u» es demasiado ambiguo.
const RE_UNIDADES = UNIDADES(CON_X)

// Qué medida aparece y cómo se escribe normalizada; primero todas con «x», después las sueltas.
type Lectura = { m: RegExpExecArray; nombre: string }
const LECTORES: ((d: string, i: 0 | 1) => Lectura | null)[] = [
  (d, i) => {
    const m = RE_LITROS[i].exec(d)
    return m && { m, nombre: `${m[1].replace(',', '.')}L` }
  },
  (d, i) => {
    const m = RE_KILOS[i].exec(d)
    if (!m) return null
    const k = m[1]
    return { m, nombre: k === '1/2' ? '500g' : k === '1/4' ? '250g' : `${k.replace(',', '.')}kg` }
  },
  (d, i) => {
    const m = i === 0 ? RE_PACK.exec(d) : null
    return m && { m, nombre: `${m[1]}x${m[2]}g` }
  },
  (d, i) => {
    const m = RE_GRAMOS[i].exec(d)
    return m && { m, nombre: `${m[1]}g` }
  },
  (d, i) => {
    const m = RE_ML[i].exec(d)
    if (!m) return null
    // Con tres decimales el separador es de miles: «x 1.500 cc» = 1500 cc.
    const v = /^\d{1,3}[.,]\d{3}$/.test(m[1]) ? Number(m[1].replace(/[.,]/, '')) : Number(m[1].replace(',', '.'))
    return { m, nombre: v >= 1000 ? `${v / 1000}L` : `${v}mL` }
  },
  (d, i) => {
    const m = i === 0 ? RE_UNIDADES.exec(d) : null
    return m && { m, nombre: `${m[1]}u` }
  },
]

function leerMedida(descripcion: string): Lectura | null {
  for (const i of [0, 1] as const) {
    for (const leer of LECTORES) {
      const l = leer(descripcion, i)
      if (l) return l
    }
  }
  return null
}

/** El nombre sin la presentación: «Pulidor pote x 1/2 Kg» → «Pulidor pote». */
export function sinPresentacion(descripcion: string): string {
  const l = leerMedida(descripcion)
  if (!l) return descripcion.trim()
  const { m } = l
  const resto = descripcion.slice(m.index + m[0].length).replace(/^[\s.]+/, ' ') // el punto de «grs.»
  return `${descripcion.slice(0, m.index)} ${resto}`.replace(/\s+/g, ' ').trim()
}

/** Presentación normalizada deducida del nombre del producto terminado, o null si no hay patrón. */
export function presentacionDe(descripcion: string): string | null {
  return leerMedida(descripcion)?.nombre ?? null
}

type Comprobante = { cabecera: { lote: string; fecha: string }; pares: Par[] }

function comprobantes(fr: Fragmento[]): Comprobante[] {
  const paginas = [...new Set(fr.map((f) => f.pagina))].sort((a, b) => a - b)
  const res: Comprobante[] = []
  for (const pagina of paginas) {
    for (const bloque of bloquesDePagina(fr.filter((f) => f.pagina === pagina))) {
      const cabecera = leerCabecera(bloque)
      const pares = leerRenglones(bloque)
      if (cabecera && pares) res.push({ cabecera, pares })
    }
  }
  return res
}

/** Un renglón sin paréntesis cierra un bloque (producto terminado), salvo que esté en cero: el ERP imprime
 * «0.000» sin paréntesis para un consumible que no se usó (p. ej. una etiqueta), y eso no es un producto. */
export const esCierre = (p: { conParentesis: boolean; cantidad: number }) => !p.conParentesis && p.cantidad > 0

const esFormula = (c: Comprobante) => c.pares.some((p) => RE_GRANEL.test(p.codigo) && !p.conParentesis)
const esEnvasado = (c: Comprobante) => !esFormula(c) && c.pares.some(esCierre)

/** Tipo de hoja: cualquier comprobante con renglón F sin paréntesis es fórmula (aunque tenga
 * también cierres de envasado); si no, envasado si hay un producto terminado sin paréntesis. */
export function tipoDeHoja(fr: Fragmento[]): 'formula' | 'envasado' | null {
  const cs = comprobantes(fr)
  if (cs.some(esFormula)) return 'formula'
  if (cs.some(esEnvasado)) return 'envasado'
  return null
}

export function bloquesDe(pares: Par[]): BloqueDocumento[] {
  const bloques: BloqueDocumento[] = []
  let granel: BloqueDocumento['granel'] = null
  let consumibles: Consumible[] = []
  for (const p of pares) {
    if (esCierre(p)) {
      bloques.push({
        tipo: granel ? 'envasado' : 'fraccionado',
        granel,
        producto: { codigo: p.codigo, descripcion: p.descripcion, cantidad: p.cantidad },
        presentacion: presentacionDe(p.descripcion),
        consumibles,
      })
      granel = null
      consumibles = []
    } else if (RE_GRANEL.test(p.codigo)) {
      granel ??= { codigo: p.codigo, nombre: p.descripcion.replace(RE_SUFIJO_GRANEL, ''), litros: p.cantidad }
    } else if (p.cantidad > 0) {
      // Un consumible en cero no se usó: no entra (la base rechaza cantidades <= 0 y fallaría toda la tarjeta).
      consumibles.push({ codigo: p.codigo, descripcion: p.descripcion, cantidad: p.cantidad })
    }
  }
  // Lo que queda sin renglón de cierre al final de la tabla se descarta.
  return bloques
}

export function leerEnvasados(
  fr: Fragmento[],
): { ok: true; documentos: DocumentoEnvasado[] } | { ok: false; error: string } {
  if (fr.length === 0 || !fr.some((f) => RE_LOTE_HEADER.test(f.str.trim()))) return { ok: false, error: ERROR_FORMATO }
  if (tipoDeHoja(fr) !== 'envasado') return { ok: false, error: ERROR_FORMATO }
  const documentos: DocumentoEnvasado[] = []
  for (const c of comprobantes(fr).filter(esEnvasado)) {
    const bloques = bloquesDe(c.pares)
    if (bloques.length) documentos.push({ lote: c.cabecera.lote, fecha: c.cabecera.fecha, bloques })
  }
  if (documentos.length === 0) return { ok: false, error: ERROR_FORMATO }
  return { ok: true, documentos }
}
