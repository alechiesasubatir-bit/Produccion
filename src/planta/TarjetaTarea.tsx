import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { accionesPosibles, type Accion } from '../domain/acciones'
import { nivelTanque, type EstadoTanque } from '../domain/tanque'
import { esUltima, etiquetaAccion, formatoCronometro, segundosTranscurridos, tituloTarea, type Tarea } from '../domain/tareas'
import { setVencimientoOrden } from '../lib/acciones'
import { etapasDe } from '../domain/etapas'
import { ChipPrioridad } from '../ui/ChipPrioridad'
import { Chip } from '../ui/Chip'
import { Etapas } from '../ui/Etapas'
import { Tanque } from '../ui/Tanque'
import { useSalto } from '../ui/useSalto'

// Estado de tanque equivalente para el mini-tanque de la tarjeta.
function estadoMiniTanque(t: Tarea): EstadoTanque {
  if (t.entidad === 'fabricacion') return t.estado as EstadoTanque
  if (t.estado === 'activo') return 'envasando'
  if (t.estado === 'pausado') return 'env_pausado'
  return 'cola_env'
}

const estaEnCurso = (t: Tarea) => ['fabricando', 'pausada', 'activo', 'pausado'].includes(t.estado)

export function Cronometro({ tarea, cargadoEn }: { tarea: Pick<Tarea, 'min_efectivos' | 'corriendo'>; cargadoEn: number }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    if (!tarea.corriendo) return
    const id = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [tarea.corriendo])
  if (tarea.min_efectivos === null && !tarea.corriendo) return null
  return (
    <span className="cronometro" role="timer">
      {formatoCronometro(segundosTranscurridos(tarea, cargadoEn, ahora))}
    </span>
  )
}

const fechaAr = (iso: string) => iso.split('-').reverse().join('/')

function Vencimiento({
  entidad,
  id,
  vencimiento,
  empleadoId,
  habilitado,
}: {
  entidad: Tarea['entidad']
  id: string
  vencimiento: string | null
  empleadoId?: string
  habilitado: boolean
}) {
  const [editando, setEditando] = useState(false)
  const [fecha, setFecha] = useState(vencimiento ?? '')
  // Valor recién guardado: vale hasta que Realtime traiga uno distinto del que había.
  const [local, setLocal] = useState<{ base: string | null; fecha: string } | null>(null)
  const valor = local && local.base === vencimiento ? local.fecha : vencimiento
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    if (!fecha || guardando) return
    setGuardando(true)
    const r = await setVencimientoOrden({ entidad, id, fecha, empleadoId })
    setGuardando(false)
    if (!r.ok) return setError(r.texto)
    setError(null)
    setLocal({ base: vencimiento, fecha })
    setEditando(false)
  }
  if (editando)
    return (
      <div className="tarea-vencimiento">
        <input type="date" aria-label="Fecha de vencimiento" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <button type="button" className="boton" disabled={!habilitado || !fecha || guardando} onClick={() => void guardar()}>
          Guardar
        </button>
        <button type="button" className="boton boton-sec" onClick={() => { setEditando(false); setError(null) }}>
          Cancelar
        </button>
        {error && <p className="aviso-planta" role="alert">{error}</p>}
      </div>
    )
  const abrir = () => { setFecha(valor ?? ''); setEditando(true) }
  return (
    <div className="tarea-vencimiento">
      {valor ? (
        <>
          <span>Vence: {fechaAr(valor)}</span>
          <button type="button" className="boton boton-sec" aria-label="Cambiar vencimiento" disabled={!habilitado} onClick={abrir}>
            ✎
          </button>
        </>
      ) : (
        <button type="button" className="boton boton-sec" disabled={!habilitado} onClick={abrir}>
          Cargar vencimiento
        </button>
      )}
    </div>
  )
}

