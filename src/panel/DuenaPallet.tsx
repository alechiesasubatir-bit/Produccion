import { useState } from 'react'
import { listaNombres, pasaronPorLaOrden, quienesAl, type TramoNombre } from '../domain/quienesPallet'
import { adjudicarPallet } from '../lib/acciones'
import { useModoPanel } from './modo'

// De quién es un pallet (075): sus unidades suman a lo hecho por esa operaria. Los anteriores a la 075
// pueden estar sin adjudicar: se ponen a nombre de una de las que pasaron por la orden (solo el nombre:
// esas unidades ya estaban en lo que ella declaró). Lo usan PalletsOrden (Flujo) y PalletsFicha (Historial).
export function DuenaPallet({
  pallet,
  tramos,
  habilitado,
  onCambio,
  onError,
}: {
  pallet: { id: string; empleado_id: string | null; declarado_at: string }
  tramos: TramoNombre[]
  habilitado: boolean
  onCambio: () => void
  onError: (texto: string | null) => void
}) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [eligiendo, setEligiendo] = useState(false)
  const [elegida, setElegida] = useState('')
  const [enviando, setEnviando] = useState(false)
  const nombres = new Map(tramos.map((t) => [t.empleado_id, t.nombre]))

  if (pallet.empleado_id) return <span className="pallets-duena">{`De ${nombres.get(pallet.empleado_id) ?? 'una operaria'}`}</span>

  const pasaron = pasaronPorLaOrden(tramos)
  const estaban = quienesAl(tramos, pallet.declarado_at)
  const adjudicar = async () => {
    if (!elegida) return
    setEnviando(true)
    const r = await adjudicarPallet({ id: pallet.id, empleado: elegida, ...(registra && { registra }) })
    setEnviando(false)
    if (!r.ok) {
      if (r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
      return onError(r.texto)
    }
    onError(null)
    setEligiendo(false)
    onCambio()
  }

  return (
    <span className="pallets-duena sin-adjudicar">
      {`Sin adjudicar${estaban.length ? ` · estaban ${listaNombres(estaban)}` : ''}`}
      {pasaron.length > 0 &&
        (eligiendo ? (
          <>
            <select aria-label="De qué operaria es el pallet" value={elegida} onChange={(e) => setElegida(e.target.value)}>
              <option value="">Elegí…</option>
              {pasaron.map((c) => (
                <option key={c.empleado_id} value={c.empleado_id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            <button type="button" className="boton-mini principal" disabled={!habilitado || !elegida || enviando} onClick={() => void adjudicar()}>
              Adjudicar
            </button>
            <button type="button" className="boton-mini" onClick={() => setEligiendo(false)}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => setEligiendo(true)}>
            Adjudicar
          </button>
        ))}
    </span>
  )
}
