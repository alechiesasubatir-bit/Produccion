import { useRef } from 'react'
import type { Resultado } from '../lib/acciones'
import { subirDocumento } from './datosDocumentos'

type Guardado = Resultado<{ documentoId: string | null }>

// El mismo archivo elegido otra vez (otra pestaña, otra selección) es el mismo documento.
const mismo = (a: Blob, b: Blob | null) =>
  !!b && (a === b || (a instanceof File && b instanceof File && a.name === b.name && a.size === b.size && a.lastModified === b.lastModified))

// El PDF original de una carga se guarda una sola vez (034), con la primera orden que se crea de él;
// las demás reusan el mismo documento. Si falla, la próxima creación lo vuelve a intentar.
export function useDocumentoOriginal(tipo: 'formula' | 'envasado') {
  const archivo = useRef<Blob | null>(null)
  const subida = useRef<Promise<Guardado> | null>(null)
  return {
    // el mismo archivo (p. ej. el PDF que pasa de Envasado a Fraccionado) sigue siendo el mismo documento
    elegir(a: Blob) {
      if (mismo(a, archivo.current)) return
      archivo.current = a
      subida.current = null
    },
    async guardar(cab: { lote: string; fecha: string }): Promise<Guardado> {
      if (!archivo.current) return { ok: true, documentoId: null }
      const esta = (subida.current ??= subirDocumento(archivo.current, tipo, cab))
      const r = await esta
      // si falló, se reintenta la próxima vez (solo si nadie eligió otro archivo mientras tanto)
      if (!r.ok && subida.current === esta) subida.current = null
      return r
    },
  }
}
