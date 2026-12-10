import type { DatosComprobante, PlanComprobante } from '../../domain/comprobante'

// Arma el PDF del comprobante (034): con el original, escribe encima cada dato en su lugar; sin él, dibuja
// una página con el formato del modelo. pdf-lib se carga recién acá (fuera del bundle principal).

const PIE = { x: 48, y: 24, tamano: 7 }
// Helvetica estándar codifica WinAnsi: lo que no entra se reemplaza para no romper el PDF.
const WIN_ANSI = /[^\x20-\x7E\xA0-\xFF‘’“”–—…•€]/g
const seguro = (s: string) => s.replace(WIN_ANSI, '?')

const diaMes = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '')
const okNo = (v: boolean | null) => (v === null ? '—' : v ? 'OK' : 'No OK')
const num = (n: number | null | undefined) =>
  n == null ? '' : new Intl.NumberFormat('es-UY', { maximumFractionDigits: 3, useGrouping: false }).format(n)

export async function generarPdfComprobante(original: Uint8Array | null, plan: PlanComprobante, d: DatosComprobante): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = original ? await PDFDocument.load(original) : await PDFDocument.create()
  const fuente = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const tinta = rgb(0.07, 0.09, 0.16)

  // Imagen de la firma de quien liberó (037), escalada al alto pedido sin pasarse del ancho.
  const dibujarFirma = async (pag: ReturnType<typeof doc.getPages>[number], f: { bytes: Uint8Array; tipo: 'jpg' | 'png' }, x: number, y: number, ancho: number, alto: number) => {
    try {
      const img = f.tipo === 'png' ? await doc.embedPng(f.bytes) : await doc.embedJpg(f.bytes)
      const escala = Math.min(alto / img.height, ancho / img.width)
      pag.drawImage(img, { x, y, width: img.width * escala, height: img.height * escala })
    } catch {
      // una imagen rota no impide el comprobante: queda el nombre
    }
  }

  // hoja «Sobrante / Merma» (042) al final: código, artículo y cantidad (a la derecha)
  const hojaSM = () => {
    if (!plan.hojaSM?.length) return
    let hoja = doc.addPage([595.28, 841.89])
    let y = 796
    hoja.drawText('Sobrante / Merma', { x: 40, y, size: 11, font: negrita, color: tinta })
    y -= 22
    for (const l of plan.hojaSM) {
      if (y < 60) {
        hoja = doc.addPage([595.28, 841.89])
        y = 796
      }
      const f = l.negrita ? negrita : fuente
      if (l.columnas) {
        const [codigo, articulo, cantidad] = l.columnas.map(seguro)
        hoja.drawText(codigo, { x: 40, y, size: 9, font: f, color: tinta })
        hoja.drawText(articulo.slice(0, 62), { x: 140, y, size: 9, font: f, color: tinta })
        hoja.drawText(cantidad, { x: 555 - f.widthOfTextAtSize(cantidad, 9), y, size: 9, font: f, color: tinta })
      } else hoja.drawText(seguro(l.texto), { x: 40, y, size: 9, font: f, color: tinta })
      y -= l.negrita ? 14 : 12
    }
  }

  if (original) {
    const paginas = doc.getPages()
    for (const e of plan.escrituras) {
      const pag = paginas[e.pagina - 1]
      if (pag) pag.drawText(seguro(e.texto), { x: e.x, y: e.y, size: e.tamano, font: fuente, color: tinta })
    }
    for (const f of plan.firmas ?? []) {
      const pag = paginas[f.pagina - 1]
      const firma = d.ordenes.find((o) => o.id === f.ordenId)?.control?.firma
      if (pag && firma) await dibujarFirma(pag, firma, f.x, f.y, f.ancho, f.alto)
    }
    // lo que no tuvo lugar en el papel: hoja anexa al final (nunca se pierde)
    if (plan.anexo.length) {
      let hoja = doc.addPage([595.28, 841.89])
      let y = 796
      hoja.drawText('Observaciones (continuación)', { x: 57, y, size: 11, font: negrita, color: tinta })
      y -= 22
      for (const l of plan.anexo) {
        if (y < 60) {
          hoja = doc.addPage([595.28, 841.89])
          y = 796
        }
        hoja.drawText(seguro(l), { x: 57, y, size: 9, font: fuente, color: tinta })
        y -= 12
      }
    }
    hojaSM()
    for (const pag of doc.getPages()) pag.drawText(seguro(plan.pie), { ...PIE, size: PIE.tamano, font: fuente, color: tinta })
    return doc.save()
  }

  // ---------- sin original: el formato del modelo (pasa de página cuando no entra) ----------
  let pag = doc.addPage([595.28, 841.89]) // A4
  const t = (texto: string, x: number, y: number, o: { tamano?: number; bold?: boolean } = {}) =>
    pag.drawText(seguro(texto), { x, y, size: o.tamano ?? 9, font: o.bold ? negrita : fuente, color: tinta })
  const linea = (y: number) => pag.drawLine({ start: { x: 45, y }, end: { x: 550, y }, thickness: 0.5, color: rgb(0.8, 0.82, 0.86) })
  // antes de escribir algo que ocupa `alto`: si no entra, hoja nueva
  const espacio = (y: number, alto: number) => {
    if (y - alto >= 50) return y
    pag = doc.addPage([595.28, 841.89])
    return 796
  }

  const vencimientos = [...new Set(d.ordenes.map((o) => o.vencimiento).filter(Boolean))] as string[]
  t('Datos del Comprobante', 57, 796)
  t('Movimientos de Produccion', 48, 780)
  t(d.ordenes.some((o) => o.entidad === 'fabricacion') ? 'Fabrica Produccion' : 'Fabrica Envasado', 48, 768)
  t('LOTE Nº', 258, 785)
  t(d.lote ?? '', 265, 773)
  t('FECHA', 332, 785)
  t(diaMes(d.fecha), 324, 773)
  t('FECHA VENCIMIENTO', 380, 785)
  t(vencimientos.length === 1 ? diaMes(vencimientos[0]) : '', 380, 773)

  const cols = { codigo: 51, cantidad: 111, descripcion: 165, lote: 346, pesado: 471, deposito: 513 }
  let y = 741
  t('Código', cols.codigo, y)
  t('Cantidad', cols.cantidad, y)
  t('Descripción', cols.descripcion, y)
  t('Lote', cols.lote, y)
  t('Pesado', cols.pesado, y)
  t('Deposito', cols.deposito, y)
  linea(y - 6)
  y -= 20
  const renglon = (codigo: string, cantidad: string, descripcion: string, lote: string, pesado: string) => {
    y = espacio(y, 19)
    t(codigo, cols.codigo, y)
    t(cantidad, cols.cantidad, y)
    t(descripcion.slice(0, 48), cols.descripcion, y)
    t(lote, cols.lote, y)
    t(pesado, cols.pesado, y)
    y -= 19
  }
  for (const o of d.ordenes) {
    for (const m of o.mp) renglon(m.codigo, num(m.cantidad), m.descripcion ?? '', m.sinLote ? 'Sin lote' : (m.lote ?? ''), m.pesado ? 'Sí' : '')
    const cantidad = o.entidad === 'fabricacion' ? num(o.litros) : num(o.cantidad)
    renglon('', cantidad, o.producto, o.entidad === 'envasado' ? (o.loteGranel ?? '') : (o.lote ?? ''), '')
  }

  y = espacio(y - 6, 30)
  const tanques = [...new Set(d.ordenes.map((o) => o.tanque).filter(Boolean))].join(', ')
  const limpio = d.ordenes.find((o) => o.tanqueLimpio)?.tanqueLimpio
  t('Tanque destinado', 45, y)
  t(tanques, 125, y)
  t('Verificacion de Tanque Limpio', 272, y)
  if (limpio) t(`Sí · ${limpio.nombre}`, 405, y)
  y = espacio(y - 24, 30)
  t('Observaciones', 57, y)
  y -= 14
  for (const l of [...plan.observaciones, ...plan.anexo]) {
    y = espacio(y, 11)
    t(l, 57, y)
    y -= 11
  }

  const fab = d.ordenes.filter((o) => o.entidad === 'fabricacion')
  if (fab.length) {
    y = espacio(Math.min(y - 12, 530), 190)
    const nombres = [...new Set(fab.flatMap((o) => o.participaciones.map((p) => p.nombre)))].join(' · ')
    t('Elaborado', 57, y)
    y -= 23
    t('Firma:_____________________________', 71, y)
    t('Nombre:', 352, y)
    t(nombres, 392, y + 2)
    y -= 37
    const c = fab.find((o) => o.control)?.control
    t('CONTROL PARA LIBERACION', 57, y)
    y -= 17
    t('pH', 60, y)
    t(num(c?.ph), 80, y)
    t('Densidad', 354, y)
    t(num(c?.densidad), 400, y)
    y -= 25
    t('Perfume', 60, y)
    t(c ? okNo(c.perfumeOk) : '', 100, y)
    t('Visual', 354, y)
    t(c ? okNo(c.visualOk) : '', 390, y)
    y -= 26
    t('Controlado', 57, y)
    y -= 17
    t('Firma:', 54, y)
    if (c?.firma) {
      await dibujarFirma(pag, c.firma, 84, y - 2, 140, 18)
      t(c.firmante ?? '', 84, y - 9, { tamano: 6 })
    } else t(c?.firmante ?? '', 84, y + 2)
    t('Fecha:', 261, y)
    if (c) t(new Intl.DateTimeFormat('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(c.fecha)).replace(',', ''), 291, y + 2)
  }
  hojaSM()
  for (const p2 of doc.getPages()) p2.drawText(seguro(plan.pie), { ...PIE, size: PIE.tamano, font: fuente, color: tinta })
  return doc.save()
}
