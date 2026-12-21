import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { nombreArchivo } from '../comprobante/datosComprobante'
import { VistaComprobante } from './VistaComprobante'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { ControlHistorial } from '../../domain/control'
import { estadoChip } from '../../domain/etiquetado'
import { cintaDeOrden, rendimiento, type Cinta } from '../../domain/ficha'
import { controlTexto, okTexto, type FilaHistorial } from '../../domain/historial'
import type { LoteHistorial } from '../../domain/loteHistorial'
import { textoEvento, type EventoRecorrido } from '../../domain/recorrido'
import { formatoCronometro } from '../../domain/tareas'
import { unidadDeProducto } from '../../domain/unidades'
import { mensajeError } from '../../lib/errores'
import { modoDemo } from '../../lib/modoDemo'
import { PalletsFicha } from './PalletsFicha'
import { SobranteMermaFicha } from './SobranteMermaFicha'
import { Chip } from '../../ui/Chip'
import { cargarRecorridoOrden } from '../datosTanque'
import { TablaMp } from '../TablaMp'

const TIPOS = {
  fabricacion: 'Fabricación',
  envasado: 'Envasado',
  fraccionado: 'Fraccionado',
  etiquetado: 'Etiquetado',
} as const
/** Envasado y fraccionado: las órdenes con pallets, sobrante/merma y consumibles (el etiquetado no los tiene). */
const conProducto = (f: FilaHistorial): f is FilaHistorial & { entidad: 'envasado' | 'fraccionado' } =>
  f.entidad === 'envasado' || f.entidad === 'fraccionado'
const nf = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 0 })
const ZONA = 'America/Montevideo'
const hora = (t: string | number) =>
  new Date(t).toLocaleTimeString('es-UY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: ZONA,
  })
const fecha = (t: string | number) =>
  new Date(t).toLocaleDateString('es-UY', {
    day: '2-digit',
    month: '2-digit',
    timeZone: ZONA,
  })
