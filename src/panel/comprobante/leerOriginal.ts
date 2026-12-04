import type { Segmento } from '../../domain/comprobante'
import type { Fragmento } from '../../domain/formulaPdf'

// Lee el PDF original para el comprobante: los textos (con su tamaño y ancho, para saber dónde termina
// cada rótulo) y los trazos rectos, de donde salen las casillas en blanco donde se escribe.

type Matriz = [number, number, number, number, number, number]
const por = (a: Matriz, b: Matriz): Matriz => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
const aplicar = (m: Matriz, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

// Operaciones de dibujo de pdf.js (DrawOPS) dentro de constructPath
const MOVER = 0
const LINEA = 1
const CURVA = 2
const CURVA_Q = 3
const CERRAR = 4

/** Los trazos rectos de una página a partir de su lista de operadores de pdf.js. Cuenta lo que se dibuja
 * (stroke) y los rectángulos rellenos finitos (líneas dibujadas como rectángulo); no los recortes. */
export function segmentosDeOperadores(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  OPS: Record<string, number>,
  pagina: number,
): Segmento[] {
  const trazo = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const relleno = new Set([OPS.fill, OPS.eoFill])
  const segs: Segmento[] = []
  const pila: Matriz[] = []
  let ctm: Matriz = [1, 0, 0, 1, 0, 0]
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i]
    const args = argsArray[i] as unknown[]
    if (op === OPS.save) pila.push(ctm)
    else if (op === OPS.restore) ctm = pila.pop() ?? ctm
    else if (op === OPS.transform) ctm = por(ctm, args as unknown as Matriz)
    else if (op === OPS.paintFormXObjectBegin) {
      pila.push(ctm)
      const m = args[0] as Matriz | null
      if (m) ctm = por(ctm, m)
    } else if (op === OPS.paintFormXObjectEnd) ctm = pila.pop() ?? ctm
    else if (op === OPS.constructPath) {
      const pinta = args[0] as number
      const esTrazo = trazo.has(pinta)
      const esRelleno = relleno.has(pinta)
      if (!esTrazo && !esRelleno) continue
      const datos = Array.from(Object.values((args[1] as unknown[] | undefined)?.[0] ?? {}) as number[])
      const propios: [number, number, number, number][] = []
      let actual: [number, number] | null = null
      let inicio: [number, number] | null = null
      for (let k = 0; k < datos.length; ) {
        const c = datos[k++]
        if (c === MOVER) actual = inicio = aplicar(ctm, datos[k++], datos[k++])
        else if (c === LINEA) {
          const p = aplicar(ctm, datos[k++], datos[k++])
          if (actual) propios.push([actual[0], actual[1], p[0], p[1]])
          actual = p
        } else if (c === CURVA) {
          actual = aplicar(ctm, datos[k + 4], datos[k + 5])
          k += 6
        } else if (c === CURVA_Q) {
          actual = aplicar(ctm, datos[k + 2], datos[k + 3])
          k += 4
        } else if (c === CERRAR) {
          if (actual && inicio) propios.push([actual[0], actual[1], inicio[0], inicio[1]])
          actual = inicio
        } else break
      }
      if (esTrazo) for (const [x1, y1, x2, y2] of propios) segs.push({ pagina, x1, y1, x2, y2 })
      else {
        // un rectángulo relleno muy fino es una línea
        const xs = propios.flatMap((s) => [s[0], s[2]])
        const ys = propios.flatMap((s) => [s[1], s[3]])
        if (!xs.length) continue
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
        if (y1 - y0 < 1.5 && x1 - x0 >= 4) segs.push({ pagina, x1: x0, y1: (y0 + y1) / 2, x2: x1, y2: (y0 + y1) / 2 })
        else if (x1 - x0 < 1.5 && y1 - y0 >= 4) segs.push({ pagina, x1: (x0 + x1) / 2, y1: y0, x2: (x0 + x1) / 2, y2: y1 })
      }
    }
  }
  // de abajo hacia arriba y de izquierda a derecha, como los da el PDF
  return segs.map((s) => (s.y1 > s.y2 || (s.y1 === s.y2 && s.x1 > s.x2) ? { ...s, x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 } : s))
}

export async function leerOriginal(archivo: Blob): Promise<{ fragmentos: Fragmento[]; segmentos: Segmento[] }> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise
  const fragmentos: Fragmento[] = []
  const segmentos: Segmento[] = []
  for (let pagina = 1; pagina <= pdf.numPages; pagina++) {
    const pag = await pdf.getPage(pagina)
    const contenido = await pag.getTextContent()
    for (const item of contenido.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const tamano = Math.hypot(item.transform[0], item.transform[1]) || undefined
      fragmentos.push({ str: item.str, x: item.transform[4], y: item.transform[5], pagina, tamano, ancho: item.width || undefined })
    }
    const ops = await pag.getOperatorList()
    segmentos.push(...segmentosDeOperadores(ops.fnArray, ops.argsArray, pdfjs.OPS as unknown as Record<string, number>, pagina))
  }
  return { fragmentos, segmentos }
}
