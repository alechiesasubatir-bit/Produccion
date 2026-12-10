// @vitest-environment node
import { readFileSync } from 'node:fs'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import type { DatosComprobante, PlanComprobante } from '../../domain/comprobante'
import { generarPdfComprobante } from './generarPdf'

type Frag = { str: string; x: number; y: number }
async function textos(bytes: Uint8Array): Promise<Frag[]> {
  const pdf = await getDocument({ data: bytes }).promise
  const out: Frag[] = []
  for (let p = 1; p <= pdf.numPages; p++) {
    const c = await (await pdf.getPage(p)).getTextContent()
    for (const it of c.items) if ('str' in it && it.str.trim()) out.push({ str: it.str, x: it.transform[4], y: it.transform[5] })
  }
  return out
}

const datos: DatosComprobante = {
  tipo: 'sin_pdf', lote: 'L-9', fecha: '2026-11-10', cargadoPor: null, cargadoAt: null,
  ordenes: [{
    entidad: 'fabricacion', id: 'f9', bloque: null, terminada: true, fin: '2026-11-10T15:00:00Z', producto: 'Cloro', presentacion: null,
    cantidad: null, litros: 800, lote: 'L-9', loteGranel: null, vencimiento: '2028-11-10', tanque: 'T-02',
    tanqueLimpio: { nombre: 'Laura Paz', at: '2026-11-10T11:00:00Z' },
    mp: [{ codigo: '900101', descripcion: 'Esencia', cantidad: 6.5, lote: 'L-ES', sinLote: false, pesado: true }],
    participaciones: [{ nombre: 'Laura Paz', cantidad: null, unidad: null }],
    control: null, rechazos: [],
  }],
}

// PNG de 1×1 (transparente), para probar el dibujo de la firma sin fotos reales
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
async function imagenes(bytes: Uint8Array): Promise<number> {
  const pdf = await getDocument({ data: bytes.slice() }).promise // copia: pdf.js se queda con el buffer
  let n = 0
  for (let p = 1; p <= pdf.numPages; p++) n += (await (await pdf.getPage(p)).getOperatorList()).fnArray.filter((f) => f === OPS.paintImageXObject).length
  return n
}

describe('generarPdfComprobante: firma de quien liberó (037)', () => {
  const c = { ph: 7, densidad: null, viscosidad: null, perfumeOk: true, perfumeComentario: null, visualOk: true, visualComentario: null, observaciones: null, firmante: 'Marta Sol', fecha: '2026-11-10T15:00:00Z' }
  const plan: PlanComprobante = { escrituras: [], observaciones: [], anexo: [], pie: 'p', estado: { terminadas: 1, total: 1 } }

  it('sin original: dibuja la imagen en «Firma:» y deja el nombre', async () => {
    const d = { ...datos, ordenes: [{ ...datos.ordenes[0], control: { ...c, firma: { bytes: PNG, tipo: 'png' as const } } }] }
    const pdf = await generarPdfComprobante(null, plan, d)
    expect(await imagenes(pdf)).toBe(1)
    expect((await textos(pdf)).map((f) => f.str)).toContain('Marta Sol')
  })

  it('sin imagen: solo el nombre, como antes', async () => {
    const d = { ...datos, ordenes: [{ ...datos.ordenes[0], control: c }] }
    expect(await imagenes(await generarPdfComprobante(null, plan, d))).toBe(0)
  })

  it('sobre el original: la imagen va donde dice el plan', async () => {
    const { PDFDocument } = await import('pdf-lib')
    const base = await PDFDocument.create()
    base.addPage([595, 842])
    const original = await base.save()
    const d = { ...datos, tipo: 'formula' as const, ordenes: [{ ...datos.ordenes[0], control: { ...c, firma: { bytes: PNG, tipo: 'png' as const } } }] }
    const p2: PlanComprobante = { ...plan, firmas: [{ pagina: 1, x: 90, y: 100, ancho: 120, alto: 16, ordenId: 'f9' }] }
    expect(await imagenes(await generarPdfComprobante(original, p2, d))).toBe(1)
  })
})

