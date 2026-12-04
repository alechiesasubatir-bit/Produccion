import { useState, type ReactNode } from 'react'
import { ejecutarAccion } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { AsignarOperarias } from './AsignarOperarias'
import type { Candidata } from './asignar'
import { cargarFabricantes } from './datosFlujo'

// Una fabricación no se inicia sin fabricante (031): desde el panel, «Iniciar» pregunta quién la
// fabrica (solo fabricantes activas) y la inicia a nombre de esa persona.
export function useIniciarFabricacion({
  id,
  onHecho,
}: {
  id: string
  /** null = iniciada; texto = por qué no. */
  onHecho: (error: string | null) => void
}): { pedir: () => Promise<void>; dialogo: ReactNode } {
  const [candidatas, setCandidatas] = useState<Candidata[] | null>(null)

  const pedir = async () => {
    try {
      setCandidatas(await cargarFabricantes())
    } catch (e) {
      onHecho(mensajeError(e).texto)
    }
  }

  const confirmar = async (ids: string[]) => {
    setCandidatas(null)
    if (!ids[0]) return
    const r = await ejecutarAccion({ entidad: 'fabricacion', id, accion: 'iniciar', empleadoId: ids[0] })
    onHecho(r.ok ? null : r.texto)
  }

  const dialogo = candidatas && (
    <AsignarOperarias
      titulo="¿Quién la fabrica?"
      operarias={candidatas}
      multiple={false}
      vacio="No hay fabricantes activas: marcalas en Configuración → Operarias."
      onConfirmar={(ids) => void confirmar(ids)}
      onCancelar={() => setCandidatas(null)}
    />
  )
  return { pedir, dialogo }
}
