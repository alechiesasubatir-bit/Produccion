import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const TOLERANCIA = 8

// Tarjetas de una columna del Flujo: se desplazan dentro de la columna y, si queda algo abajo, dice cuántas.
// En el celular las columnas van apiladas sin alto fijo: no hay desplazamiento propio ni aviso.
export function ColumnaConScroll({ titulo, children }: { titulo: string; children: ReactNode }) {
  const ventana = useRef<HTMLDivElement>(null)
  const [desborda, setDesborda] = useState(false)
  const [abajo, setAbajo] = useState(0)

  const medir = () => {
    const v = ventana.current
    if (!v) return
    setDesborda(v.scrollHeight - v.clientHeight > TOLERANCIA)
    const fondo = v.getBoundingClientRect().bottom
    const tarjetas = [...(v.querySelector('.linea-tarjetas')?.children ?? [])]
    setAbajo(tarjetas.filter((t) => t.getBoundingClientRect().bottom > fondo + TOLERANCIA).length)
  }
  useLayoutEffect(medir)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !ventana.current) return
    const obs = new ResizeObserver(medir)
    obs.observe(ventana.current)
    return () => obs.disconnect()
  }, [])

  return (
    <>
      {/* layoutScroll: motion descuenta el desplazamiento al animar las tarjetas */}
      <motion.div layoutScroll className="linea-scroll" ref={ventana} onScroll={medir}>
        {children}
      </motion.div>
      {desborda && (
        <button
          type="button"
          className={`linea-abajo${abajo === 0 ? ' al-final' : ''}`}
          aria-label={`${titulo}: ${abajo} más abajo`}
          onClick={() => ventana.current?.scrollBy({ top: ventana.current.clientHeight * 0.8, behavior: 'smooth' })}
        >
          {abajo} más
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 1.5v9M2 6.8l4 3.7 4-3.7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </>
  )
}
