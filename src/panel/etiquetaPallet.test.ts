// @vitest-environment node
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { generarEtiquetaPallet, nombreEtiqueta } from './etiquetaPallet'

const MEDIDA = (10 / 2.54) * 72 // 10 cm en puntos

async function leer(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes.slice() }).promise
  const pag = await pdf.getPage(1)
  const [, , ancho, alto] = pag.view
  const textos = (await pag.getTextContent()).items.flatMap((i) => ('str' in i ? [{ str: i.str, x: i.transform[4], w: i.width }] : []))
  return { paginas: pdf.numPages, ancho, alto, textos }
}

describe('generarEtiquetaPallet (10 × 10 cm)', () => {
  it('una hoja de 10 × 10 cm con lote, unidades y número de pallet', async () => {
    const r = await leer(await generarEtiquetaPallet({ titulo: 'Lavandina 5 L', lote: '18015', unidades: 120, numero: 2, fecha: '09/12/2026 10:05', tipo: 'Envasado' }))
    expect(r.paginas).toBe(1)
    expect(r.ancho).toBeCloseTo(MEDIDA, 0)
    expect(r.alto).toBeCloseTo(MEDIDA, 0)
    const todo = r.textos.map((t) => t.str).join(' ')
    for (const s of ['Lavandina 5 L', '18015', '120', 'Pallet Nº 2', '09/12/2026 10:05', 'Envasado']) expect(todo).toContain(s)
  })
  it('un título largo se achica o parte sin salirse de la etiqueta', async () => {
    const titulo = 'Limpiador Desodorante Pino Silvestre Concentrado Extra Fuerte x 10 L'
    const r = await leer(await generarEtiquetaPallet({ titulo, lote: '1', unidades: 1, numero: 1, fecha: 'x', tipo: 'Envasado' }))
    for (const t of r.textos) expect(t.x + t.w).toBeLessThanOrEqual(MEDIDA)
    expect(r.textos.map((t) => t.str).join(' ').replace(/\s+/g, ' ')).toContain('Limpiador Desodorante')
  })
})

describe('etiqueta: textos difíciles (detalles 039)', () => {
  it('un título que no entra en 3 renglones termina en «…»', async () => {
    const titulo = Array.from({ length: 40 }, (_, i) => `Palabra${i}`).join(' ')
    const r = await leer(await generarEtiquetaPallet({ titulo, lote: '1', unidades: 1, numero: 1, fecha: 'x', tipo: 'Envasado' }))
    const todo = r.textos.map((t) => t.str).join(' ')
    expect(todo).toContain('…')
    for (const t of r.textos) expect(t.x + t.w).toBeLessThanOrEqual(MEDIDA)
  })
  it('comillas tipográficas y raya se imprimen como son; lo que no se puede, como «?»', async () => {
    const r = await leer(await generarEtiquetaPallet({ titulo: 'Gel “Pino” – 5 L 漢', lote: '1', unidades: 1, numero: 1, fecha: 'x', tipo: 'Envasado' }))
    const todo = r.textos.map((t) => t.str).join(' ')
    expect(todo).toContain('“Pino” – 5 L ?')
  })
})

describe('nombreEtiqueta', () => {
  it('lote y número de pallet en el nombre del archivo', () => {
    expect(nombreEtiqueta({ titulo: 'x', lote: '18015', unidades: 1, numero: 2, fecha: 'x', tipo: 'Envasado' })).toBe('Etiqueta-Pallet-18015-N2.pdf')
    expect(nombreEtiqueta({ titulo: 'x', lote: 'L 7/a', unidades: 1, numero: 1, fecha: 'x', tipo: 'Envasado' })).toBe('Etiqueta-Pallet-L-7-a-N1.pdf')
  })
})