const fechaHora = (t: string | null) => (t ? `${fecha(t)} ${hora(t)}` : '—')
const reloj = (min: number | null) => (min === null ? '—' : formatoCronometro(Math.round(min * 60)))
const diaLargo = (dia: string) =>
  new Date(`${dia}T12:00:00`).toLocaleDateString('es-UY', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

/** Unidad de lo producido: L/kg en fabricación; unidades en envasado y fraccionado. */
const unidadDe = (f: FilaHistorial) => (f.entidad === 'fabricacion' ? unidadDeProducto(f.producto_tipo) : 'u')
const hecho = (f: FilaHistorial) => (f.entidad === 'fabricacion' ? f.litros : f.cantidad)

// Ficha de una orden del Historial: ventana centrada con todo lo que se sabe de ella, repartido en
// columnas para que entre sin scroll. Se abre al tocar una fila; Anterior / Siguiente recorren la tabla
// sin cerrarla. Escape o el fondo la cierran.
export function FichaOrden({
  fila,
  lote = null,
  posicion,
  total,
  onAnterior,
  onSiguiente,
  onIrAlTanque,
  onElegirParte,
  onVolverAlLote,
  onCerrar,
}: {
  /** La orden que se mira (sola, o una parte del lote). */
  fila: FilaHistorial | null
  /** El lote con varias órdenes: sin `fila` se ve el lote entero; con `fila`, «Volver al lote». */
  lote?: LoteHistorial | null
  onElegirParte?: (f: FilaHistorial) => void
  onVolverAlLote?: () => void
  posicion: number
  total: number
  onAnterior: () => void
  onSiguiente: () => void
  /** Solo para fabricaciones abiertas con tanque: lleva a Planta con el tanque elegido. */
  onIrAlTanque?: () => void
  onCerrar: () => void
}) {
  const quieto = useReducedMotion() ?? false
  const panel = useRef<HTMLElement>(null)
  const abierta = fila !== null || lote !== null
  const teclas = useRef({ onCerrar, onAnterior, onSiguiente })
  useEffect(() => {
    teclas.current = { onCerrar, onAnterior, onSiguiente }
  })

  // Foco al panel al abrir y de vuelta a la fila al cerrar; Escape cierra, ↑ / ↓ recorren.
  useEffect(() => {
    if (!abierta) return
    const antes = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') teclas.current.onCerrar()
      const escribiendo = e.target instanceof HTMLElement && e.target.closest('input, textarea, select')
      if (escribiendo) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        if (e.key === 'ArrowUp') teclas.current.onAnterior()
        else teclas.current.onSiguiente()
      }
    }
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla)
      antes?.focus()
    }
  }, [abierta])

  // Crece desde el centro con un rebote corto; con movimiento reducido, solo aparece.
  const aparecer = quieto
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, scale: 0.94, y: 18 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.97, y: 8, transition: { duration: 0.15 } },
      }

  return createPortal(
    <AnimatePresence>
      {(fila || lote) && (
        <motion.div
          key="fondo"
          className="ficha-fondo"
          onClick={onCerrar}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.aside
            ref={panel}
            tabIndex={-1}
            className="ficha"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ficha-titulo"
            style={
              {
                '--producto': (fila ?? lote)?.color ?? 'var(--slate-400)',
              } as CSSProperties
            }
            onClick={(e) => e.stopPropagation()}
            {...aparecer}
            transition={quieto ? { duration: 0.15 } : { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
          >
            <nav className="ficha-nav" aria-label="Recorrer el historial">
              <span className="ficha-posicion">
                {posicion + 1} de {total}
              </span>
              <button type="button" className="ficha-icono" onClick={onAnterior} disabled={posicion <= 0} aria-label="Anterior">
                <Flecha arriba />
              </button>
              <button type="button" className="ficha-icono" onClick={onSiguiente} disabled={posicion >= total - 1} aria-label="Siguiente">
                <Flecha />
              </button>
              <button type="button" className="ficha-icono ficha-cerrar" onClick={onCerrar} aria-label="Cerrar">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
                </svg>
              </button>
            </nav>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={fila ? `${fila.entidad}-${fila.id}` : `lote-${lote?.clave}`}
                className="ficha-contenido"
                initial={{ opacity: 0, y: quieto ? 0 : 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                {fila ? (
                  <>
                    {lote && onVolverAlLote && (
                      <button type="button" className="boton-mini ficha-volver" onClick={onVolverAlLote}>
                        Volver al lote
                      </button>
                    )}
                    <Contenido f={fila} quieto={quieto} onIrAlTanque={onIrAlTanque} />
                  </>
                ) : (
                  lote && <ContenidoLote l={lote} onElegir={(f) => onElegirParte?.(f)} />
                )}
              </motion.div>
            </AnimatePresence>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

// El lote entero: resumen arriba y cada orden abajo (con sus pallets); tocando una se ve su ficha.
function ContenidoLote({ l, onElegir }: { l: LoteHistorial; onElegir: (f: FilaHistorial) => void }) {
  return (
    <>
      <header className="ficha-cabecera">
        <p className="ficha-tipo">Lote del {diaLargo(l.dia)}</p>
        <h2 id="ficha-titulo" className="ficha-producto">
          {l.producto ?? 'Sin producto'}
        </h2>
        <div className="ficha-marcas">
          <Chip estado={l.estadoChip} />
          <span className="ficha-lote">Lote {l.lote}</span>
          {l.tanque && <span className="ficha-lote">{l.tanque}</span>}
        </div>
      </header>
      <dl className="ficha-cifras">
        <div>
          <dt>Cantidad</dt>
          <dd>{l.cantidadTexto || '—'}</dd>
        </div>
        <div>
          <dt>Tiempo efectivo</dt>
          <dd>{reloj(l.minEfectivos)}</dd>
        </div>
        <div>
          <dt>En pausa</dt>
          <dd className={l.minPausa ? 'ficha-pausa' : undefined}>{reloj(l.minPausa)}</dd>
        </div>
        <div>
          <dt>Partes</dt>
          <dd>{l.miembros.length}</dd>
        </div>
      </dl>
      <div className="ficha-cuerpo">
        <div className="ficha-col">
          <section className="ficha-seccion" aria-labelledby="ficha-lote-datos">
            <h3 id="ficha-lote-datos">Datos del lote</h3>
            <dl className="ficha-datos">
              <Dato t="Inicio" v={fechaHora(l.inicio)} />
              <Dato t="Fin" v={l.fin ? fechaHora(l.fin) : 'en curso'} />
              <Dato t="Presentaciones" v={l.presentaciones.join(' · ') || '—'} />
              <Dato t="Operarias" v={l.operarias || '—'} ancho />
              {l.principal.entidad === 'fabricacion' && <Dato t="Liberación" v={controlTexto(l.principal) || '—'} ancho />}
            </dl>
          </section>
        </div>
        <div className="ficha-col">
          <section className="ficha-seccion" aria-labelledby="ficha-partes">
            <h3 id="ficha-partes">Partes del lote</h3>
            <ul className="ficha-partes">
              {l.miembros.map((m) => (
                <li key={`${m.entidad}-${m.id}`}>
                  <button type="button" className="ficha-parte" onClick={() => onElegir(m)} aria-label={`Ver ${TIPOS[m.entidad]}${m.presentacion ? ` ${m.presentacion}` : ''}`}>
                    <span className="ficha-parte-titulo">
                      {TIPOS[m.entidad]}
                      {m.presentacion ? ` ${m.presentacion}` : ''}
                    </span>
                    <span className="ficha-parte-dato">
                      {hecho(m) === null ? '—' : `${nf.format(hecho(m)!)} ${unidadDe(m)}`}
                    </span>
                    <Chip estado={estadoChip(m.entidad, m.estado)} />
                    <span className="ficha-parte-dato apagado">
                      {fechaHora(m.inicio)}
                      {m.fin ? ` → ${fechaHora(m.fin)}` : ''}
                    </span>
                  </button>
                  {conProducto(m) && !modoDemo && (
                    <PalletsFicha
                      orden={{ entidad: m.entidad, id: m.id, producto: m.producto, presentacion: m.presentacion, descripcion: m.descripcion, lote: m.lote, lote_doc: m.lote_doc }}
                    />
                  )}
                  {conProducto(m) && !modoDemo && <SobranteMermaFicha entidad={m.entidad} id={m.id} />}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  )
}

function Flecha({ arriba = false }: { arriba?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" style={arriba ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M4 6l4 4 4-4" />
    </svg>
  )
}

const TIPO_COMPROBANTE = { fabricacion: 'Fabricación', envasado: 'Envasado', fraccionado: 'Fraccionado' } as const

function Contenido({ f, quieto, onIrAlTanque }: { f: FilaHistorial; quieto: boolean; onIrAlTanque?: () => void }) {
  const [eventos, setEventos] = useState<EventoRecorrido[] | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    cargarRecorridoOrden(f.entidad, f.id).then(
      (e) => vigente && setEventos(e),
      (e: unknown) => {
        if (!vigente) return
        setEventos([])
        setAviso(mensajeError(e).texto)
      },
    )
    return () => {
      vigente = false
    }
  }, [f.entidad, f.id])

  const cinta = cintaDeOrden(f, eventos ?? [])
  const unidad = unidadDe(f)
  const rinde = rendimiento(f)
  const consumibles = f.consumibles ?? []
  const controles = f.entidad === 'fabricacion' ? (f.controles ?? []) : []
  const motivos = (f.participaciones ?? []).filter((p) => p.motivo)
  const pausasConMotivo = (f.pausas ?? []).filter((p) => p.motivo)
  const [comprobante, setComprobante] = useState(false)

  return (
    <>
      <header className="ficha-cabecera">
        <p className="ficha-tipo">
          {TIPOS[f.entidad]} del {diaLargo(f.dia)}
        </p>
        <h2 id="ficha-titulo" className="ficha-producto">
          {f.producto ?? 'Sin producto'}
        </h2>
        <div className="ficha-marcas">
          <Chip estado={estadoChip(f.entidad, f.estado)} />
          {f.presentacion && <span className="ficha-presentacion">{f.presentacion}</span>}
          {f.lote && <span className="ficha-lote">Lote {f.lote}</span>}
          {f.tanque_codigo && <span className="ficha-lote">{f.tanque_codigo}</span>}
        </div>
        <div className="ficha-botones">
          {f.entidad !== 'etiquetado' && (
            <button type="button" className="boton boton-sec" onClick={() => setComprobante(true)}>
              Comprobante
            </button>
          )}
          {onIrAlTanque && (
            <button type="button" className="boton ficha-ir" onClick={onIrAlTanque}>
              Ver en Planta
            </button>
          )}
        </div>
      </header>
      {comprobante && f.entidad !== 'etiquetado' && (
        <VistaComprobante
          refComprobante={{ entidad: f.entidad, id: f.id }}
          nombre={nombreArchivo({ tipo: TIPO_COMPROBANTE[f.entidad], lote: f.lote_doc ?? f.lote })}
          onCerrar={() => setComprobante(false)}
        />
      )}

      <dl className="ficha-cifras">
        <div>
          <dt>{f.entidad === 'fabricacion' ? 'Fabricado' : f.entidad === 'etiquetado' ? 'Etiquetadas' : 'Unidades'}</dt>
          <dd>
            {hecho(f) === null ? '—' : nf.format(hecho(f)!)}
            <small>{unidad}</small>
          </dd>
        </div>
        <div>
          <dt>Tiempo efectivo</dt>
          <dd>{reloj(f.min_efectivos)}</dd>
        </div>
        <div>
          <dt>En pausa</dt>
          <dd className={f.min_pausa ? 'ficha-pausa' : undefined}>{reloj(f.min_pausa)}</dd>
        </div>
        <div>
          <dt>Rendimiento</dt>
          <dd>
            {rinde === null ? '—' : nf0.format(rinde)}
            {rinde !== null && <small>{unidad}/h</small>}
          </dd>
        </div>
      </dl>

      <div className="ficha-cuerpo">
        <div className="ficha-col">
          <section className="ficha-seccion" aria-labelledby="ficha-cinta">
            <h3 id="ficha-cinta">Quién trabajó y cuándo</h3>
            {cinta ? (
              <CintaOrden cinta={cinta} unidad={unidad} quieto={quieto} />
            ) : (
              <p className="ficha-vacio">La orden no llegó a empezar.</p>
            )}
            {motivos.length + pausasConMotivo.length > 0 && (
              <ul className="ficha-notas">
                {motivos.map((p, i) => (
                  <li key={`m${i}`}>
                    {/* fabricación: por qué la dejó (064); lo demás: cantidad 0 en la Pausa General */}
                    {f.entidad === 'fabricacion' ? `${p.nombre} la dejó: ${p.motivo}` : `${p.nombre} declaró 0: ${p.motivo}`}
                  </li>
                ))}
                {pausasConMotivo.map((p, i) => (
                  <li key={`p${i}`}>{`Pausa ${hora(p.desde)} → ${p.hasta ? hora(p.hasta) : 'sigue'}: ${p.motivo}`}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="ficha-seccion" aria-labelledby="ficha-datos">
            <h3 id="ficha-datos">Datos de la orden</h3>
            <dl className="ficha-datos">
              <Dato t="Inicio" v={fechaHora(f.inicio)} />
              <Dato t="Fin" v={fechaHora(f.fin)} />
              <Dato t="Tiempo total" v={reloj(f.min_brutos)} />
              <Dato t="Creada" v={fechaHora(f.created_at)} />
              {f.entidad !== 'fabricacion' && f.litros_equiv !== null && (
                <Dato
                  t={f.producto_tipo === 'polvo' ? 'Peso por unidad' : 'Litros por unidad'}
                  v={`${nf.format(f.litros_equiv)} ${unidadDeProducto(f.producto_tipo)}`}
                />
              )}
              {f.etiqueta && <Dato t="Etiqueta" v={f.etiqueta} />}
              {f.origen && <Dato t="Origen" v={f.origen === 'stock' ? 'Granel de stock' : 'Fórmula'} />}
              {f.lote_doc && <Dato t="Lote del documento" v={f.lote_doc} />}
              {f.descripcion && <Dato t="Descripción" v={f.descripcion} ancho />}
              {f.registro && <Dato t="Registró" v={f.registro} />}
            </dl>
          </section>

          {f.entidad === 'fabricacion' && (
            <section className="ficha-seccion" aria-labelledby="ficha-liberacion">
              <h3 id="ficha-liberacion">Parámetros de liberación</h3>
              {controles.length === 0 ? (
                <p className="ficha-vacio">Sin parámetros de liberación cargados.</p>
              ) : (
                <ol className="ficha-intentos">
                  {[...controles]
                    .sort((a, b) => a.intento - b.intento)
                    .map((c) => (
                      <Intento key={c.intento} c={c} />
                    ))}
                </ol>
              )}
            </section>
          )}
        </div>

        <div className="ficha-col">
          {f.entidad === 'fabricacion' && (
            <section className="ficha-seccion ficha-mp" aria-labelledby="ficha-mp">
              <h3 id="ficha-mp">Materias primas</h3>
              <TablaMp fabricacionId={f.id} />
            </section>
          )}

          {consumibles.length > 0 && (
            <section className="ficha-seccion" aria-labelledby="ficha-consumibles">
              <h3 id="ficha-consumibles">Consumibles</h3>
              <table className="ficha-tabla">
                <thead>
                  <tr>
                    <th scope="col">Código</th>
                    <th scope="col">Descripción</th>
                    <th scope="col">Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {consumibles.map((c) => (
                    <tr key={c.codigo}>
                      <td className="ficha-codigo">{c.codigo}</td>
                      <td>{c.descripcion}</td>
                      <td className="ficha-num">{nf.format(c.cantidad)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {conProducto(f) && !modoDemo && (
            <PalletsFicha
              orden={{ entidad: f.entidad, id: f.id, producto: f.producto, presentacion: f.presentacion, descripcion: f.descripcion, lote: f.lote, lote_doc: f.lote_doc }}
            />
          )}
          {conProducto(f) && !modoDemo && <SobranteMermaFicha entidad={f.entidad} id={f.id} />}

          {conProducto(f) && consumibles.length === 0 && (
            <section className="ficha-seccion">
              <h3>Consumibles</h3>
              <p className="ficha-vacio">Sin consumibles cargados.</p>
            </section>
          )}
        </div>

        <div className="ficha-col ficha-col-recorrido">
          <section className="ficha-seccion" aria-labelledby="ficha-recorrido">
            <h3 id="ficha-recorrido">Recorrido</h3>
            {aviso && (
              <p className="aviso-panel" role="alert">
                {aviso}
              </p>
            )}
            {eventos === null ? (
              <p className="ficha-vacio">Cargando…</p>
            ) : eventos.length === 0 ? (
              !aviso && <p className="ficha-vacio">Sin movimientos registrados.</p>
            ) : (
              <ol className="ficha-recorrido">
                {eventos.map((e, i) => (
                  <li key={i} className={`ficha-evento ficha-evento-${e.accion}`}>
                    <time dateTime={e.at}>
                      <span>{fecha(e.at)}</span> {hora(e.at)}
                    </time>
                    <span>{textoEvento(e)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

function Dato({ t, v, ancho = false }: { t: string; v: string; ancho?: boolean }) {
  return (
    <div className={ancho ? 'ficha-dato-ancho' : undefined}>
      <dt>{t}</dt>
      <dd>{v}</dd>
    </div>
  )
}

function Intento({ c }: { c: ControlHistorial }) {
  const valores: [string, string | null][] =
    c.con_parametros === false
      ? []
      : [
          ['pH', c.ph === null ? null : nf.format(c.ph)],
          ['Densidad', c.densidad === null ? null : nf.format(c.densidad)],
          ['Viscosidad', c.viscosidad === null || c.viscosidad === undefined ? null : nf.format(c.viscosidad)],
          ['Perfume', okTexto(c.perfume_ok, c.perfume_comentario)],
          ['Visual', okTexto(c.visual_ok, c.visual_comentario)],
        ]
  const cargados = valores.filter(([, v]) => v !== null) as [string, string][]
  return (
    <li className={`ficha-intento ficha-${c.resultado}`}>
      <p className="ficha-intento-cabecera">
        <strong>Intento {c.intento}</strong>
        <span className="ficha-resultado">{c.resultado === 'aprobado' ? 'Aprobado' : 'Rechazado'}</span>
        <span className="ficha-firma">
          {c.firmado_nombre ?? 'Sin firma'}, {fechaHora(c.created_at)}
        </span>
      </p>
      {cargados.length > 0 ? (
        <dl className="ficha-valores">
          {cargados.map(([t, v]) => (
            <div key={t} className={v.startsWith('No OK') ? 'ficha-no-ok' : undefined}>
              <dt>{t}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="ficha-vacio">{c.con_parametros === false ? 'Sin parámetros (no se tildó).' : 'Sin valores cargados.'}</p>
      )}
      {c.observaciones && <p className="ficha-obs">{c.observaciones}</p>}
    </li>
  )
}

// La cinta: un carril por operaria sobre el lapso de la orden; las pausas cruzan todos los carriles.
// Al abrir, los tramos crecen de izquierda a derecha en el orden en que entró cada operaria.
function CintaOrden({ cinta, unidad, quieto }: { cinta: Cinta; unidad: string; quieto: boolean }) {
  const mismoDia = fecha(cinta.desde) === fecha(cinta.hasta)
  const extremo = (t: number) => (mismoDia ? hora(t) : `${fecha(t)} ${hora(t)}`)
  let n = 0
  return (
    <div className="cinta">
      <div className="cinta-escala" aria-hidden="true">
        <span>{extremo(cinta.desde)}</span>
        <span>{extremo(cinta.hasta)}</span>
      </div>
      {cinta.carriles.length === 0 ? (
        <p className="ficha-vacio">Sin operarias registradas.</p>
      ) : (
        <ul className="cinta-carriles">
          {cinta.carriles.map((c) => (
            <li key={c.empleadoId} className="cinta-carril">
              <span className="cinta-nombre">{c.nombre}</span>
              <span className="cinta-pista" aria-hidden="true">
                {cinta.pausas.map((p, i) => (
                  <span
                    key={`p${i}`}
                    className="cinta-pausa"
                    style={{
                      left: `${p.x0 * 100}%`,
                      width: `${Math.max(0.4, (p.x1 - p.x0) * 100)}%`,
                    }}
                  />
                ))}
                {c.tramos.map((t, i) => (
                  <motion.span
                    key={i}
                    className="cinta-tramo"
                    style={{
                      left: `${t.x0 * 100}%`,
                      width: `${Math.max(0.8, (t.x1 - t.x0) * 100)}%`,
                      originX: 0,
                    }}
                    initial={quieto ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: 0.55,
                      delay: 0.18 + n++ * 0.07,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  />
                ))}
              </span>
              <span className="cinta-cifra">
                {c.cantidad === null ? '—' : `${nf.format(c.cantidad)} ${c.unidad ?? unidad}`}
                <small>{reloj(c.minutos)}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {cinta.pausas.length > 0 && (
        <p className="cinta-leyenda">
          <span className="cinta-muestra" aria-hidden="true" /> {cinta.pausas.length === 1 ? 'Una pausa' : `${cinta.pausas.length} pausas`}
        </p>
      )}
    </div>
  )
}
