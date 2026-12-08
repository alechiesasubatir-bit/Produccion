import { useState } from 'react'
import type { FilaFlujo } from '../domain/flujo'

// Hasta 3 decimales, sin ceros de más (105, 2.5).
const numeroCorto = (n: number) => String(Math.round(n * 1000) / 1000)

// Los envasados de un lote se pasan del granel (036): el aviso y «Borrar envasados sin iniciar» con su
// confirmación (lista y total). Lo usan el detalle de una orden y el de un lote.
export function AvisoGranel({
  texto,
  pendientes,
  unidad,
  habilitado,
  onBorrar,
}: {
  texto: string
  /** Envasados sin iniciar del lote: lo que se borraría. */
  pendientes: FilaFlujo[]
  unidad: string
  habilitado: boolean
  onBorrar?: () => void
}) {
  const [confirmando, setConfirmando] = useState(false)
  return (
    <div className="df-granel" role="alert">
      <p>{texto}</p>
      {onBorrar &&
        (confirmando ? (
          <section role="alertdialog" aria-label="Borrar envasados" className="df-granel-confirmar">
            <p>Se borran los envasados de este lote que todavía no empezaron:</p>
            {pendientes.length > 0 && (
              <ul>
                {pendientes.map((p) => (
                  <li key={p.id}>{`${p.cantidad ?? 0} × ${p.presentacion ?? ''}`}</li>
                ))}
              </ul>
            )}
            {pendientes.length > 0 && (
              <p>{`Total: ${numeroCorto(pendientes.reduce((a, p) => a + (p.cantidad ?? 0) * (p.peso_presentacion ?? 0), 0))} ${unidad}`}</p>
            )}
            <p>Después hay que cargar el envasado correcto.</p>
            <span className="df-granel-botones">
              <button type="button" className="boton-mini confirmar" disabled={!habilitado} onClick={onBorrar}>
                Borrar
              </button>
              <button type="button" className="boton-mini" onClick={() => setConfirmando(false)}>
                No
              </button>
            </span>
          </section>
        ) : (
          <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => setConfirmando(true)}>
            Borrar envasados sin iniciar
          </button>
        ))}
    </div>
  )
}
