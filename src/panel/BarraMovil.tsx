import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

export type SeccionMovil = { a: string; texto: string; end: boolean }

// Barra de secciones del celular: fija abajo, al alcance del pulgar. En la PC no se ve (movil.css).
// Las fijas son Flujo, Planta y Alertas; el resto va en «Más», una hoja que sube desde abajo.
const FIJAS = ['', '/tanques', '/alertas']

export function BarraMovil({
  base,
  secciones,
  alertas,
  usuario,
  onSalir,
  enlaceDemo,
}: {
  base: string
  secciones: SeccionMovil[]
  alertas: number
  usuario?: string
  onSalir?: () => void
  enlaceDemo?: string
}) {
  const { pathname } = useLocation()
  // la hoja recuerda en qué sección se abrió: al cambiar de sección queda cerrada sola
  const [abiertaEn, setAbiertaEn] = useState<string | null>(null)
  const abierta = abiertaEn === pathname
  const setAbierta = (v: boolean | ((v: boolean) => boolean)) =>
    setAbiertaEn((typeof v === 'function' ? v(abierta) : v) ? pathname : null)
  useEffect(() => {
    if (!abierta) return
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbiertaEn(null)
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [abierta])

  const fijas = secciones.filter((s) => FIJAS.includes(s.a))
  const resto = secciones.filter((s) => !FIJAS.includes(s.a))
  const enResto = resto.some((s) => pathname === base + s.a || pathname.startsWith(base + s.a + '/'))

  return (
    <>
      {abierta && <div className="mas-fondo" onClick={() => setAbierta(false)} aria-hidden="true" />}
      {abierta && (
        <div className="mas-hoja" id="menu-mas" role="dialog" aria-label="Más secciones">
          <nav aria-label="Más secciones">
            {resto.map((s) => (
              <NavLink key={s.a} to={base + s.a} end={s.end} className="mas-item">
                {s.texto}
              </NavLink>
            ))}
            {enlaceDemo && (
              <a className="mas-item" href={enlaceDemo} target="_blank" rel="noopener">
                DEMO
              </a>
            )}
          </nav>
          {(usuario || onSalir) && (
            <div className="mas-usuario">
              {usuario && <span>{usuario}</span>}
              {onSalir && (
                <button type="button" className="boton boton-sec" onClick={onSalir}>
                  Salir
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <nav className="barra-movil" aria-label="Secciones">
        {fijas.map((s) => (
          <NavLink key={s.a} to={base + s.a} end={s.end} className="barra-movil-item">
            <Icono a={s.a} />
            <span>{s.texto}</span>
            {s.a === '/alertas' && alertas > 0 && (
              <span className="globo" aria-label={`${alertas} activas`}>
                {alertas}
              </span>
            )}
          </NavLink>
        ))}
        {(resto.length > 0 || usuario || onSalir) && (
          <button
            type="button"
            className={`barra-movil-item${enResto ? ' activa' : ''}`}
            aria-expanded={abierta}
            aria-controls="menu-mas"
            onClick={() => setAbierta((v) => !v)}
          >
            <Icono a="mas" />
            <span>Más</span>
          </button>
        )}
      </nav>
    </>
  )
}

// Íconos de trazo simple, del color del texto.
function Icono({ a }: { a: string }) {
  const trazos: Record<string, ReactNode> = {
    '': <path d="M4 6h16M4 12h10M4 18h6" />,
    '/tanques': (
      <>
        <rect x="4" y="5" width="6" height="14" rx="2" />
        <rect x="14" y="8" width="6" height="11" rx="2" />
      </>
    ),
    '/alertas': <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />,
    mas: (
      <>
        <circle cx="5" cy="12" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="19" cy="12" r="1.5" />
      </>
    ),
  }
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {trazos[a]}
    </svg>
  )
}
