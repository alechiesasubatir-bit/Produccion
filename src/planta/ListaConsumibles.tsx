import { useEffect, useState } from 'react'
import { cargarConsumiblesDe, type FilaConsumible } from '../lib/datosConsumibles'

// Consumibles de un envasado o fraccionado (envases, tapas, etiquetas…), tal como vienen del documento.
// Solo para ver: los consumibles no llevan lote.
export function ListaConsumibles({
  entidad,
  entidadId,
  recarga = 0,
}: {
  entidad: 'envasado' | 'fraccionado'
  entidadId: string
  /** Al cambiar, vuelve a leer la lista. */
  recarga?: number | string
}) {
  const [filas, setFilas] = useState<FilaConsumible[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let vigente = true
    cargarConsumiblesDe(entidad, entidadId).then(
      (datos) => vigente && setFilas(datos),
      () => vigente && setError(true),
    )
    return () => {
      vigente = false
    }
  }, [entidad, entidadId, recarga])

  if (error)
    return (
      <p className="mp-error" role="alert">
        No se pudieron cargar los consumibles.
      </p>
    )
  if (!filas) return <p className="mp-cargando">Cargando consumibles…</p>
  if (filas.length === 0) return <p className="operarias-vacio">Sin consumibles.</p>

  return (
    <ul className="mp-lista lista-consumibles" aria-label="Consumibles">
      {filas.map((f) => (
        <li key={f.id} className="mp-fila">
          <span className="mp-codigo">{f.codigo}</span>
          <span className="mp-descripcion">{f.descripcion}</span>
          <span className="mp-cantidad">{f.cantidad}</span>
        </li>
      ))}
    </ul>
  )
}
