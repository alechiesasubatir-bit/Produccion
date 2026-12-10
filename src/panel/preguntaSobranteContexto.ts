import { createContext, useContext } from 'react'

// «¿Sobró o faltó producto?» al finalizar (042): la pregunta la muestra PreguntaSobranteProvider.
export type PreguntaSobrante = { entidad: 'envasado' | 'fraccionado'; id: string; titulo: string }

export const ContextoPreguntaSobrante = createContext<((p: PreguntaSobrante) => void) | null>(null)

/** null fuera del proveedor: quien pregunta muestra el diálogo por su cuenta. */
export const usePreguntarSobrante = () => useContext(ContextoPreguntaSobrante)
