import type { ReactNode } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import type { Estacion, IdEstacion } from '../../domain/linea'
import { ColaOrdenable } from './ColaOrdenable'
import { ColumnaConScroll } from './ColumnaConScroll'
import { EstacionLinea } from './EstacionLinea'
import { ListaRotativa } from './ListaRotativa'

// La línea de proceso: las estaciones arriba y, debajo de cada una, la columna con sus tarjetas.
// La usan el Flujo y el Monitor (ahí las columnas que no entran rotan). «Terminadas hoy» no va acá:
// el Flujo la muestra en un cajón lateral (CajonTerminadas) y el Monitor no la muestra.
export function LineaProceso({
  estaciones,
  tarjeta,
  rotar = false,
  pie,
  cargado = true,
  conEstaciones = true,
  onOrdenarCola,
}: {
  estaciones: Estacion[]
  tarjeta: (f: FilaFlujo) => ReactNode
  /** Monitor: cada columna con su título a la vista; si sus tarjetas no entran, pasa de página sola. */
  rotar?: boolean
  /** Lo que va debajo de una columna, en su mismo lugar de la grilla (Monitor: «Etiquetando»). */
  pie?: Partial<Record<IdEstacion, ReactNode>>
  /** Falso mientras llegan los primeros datos: los números no saltan al cargar. */
  cargado?: boolean
  /** Falso (Monitor): sin la fila de estaciones numeradas arriba; solo las columnas. */
  conEstaciones?: boolean
  /** Solo el administrador: la Cola se reordena arrastrando (030). Recibe todos los ids en orden. */
  onOrdenarCola?: (ids: string[]) => void
}) {
  const visibles = estaciones.filter((e) => e.id !== 'terminadas')
  return (
    <div className="linea">
      {conEstaciones && (
        <ol className="linea-estaciones">
          {visibles.map((e) => (
            <EstacionLinea key={e.id} estacion={e} cargado={cargado} />
          ))}
        </ol>
      )}
      <div className="linea-columnas">
        {visibles.map((e) => (
          <div key={e.id} className="linea-celda">
            <Columna estacion={e} tarjeta={tarjeta} rotar={rotar} onOrdenar={e.id === 'cola' ? onOrdenarCola : undefined} />
            {pie?.[e.id]}
          </div>
        ))}
      </div>
    </div>
  )
}

function Columna({
  estacion: e,
  tarjeta,
  rotar,
  onOrdenar,
}: {
  estacion: Estacion
  tarjeta: (f: FilaFlujo) => ReactNode
  rotar: boolean
  onOrdenar?: (ids: string[]) => void
}) {
  const vacia = e.ordenes.length === 0 && (
    <p className="linea-vacia" aria-hidden="true">
      —
    </p>
  )
  return (
    <section className={`linea-col col-${e.id} etapa-${e.etapa}`} aria-label={e.titulo}>
      {rotar ? (
        <ListaRotativa titulo={e.titulo} claseLista="linea-tarjetas">
          {e.ordenes.map(tarjeta)}
        </ListaRotativa>
      ) : (
        <>
          {/* el título de la estación, como encabezado para el lector de pantalla (a la vista ya está en la línea) */}
          <h2 className="sr-only">{e.titulo}</h2>
          {e.ordenes.length > 0 && (
            <ColumnaConScroll titulo={e.titulo}>
              {onOrdenar ? (
                <ColaOrdenable ordenes={e.ordenes} tarjeta={tarjeta} onOrdenar={onOrdenar} />
              ) : (
                <div className="linea-tarjetas">{e.ordenes.map(tarjeta)}</div>
              )}
            </ColumnaConScroll>
          )}
        </>
      )}
      {vacia}
    </section>
  )
}
