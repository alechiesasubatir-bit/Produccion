import type { Estacion } from '../../domain/linea'
import { useSalto } from '../../ui/useSalto'

export type Desplegable = { abierta: boolean; onAlternar: () => void }

// Una estación de la línea: círculo con la cantidad de órdenes, título y un dato siempre visible.
// El número salta cuando cambia la cantidad; si hay algo en marcha, el círculo respira.
export function EstacionLinea({ estacion: e, terminadas }: { estacion: Estacion; terminadas?: Desplegable }) {
  const numero = useSalto<HTMLSpanElement>(e.cantidad, `estacion-${e.id}`)
  const contenido = (
    <>
      <span ref={numero} className="estacion-n">
        {e.cantidad}
      </span>
      <span className="estacion-titulo">
        {e.numero} · {e.titulo}
      </span>
      <span className="estacion-dato">{e.dato}</span>
    </>
  )
  const desplegable = e.id === 'terminadas' && terminadas
  return (
    <li className={`estacion estacion-${e.id} etapa-${e.etapa}${e.enMarcha ? ' en-marcha' : ''}`}>
      {desplegable ? (
        <button
          type="button"
          className="estacion-boton"
          aria-expanded={terminadas.abierta}
          aria-controls="terminadas-hoy"
          onClick={terminadas.onAlternar}
        >
          {contenido}
          <span className="estacion-ver">{terminadas.abierta ? 'ocultar' : 'ver lista'}</span>
        </button>
      ) : (
        contenido
      )}
    </li>
  )
}