describe('generarPdfComprobante', () => {
  it('sobre el original escribe cada texto en su lugar y conserva todo lo que ya tenía', async () => {
    const original = new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf'))
    const plan: PlanComprobante = {
      escrituras: [
        { pagina: 1, x: 346, y: 721, texto: 'L-ESENCIA', tamano: 9 },
        { pagina: 1, x: 125, y: 618, texto: 'T-16', tamano: 9 },
      ],
      observaciones: [], anexo: [], pie: 'PIE DE PRUEBA', estado: { terminadas: 1, total: 1 },
    }
    const salida = await generarPdfComprobante(original, plan, datos)
    const fr = await textos(salida)
    const lote = fr.find((f) => f.str === 'L-ESENCIA')!
    expect(Math.abs(lote.x - 346)).toBeLessThanOrEqual(1)
    expect(Math.abs(lote.y - 721)).toBeLessThanOrEqual(1)
    expect(fr.some((f) => f.str === 'T-16')).toBe(true)
    expect(fr.some((f) => f.str === 'PIE DE PRUEBA')).toBe(true)
    for (const s of ['Datos del Comprobante', 'Tensioactivo Prueba X Kg (Materia Prima)', 'CONTROL PARA LIBERACION']) {
      expect(fr.some((f) => f.str === s)).toBe(true)
    }
  })

  it('sin original arma la página con el formato del modelo y el pie', async () => {
    const plan: PlanComprobante = { escrituras: [], observaciones: ['Viscosidad: 1200'], anexo: [], pie: 'Cargado a mano · Comprobante generado el 22/10/2026 10:05', estado: { terminadas: 1, total: 1 } }
    const texto = (await textos(await generarPdfComprobante(null, plan, datos))).map((f) => f.str).join('\n')
    for (const s of ['Datos del Comprobante', 'LOTE Nº', 'L-9', 'FECHA VENCIMIENTO', '10/11/2028', 'Código', 'Pesado', '900101', 'L-ES', 'Cloro', 'T-02', 'Observaciones', 'Viscosidad: 1200', 'Elaborado', 'Laura Paz', 'CONTROL PARA LIBERACION', 'Cargado a mano']) {
      expect(texto).toContain(s)
    }
  })

  it('#3/#4 la hoja anexa: con original se agrega al final con lo que no tuvo lugar', async () => {
    const plan: PlanComprobante = { escrituras: [], observaciones: [], anexo: ['Viscosidad: 1200', 'Rechazo 21/10 15:00: color'], pie: 'p', estado: { terminadas: 1, total: 1 } }
    const pdf = await generarPdfComprobante(new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf')), plan, datos)
    const texto = (await textos(pdf)).map((f) => f.str)
    expect(texto).toContain('Observaciones (continuación)')
    expect(texto).toContain('Viscosidad: 1200')
  })

  it('#4 la plantilla pasa de página: con 60 MP no se pierde nada', async () => {
    const muchas = { ...datos, ordenes: [{ ...datos.ordenes[0], mp: Array.from({ length: 60 }, (_, i) => ({ codigo: `9${String(i).padStart(5, '0')}`, lote: null, sinLote: false, pesado: false })) }] }
    const plan: PlanComprobante = { escrituras: [], observaciones: Array.from({ length: 20 }, (_, i) => `obs ${i}`), anexo: [], pie: 'p', estado: { terminadas: 1, total: 1 } }
    const texto = (await textos(await generarPdfComprobante(null, plan, muchas))).map((f) => f.str)
    expect(texto).toContain('900059')
    expect(texto).toContain('obs 19')
    expect(texto).toContain('CONTROL PARA LIBERACION')
  })

  it('#10 la plantilla no inventa «No OK» cuando no se evaluó', async () => {
    const c = { ph: null, densidad: null, viscosidad: null, perfumeOk: null, perfumeComentario: null, visualOk: null, visualComentario: null, observaciones: null, firmante: 'Marta', fecha: '2026-11-10T15:00:00Z' }
    const conControl = { ...datos, ordenes: [{ ...datos.ordenes[0], control: c }] }
    const plan: PlanComprobante = { escrituras: [], observaciones: [], anexo: [], pie: 'p', estado: { terminadas: 1, total: 1 } }
    const texto = (await textos(await generarPdfComprobante(null, plan, conControl))).map((f) => f.str)
    expect(texto).not.toContain('No OK')
  })

  it('un carácter que la fuente no tiene no rompe el PDF', async () => {
    const plan: PlanComprobante = { escrituras: [{ pagina: 1, x: 50, y: 50, texto: 'Ñandú ✓ 漢', tamano: 9 }], observaciones: [], anexo: [], pie: 'p', estado: { terminadas: 1, total: 1 } }
    const fr = await textos(await generarPdfComprobante(new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf')), plan, datos))
    expect(fr.some((f) => f.str.startsWith('Ñandú'))).toBe(true)
  })
})

describe('generarPdfComprobante: hoja Sobrante / Merma (042)', () => {
  const base: PlanComprobante = { escrituras: [], observaciones: [], anexo: [], pie: 'p', estado: { terminadas: 1, total: 1 } }
  const paginas = async (bytes: Uint8Array) => (await getDocument({ data: bytes.slice() }).promise).numPages
  const lineas = (n: number) => Array.from({ length: n }, (_, i) => ({ texto: '', columnas: [`C${i}`, `Artículo ${i}`, String(i)] as [string, string, string] }))

  it('agrega la hoja al final, con original y sin él', async () => {
    const original = new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf'))
    const sin = await paginas(await generarPdfComprobante(original, base, datos))
    const pdf = await generarPdfComprobante(original, { ...base, hojaSM: [{ texto: 'Sobrante', negrita: true }, ...lineas(2)] }, datos)
    expect(await paginas(pdf)).toBe(sin + 1)
    const texto = (await textos(pdf)).map((f) => f.str)
    expect(texto).toContain('Sobrante / Merma')
    expect(texto).toContain('Artículo 1')
    const sinPdf = await paginas(await generarPdfComprobante(null, base, datos))
    expect(await paginas(await generarPdfComprobante(null, { ...base, hojaSM: lineas(2) }, datos))).toBe(sinPdf + 1)
  })

  it('80 líneas ocupan dos páginas', async () => {
    const sinPdf = await paginas(await generarPdfComprobante(null, base, datos))
    const pdf = await generarPdfComprobante(null, { ...base, hojaSM: lineas(80) }, datos)
    expect(await paginas(pdf)).toBe(sinPdf + 2)
    expect((await textos(pdf)).map((f) => f.str)).toContain('Artículo 79')
  })
})
