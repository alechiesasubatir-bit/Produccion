// @vitest-environment node
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, rgb } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { casillasEnFila } from '../../domain/comprobante'
import { segmentosDeOperadores } from './leerOriginal'

async function segmentosDe(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes, verbosity: 0 }).promise
  const pag = await pdf.getPage(1)
  const ops = await pag.getOperatorList()
  return segmentosDeOperadores(ops.fnArray, ops.argsArray, OPS as unknown as Record<string, number>, 1)
}

describe('segmentosDeOperadores', () => {
  it('lee las casillas dibujadas (rectángulos con borde, líneas y rectángulos rellenos finos) en coordenadas del PDF', async () => {
    const doc = await PDFDocument.create()
    const p = doc.addPage([595, 842])
    // casilla con borde
    p.drawRectangle({ x: 120, y: 480, width: 85, height: 22, borderWidth: 0.6, borderColor: rgb(0, 0, 0) })
    // fila de 3 cuadritos hechos con líneas
    p.drawLine({ start: { x: 300, y: 700 }, end: { x: 345, y: 700 }, thickness: 0.5 })
    p.drawLine({ start: { x: 300, y: 714 }, end: { x: 345, y: 714 }, thickness: 0.5 })
    for (const x of [300, 315, 330, 345]) p.drawLine({ start: { x, y: 700 }, end: { x, y: 714 }, thickness: 0.5 })
    // un rectángulo relleno muy fino (una raya)
    p.drawRectangle({ x: 50, y: 300, width: 200, height: 0.8, color: rgb(0, 0, 0) })
    // un rectángulo de fondo grande relleno: no es una línea
    p.drawRectangle({ x: 50, y: 100, width: 200, height: 100, color: rgb(0.9, 0.9, 0.9) })
    const segs = await segmentosDe(await doc.save())

    expect(casillasEnFila(segs, 1, 490, 110, 130)).toEqual([expect.objectContaining({ x0: expect.closeTo(120, 0), x1: expect.closeTo(205, 0) })])
    const cuadritos = casillasEnFila(segs, 1, 705, 290, 340)
    expect(cuadritos.map((c) => [Math.round(c.x0), Math.round(c.x1)])).toEqual([[300, 315], [315, 330], [330, 345]])
    expect(segs.some((s) => Math.abs(s.y1 - 300.4) < 0.5 && Math.abs(s.x2 - s.x1 - 200) < 0.5)).toBe(true)
    expect(segs.some((s) => s.y1 >= 100 && s.y2 <= 200 && s.x1 === s.x2)).toBe(false)
  })
})
