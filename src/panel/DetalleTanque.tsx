import { useCallback, useEffect, useMemo, useState } from 'react'
import { accionesPosibles, type Accion, type Entidad } from '../domain/acciones'
import { progreso } from '../domain/etiquetado'
import { textoEventoOperaria } from '../domain/recorrido'
import { nivelTanque } from '../domain/tanque'
import { confirmacionPanel, etiquetaPanel } from '../domain/tareas'
import { unidadDeProducto } from '../domain/unidades'
import { accionPanel } from '../lib/acciones'
import { useRealtime } from '../lib/useRealtime'
import type { OperariaEnOrden } from '../domain/participaciones'
import { mensajeError } from '../lib/errores'
import type { EstadoTanqueFila } from '../pages/ParedTanques'
import { Chip } from '../ui/Chip'
import { Tanque } from '../ui/Tanque'
import { TablaMp } from './TablaMp'
import { ControlesOrden } from './ControlesOrden'
import { DialogoControl } from './DialogoControl'
import { useIniciarFabricacion } from './IniciarFabricacion'
import { useCancelarFabricacion } from './CancelarFabricacion'
import { useGestionOperarias } from './GestionOperarias'
import { EditarEnvasado } from './EditarEnvasado'
import { cargarEtiquetados } from './datosEtiquetados'
import { cargarControles, cargarEnvasadosDeFabricacion, cargarFabricacion, cargarParticipaciones, cargarRecorrido, type DatosFabricacion, type EventoRecorrido } from './datosTanque'
import { useModoPanel } from './modo'
import { Modal } from './Modal'
import { PedirMotivo } from '../planta/PedirMotivo'
import { OperariasOrden } from './OperariasOrden'
import { QrTanque } from './QrTanque'

const VERBOS: Record<string, string> = {
  crear: 'creó',
  iniciar: 'inició',
  pausar: 'pausó',
  reanudar: 'reanudó',
  finalizar: 'finalizó',
  cancelar: 'canceló',
  editar: 'editó',
}
const CONFIRMAR: Accion[] = ['cancelar', 'finalizar']

const hora = (at: string) =>
  new Date(at).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' })
const fechaAr = (iso: string) => iso.split('-').reverse().join('/')

// El estado del tanque mezcla fabricación y envasado: se separan para ofrecer acciones de cada uno.
function estadosDe(t: EstadoTanqueFila): { fabricacion: string | null; envasado: string | null } {
  const env: Record<string, string> = { envasando: 'activo', env_pausado: 'pausado', cola_env: 'cola' }
  if (t.estado === 'libre') return { fabricacion: null, envasado: null }
  if (t.estado in env) return { fabricacion: 'para_envasar', envasado: env[t.estado] }
  return { fabricacion: t.estado, envasado: null }
}

