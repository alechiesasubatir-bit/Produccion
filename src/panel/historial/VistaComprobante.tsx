import { useEffect, useState } from 'react'
import { mensajeError } from '../../lib/errores'
import { armarComprobante, urlDePdf } from '../comprobante/armarComprobante'
import type { RefComprobante } from '../comprobante/datosComprobante'
import { Modal } from '../Modal'

// Vista previa del Comprobante de Producción (034): se arma al abrir, con los últimos datos.
export function VistaComprobante({
  refComprobante,
  nombre,
  onCerrar,
}: {
  refComprobante: RefComprobante
  nombre: string
  onCerrar: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const clave = JSON.stringify(refComprobante)

  useEffect(() => {
    let vigente = true
    let creada: string | null = null
    armarComprobante(JSON.parse(clave) as RefComprobante).then(
      (r) => {
        if (!vigente) return
        creada = urlDePdf(r.bytes)
        setUrl(creada)
        setAviso(r.aviso)
      },
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
      if (creada) URL.revokeObjectURL(creada)
    }
  }, [clave])

  return (
    <Modal titulo="Comprobante de Producción" etiqueta="Comprobante de Producción" clase="modal-comprobante" onCerrar={onCerrar}>
      {aviso && (
        <p className="advertencia" role="alert">
          {aviso}
        </p>
      )}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {!url && !error && <p className="comprobante-generando">Generando…</p>}
      {url && (
        <>
          <iframe className="comprobante-visor" title="Comprobante" src={url} />
          <div className="modal-pie">
            <a className="boton" href={url} download={nombre}>
              Descargar
            </a>
          </div>
        </>
      )}
    </Modal>
  )
}
