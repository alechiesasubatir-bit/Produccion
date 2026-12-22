import { useCallback, useEffect, useState } from 'react'
import { datosEtiqueta } from '../../domain/etiquetaPallet'
import { palletsDe, type Pallet } from '../datosPallets'
import { mensajeError } from '../../lib/errores'
import { AccionesPallet } from '../AccionesPallet'
import { guardarEtiquetaPallet } from '../etiquetaPallet'
import { useModoPanel } from '../modo'

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

// Historial (039): los pallets de un envasado o fraccionado, con su etiqueta para guardar de nuevo.
// El admin edita unidades o borra (066), como en la ficha del Flujo.
export function PalletsFicha({
  orden,
}: {
  orden: {
    entidad: 'envasado' | 'fraccionado'
    id: string
    producto: string | null
    presentacion: string | null
    descripcion: string | null
    lote: string | null
    lote_doc: string | null
  }
}) {
  const [pallets, setPallets] = useState<Pallet[]>([])
  const [error, setError] = useState<string | null>(null)
  const esAdmin = useModoPanel().modo === 'admin'
  const [vuelta, setVuelta] = useState(0)
  const recargar = useCallback(() => setVuelta((n) => n + 1), [])
  useEffect(() => {
    let vivo = true
    palletsDe(orden.entidad, orden.id).then(
      (p) => vivo && setPallets(p),
      () => vivo && setPallets([]),
    )
    return () => {
      vivo = false
    }
  }, [orden.entidad, orden.id, vuelta])
  if (pallets.length === 0)
    return error ? (
      <p className="aviso-panel" role="alert">
        {error}
      </p>
    ) : null
  return (
    <section className="ficha-seccion" aria-labelledby="ficha-pallets">
      <h3 id="ficha-pallets">Pallets</h3>
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <table className="ficha-tabla">
        <thead>
          <tr>
            <th scope="col">Nº</th>
            <th scope="col">Unidades</th>
            <th scope="col">Declarado</th>
            <th scope="col">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {pallets.map((p) => (
            <tr key={p.id}>
              <td className="ficha-num">{p.numero}</td>
              <td className="ficha-num">{p.unidades.toLocaleString('es-UY')}</td>
              <td>{fechaHora(p.declarado_at)}</td>
              <td>
                <span className="pallets-acciones">
                  {esAdmin && <AccionesPallet pallet={p} habilitado onCambio={recargar} onError={setError} />}
                  <button
                    type="button"
                    className="boton-mini"
                    onClick={() =>
                      void guardarEtiquetaPallet(datosEtiqueta(orden, p)).then(
                        () => setError(null),
                        (e: unknown) => setError(mensajeError(e).texto),
                      )
                    }
                  >
                    Etiqueta
                  </button>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
