import type { ReactNode } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import type { Estacion } from '../../domain/linea'
import { EstacionLinea, type Desplegable } from './EstacionLinea'

// La línea de proceso: las 5 estaciones arriba y, debajo de cada una, la columna con sus tarjetas.
// La usan el Flujo (Terminadas hoy se despliega) y el Monitor (con límite de tarjetas por columna).
export function LineaProceso({
  estaciones,
  tarjeta,
  limite,
  terminadas,
}: {
  estaciones: Estacion[]
  tarjeta: (f: FilaFlujo) => ReactNode
  /** Tarjetas por columna como máximo; el resto se cuenta con «+N más». */
  limite?: number
  /** Sin esto (Monitor), Terminadas hoy muestra solo la cantidad y los totales. */
  terminadas?: Desplegable
}) {
  return (
    <div className="linea">
      <ol className="linea-estaciones">
        {estaciones.map((e) => (
          <EstacionLinea key={e.id} estacion={e} terminadas={terminadas} />
        ))}
      </ol>
      <div className="linea-columnas">
        {estaciones.map((e) => (
          <Columna key={e.id} estacion={e} tarjeta={tarjeta} limite={limite} terminadas={terminadas} />
        ))}
      </div>
    </div>
  )
}

function Columna({
  estacion: e,
  tarjeta,
  limite,
  terminadas,
}: {
  estacion: Estacion
  tarjeta: (f: FilaFlujo) => ReactNode
  limite?: number
  terminadas?: Desplegable
}) {
  const clase = `linea-col col-${e.id} etapa-${e.etapa}`
  if (e.id === 'terminadas') {
    const abierta = terminadas?.abierta ?? false
    return (
      <section id="terminadas-hoy" className={`${clase}${abierta ? ' abierta' : ''}`} aria-label={e.titulo} inert={!abierta}>
        {abierta && e.ordenes.map(tarjeta)}
        {abierta && e.ordenes.length === 0 && <p className="vacio">Todavía no terminó nada hoy.</p>}
      </section>
    )
  }
  const recortar = (ordenes: FilaFlujo[]) => (limite === undefined ? ordenes : ordenes.slice(0, limite))
  const mas = (ordenes: FilaFlujo[]) => {
    const resto = ordenes.length - recortar(ordenes).length
    return resto > 0 && <p className="linea-mas">+{resto} más</p>
  }
  return (
    <section className={clase} aria-label={e.titulo}>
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
        : e.ordenes.length > 0 && <div className="linea-tarjetas">{recortar(e.ordenes).map(tarjeta)}</div>}
      {e.ordenes.length === 0 && (
        <p className="linea-vacia" aria-hidden="true">
          —
        </p>
      )}
      {!e.subgrupos && mas(e.ordenes)}
    </section>
  )
}
