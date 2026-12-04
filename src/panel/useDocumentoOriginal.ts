import { useRef } from 'react'
import type { Resultado } from '../lib/acciones'
import { subirDocumento } from './datosDocumentos'

type Guardado = Resultado<{ documentoId: string | null }>

// El PDF original de una carga se guarda una sola vez (034), con la primera orden que se crea de él;
// las demás reusan el mismo documento. Si falla, la próxima creación lo vuelve a intentar.
export function useDocumentoOriginal(tipo: 'formula' | 'envasado') {
  const archivo = useRef<Blob | null>(null)
  const subida = useRef<Promise<Guardado> | null>(null)
  return {
    elegir(a: Blob) {
      archivo.current = a
      subida.current = null
    },
    async guardar(cab: { lote: string; fecha: string }): Promise<Guardado> {
      if (!archivo.current) return { ok: true, documentoId: null }
      subida.current ??= subirDocumento(archivo.current, tipo, cab)
      const r = await subida.current
      if (!r.ok) subida.current = null
      return r
    },
  }
}
