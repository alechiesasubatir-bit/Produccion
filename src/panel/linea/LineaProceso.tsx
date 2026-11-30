import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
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
  cargado = true,
  conEstaciones = true,
}: {
  estaciones: Estacion[]
  tarjeta: (f: FilaFlujo) => ReactNode
  /** Tarjetas por columna como máximo; el resto se cuenta con «+N más». */
  limite?: number
  /** Sin esto (Monitor), Terminadas hoy muestra solo la cantidad y los totales. */
  terminadas?: Desplegable
  /** Falso mientras llegan los primeros datos: los números no saltan al cargar. */
  cargado?: boolean
  /** Falso (Monitor): sin la fila de estaciones numeradas arriba; solo las columnas. */
  conEstaciones?: boolean
}) {
  // Al abrir Terminadas el foco pasa a su columna (con el tabulador se sigue por sus tarjetas);
  // al cerrarla, si el foco estaba ahí o se perdió, vuelve al botón.
  const boton = useRef<HTMLButtonElement>(null)
  const columna = useRef<HTMLElement>(null)
  const abierta = terminadas?.abierta ?? false
  const estabaAbierta = useRef(abierta)
  useEffect(() => {
    if (abierta && !estabaAbierta.current) columna.current?.focus({ preventScroll: true })
    if (!abierta && estabaAbierta.current) {
      const activo = document.activeElement
      if (!activo || activo === document.body || columna.current?.contains(activo)) boton.current?.focus()
    }
    estabaAbierta.current = abierta
  }, [abierta])

  return (
    <div className="linea">
      {conEstaciones && (
        <ol className="linea-estaciones">
          {estaciones.map((e) => (
            <EstacionLinea key={e.id} estacion={e} terminadas={terminadas} cargado={cargado} botonRef={e.id === 'terminadas' ? boton : undefined} />
          ))}
        </ol>
      )}
      <div className="linea-columnas">
        {estaciones.map((e) => (
          <Columna
            key={e.id}
            estacion={e}
            tarjeta={tarjeta}
            limite={limite}
            terminadas={terminadas}
            columnaRef={e.id === 'terminadas' ? columna : undefined}
          />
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
  columnaRef,
}: {
  estacion: Estacion
  tarjeta: (f: FilaFlujo) => ReactNode
  limite?: number
  terminadas?: Desplegable
  columnaRef?: RefObject<HTMLElement | null>
}) {
  // el título de la estación, como encabezado para el lector de pantalla (a la vista ya está en la línea)
  const titulo = <h2 className="sr-only">{e.titulo}</h2>
  const clase = `linea-col col-${e.id} etapa-${e.etapa}`
  if (e.id === 'terminadas') {
    const abierta = terminadas?.abierta ?? false
    return (
      <section
        ref={columnaRef}
        id="terminadas-hoy"
        tabIndex={-1}
        className={`${clase}${abierta ? ' abierta' : ''}`}
        aria-label={e.titulo}
        inert={!abierta}
      >
        {titulo}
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
      {titulo}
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
