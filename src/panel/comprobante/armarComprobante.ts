import { planComprobante } from '../../domain/comprobante'
import { cargarComprobante, type RefComprobante } from './datosComprobante'
import { generarPdfComprobante } from './generarPdf'
import { leerOriginal } from './leerOriginal'

export const SIN_ORIGINAL = 'No se pudo abrir el PDF original: se muestra con el formato armado.'

// Arma el comprobante en el navegador (034): baja datos y original, decide qué va dónde y genera el PDF.
// Si el original no se puede leer, sale con el formato armado y lo avisa.
export async function armarComprobante(ref: RefComprobante): Promise<{ bytes: Uint8Array; aviso: string | null }> {
  const { datos, original } = await cargarComprobante(ref)
  if (original) {
    try {
      const bytes = new Uint8Array(await original.arrayBuffer())
      const { fragmentos, segmentos } = await leerOriginal(original)
      return { bytes: await generarPdfComprobante(bytes, planComprobante(fragmentos, datos, new Date(), segmentos), datos), aviso: null }
    } catch {
      // el original está pero no se pudo leer: sigue como si no estuviera
    }
  }
  const sinPdf = { ...datos, tipo: 'sin_pdf' as const }
  const aviso = datos.tipo === 'sin_pdf' ? null : SIN_ORIGINAL
  return { bytes: await generarPdfComprobante(null, planComprobante(null, sinPdf, new Date()), sinPdf), aviso }
}

export const urlDePdf = (bytes: Uint8Array) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
