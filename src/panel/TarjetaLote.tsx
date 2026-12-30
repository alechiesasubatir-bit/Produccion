import { motion } from 'motion/react'
import { tituloOrden } from '../domain/sobranteMerma'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Accion } from '../domain/acciones'
import type { ExcesoGranel } from '../domain/alertas'
import { faltaEtiquetado, progreso, type Etiquetado } from '../domain/etiquetado'
import type { FilaFlujo, Lote } from '../domain/flujo'
import { tituloTarea } from '../domain/tareas'
import { unidadDeProducto } from '../domain/unidades'
import { fechaVence } from '../domain/vidaUtil'
import { tipoPallet } from '../domain/etiquetaPallet'
import { modoDemo } from '../lib/modoDemo'
import { BotonPallet } from '../ui/BotonPallet'
import { Chip } from '../ui/Chip'
import { ChipEspera } from '../ui/ChipEspera'
import { accionPrincipal, porOperaria } from './accionesOrden'
import { AvisoGranel } from './AvisoGranel'
import { DetalleFlujo } from './DetalleFlujo'
import { nombresOperarias } from './flujoMini'
import { useGestionOperarias } from './GestionOperarias'
import { Modal } from './Modal'
import { useModoPanel } from './modo'

const chipDe = (f: FilaFlujo) => (f.entidad === 'fraccionado' && f.estado === 'activo' ? 'fraccionado' : f.estado)

/** Qué está abierto de un lote: su detalle (miembro null) o el detalle de uno de sus miembros. */
export type LoteAbierto = { miembro: string | null }

const ETIQUETA = { asignar: 'Asignar operarias', pausar: 'Pausar', reanudar: 'Reanudar' } as const

