import type { ReactNode } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import type { Estacion } from '../../domain/linea'
import { ColaOrdenable } from './ColaOrdenable'
import { EstacionLinea } from './EstacionLinea'

// La línea de proceso: las estaciones arriba y, debajo de cada una, la columna con sus tarjetas.
// La usan el Flujo y el Monitor (con límite de tarjetas por columna). «Terminadas hoy» no va acá:
// el Flujo la muestra en un cajón lateral (CajonTerminadas) y el Monitor no la muestra.
export function LineaProceso({
  estaciones,
  tarjeta,
  limite,
  cargado = true,
  conEstaciones = true,
  onOrdenarCola,
}: {
  estaciones: Estacion[]
  tarjeta: (f: FilaFlujo) => ReactNode
  /** Tarjetas por columna como máximo; el resto se cuenta con «+N más». */
  limite?: number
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
          <Columna key={e.id} estacion={e} tarjeta={tarjeta} limite={limite} onOrdenar={e.id === 'cola' ? onOrdenarCola : undefined} />
        ))}
      </div>
    </div>
  )
}

function Columna({
  estacion: e,
  tarjeta,
  limite,
  onOrdenar,
}: {
  estacion: Estacion
  tarjeta: (f: FilaFlujo) => ReactNode
  limite?: number
  onOrdenar?: (ids: string[]) => void
}) {
  const recortar = (ordenes: FilaFlujo[]) => (limite === undefined ? ordenes : ordenes.slice(0, limite))
  const mas = (ordenes: FilaFlujo[]) => {
    const resto = ordenes.length - recortar(ordenes).length
    return resto > 0 && <p className="linea-mas">+{resto} más</p>
  }
  return (
    <section className={`linea-col col-${e.id} etapa-${e.etapa}`} aria-label={e.titulo}>
      {/* el título de la estación, como encabezado para el lector de pantalla (a la vista ya está en la línea) */}
      <h2 className="sr-only">{e.titulo}</h2>
      {e.subgrupos
        ? // en Tanques los dos subgrupos van lado a lado, cada uno con su límite
          e.subgrupos.map((s) => (
            <section key={s.titulo} className={`linea-sub ${s.titulo === 'Fabricando' ? 'sub-fabricando' : 'sub-listas'}`} aria-label={s.titulo}>
              <h3>
                {s.titulo} · {s.ordenes.length}
              </h3>
              <div className="linea-tarjetas">{recortar(s.ordenes).map(tarjeta)}</div>
              {mas(s.ordenes)}
            </section>
          ))
        : e.ordenes.length > 0 &&
          (onOrdenar && limite === undefined ? (
            <ColaOrdenable ordenes={e.ordenes} tarjeta={tarjeta} onOrdenar={onOrdenar} />
          ) : (
            <div className="linea-tarjetas">{recortar(e.ordenes).map(tarjeta)}</div>
          ))}
      {e.ordenes.length === 0 && (
        <p className="linea-vacia" aria-hidden="true">
          —
        </p>
      )}
      {!e.subgrupos && mas(e.ordenes)}
    </section>
  )
}
