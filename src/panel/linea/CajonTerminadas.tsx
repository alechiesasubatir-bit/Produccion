import { useEffect, useRef, type ReactNode } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import type { Estacion } from '../../domain/linea'

export type Desplegable = { abierta: boolean; onAlternar: () => void }

// «Terminadas hoy» no ocupa lugar en la línea: es una lengüeta pegada al borde derecho
// que despliega un cajón con las órdenes terminadas del día.
export function CajonTerminadas({
  estacion: e,
  tarjeta,
  abierta,
  onAlternar,
}: {
  estacion: Estacion
  tarjeta: (f: FilaFlujo) => ReactNode
} & Desplegable) {
  // Al abrir, el foco pasa al cajón (con el tabulador se sigue por sus tarjetas);
  // al cerrarlo, si el foco estaba ahí o se perdió, vuelve a la lengüeta.
  const boton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const estabaAbierta = useRef(abierta)
  useEffect(() => {
    if (abierta && !estabaAbierta.current) panel.current?.focus({ preventScroll: true })
    if (!abierta && estabaAbierta.current) {
      const activo = document.activeElement
      if (!activo || activo === document.body || panel.current?.contains(activo)) boton.current?.focus()
    }
    estabaAbierta.current = abierta
  }, [abierta])

  return (
    <div className={`terminadas etapa-${e.etapa}${abierta ? ' abierta' : ''}`}>
      <button
        ref={boton}
        type="button"
        className="terminadas-lengueta"
        aria-label={`${e.titulo}: ${e.cantidad} órdenes, ${e.dato}`}
        aria-expanded={abierta}
        aria-controls="terminadas-hoy"
        onClick={onAlternar}
      >
        <span className="terminadas-n">{e.cantidad}</span>
        <span className="terminadas-texto">{e.titulo}</span>
      </button>
      <section ref={panel} id="terminadas-hoy" tabIndex={-1} className="terminadas-panel" aria-label={e.titulo} inert={!abierta}>
        <header className="terminadas-cabecera">
          <h2>{e.titulo}</h2>
          <span className="terminadas-dato">
            {e.cantidad} · {e.dato}
          </span>
        </header>
        <div className="terminadas-lista">
          {abierta && e.ordenes.map(tarjeta)}
          {abierta && e.ordenes.length === 0 && <p className="vacio">Todavía no terminó nada hoy.</p>}
        </div>
      </section>
    </div>
  )
}
