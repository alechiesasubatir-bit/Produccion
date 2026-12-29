import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { paginasDe, type Pagina } from '../../domain/paginas'

/** Lo que queda quieta cada página: alcanza para leer seis tarjetas de lejos. */
export const SEGUNDOS_POR_PAGINA = 12

const iguales = (a: Pagina[], b: Pagina[]) =>
  a.length === b.length && a.every((p, i) => p.y === b[i].y && p.desde === b[i].desde && p.hasta === b[i].hasta)

// Lista de la TV con su título. Si las tarjetas no entran a lo alto, pasa de página sola y dice cuáles se ven.
// Todas las listas pasan a la vez (al ritmo del reloj), para que la pantalla se mueva una sola vez.
export function ListaRotativa({ titulo, claseLista = '', children }: { titulo: string; claseLista?: string; children: ReactNode }) {
  const ventana = useRef<HTMLDivElement>(null)
  const tira = useRef<HTMLDivElement>(null)
  const [paginas, setPaginas] = useState<Pagina[]>([])
  const [actual, setActual] = useState(0)
  const items = Children.toArray(children)

  const medir = () => {
    if (!ventana.current || !tira.current) return
    const cajas = [...tira.current.children].map((el) => ({ y: (el as HTMLElement).offsetTop, alto: (el as HTMLElement).offsetHeight }))
    const nuevas = paginasDe(cajas, ventana.current.clientHeight)
    setPaginas((previas) => (iguales(previas, nuevas) ? previas : nuevas))
  }
  // con cada cambio de tarjetas (medir no vuelve a dibujar si nada cambió)
  useLayoutEffect(medir)
  // y cuando cambia el alto sin que cambien las tarjetas: pantalla completa, letra que termina de cargar
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(medir)
    if (ventana.current) obs.observe(ventana.current)
    if (tira.current) obs.observe(tira.current)
    return () => obs.disconnect()
  }, [])

  const cuantas = paginas.length
  const indice = Math.min(actual, Math.max(0, cuantas - 1))
  useEffect(() => {
    if (cuantas < 2) {
      setActual(0)
      return
    }
    const ritmo = SEGUNDOS_POR_PAGINA * 1000
    const id = setTimeout(() => setActual((indice + 1) % cuantas), ritmo - (Date.now() % ritmo))
    return () => clearTimeout(id)
  }, [indice, cuantas])

  const pagina = paginas[indice]
  const desde = pagina?.desde ?? 0
  const hasta = pagina?.hasta ?? items.length
  return (
    <>
      <header className="rot-cabecera">
        <h2>{titulo}</h2>
        {cuantas > 1 ? (
          <>
            <span className="rot-puntos" aria-hidden="true">
              {paginas.map((_, i) => (
                <i key={i} className={i === indice ? 'actual' : undefined} />
              ))}
            </span>
            <span className="rot-cuenta">{`${hasta - desde > 1 ? `${desde + 1}–${hasta}` : hasta} de ${items.length}`}</span>
          </>
        ) : (
          <span className="rot-cuenta">{items.length}</span>
        )}
      </header>
      <div className="rot-ventana" ref={ventana}>
        <div className={`rot-tira ${claseLista}`.trim()} ref={tira} style={{ transform: `translateY(${-(pagina?.y ?? 0)}px)` }}>
          {items.map((item, i) => (
            <div key={(item as { key?: string }).key ?? i} className={i >= desde && i < hasta ? 'rot-item' : 'rot-item fuera'}>
              {item}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
