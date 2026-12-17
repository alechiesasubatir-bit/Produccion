import { useState, type ReactNode } from 'react'
import { accionPanel } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { Modal } from './Modal'

/** Envasado cargado sobre la fabricación, para listarlo en la pregunta. */
export type EnvasadoAsociado = { id: string; estado: string; texto: string }

// Cancelar una fabricación con envasados cargados encima pregunta si se cancelan también: sin el granel
// esos envasados no se pueden hacer. Sin envasados abiertos cancela directo (la confirmación ya la dio
// el «¿Seguro?» del botón). Solo el administrador cancela; va por el panel, sin operaria.
export function useCancelarFabricacion({
  id,
  envasados,
  onHecho,
}: {
  id: string
  /** Envasados de la fabricación (los finalizados o cancelados se descartan acá). */
  envasados: () => Promise<EnvasadoAsociado[]> | EnvasadoAsociado[]
  /** null = cancelada; texto = por qué no (o qué envasado no se pudo cancelar). */
  onHecho: (error: string | null) => void
}): { pedir: () => Promise<void>; dialogo: ReactNode } {
  const [abiertos, setAbiertos] = useState<EnvasadoAsociado[] | null>(null)
  const [enviando, setEnviando] = useState(false)

  const cancelar = async (tambien: EnvasadoAsociado[]) => {
    setEnviando(true)
    const r = await accionPanel({ entidad: 'fabricacion', id, accion: 'cancelar' })
    if (!r.ok) {
      setEnviando(false)
      setAbiertos(null)
      return onHecho(r.texto)
    }
    const fallas: string[] = []
    for (const e of tambien) {
      const x = await accionPanel({ entidad: 'envasado', id: e.id, accion: 'cancelar' })
      if (!x.ok) fallas.push(`${e.texto}: ${x.texto}`)
    }
    setEnviando(false)
    setAbiertos(null)
    onHecho(fallas.length ? `Se canceló la fabricación, pero no estos envasados — ${fallas.join(' · ')}` : null)
  }

  const pedir = async () => {
    let lista: EnvasadoAsociado[]
    try {
      lista = (await envasados()).filter((e) => e.estado !== 'finalizado' && e.estado !== 'cancelado')
    } catch (e) {
      return onHecho(mensajeError(e).texto)
    }
    if (lista.length === 0) return cancelar([])
    setAbiertos(lista)
  }

  const uno = abiertos?.length === 1
  const dialogo = abiertos && (
    <Modal titulo="Cancelar fabricación" clase="modal-declarar" onCerrar={() => !enviando && setAbiertos(null)}>
      <div className="cancelar-fab">
        <p>{uno ? 'Esta fabricación tiene un envasado asociado:' : `Esta fabricación tiene ${abiertos.length} envasados asociados:`}</p>
        <ul>
          {abiertos.map((e) => (
            <li key={e.id}>{e.texto}</li>
          ))}
        </ul>
        <p>{uno ? '¿Querés cancelarlo también?' : '¿Querés cancelarlos también?'}</p>
        <div className="cancelar-fab-botones">
          <button type="button" className="boton" disabled={enviando} onClick={() => void cancelar(abiertos)}>
            {uno ? 'Sí, cancelar también el envasado' : 'Sí, cancelar también los envasados'}
          </button>
          <button type="button" className="boton boton-sec" disabled={enviando} onClick={() => void cancelar([])}>
            No, solo la fabricación
          </button>
          <button type="button" className="boton boton-sec" disabled={enviando} onClick={() => setAbiertos(null)}>
            Volver
          </button>
        </div>
      </div>
    </Modal>
  )
  return { pedir, dialogo }
}