export function TarjetaTarea({
  tarea,
  disponible,
  habilitado,
  cargadoEn,
  onAccion,
  checklist,
  bloqueoFinalizar,
  enCurso = false,
  empleadoId,
  onControlar,
  esperandoLiberacion = false,
  asignadaA = null,
  bloqueadaPorPausa = false,
  onTanque,
}: {
  tarea: Tarea
  disponible: boolean
  habilitado: boolean
  cargadoEn: number
  onAccion: (a: Accion) => void
  // Checklist de materias primas (solo fabricaciones propias en curso con MP).
  checklist?: ReactNode
  // Si viene, Finalizar queda deshabilitado y se muestra este motivo.
  bloqueoFinalizar?: string | null
  // Orden en curso de otras: la única acción es sumarse.
  enCurso?: boolean
  // Operaria de la sesión: para «Con: …» y para saber si es la última.
  empleadoId?: string
  // Fabricación en control: la única acción es cargar los parámetros de liberación.
  onControlar?: () => void
  /** Ya envió los parámetros: espera que admin o encargada aprueben (037). */
  esperandoLiberacion?: boolean
  /** Disponible pero asignada a otra fabricante: se muestra a quién (cualquiera la puede iniciar). */
  asignadaA?: string | null
  // Planta en pausa general: las acciones quedan deshabilitadas (los parámetros de liberación no).
  bloqueadaPorPausa?: boolean
  /** Fabricación en cola: la fabricante elige o cambia el tanque (071). */
  onTanque?: () => void
}) {
  const enControl = tarea.estado === 'en_control'
  const propia = !disponible && !enCurso && !enControl
  const ultima = propia && !!empleadoId && esUltima(tarea, empleadoId)
  const acciones: Accion[] = enControl
    ? []
    : disponible
    ? ['iniciar']
    : enCurso
      ? ['sumarse']
      : [...accionesPosibles(tarea.entidad, tarea.estado, 'planta'), ...(estaEnCurso(tarea) ? (['salir'] as Accion[]) : [])]
  const otras = (tarea.operarias ?? []).filter((o) => o.empleado_id !== empleadoId).map((o) => o.nombre)
  const idUltima = useId()
  const estado = estadoMiniTanque(tarea)
  const idBloqueo = useId()
  const clave = `${tarea.entidad}-${tarea.id}`
  const tarjeta = useSalto<HTMLElement>(tarea.estado, clave)
  const etapas = etapasDe(tarea.entidad, tarea.estado)

  return (
    <article
      ref={tarjeta}
      className="tarjeta-tarea"
      aria-label={tituloTarea(tarea)}
      style={{ '--producto': tarea.color ?? undefined } as CSSProperties}
    >
      {tarea.tanque_codigo && (
        <Tanque
          estado={estado}
          color={tarea.color ?? undefined}
          tipo={tarea.producto_tipo}
          ancho={44}
          nivel={nivelTanque({ estado, capacidad: 1, litros: 1, litrosRestantes: 1, progresoFab: 0.6 })}
          etiqueta={`Tanque ${tarea.tanque_codigo}`}
        />
      )}
      <div className="tarea-info">
        <span className="tarea-titulo">{tituloTarea(tarea)}</span>
        <span className="tarea-meta">
          {tarea.tanque_codigo && !tarea.tanque_ocupado && <span className="tarea-tanque">{tarea.tanque_codigo}</span>}
          {/* en cola con su tanque todavía ocupado (061): se toma cuando se libere */}
          {tarea.tanque_codigo && tarea.tanque_ocupado && <span className="tarea-tanque-ocupado">Tanque {tarea.tanque_codigo} ocupado</span>}
          <Chip estado={tarea.entidad === 'fraccionado' && tarea.estado === 'activo' ? 'fraccionado' : tarea.estado} clave={clave} />
          <ChipPrioridad fila={tarea} />
          {tarea.lote && <span className="tarea-lote">Lote {tarea.lote}</span>}
          {tarea.lote_doc && tarea.lote_doc !== tarea.lote && <span className="tarea-lote">Lote doc. {tarea.lote_doc}</span>}
          {enControl && tarea.control_intento !== null && <span className="tarea-intento">Intento {tarea.control_intento}</span>}
          {enControl && esperandoLiberacion && <span className="tarea-esperando">Esperando liberación</span>}
          {disponible && asignadaA && <span className="tarea-con">Asignada a {asignadaA}</span>}
          {otras.length > 0 && <span className="tarea-con">Con: {otras.join(' · ')}</span>}
        </span>
        {etapas && <Etapas etapas={etapas} />}
      </div>
      {tarea.control_rechazo && <span className="tarea-rechazo">Rechazado: {tarea.control_rechazo}</span>}
      {!enControl && <Cronometro tarea={tarea} cargadoEn={cargadoEn} />}
      {tarea.entidad !== 'fabricacion' && (
        <span className="tarea-etiqueta">{tarea.etiqueta ? `Etiqueta: ${tarea.etiqueta}` : 'Sin etiquetar'}</span>
      )}
      {/* envasado sin fecha efectiva (granel sin fecha, iniciado desde el panel): se carga en el envasado */}
      {propia && (tarea.entidad !== 'envasado' || tarea.vencimiento === null) && (
        <Vencimiento entidad={tarea.entidad} id={tarea.id} vencimiento={tarea.vencimiento} empleadoId={empleadoId} habilitado={habilitado} />
      )}
      {/* envasado: la fecha es la del granel (o la cargada al iniciarlo): solo se muestra */}
      {propia && tarea.entidad === 'envasado' && tarea.vencimiento && (
        <div className="tarea-vencimiento">
          <span>Vence: {fechaAr(tarea.vencimiento)}</span>
        </div>
      )}
      <div className="tarea-acciones">
        {enControl && (
          <button type="button" className="accion accion-controlar" disabled={!habilitado} onClick={onControlar}>
            {esperandoLiberacion ? 'Volver a enviar parámetros' : 'Parámetros de liberación'}
          </button>
        )}
        {onTanque && tarea.entidad === 'fabricacion' && tarea.estado === 'cola' && (
          <button type="button" className="accion accion-tanque" disabled={!habilitado || bloqueadaPorPausa} onClick={onTanque}>
            {tarea.tanque_codigo ? 'Cambiar tanque' : 'Elegir tanque'}
          </button>
        )}
        {acciones.map((a) => {
          // la última no queda atrapada: deja la orden sin terminar y otra la sigue (033)
          const dejar = a === 'salir' && ultima
          const bloqueada = a === 'finalizar' && !!bloqueoFinalizar
          return (
            <button
              key={a}
              type="button"
              className={`accion accion-${a}`}
              disabled={!habilitado || bloqueada || bloqueadaPorPausa}
              aria-describedby={dejar ? idUltima : bloqueada ? idBloqueo : undefined}
              onClick={() => onAccion(a)}
            >
              {dejar ? 'Dejar sin terminar' : etiquetaAccion(a, disponible)}
            </button>
          )
        })}
        {ultima && acciones.includes('salir') && (
          <span id={idUltima} className="bloqueo-finalizar">
            Si la dejás, queda pausada para que otra la siga
          </span>
        )}
        {bloqueoFinalizar && acciones.includes('finalizar') && (
          <span id={idBloqueo} className="bloqueo-finalizar">
            {bloqueoFinalizar}
          </span>
        )}
      </div>
      {checklist && <div className="tarea-checklist">{checklist}</div>}
    </article>
  )
}