function Acciones({
  entidad,
  id,
  estado,
  titulo,
  productoTipo,
  onHecho,
  onCargarEnvasado,
  onEditar,
  tanqueCodigo = null,
  asignada = null,
}: {
  /** Fabricante asignada a la orden: viene marcada al iniciar. */
  asignada?: string | null
  /** Para la casilla de tanque limpio al iniciar una fabricación (034). */
  tanqueCodigo?: string | null
  entidad: Entidad
  id: string
  estado: string
  titulo: string
  productoTipo: EstadoTanqueFila['producto_tipo']
  onHecho: (error: string | null) => void
  onCargarEnvasado?: () => void
  onEditar?: () => void
}) {
  const [confirmando, setConfirmando] = useState<Accion | null>(null)
  // Pausar una fabricación pide el motivo antes de mandar la acción (064).
  const [pidiendoMotivo, setPidiendoMotivo] = useState(false)
  const modo = useModoPanel()
  const acciones = accionesPosibles(entidad, estado, modo.modo === 'encargada' ? 'encargada' : 'panel')
  if (modo.modo === 'encargada') onCargarEnvasado = onEditar = undefined
  const lista = entidad === 'fabricacion' && estado === 'para_envasar' && !!onCargarEnvasado
  // Envasado y fraccionado van por una operaria concreta (la base se lo exige a la encargada).
  const esOperaria = entidad !== 'fabricacion'
  const esEncargada = modo.modo === 'encargada'
  const gestion = useGestionOperarias({
    orden: { entidad: entidad === 'fraccionado' ? 'fraccionado' : 'envasado', id, estado, producto_tipo: productoTipo, titulo },
    activas: async (): Promise<OperariaEnOrden[]> =>
      (await cargarParticipaciones(entidad, id))
        .filter((p) => p.hasta === null)
        .map((p) => ({ empleado_id: p.empleado_id, nombre: p.nombre, desde: p.desde })),
    onCambio: () => onHecho(null),
    permitirEspera: false,
    // Sin operarias, solo el administrador cierra por el panel: la encargada sin empleado recibiría
    // NO_AUTORIZADO y volvería a «¿Quién sos?».
    sinOperarias: () => (esEncargada ? onHecho('Asigná operarias primero.') : void accionar('finalizar')),
    pausarSinNadie: esEncargada ? undefined : () => void accionar('pausar'),
  })
  // Una fabricación no se inicia sin fabricante (031): el panel pregunta quién la fabrica.
  const iniciar = useIniciarFabricacion({ id, tanque: tanqueCodigo, asignada, onHecho })
  // Cancelar una fabricación con envasados encima pregunta si se cancelan también.
  const cancelacion = useCancelarFabricacion({ id, envasados: () => cargarEnvasadosDeFabricacion(id), onHecho })
  if (acciones.length === 0 && !lista) return null

  const accionar = async (a: Accion, motivo?: string) => {
    if (entidad === 'fabricacion' && a === 'pausar' && !motivo) return setPidiendoMotivo(true)
    const r = await accionPanel({
      entidad,
      id,
      accion: a,
      ...(modo.modo === 'encargada' && { registra: modo.encargada.empleado_id }),
      ...(motivo && { motivo }),
    })
    // Sin firma válida: que vuelva a elegir quién es.
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    onHecho(r.ok ? null : r.texto)
  }

  const tocar = async (a: Accion) => {
    if (entidad === 'fabricacion' && a === 'iniciar') {
      setConfirmando(null)
      return iniciar.pedir()
    }
    // reanudar envasado/fraccionado va siempre por una operaria: si quedó sin nadie, se elige quién (033)
    // pausar declara lo hecho por cada una (072)
    if (esOperaria && (a === 'finalizar' || a === 'reanudar' || a === 'pausar')) {
      setConfirmando(null)
      return gestion.ejecutar(a as 'pausar' | 'reanudar' | 'finalizar')
    }
    if (CONFIRMAR.includes(a) && confirmando !== a) {
      setConfirmando(a)
      return
    }
    setConfirmando(null)
    if (entidad === 'fabricacion' && a === 'cancelar') return cancelacion.pedir()
    if (entidad === 'fabricacion' && a === 'reanudar') {
      // quedó sin nadie (033): la base pide quién la retoma
      const r = await accionPanel({ entidad, id, accion: a })
      if (!r.ok && r.codigo === 'FABRICANTE_REQUERIDA') return iniciar.pedir('reanudar')
      return onHecho(r.ok ? null : r.texto)
    }
    return accionar(a)
  }

  return (
    <div className="detalle-acciones">
      <span className="detalle-etiqueta">{titulo}</span>
      {lista && (
        <button type="button" className="boton-mini principal" onClick={onCargarEnvasado}>
          Cargar envasado
        </button>
      )}
      {onEditar && (
        <button type="button" className="boton-mini discreto" onClick={onEditar}>
          Editar
        </button>
      )}
      {esOperaria && estado === 'cola' && (
        <button type="button" className="boton-mini principal" onClick={() => void gestion.ejecutar('asignar')}>
          Asignar operarias
        </button>
      )}
      {acciones
        .filter((a) => !(esOperaria && a === 'iniciar'))
        .map((a) => (
        <button
          key={a}
          type="button"
          className={`boton-mini${confirmando === a ? ' confirmar' : ''}${lista && a === 'finalizar' ? ' discreto' : ''}`}
          onClick={() => void tocar(a)}
        >
          {confirmando === a ? confirmacionPanel(entidad, estado, a) : etiquetaPanel(entidad, estado, a)}
        </button>
      ))}
      {gestion.aviso && (
        <p className="aviso-panel" role="alert">
          {gestion.aviso}
        </p>
      )}
      {gestion.dialogos}
      {iniciar.dialogo}
      {cancelacion.dialogo}
      {pidiendoMotivo && (
        <Modal clase="modal-declarar" etiqueta="Motivo de la pausa" onCerrar={() => setPidiendoMotivo(false)}>
          <PedirMotivo
            titulo="¿Por qué se pausa la fabricación?"
            onConfirmar={(motivo) => {
              setPidiendoMotivo(false)
              void accionar('pausar', motivo)
            }}
            onCancelar={() => setPidiendoMotivo(false)}
          />
        </Modal>
      )}
    </div>
  )
}