// El botón a la vista de una orden del lote: lo mismo que hace su detalle (por una operaria o por el panel).
function AccionPrincipal({
  fila,
  habilitado,
  onAccion,
  onCambio,
  onFaltaCargar,
}: {
  fila: FilaFlujo
  habilitado: boolean
  onAccion: (a: Accion) => void
  /** Abre el detalle de la orden, donde están los cuadros de Pallets. */
  onFaltaCargar: () => void
  onCambio: () => void
}) {
  const modo = useModoPanel()
  const esEncargada = modo.modo === 'encargada'
  const activas = fila.operarias ?? []
  const gestion = useGestionOperarias({
    orden: { entidad: fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado', id: fila.id, estado: fila.estado, producto_tipo: fila.producto_tipo, titulo: tituloOrden(fila), cantidad: fila.cantidad },
    activas,
    onCambio,
    onFaltaCargar,
    asignadas: modoDemo ? [] : (fila.asignadas ?? []),
  })
  const a = accionPrincipal(fila)
  if (!a) return null
  const esperando = !modoDemo && a === 'asignar' && (fila.asignadas ?? []).length > 0 && (fila.asignadas ?? []).every((x) => x.ocupada_en)
  const tocar = () => {
    if (a === 'asignar' || porOperaria({ entidad: fila.entidad, accion: a, activas: activas.length, esEncargada })) void gestion.ejecutar(a)
    else onAccion(a)
  }
  return (
    <>
      <button type="button" className={`boton-mini${a === 'asignar' ? ' principal' : ''}`} disabled={!habilitado || esperando} title={esperando ? 'Esperando a que se liberen' : undefined} onClick={tocar}>
        {a === 'asignar' && (fila.asignadas ?? []).length > 0 && !modoDemo ? 'Iniciar' : ETIQUETA[a]}
      </button>
      {gestion.aviso && (
        <p className="aviso-panel" role="alert">
          {gestion.aviso}
        </p>
      )}
      {gestion.dialogos}
    </>
  )
}

// Envasados (o fraccionados) del mismo lote en una sola tarjeta: una línea por presentación con su estado.
// Al tocarla, el detalle del lote; desde ahí se entra al detalle de cada orden.
export function TarjetaLote({
  lote,
  nombres,
  habilitado,
  cargadoEn,
  soloLectura = false,
  abrirAlMontar = false,
  exceso = null,
  pendientes = [],
  onAccion,
  onCambio = () => {},
  onEditar,
  onBorrarExcedidos,
  abierto: abiertoExterno,
  palletUnidades = 0,
  etiquetados = [],
  onAbierto,
}: {
  lote: Lote
  nombres: Map<string, string>
  habilitado: boolean
  cargadoEn: number
  /** Monitor de la TV: sin detalle ni botones. */
  soloLectura?: boolean
  /** Abre el detalle del lote apenas se monta (aviso con ?orden= de algún miembro). */
  abrirAlMontar?: boolean
  exceso?: ExcesoGranel | null
  /** Envasados sin iniciar del lote: lo que borraría «Borrar envasados sin iniciar». */
  pendientes?: FilaFlujo[]
  onAccion: (f: FilaFlujo, a: Accion) => void
  onCambio?: () => void
  /** Envasado sin terminar: abre su edición (solo el administrador). */
  onEditar?: (f: FilaFlujo) => void
  onBorrarExcedidos?: () => void
  /**
   * Qué está abierto, guardado afuera (el Flujo): al cambiar de columna la tarjeta se vuelve a montar y,
   * sin esto, el detalle se cerraría justo al asignar operarias. Sin `onAbierto` lo guarda la tarjeta.
   */
  abierto?: LoteAbierto | null
  onAbierto?: (a: LoteAbierto | null) => void
  /** Unidades en pallets pendientes de los miembros (039). */
  palletUnidades?: number
  /** Etiquetados de todas las órdenes del lote: «Etiquetado hecho / total» (sin línea si no hay). */
  etiquetados?: Etiquetado[]
}) {
  const [propio, setPropio] = useState<LoteAbierto | null>(abrirAlMontar ? { miembro: null } : null)
  const estado = onAbierto ? (abiertoExterno ?? null) : propio
  const setEstado = onAbierto ?? setPropio
  useEffect(() => {
    if (onAbierto && abrirAlMontar) onAbierto({ miembro: null })
    // solo al montar: viene de un aviso con ?orden=
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const disparador = useRef<HTMLButtonElement>(null)
  const { miembros, representante, titulo } = lote
  // el miembro abierto, con sus datos al día (el flujo se recarga en vivo); si ya no está en el lote,
  // se vuelve al detalle del lote
  const abierto = estado?.miembro ? (miembros.find((m) => m.id === estado.miembro) ?? null) : null
  const detalle = !!estado && !abierto
  const setDetalle = (si: boolean) => setEstado(si ? { miembro: null } : null)
  const setMiembro = (m: FilaFlujo | null) => setEstado(m ? { miembro: m.id } : { miembro: null })
  const operarias = [...new Set(miembros.flatMap((m) => (m.estado === 'finalizado' ? [] : nombresOperarias(m, nombres))))]
  const unidad = unidadDeProducto(representante.producto_tipo)
  const etq = progreso(etiquetados)

  const cuerpo = (
    <>
      <span className="tf-cabecera">
        <span className="tf-titulo">
          <span className="tf-nombre">{titulo}</span>
          <span className="tf-meta">
            <span className="tl-cuenta">{`${miembros.length} ${lote.entidad === 'envasado' ? 'envasados' : 'fraccionados'}`}</span>
            {representante.tanque_codigo && <span className="mono">{representante.tanque_codigo}</span>}
            {exceso && <span className="tf-granel">No coincide con el granel</span>}
            {palletUnidades > 0 && <BotonPallet tipo={tipoPallet(representante.producto_tipo)} chico unidades={palletUnidades} />}
          </span>
        </span>
      </span>
      <ul className="tl-miembros">
        {miembros.map((m) => (
          <li key={m.id}>
            <span className="tl-nombre">{tituloTarea(m)}</span>
            <Chip estado={chipDe(m)} clave={`${m.entidad}-${m.id}`} />
            {['cola', 'activo', 'pausado'].includes(m.estado) && !modoDemo && <ChipEspera asignadas={m.asignadas} />}
            {faltaEtiquetado(m, etiquetados) && <span className="tf-falta-etq">Falta etiquetado</span>}
          </li>
        ))}
      </ul>
      {etq.total > 0 && <span className="tl-etiquetado mono">{`Etiquetado ${etq.hecho} / ${etq.total}`}</span>}
      {operarias.length > 0 && (
        <span className="tf-operarias" title={operarias.join(' · ')}>
          {operarias.join(' · ')}
        </span>
      )}
    </>
  )

  return (
    <motion.article
      layout
      layoutId={`lote-${lote.clave}`}
      className="tarjeta-flujo tarjeta-lote"
      aria-label={titulo}
      style={{ '--producto': representante.color ?? undefined } as CSSProperties}
    >
      {soloLectura ? (
        <div className="tf-cuerpo">{cuerpo}</div>
      ) : (
        <button
          ref={disparador}
          type="button"
          className="tf-cuerpo tf-abrir"
          aria-haspopup="dialog"
          aria-label={`Ver detalle de ${titulo}`}
          onClick={() => setDetalle(true)}
        >
          {cuerpo}
        </button>
      )}

      {detalle && (
        <Modal titulo={titulo} etiqueta={`Detalle del ${titulo}`} clase="modal-flujo" volverA={disparador} onCerrar={() => setDetalle(false)}>
          {exceso && (
            <AvisoGranel
              texto={exceso.texto}
              pendientes={pendientes}
              unidad={unidad}
              habilitado={habilitado}
              onBorrar={
                onBorrarExcedidos &&
                (() => {
                  setDetalle(false)
                  onBorrarExcedidos()
                })
              }
            />
          )}
          <section className="detalle-seccion" aria-label="Presentaciones">
            <h3>{lote.entidad === 'envasado' ? 'Envasados del lote' : 'Fraccionados del lote'}</h3>
            <ul className="tl-detalle">
              {miembros.map((m) => {
                const quienes = nombresOperarias(m, nombres)
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="tl-abrir"
                      onClick={() => setMiembro(m)}
                    >
                      {tituloTarea(m)}
                    </button>
                    <Chip estado={chipDe(m)} />
                    <span className="tl-vence">{m.vencimiento ? `Vence ${fechaVence(m.vencimiento)}` : 'Sin vencimiento'}</span>
                    {quienes.length > 0 && <span className="df-env-quien">{quienes.join(' · ')}</span>}
                    {!modoDemo && ['activo', 'pausado', 'finalizado'].includes(m.estado) && (
                      // pallet de esta presentación: abre su detalle, donde se declara (039)
                      <BotonPallet
                        tipo={tipoPallet(m.producto_tipo)}
                        chico
                        estatico
                        etiqueta={`Declarar pallet de ${tituloTarea(m)}`}
                        onClick={() => setMiembro(m)}
                      />
                    )}
                    <span className="tl-accion">
                      <AccionPrincipal fila={m} habilitado={habilitado} onAccion={(a) => onAccion(m, a)} onCambio={onCambio} onFaltaCargar={() => setMiembro(m)} />
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        </Modal>
      )}

      {abierto && (
        <DetalleFlujo
          fila={abierto}
          envasados={[]}
          nombres={nombres}
          habilitado={habilitado}
          cargadoEn={cargadoEn}
          volverA={disparador}
          onAccion={(a) => onAccion(abierto, a)}
          onCambio={onCambio}
          onEditar={
            onEditar && abierto.entidad === 'envasado' && abierto.estado !== 'finalizado'
              ? () => {
                  setDetalle(false)
                  onEditar(abierto)
                }
              : undefined
          }
          onCerrar={() => setMiembro(null)}
        />
      )}
    </motion.article>
  )
}
