import { datosControl, type FormControl } from '../domain/control'
import { registrarControl } from '../lib/acciones'
import { FormularioControl } from '../ui/FormularioControl'
import { Modal } from './Modal'

// Parámetros de liberación desde el panel: firma el usuario logueado (sin «¿Quién controla?»).
export function DialogoControl({
  fabricacionId,
  intento,
  producto,
  onCerrar,
}: {
  fabricacionId: string
  intento: number
  producto?: string
  onCerrar: () => void
}) {
  const controlar = async (f: FormControl, resultado: 'aprobado' | 'rechazado') => {
    const r = await registrarControl({
      fabricacionId,
      ...datosControl(f),
      resultado,
    })
    if (r.ok) onCerrar()
    return r
  }

  return (
    <Modal etiqueta="Parámetros de liberación" onCerrar={onCerrar}>
      <FormularioControl
        intento={intento}
        producto={producto}
        onAprobar={(f) => controlar(f, 'aprobado')}
        onRechazar={(f) => controlar(f, 'rechazado')}
        onCancelar={onCerrar}
      />
    </Modal>
  )
}
