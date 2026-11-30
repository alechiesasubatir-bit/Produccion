import type { Ref } from 'react'
import type { Estacion } from '../../domain/linea'
import { useSalto } from '../../ui/useSalto'

export type Desplegable = { abierta: boolean; onAlternar: () => void }

// Una estación de la línea: círculo con la cantidad de órdenes, título y un dato siempre visible.
// El número salta cuando cambia la cantidad; si hay algo en marcha, el círculo respira.
// Mientras la pestaña carga (`cargado` falso) la cantidad no cuenta como cambio: así no salta al abrir.
export function EstacionLinea({
  estacion: e,
  terminadas,
  cargado = true,
  botonRef,
}: {
  estacion: Estacion
  terminadas?: Desplegable
  cargado?: boolean
  botonRef?: Ref<HTMLButtonElement>
}) {
  const numero = useSalto<HTMLSpanElement>(cargado ? e.cantidad : undefined, `estacion-${e.id}`)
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
          ref={botonRef}
          type="button"
          className="estacion-boton"
          aria-label={`${e.titulo}: ${e.cantidad} órdenes, ${e.dato}`}
          aria-expanded={terminadas.abierta}
          aria-controls="terminadas-hoy"
          onClick={terminadas.onAlternar}
        >
          {contenido}
          <span className="estacion-ver" aria-hidden="true">{terminadas.abierta ? 'ocultar' : 'ver lista'}</span>
        </button>
      ) : (
        contenido
      )}
    </li>
  )
}
