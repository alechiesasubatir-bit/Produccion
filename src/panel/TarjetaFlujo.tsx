import { motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Accion } from '../domain/acciones'
import type { ExcesoGranel } from '../domain/alertas'
import { pendiente, type Etiquetado } from '../domain/etiquetado'
import type { FilaFlujo } from '../domain/flujo'
import { tituloTarea } from '../domain/tareas'
import { modoDemo } from '../lib/modoDemo'
import { Cronometro } from '../planta/TarjetaTarea'
import { etapasDe } from '../domain/etapas'
import { tipoPallet } from '../domain/etiquetaPallet'
import { BotonPallet } from '../ui/BotonPallet'
import { Chip } from '../ui/Chip'
import { ChipEspera } from '../ui/ChipEspera'
import { ChipPrioridad } from '../ui/ChipPrioridad'
import { Etapas } from '../ui/Etapas'
import { Tanque } from '../ui/Tanque'
import { useSalto } from '../ui/useSalto'
import { AsignarTanque } from './AsignarTanque'
import { DetalleFlujo } from './DetalleFlujo'
import { DialogoControl } from './DialogoControl'
import { FranjaEtiquetado } from './FranjaEtiquetado'
import { estadoMini, nivelMini, nombresOperarias } from './flujoMini'

function Barra({ pct, etiqueta, pasado = false }: { pct: number; etiqueta: string; pasado?: boolean }) {
  return (
    <span
      className={`avance${pasado ? ' pasado' : ''}`}
      role="progressbar"
      aria-label={etiqueta}
      aria-valuenow={Math.min(pct, 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: `${Math.min(pct, 100)}%` }} />
    </span>
  )
}

// Como el cronómetro: minutos efectivos al cargar + lo transcurrido desde la carga.
function AvanceEstimado({ efectivos, cargadoEn, estimado }: { efectivos: number; cargadoEn: number; estimado: number }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])
  const transcurridos = efectivos + Math.max(0, ahora - cargadoEn) / 60_000
  const pct = Math.round((transcurridos / estimado) * 100)
  return <Barra pct={pct} pasado={pct > 100} etiqueta={`Avance estimado: ${pct} % de ${estimado} min`} />
}

