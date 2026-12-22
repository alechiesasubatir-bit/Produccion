import { useState } from 'react'
import { borrarPallet, editarPallet } from '../lib/acciones'
import { unidadesPallet } from '../domain/unidadesPallet'

// Solo el admin (039, 066): editar las unidades de un pallet declarado o borrarlo (pide confirmar).
// Lo usan la ficha del Flujo (PalletsOrden) y la del Historial (PalletsFicha).
export function AccionesPallet({
  pallet,
  habilitado,
  onCambio,
  onError,
}: {
  pallet: { id: string; numero: number; unidades: number }
  habilitado: boolean
  onCambio: () => void
  onError: (texto: string | null) => void
}) {
  const [editando, setEditando] = useState(false)
  const [nuevas, setNuevas] = useState('')
  const [borrando, setBorrando] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const guardar = async () => {
    const n = unidadesPallet(nuevas)
    if (!n) return onError('Escribí las unidades del pallet (un número entero mayor que 0).')
    setEnviando(true)
    const r = await editarPallet({ id: pallet.id, unidades: n })
    setEnviando(false)
    onError(r.ok ? null : r.texto)
    if (r.ok) setEditando(false)
    onCambio()
  }

  const borrar = async () => {
    setEnviando(true)
    const r = await borrarPallet(pallet.id)
    setEnviando(false)
    setBorrando(false)
    onError(r.ok ? null : r.texto)
    onCambio()
  }

  if (borrando) {
    return (
      <>
        <span className="pallets-confirmar">{`¿Borrar el pallet Nº ${pallet.numero}?`}</span>
        <button type="button" className="boton-mini confirmar" disabled={!habilitado || enviando} onClick={() => void borrar()}>
          Sí, borrar
        </button>
        <button type="button" className="boton-mini" onClick={() => setBorrando(false)}>
          No
        </button>
      </>
    )
  }
  return (
    <>
      {editando ? (
        <>
          <input
            className="pallets-editar"
            aria-label={`Unidades del pallet ${pallet.numero}`}
            inputMode="numeric"
            value={nuevas}
            onChange={(e) => setNuevas(e.target.value)}
          />
          <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void guardar()}>
            Guardar
          </button>
        </>
      ) : (
        <button type="button" className="boton-mini" onClick={() => (setEditando(true), setNuevas(String(pallet.unidades)))}>
          Editar unidades
        </button>
      )}
      <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => (setEditando(false), setBorrando(true))}>
        Borrar
      </button>
    </>
  )
}
