import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import { anchoTanque, filasDeOcho, ordenDelTanque } from '../../domain/sinoptico'
import type { EstadoTanqueFila } from '../../pages/ParedTanques'
import { nombresOperarias } from '../flujoMini'
import { ColumnaTanque } from './ColumnaTanque'

// Sinóptico de la planta: los tanques en filas de 8, apoyados sobre una cañería; el tamaño de
// cada tanque sigue su capacidad y debajo va su columna de datos (siempre a la vista, sin tooltips).
export function Sinoptico({
  tanques,
  flujo,
  nombres,
  cargadoEn,
  elegido,
  onElegir,
  onUsar,
}: {
  tanques: EstadoTanqueFila[]
  flujo: FilaFlujo[]
  nombres: Map<string, string>
  cargadoEn: number
  elegido: string | null
  /** Sin esto los tanques son solo para mirar (tablet de fabricantes). */
  onElegir?: (id: string) => void
  onUsar?: (id: string) => void
}) {
  const capacidades = tanques.map((t) => Number(t.capacidad_l))
  const min = Math.min(...capacidades)
  const max = Math.max(...capacidades)
  const filas = filasDeOcho(tanques)
  // alto total de los dibujos a escala 1 (alto del tanque = 2 × ancho): es lo único que se achica
  const altoDibujos = filas.reduce((s, fila) => s + 2 * Math.max(...fila.map((t) => anchoTanque(Number(t.capacidad_l), min, max))), 0)
  const { ref, escala } = useEscalaQueEntra(altoDibujos)
  return (
    <section ref={ref} className="sinoptico" aria-label="Planta">
      {filas.map((fila) => (
        <div
          key={fila[0].tanque_id}
          className="sinoptico-fila"
          // la zona del dibujo es tan alta como el tanque más alto de la fila (alto = 2 × ancho)
          style={{ '--alto-fila': `${Math.ceil(2 * escala * Math.max(...fila.map((t) => anchoTanque(Number(t.capacidad_l), min, max)))) + 16}px` } as CSSProperties}
        >
          {/* cada columna trae su tramo de cañería: pegadas, forman una sola cañería por fila */}
          {fila.map((t) => {
            const orden = ordenDelTanque(t, flujo)
            return (
              <ColumnaTanque
                key={t.tanque_id}
                tanque={t}
                orden={orden}
                operarias={orden ? nombresOperarias(orden, nombres) : []}
                ancho={escala * anchoTanque(Number(t.capacidad_l), min, max)}
                cargadoEn={cargadoEn}
                elegido={elegido === t.tanque_id}
                onElegir={onElegir && (() => onElegir(t.tanque_id))}
                onUsar={onUsar && (() => onUsar(t.tanque_id))}
              />
            )
          })}
        </div>
      ))}
    </section>
  )
}

const ESCALA_MINIMA = 0.45
const MARGEN_ABAJO = 16 // el padding-bottom de .contenido en Planta (planta.css)

// Achica los dibujos de los tanques lo justo para que todas las filas entren en la ventana sin scroll.
// Las fichas de datos no se achican: solo los dibujos. Lo que sobra (o falta) en la página es lineal
// en la escala, así que una medición alcanza para dar con la escala justa.
function useEscalaQueEntra(altoDibujos: number) {
  const ref = useRef<HTMLElement>(null)
  const [escala, setEscala] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || altoDibujos <= 0) return
    const medir = () => {
      // espacio entre el final de la sección y el borde de abajo de la ventana (menos el margen
      // de la página): negativo si hay scroll, positivo si sobra lugar para agrandar
      const ajuste = window.innerHeight - (el.getBoundingClientRect().bottom + window.scrollY) - MARGEN_ABAJO
      setEscala((e) => {
        const nueva = Math.min(1, Math.max(ESCALA_MINIMA, e + ajuste / altoDibujos))
        return Math.abs(nueva - e) < 0.005 ? e : nueva
      })
    }
    medir()
    // sin ResizeObserver (jsdom en los tests) alcanza con el resize de la ventana
    const obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    obs?.observe(el)
    window.addEventListener('resize', medir)
    return () => {
      obs?.disconnect()
      window.removeEventListener('resize', medir)
    }
  }, [altoDibujos])
  return { ref, escala }
}