export function TarjetaFlujo({
  fila,
  nombres,
  habilitado,
  cargadoEn,
  envasados = [],
  proyeccionMin = null,
  soloLectura = false,
  onAccion,
  onCambio,
  onCargarEnvasado,
  onEditar,
  abrirAlMontar = false,
  abrirControlAlMontar = false,
  esperandoLiberacion = false,
  palletUnidades = 0,
  exceso = null,
  pendientes = [],
  onBorrarExcedidos,
  etiquetados = [],
  onCambioEtiquetado,
}: {
  fila: FilaFlujo
  nombres: Map<string, string>
  habilitado: boolean
  cargadoEn: number
  /** Envasados cargados sobre esta fabricación, para el detalle. */
  envasados?: FilaFlujo[]
  /** Minutos estimados por la velocidad histórica (null si no hay historial). */
  proyeccionMin?: number | null
  /** Sin detalle ni botones (Monitor de la TV). */
  soloLectura?: boolean
  onAccion: (a: Accion) => void
  /** Recarga el flujo tras asignar, sumar o sacar operarias. */
  onCambio?: () => void
  /** Fabricación lista: abre Nueva orden → Envasado con este tanque. */
  onCargarEnvasado?: () => void
  /** Envasado sin terminar: abre el diálogo de edición. */
  onEditar?: () => void
  /** Abre el detalle apenas se monta (viene de un aviso con ?orden=). */
  abrirAlMontar?: boolean
  /** Abre directo la liberación (viene de la alerta «Falta firma de liberación», 037). */
  abrirControlAlMontar?: boolean
  /** La fabricante ya envió los parámetros: falta que admin o encargada liberen. */
  esperandoLiberacion?: boolean
  /** Unidades en pallets pendientes de retirar (039). */
  palletUnidades?: number
  /** Los envasados de su lote se pasan del granel (036). */
  exceso?: ExcesoGranel | null
  /** Envasados sin iniciar de ese lote: lo que se borraría. */
  pendientes?: FilaFlujo[]
  onBorrarExcedidos?: () => void
  /** Etiquetados del envasado/fraccionado: van en la franja «🏷 Etiquetado» al pie. */
  etiquetados?: Etiquetado[]
  /** Recarga tras accionar un etiquetado desde la franja (si falta, onCambio). */
  onCambioEtiquetado?: () => void
}) {
  const [detalle, setDetalle] = useState(abrirAlMontar)
  const [controlando, setControlando] = useState(abrirControlAlMontar)
  const [asignandoTanque, setAsignandoTanque] = useState(false)
  const cerrarControl = useCallback(() => setControlando(false), [])
  const disparador = useRef<HTMLButtonElement>(null)
  // salto cuando la orden cambia de estado en vivo
  const clave = `${fila.entidad}-${fila.id}`
  const tarjeta = useSalto<HTMLElement>(fila.estado, clave)
  const operarias = nombresOperarias(fila, nombres)
  // la dejaron sin terminar (033): pausada y sin nadie trabajando (no cuenta la asignada de origen)
  const sinNadie = (fila.estado === 'pausada' || fila.estado === 'pausado') && (fila.operarias ?? []).length === 0
  const titulo = tituloTarea(fila)
  const etapas = etapasDe(fila.entidad, fila.estado)
  const enControl = fila.entidad === 'fabricacion' && fila.estado === 'en_control'
  // Terminó la orden pero no su etiquetado (063): la tarjeta sigue en la línea y lo dice.
  const faltaEtiquetado = fila.estado === 'finalizado' && etiquetados.some(pendiente)
  const sinTanque = fila.entidad === 'fabricacion' && !fila.tanque_codigo
  // En cola el administrador le pone, cambia o saca el tanque (029).
  const tanqueAsignable = fila.entidad === 'fabricacion' && fila.estado === 'cola'
  const editable = !!onEditar && fila.entidad === 'envasado' && fila.estado !== 'finalizado' && fila.estado !== 'cancelado'
  // Fabricación esperando envasado: cuánto ya se envasó del tanque.
  const envasadoPct =
    fila.entidad === 'fabricacion' && fila.estado === 'para_envasar' && fila.litros && fila.litros_restantes !== null
      ? Math.round(((fila.litros - fila.litros_restantes) / fila.litros) * 100)
      : null

  // Lo que abre otro diálogo cierra antes el detalle: dos modales a la vez pelean por Escape y el foco.
  const yDespues = (f?: () => void) => (f ? () => (setDetalle(false), f()) : undefined)

  const cuerpo = (
    <>
      <span className="tf-cabecera">
        {fila.tanque_codigo && <Tanque estado={estadoMini(fila)} color={fila.color ?? undefined} tipo={fila.producto_tipo} nivel={nivelMini(fila)} ancho={22} />}
        <span className="tf-titulo">
          <span className="tf-nombre" title={titulo}>
            {titulo}
          </span>
          <span className="tf-meta">
            <Chip estado={fila.entidad === 'fraccionado' && fila.estado === 'activo' ? 'fraccionado' : fila.estado} clave={clave} />
            <ChipPrioridad fila={fila} />
            {['cola', 'activo', 'pausado'].includes(fila.estado) && !modoDemo && <ChipEspera asignadas={fila.asignadas} />}
            {fila.tanque_codigo && !fila.tanque_ocupado && <span className="mono">{fila.tanque_codigo}</span>}
            {fila.tanque_codigo && fila.tanque_ocupado && <span className="tf-tanque-ocupado">Tanque {fila.tanque_codigo} ocupado</span>}
            {sinTanque && <span className="tf-sin-tanque">Sin tanque</span>}
            {esperandoLiberacion && <span className="tf-esperando">Falta firma de liberación</span>}
            {faltaEtiquetado && <span className="tf-falta-etq">Falta etiquetado</span>}
            {exceso && <span className="tf-granel">No coincide con el granel</span>}
            {palletUnidades > 0 && <BotonPallet tipo={tipoPallet(fila.producto_tipo)} chico unidades={palletUnidades} />}
          </span>
        </span>
        <Cronometro tarea={fila} cargadoEn={cargadoEn} />
      </span>
      {sinNadie ? (
        <span className="tf-sin-nadie">Sin nadie: asigná quién sigue</span>
      ) : (
        operarias.length > 0 && (
          <span className="tf-operarias" title={operarias.join(' · ')}>
            {operarias.join(' · ')}
          </span>
        )
      )}
      {etapas && <Etapas etapas={etapas} />}
      {fila.corriendo && proyeccionMin ? (
        <AvanceEstimado efectivos={fila.min_efectivos ?? 0} cargadoEn={cargadoEn} estimado={proyeccionMin} />
      ) : envasadoPct !== null ? (
        <Barra pct={envasadoPct} etiqueta={`Envasado: ${envasadoPct} % del tanque`} />
      ) : null}
    </>
  )

  return (
    <motion.article
      ref={tarjeta}
      layout
      layoutId={`${fila.entidad}-${fila.id}`}
      className="tarjeta-flujo"
      aria-label={titulo}
      style={{ '--producto': fila.color ?? undefined } as CSSProperties}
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
      {!soloLectura && (
        <FranjaEtiquetado etiquetados={etiquetados} habilitado={habilitado} onCambio={onCambioEtiquetado ?? onCambio ?? (() => {})} />
      )}
      {detalle && (
        <DetalleFlujo
          fila={fila}
          envasados={envasados}
          nombres={nombres}
          habilitado={habilitado}
          cargadoEn={cargadoEn}
          volverA={disparador}
          onAccion={onAccion}
          onCambio={onCambio}
          onControlar={enControl ? yDespues(() => setControlando(true)) : undefined}
          onCargarEnvasado={yDespues(onCargarEnvasado)}
          onEditar={editable ? yDespues(onEditar) : undefined}
          onAsignarTanque={tanqueAsignable ? yDespues(() => setAsignandoTanque(true)) : undefined}
          exceso={exceso}
          pendientes={pendientes}
          onBorrarExcedidos={yDespues(onBorrarExcedidos)}
          onCerrar={() => setDetalle(false)}
        />
      )}
      {asignandoTanque && (
        <AsignarTanque
          fila={fila}
          onCerrar={() => setAsignandoTanque(false)}
          onHecho={() => {
            setAsignandoTanque(false)
            onCambio?.()
          }}
        />
      )}
      {controlando && (
        <DialogoControl
          fabricacionId={fila.id}
          intento={fila.control_intento ?? 1}
          producto={fila.producto ?? undefined}
          onCerrar={cerrarControl}
        />
      )}
    </motion.article>
  )
}