export function DetalleTanque({
  tanque,
  onNuevaOrden,
  onCargarEnvasado,
  onCerrar,
  onCambio,
}: {
  tanque: EstadoTanqueFila
  /** Sin esto no hay «Nueva orden» ni «Cargar envasado» (la encargada no crea órdenes). */
  onNuevaOrden?: (tanqueId: string) => void
  onCargarEnvasado?: (fabricacionId: string) => void
  onCerrar: () => void
  onCambio: () => void
}) {
  const [recorrido, setRecorrido] = useState<EventoRecorrido[]>([])
  const [fabricacion, setFabricacion] = useState<DatosFabricacion | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [controlando, setControlando] = useState(false)
  const [editandoEnv, setEditandoEnv] = useState(false)
  const [intento, setIntento] = useState(1)
  // Etiquetados en vivo (el indicador no se queda viejo mientras se mira el detalle).
  const etqVivos = useRealtime('v_etiquetados', cargarEtiquetados, ['etiquetados', 'participaciones', 'asignaciones'])
  const [envasadosTanque, setEnvasadosTanque] = useState<Set<string>>(() => new Set())
  const cerrarControl = useCallback(() => setControlando(false), [])
  const estados = estadosDe(tanque)
  const esEncargada = useModoPanel().modo === 'encargada'

  useEffect(() => {
    setAviso(null)
    if (!tanque.fabricacion_id) {
      setRecorrido([])
      setFabricacion(null)
      return
    }
    let vigente = true
    const id = tanque.fabricacion_id
    // El próximo intento de control: uno más que los ya registrados.
    if (tanque.estado === 'en_control') {
      cargarControles(id).then(
        (cs) => vigente && setIntento(cs.reduce((m, c) => Math.max(m, c.intento), 0) + 1),
        () => {},
      )
    }
    Promise.all([cargarRecorrido(id), cargarFabricacion(id)]).then(
      ([r, f]) => {
        if (!vigente) return
        setRecorrido(r)
        setFabricacion(f)
      },
      (e: unknown) => vigente && setAviso(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
    // estado incluido: al cambiar el tanque por Realtime se recarga el recorrido
  }, [tanque.fabricacion_id, tanque.estado])

  // Etiquetado de los envasados cargados sobre este tanque (suma de todos sus envasados).
  useEffect(() => {
    if (!tanque.fabricacion_id) {
      setEnvasadosTanque(new Set())
      return
    }
    let vigente = true
    cargarEnvasadosDeFabricacion(tanque.fabricacion_id).then(
      (envs) => vigente && setEnvasadosTanque(new Set(envs.map((e) => e.id))),
      () => {},
    )
    return () => {
      vigente = false
    }
  }, [tanque.fabricacion_id, tanque.estado])
  const etiquetados = useMemo(
    () => etqVivos.datos.filter((e) => e.origen_entidad === 'envasado' && envasadosTanque.has(e.origen_id)),
    [etqVivos.datos, envasadosTanque],
  )
  const etq = progreso(etiquetados)

  const hecho = (error: string | null) => {
    setAviso(error)
    onCambio()
  }

  return (
    <aside className="detalle-tanque" aria-label={`Tanque ${tanque.codigo}`}>
      <header className="detalle-cabecera">
        <h2>{tanque.codigo}</h2>
        {/* En la cabecera y no como renglón aparte: el panel tiene que entrar en pantalla. */}
        {fabricacion?.lote && (
          <p className="detalle-lote">
            {`Lote ${fabricacion.lote}`}
            {fabricacion.vencimiento && ` · Vence ${fechaAr(fabricacion.vencimiento)}`}
          </p>
        )}
        <button type="button" className="boton boton-sec" onClick={onCerrar} aria-label="Cerrar panel">
          ×
        </button>
      </header>
      <div className="detalle-tanque-grande">
        <Tanque
          estado={tanque.estado}
          color={tanque.color ?? undefined}
          tipo={tanque.producto_tipo}
          ancho={100}
          nivel={nivelTanque({
            estado: tanque.estado,
            capacidad: tanque.capacidad_l,
            litros: tanque.litros,
            litrosRestantes: tanque.litros_restantes,
          })}
          etiqueta={`Tanque ${tanque.codigo}`}
        />
        <dl className="detalle-datos">
          <dt>Estado</dt>
          <dd>
            <Chip estado={tanque.estado} />
          </dd>
          <dt>Capacidad</dt>
          <dd>{tanque.capacidad_l} L</dd>
          {tanque.producto && (
            <>
              <dt>Producto</dt>
              <dd>{tanque.producto}</dd>
              <dt>{unidadDeProducto(tanque.producto_tipo) === 'kg' ? 'Kilos' : 'Litros'}</dt>
              <dd>
                {tanque.litros} {unidadDeProducto(tanque.producto_tipo)}
                {tanque.litros_restantes !== null && ` · quedan ${tanque.litros_restantes} ${unidadDeProducto(tanque.producto_tipo)}`}
              </dd>
            </>
          )}
          {etq.total > 0 && (
            <>
              <dt>Etiquetado</dt>
              <dd>{`Etiquetado ${etq.hecho} / ${etq.total}`}</dd>
            </>
          )}
          {tanque.inicio && (
            <>
              <dt>Inicio</dt>
              <dd>{hora(tanque.inicio)}</dd>
            </>
          )}
        </dl>
      </div>

      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}

      {tanque.estado === 'libre' ? (
        onNuevaOrden && (
          <button type="button" className="boton" onClick={() => onNuevaOrden(tanque.tanque_id)}>
            Nueva orden en este tanque
          </button>
        )
      ) : (
        <section className="detalle-seccion">
          <h3>Acciones</h3>
          {tanque.estado === 'en_control' && tanque.fabricacion_id && !esEncargada && (
            <div className="detalle-acciones">
              <span className="detalle-etiqueta">Liberación</span>
              <button type="button" className="boton-mini principal" onClick={() => setControlando(true)}>
                Parámetros de liberación
              </button>
            </div>
          )}
          {estados.fabricacion && tanque.fabricacion_id && !esEncargada && (
            <Acciones
              entidad="fabricacion"
              id={tanque.fabricacion_id}
              tanqueCodigo={tanque.codigo}
              asignada={tanque.operaria_id}
              estado={estados.fabricacion}
              titulo="Fabricación"
              productoTipo={tanque.producto_tipo}
              onHecho={hecho}
              onCargarEnvasado={onCargarEnvasado && (() => onCargarEnvasado(tanque.fabricacion_id!))}
            />
          )}
          {estados.envasado && tanque.envasado_id && (
            <Acciones entidad="envasado" id={tanque.envasado_id} estado={estados.envasado} titulo="Envasado" productoTipo={tanque.producto_tipo} onHecho={hecho} onEditar={() => setEditandoEnv(true)} />
          )}
        </section>
      )}

      {/* Plegada tras «Ver MP (N)» y sin lugar si no hay MP: el panel tiene que entrar en pantalla. */}
      {tanque.fabricacion_id && !esEncargada && <TablaMp fabricacionId={tanque.fabricacion_id} estado={estados.fabricacion} plegable />}

      {tanque.fabricacion_id && (
        <div className="detalle-plegables">
          <details className="detalle-seccion detalle-operarias">
            <summary>Operarias</summary>
            {estados.envasado && tanque.envasado_id && <h4 className="detalle-etiqueta">Fabricación</h4>}
            <OperariasOrden entidad="fabricacion" id={tanque.fabricacion_id} />
            {estados.envasado && tanque.envasado_id && (
              <>
                <h4 className="detalle-etiqueta">Envasado</h4>
                <OperariasOrden entidad="envasado" id={tanque.envasado_id} />
              </>
            )}
          </details>
          {!esEncargada && (
            <details className="detalle-seccion detalle-operarias detalle-control">
              <summary>Parámetros de liberación</summary>
              <ControlesOrden fabricacionId={tanque.fabricacion_id} />
            </details>
          )}
        </div>
      )}

      {editandoEnv && tanque.envasado_id && (
        <EditarEnvasado
          id={tanque.envasado_id}
          onCerrar={() => setEditandoEnv(false)}
          onGuardado={() => {
            setEditandoEnv(false)
            hecho(null)
          }}
        />
      )}
      {controlando && tanque.fabricacion_id && (
        <DialogoControl
          fabricacionId={tanque.fabricacion_id}
          intento={intento}
          producto={tanque.producto ?? undefined}
          onCerrar={cerrarControl}
        />
      )}

      {recorrido.length > 0 && (
        <section className="detalle-seccion">
          <h3>Recorrido</h3>
          <ol className="recorrido">
            {recorrido.map((e, i) => (
              <li key={i}>
                {`${hora(e.at)} · ${textoEventoOperaria(e) ?? `${VERBOS[e.accion] ?? e.accion}${e.entidad === 'envasado' ? ' envasado' : ''} · ${e.quien}`}`}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="detalle-seccion">
        <h3>QR para la tablet</h3>
        <QrTanque codigo={tanque.codigo} />
      </section>
    </aside>
  )
}
