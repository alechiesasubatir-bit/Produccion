import type { Resultado } from '../lib/acciones'
import { modoDemo } from '../lib/modoDemo'
import { db, supabase } from '../lib/supabase'

const NO_SE_GUARDO = 'No se pudo guardar el PDF original: probá de nuevo.'

// Guarda el PDF original de una carga (034): el archivo va al bucket privado `comprobantes` y queda
// registrado en `documentos`; las órdenes que salen de él apuntan a ese id. En la demo no hay
// almacenamiento: las órdenes quedan sin documento (su comprobante sale con el formato armado).
export async function subirDocumento(
  archivo: Blob,
  tipo: 'formula' | 'envasado',
  cab: { lote: string; fecha: string },
): Promise<Resultado<{ documentoId: string | null }>> {
  if (modoDemo) return { ok: true, documentoId: null }
  const id = crypto.randomUUID()
  const ruta = `originales/${id}.pdf`
  try {
    const up = await supabase.storage.from('comprobantes').upload(ruta, archivo, { contentType: 'application/pdf' })
    if (up.error) return { ok: false, codigo: 'DESCONOCIDO', texto: NO_SE_GUARDO }
    const ins = await db.from('documentos').insert({ id, tipo, lote: cab.lote || null, fecha: cab.fecha || null, ruta })
    if (ins.error) return { ok: false, codigo: 'DESCONOCIDO', texto: NO_SE_GUARDO }
    return { ok: true, documentoId: id }
  } catch {
    return { ok: false, codigo: 'DESCONOCIDO', texto: NO_SE_GUARDO }
  }
}
