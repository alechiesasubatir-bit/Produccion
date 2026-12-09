import type { DatosEtiqueta } from '../domain/etiquetaPallet'

// Etiqueta de 10 × 10 cm para la etiquetadora (039). Lo importante en grande: lote y unidades.
const LADO = (10 / 2.54) * 72
const MARGEN = 14
// Helvetica estándar solo tiene WinAnsi (Latin-1 más comillas tipográficas, rayas, «…», «€», etc.):
// lo que no está se cambia por «?» para no romper el PDF.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
const seguro = (t: string) =>
  Array.from(t, (c) => (/[\u0020-\u007e\u00a0-\u00ff]/.test(c) || WIN_ANSI_EXTRA.includes(c) ? c : '?')).join('')

export async function generarEtiquetaPallet(d: DatosEtiqueta): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const pag = doc.addPage([LADO, LADO])
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const tinta = rgb(0, 0, 0)
  const ancho = LADO - MARGEN * 2

  // El título en hasta 3 renglones, achicando la letra hasta que entre (mínimo 9 pt).
  const partir = (texto: string, tam: number): string[] => {
    const palabras = seguro(texto).split(/\s+/)
    const lineas: string[] = []
    let actual = ''
    for (const p of palabras) {
      const prueba = actual ? `${actual} ${p}` : p
      if (negrita.widthOfTextAtSize(prueba, tam) <= ancho) actual = prueba
      else {
        if (actual) lineas.push(actual)
        actual = p
      }
    }
    if (actual) lineas.push(actual)
    return lineas
  }
  let tam = 16
  let lineas = partir(d.titulo, tam)
  while ((lineas.length > 3 || lineas.some((l) => negrita.widthOfTextAtSize(l, tam) > ancho)) && tam > 9) {
    tam -= 1
    lineas = partir(d.titulo, tam)
  }
  if (lineas.length > 3) {
    // ni a 9 pt entra: el tercer renglón termina en «…»
    lineas = lineas.slice(0, 3)
    let ultima = lineas[2]
    while (ultima && negrita.widthOfTextAtSize(`${ultima}…`, tam) > ancho) ultima = ultima.slice(0, -1).trimEnd()
    lineas[2] = `${ultima}…`
  }

  let y = LADO - MARGEN - 9
  pag.drawText(seguro(d.tipo), { x: MARGEN, y, size: 9, font: normal, color: tinta })
  const num = `Pallet Nº ${d.numero}`
  pag.drawText(seguro(num), { x: LADO - MARGEN - negrita.widthOfTextAtSize(seguro(num), 11), y, size: 11, font: negrita, color: tinta })
  y -= 8
  for (const l of lineas) {
    y -= tam + 2
    pag.drawText(l, { x: MARGEN, y, size: tam, font: negrita, color: tinta })
  }

  y -= 26
  pag.drawText('LOTE', { x: MARGEN, y, size: 9, font: normal, color: tinta })
  const lote = seguro(d.lote)
  let tamLote = 28
  while (negrita.widthOfTextAtSize(lote, tamLote) > ancho && tamLote > 10) tamLote -= 1
  y -= tamLote + 2
  pag.drawText(lote, { x: MARGEN, y, size: tamLote, font: negrita, color: tinta })

  y -= 22
  pag.drawText('UNIDADES', { x: MARGEN, y, size: 9, font: normal, color: tinta })
  const unidades = String(d.unidades)
  y -= 36
  pag.drawText(unidades, { x: MARGEN, y, size: 36, font: negrita, color: tinta })

  pag.drawText(seguro(d.fecha), { x: MARGEN, y: MARGEN, size: 9, font: normal, color: tinta })
  return doc.save()
}

/** Nombre del archivo: lote y número de pallet, sin caracteres raros. */
export const nombreEtiqueta = (d: DatosEtiqueta) =>
  `Etiqueta-Pallet-${d.lote.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sin-lote'}-N${d.numero}.pdf`

/** Guarda la etiqueta como archivo PDF (va a Descargas), sin abrir el navegador. */
export async function guardarEtiquetaPallet(d: DatosEtiqueta): Promise<void> {
  const bytes = await generarEtiquetaPallet(d)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombreEtiqueta(d)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Pestaña para la etiqueta, abierta en el mismo toque: si se abre después de esperar a la base o de armar
 * el PDF, el navegador la bloquea (sobre todo en iPad/iPhone). null si igual la bloqueó.
 */
export function ventanaParaEtiqueta(): Window | null {
  return window.open('', '_blank')
}

/** Muestra la etiqueta en `ventana` (o en una pestaña nueva). false si el navegador no dejó abrirla. */
export async function abrirEtiquetaPallet(d: DatosEtiqueta, ventana: Window | null = null): Promise<boolean> {
  const bytes = await generarEtiquetaPallet(d)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  if (ventana && !ventana.closed) {
    ventana.location.href = url
    return true
  }
  return window.open(url, '_blank') !== null
}
