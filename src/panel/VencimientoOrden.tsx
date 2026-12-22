import { useState } from 'react'
import { fechaVence } from '../domain/vidaUtil'
import { setVencimientoOrden } from '../lib/acciones'
import { useModoPanel } from './modo'

// Ficha del Flujo (068): el vencimiento de un fraccionado se carga o cambia en cola o durante, por el
// admin o la encargada (firma ella). Terminado o cancelado ya no se toca: solo se muestra.
export function VencimientoOrden({
  id,
  vencimiento,
  editable,
  habilitado,
  onCambio,
}: {
  id: string
  vencimiento: string | null
  editable: boolean
  habilitado: boolean
  onCambio: () => void
}) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const guardar = async () => {
    if (!fecha) return setError('Elegí la fecha de vencimiento.')
    setEnviando(true)
    const r = await setVencimientoOrden({ entidad: 'fraccionado', id, fecha, ...(registra && { registra }) })
    setEnviando(false)
    if (!r.ok) {
      if (r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
      return setError(r.texto)
    }
    setError(null)
    setAbierto(false)
    onCambio()
  }

  if (!editable) {
    return vencimiento ? (
      <>
        <dt>Vencimiento</dt>
        <dd className="mono">{fechaVence(vencimiento)}</dd>
      </>
    ) : null
  }
  return (
    <>
      <dt>Vencimiento</dt>
      <dd className="df-vencimiento">
        {abierto ? (
          <>
            <input type="date" aria-label="Fecha de vencimiento" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void guardar()}>
              Guardar
            </button>
            <button type="button" className="boton-mini" onClick={() => (setAbierto(false), setError(null))}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            {vencimiento ? <span className="mono">{fechaVence(vencimiento)}</span> : <span className="apagado">Sin cargar</span>}
            <button
              type="button"
              className="boton-mini"
              disabled={!habilitado}
              onClick={() => (setAbierto(true), setFecha(vencimiento ?? ''))}
            >
              {vencimiento ? 'Cambiar' : 'Cargar vencimiento'}
            </button>
          </>
        )}
        {error && (
          <span className="aviso-panel" role="alert">
            {error}
          </span>
        )}
      </dd>
    </>
  )
}
