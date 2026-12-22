import { useState } from 'react'
import { borrarPallet, editarPallet, type Resultado } from '../lib/acciones'
import { unidadesPallet } from '../domain/unidadesPallet'
import { useModoPanel } from './modo'

// Admin o encargada (039, 066, 067): editar las unidades de un pallet declarado o borrarlo (pide confirmar).
// La encargada firma con su nombre. Lo usan la ficha del Flujo (PalletsOrden) y la del Historial (PalletsFicha).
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
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  // la encargada que ya no es válida (baja, otro rol) vuelve a elegir quién es, como al declarar
  const resultado = (r: Resultado) => {
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    onError(r.ok ? null : r.texto)
  }

  const guardar = async () => {
    const n = unidadesPallet(nuevas)
    if (!n) return onError('Escribí las unidades del pallet (un número entero mayor que 0).')
    setEnviando(true)
    const r = await editarPallet({ id: pallet.id, unidades: n, ...(registra && { registra }) })
    setEnviando(false)
    resultado(r)
    if (r.ok) setEditando(false)
    onCambio()
  }

  const borrar = async () => {
    setEnviando(true)
    const r = await borrarPallet({ id: pallet.id, ...(registra && { registra }) })
    setEnviando(false)
    setBorrando(false)
    resultado(r)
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
