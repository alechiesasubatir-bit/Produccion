import { useState, type ReactNode } from 'react'
import { Modal } from './Modal'
import { useModoPanel } from './modo'
import { ContextoPreguntaSobrante, type PreguntaSobrante } from './preguntaSobranteContexto'
import { SobranteAlFinalizar } from './SobranteAlFinalizar'

// Vive arriba del panel: al finalizar, la orden pasa a Terminadas (o el tanque queda sin envasado)
// y el detalle que hizo la acción se desmonta.
export function PreguntaSobranteProvider({ children }: { children: ReactNode }) {
  const [pregunta, setPregunta] = useState<PreguntaSobrante | null>(null)
  const modo = useModoPanel()
  return (
    <ContextoPreguntaSobrante.Provider value={setPregunta}>
      {children}
      {pregunta && (
        <Modal clase="modal-declarar" onCerrar={() => setPregunta(null)}>
          <SobranteAlFinalizar
            key={pregunta.id}
            {...pregunta}
            registra={modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined}
            onNoAutorizado={() => modo.modo === 'encargada' && modo.olvidar()}
            onFin={() => setPregunta(null)}
          />
        </Modal>
      )}
    </ContextoPreguntaSobrante.Provider>
  )
}
