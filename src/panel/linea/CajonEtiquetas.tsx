import { motion, useReducedMotion } from 'motion/react'
import { useEffect, type ReactNode } from 'react'
import { etiquetaPropia, type Etiquetado, type resumenEtiquetas } from '../../domain/etiquetado'
import { duracionMin, horaMontevideo } from '../../lib/hora'

export type ResumenEtiquetas = ReturnType<typeof resumenEtiquetas>

/** Botón «Etiquetado»: la etiqueta se balancea siempre (más fuerte con etiquetado en curso); globo con los pendientes. */
export function BotonEtiquetas({
  pendientes,
  enCurso,
  abierto,
  onAlternar,
}: {
  pendientes: number
  enCurso: boolean
  abierto: boolean
  onAlternar: () => void
}) {
  const quieto = useReducedMotion()
  const mueve = !quieto
  return (
    <button
      type="button"
      className={`etq-boton${abierto ? ' abierto' : ''}${enCurso ? ' en-curso' : ''}`}
      aria-label={`Etiquetado: ${pendientes} ${pendientes === 1 ? 'pendiente' : 'pendientes'}${enCurso ? ', etiquetando ahora' : ''}`}
      aria-expanded={abierto}
      aria-controls="cajon-etiquetas"
      onClick={onAlternar}
    >
      <motion.svg
        className="etq-icono"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        aria-hidden="true"
        style={{ originX: '50%', originY: '10%' }}
        animate={mueve ? { rotate: enCurso ? [-14, 14, -14] : [-6, 6, -6] } : { rotate: 0 }}
        transition={mueve ? { duration: enCurso ? 1.4 : 2.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0 }}
      >
        <path d="M3 12.5V4a1 1 0 0 1 1-1h8.5a1 1 0 0 1 .7.3l7.5 7.5a1 1 0 0 1 0 1.4l-7.9 7.9a1 1 0 0 1-1.4 0l-7.5-7.5a1 1 0 0 1-.3-.7Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <circle cx="7.5" cy="7.5" r="1.4" fill="currentColor" />
      </motion.svg>
      <span className="etq-texto">Etiquetado</span>
      {pendientes > 0 && <span className="etq-globo">{pendientes}</span>}
    </button>
  )
}

const nombres = (e: Etiquetado, desdeParticipaciones: boolean) => {
  const lista = desdeParticipaciones ? e.participaciones : e.operarias
  return [...new Set(lista.map((p) => p.nombre))]
}

function Fila({ e, onAbrir, children }: { e: Etiquetado; onAbrir: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" className="etq-fila" onClick={onAbrir}>
        <span className="etq-prod">
          <b>{e.producto ?? 'Sin producto'}</b>
          <span>{[e.presentacion, etiquetaPropia(e)].filter(Boolean).join(' · ')}</span>
          {e.lote && <span className="mono">{`Lote ${e.lote}`}</span>}
        </span>
        {children}
      </button>
    </li>
  )
}

function Bloque({ titulo, cantidad, vacio, children }: { titulo: string; cantidad: number; vacio: string; children: ReactNode }) {
  return (
    <section className="etq-bloque" aria-label={`Etiquetado: ${titulo}`}>
      <h3>
        {titulo} <span className="etq-n">{cantidad}</span>
      </h3>
      {cantidad === 0 ? <p className="vacio">{vacio}</p> : <ul>{children}</ul>}
    </section>
  )
}

export function CajonEtiquetas({
  resumen,
  abierta,
  onAbrir,
  onCerrar,
}: {
  resumen: ResumenEtiquetas
  abierta: boolean
  /** Abre el detalle de su orden si sigue en la línea; si no, el etiquetado solo (Flujo decide). */
  onAbrir: (e: Etiquetado) => void
  onCerrar: () => void
}) {
  useEffect(() => {
    if (!abierta) return
    // con el detalle de una orden abierto, Escape y los toques son de ese diálogo (está en un portal fuera del cajón)
    const hayDialogo = () => document.querySelector('[role="dialog"]') !== null
    const esc = (ev: KeyboardEvent) => ev.key === 'Escape' && !hayDialogo() && onCerrar()
    const afuera = (ev: PointerEvent) => {
      if (!(ev.target instanceof Element) || !ev.target.closest('.cajon-etq, .etq-boton, [role="dialog"], .modal-fondo')) onCerrar()
    }
    window.addEventListener('keydown', esc)
    document.addEventListener('pointerdown', afuera)
    return () => {
      window.removeEventListener('keydown', esc)
      document.removeEventListener('pointerdown', afuera)
    }
  }, [abierta, onCerrar])

  const abrir = (e: Etiquetado) => () => onAbrir(e)
  const { enCurso, pendientes, terminadasHoy } = resumen
  return (
    <aside id="cajon-etiquetas" className={`cajon-etq${abierta ? ' abierta' : ''}`} aria-label="Etiquetado" inert={!abierta}>
      <header className="etq-cabecera">
        <h2>Etiquetado</h2>
        <span className="etq-dato">{pendientes.length} en cola</span>
      </header>
      <div className="etq-cuerpo">
        <Bloque titulo="En curso" cantidad={enCurso.length} vacio="Nada en curso.">
          {enCurso.map((e) => (
            <Fila key={e.id} e={e} onAbrir={abrir(e)}>
              <span className="etq-datos">
                <span>{nombres(e, false).join(', ') || 'Sin operarias'}</span>
                <span className="mono">{duracionMin(e.min_efectivos ?? 0)}</span>
                <span className="mono">{`${e.hecho} / ${e.cantidad}`}</span>
              </span>
              <span className="etq-barra" aria-hidden="true">
                <i style={{ width: `${Math.min(100, e.cantidad > 0 ? (100 * e.hecho) / e.cantidad : 0)}%` }} />
              </span>
            </Fila>
          ))}
        </Bloque>
        <Bloque titulo="Pendientes" cantidad={pendientes.length} vacio="Nada pendiente.">
          {pendientes.map((e) => (
            <Fila key={e.id} e={e} onAbrir={abrir(e)}>
              <span className="etq-datos">
                <span className="mono">{`${e.cantidad} u`}</span>
                <span className="mono">{`desde ${horaMontevideo(new Date(e.created_at).getTime())}`}</span>
              </span>
            </Fila>
          ))}
        </Bloque>
        <Bloque titulo="Terminadas hoy" cantidad={terminadasHoy.length} vacio="Nada terminado hoy.">
          {terminadasHoy.map((e) => {
            const min = e.min_efectivos ?? 0
            return (
              <Fila key={e.id} e={e} onAbrir={abrir(e)}>
                <span className="etq-datos">
                  <span>{nombres(e, true).join(', ') || 'Sin operarias'}</span>
                  <span className="mono">{`${e.hecho} u`}</span>
                  <span className="mono">{duracionMin(min)}</span>
                  {min >= 1 && <span className="mono">{`${Math.round(e.hecho / (min / 60))} u/h`}</span>}
                </span>
              </Fila>
            )
          })}
        </Bloque>
      </div>
    </aside>
  )
}
