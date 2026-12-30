import { useState } from 'react'
import { unidadesPallet } from '../domain/unidadesPallet'

// Editar unidades y borrar (con confirmación) en línea: un pallet (AccionesPallet) o lo que agregó una
// operaria a un pallet abierto (AportesPallet). Sin `onEditar`, solo borra.
export function EditarBorrar({
  unidades,
  campo,
  pregunta,
  sufijo,
  habilitado,
  onEditar,
  onBorrar,
  onError,
}: {
  unidades: number
  /** Nombre accesible del campo. */
  campo: string
  pregunta: string
  /** Para distinguir los botones de cada fila (p. ej. «de Ana»): nombre accesible. */
  sufijo?: string
  habilitado: boolean
  /** true si se guardó: cierra la edición. */
  onEditar?: (n: number) => Promise<boolean>
  onBorrar: () => Promise<void>
  onError: (texto: string) => void
}) {
  const [editando, setEditando] = useState(false)
  const [nuevas, setNuevas] = useState('')
  const [borrando, setBorrando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const nombre = (texto: string) => (sufijo ? `${texto} ${sufijo}` : undefined)

  const guardar = async () => {
    const n = unidadesPallet(nuevas)
    if (!n) return onError('Escribí las unidades del pallet (un número entero mayor que 0).')
    setEnviando(true)
    const ok = await onEditar!(n)
    setEnviando(false)
    if (ok) setEditando(false)
  }

  const borrar = async () => {
    setEnviando(true)
    await onBorrar()
    setEnviando(false)
    setBorrando(false)
  }

  if (borrando) {
    return (
      <>
        <span className="pallets-confirmar">{pregunta}</span>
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
          <input className="pallets-editar" aria-label={campo} inputMode="numeric" value={nuevas} onChange={(e) => setNuevas(e.target.value)} />
          <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void guardar()}>
            Guardar
          </button>
        </>
      ) : (
        onEditar && (
          <button type="button" className="boton-mini" aria-label={nombre('Editar unidades')} onClick={() => (setEditando(true), setNuevas(String(unidades)))}>
            Editar unidades
          </button>
        )
      )}
      <button type="button" className="boton-mini" aria-label={nombre('Borrar')} disabled={!habilitado} onClick={() => (setEditando(false), setBorrando(true))}>
        Borrar
      </button>
    </>
  )
}
