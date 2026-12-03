import { createContext, useContext, type ReactNode } from 'react'

// Quién usa el panel. El administrador lo ve todo; la encargada (usuario compartido de la tablet)
// elige su nombre y ve solo lo suyo: sin crear, editar, cancelar ni controlar órdenes.
export type ModoPanel =
  | { modo: 'admin' }
  | { modo: 'encargada'; encargada: { empleado_id: string; nombre: string }; olvidar: () => void }

const Contexto = createContext<ModoPanel>({ modo: 'admin' })

export function ModoPanelProvider({ valor, children }: { valor: ModoPanel; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export const useModoPanel = (): ModoPanel => useContext(Contexto)
