// @vitest-environment node
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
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

describe('generarPdfComprobante', () => {
  it('sobre el original escribe cada texto en su lugar y conserva todo lo que ya tenía', async () => {
    const original = new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf'))
    const plan: PlanComprobante = {
      escrituras: [
        { pagina: 1, x: 346, y: 721, texto: 'L-ESENCIA', tamano: 9 },
        { pagina: 1, x: 125, y: 618, texto: 'T-16', tamano: 9 },
      ],
      observaciones: [], pie: 'PIE DE PRUEBA', estado: { terminadas: 1, total: 1 },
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
    const plan: PlanComprobante = { escrituras: [], observaciones: ['Viscosidad: 1200'], pie: 'Cargado a mano · Comprobante generado el 22/10/2026 10:05', estado: { terminadas: 1, total: 1 } }
    const texto = (await textos(await generarPdfComprobante(null, plan, datos))).map((f) => f.str).join('\n')
    for (const s of ['Datos del Comprobante', 'LOTE Nº', 'L-9', 'FECHA VENCIMIENTO', '10/11/2028', 'Código', 'Pesado', '900101', 'L-ES', 'Cloro', 'T-02', 'Observaciones', 'Viscosidad: 1200', 'Elaborado', 'Laura Paz', 'CONTROL PARA LIBERACION', 'Cargado a mano']) {
      expect(texto).toContain(s)
    }
  })

  it('un carácter que la fuente no tiene no rompe el PDF', async () => {
    const plan: PlanComprobante = { escrituras: [{ pagina: 1, x: 50, y: 50, texto: 'Ñandú ✓ 漢', tamano: 9 }], observaciones: [], pie: 'p', estado: { terminadas: 1, total: 1 } }
    const fr = await textos(await generarPdfComprobante(new Uint8Array(readFileSync('e2e/fixtures/BACTIPRO.pdf')), plan, datos))
    expect(fr.some((f) => f.str.startsWith('Ñandú'))).toBe(true)
  })
})
