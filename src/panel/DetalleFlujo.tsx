import { useRef, useState, type RefObject } from 'react'
import { tituloOrden } from '../domain/sobranteMerma'
import { accionesPosibles, type Accion } from '../domain/acciones'
import type { ExcesoGranel } from '../domain/alertas'
import type { FilaFlujo } from '../domain/flujo'
import { unidadDeProducto } from '../domain/unidades'
import { fechaVence } from '../domain/vidaUtil'
import { confirmacionPanel, etiquetaPanel, tituloTarea } from '../domain/tareas'
import { ListaConsumibles } from '../planta/ListaConsumibles'
import { Cronometro } from '../planta/TarjetaTarea'
import { etapasDe } from '../domain/etapas'
import { Chip } from '../ui/Chip'
import { ChipEspera } from '../ui/ChipEspera'
import { Etapas } from '../ui/Etapas'
import { Tanque } from '../ui/Tanque'
import { porOperaria as reglaPorOperaria } from './accionesOrden'
import { AvisoGranel } from './AvisoGranel'
import { modoDemo } from '../lib/modoDemo'
import { ControlesOrden } from './ControlesOrden'
import { PalletsOrden } from './PalletsOrden'
import { VencimientoOrden } from './VencimientoOrden'
import { SobranteMermaOrden } from './SobranteMermaOrden'
import { useGestionOperarias } from './GestionOperarias'
import { useIniciarFabricacion } from './IniciarFabricacion'
import { useCancelarFabricacion } from './CancelarFabricacion'
import { Modal } from './Modal'
import { useModoPanel } from './modo'
import { OperariasOrden } from './OperariasOrden'
import { EtiquetadoDeOrden } from './SeccionEtiquetado'
import { TablaMp } from './TablaMp'
import { estadoMini, nivelMini, nombresOperarias } from './flujoMini'

const CONFIRMAR: Accion[] = ['cancelar', 'finalizar']

const hora = (at: string) =>
  new Date(at).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' })

const chipDe = (f: FilaFlujo) => (f.entidad === 'fraccionado' && f.estado === 'activo' ? 'fraccionado' : f.estado)

// Todo lo de una orden del flujo: datos, acciones, envasados cargados, operarias, MP y control.
// La tarjeta queda chica; esto se abre al tocarla.
export function DetalleFlujo({
  fila,
  envasados,
  nombres,
  habilitado,
  cargadoEn,
  volverA,
  onAccion,
  onCambio = () => {},
  onControlar,
  onCargarEnvasado,
  onEditar,
  onAsignarTanque,
  exceso = null,
  pendientes = [],
  onBorrarExcedidos,
  onCerrar,
}: {
  fila: FilaFlujo
  /** Envasados cargados sobre esta fabricación (vacío para envasados y fraccionados). */
  envasados: FilaFlujo[]
  nombres: Map<string, string>
  habilitado: boolean
  cargadoEn: number
  volverA: RefObject<HTMLElement | null>
  onAccion: (a: Accion) => void
  /** Recarga el flujo después de asignar, sumar, sacar o accionar por una operaria. */
  onCambio?: () => void
  onControlar?: () => void
  onCargarEnvasado?: () => void
  onEditar?: () => void
  /** Fabricación en cola: elegir, cambiar o sacar el tanque (solo el administrador, 029). */
  onAsignarTanque?: () => void
  /** Los envasados de su lote se pasan del granel (036): aviso y borrado (admin y encargada). */
  exceso?: ExcesoGranel | null
  pendientes?: FilaFlujo[]
  onBorrarExcedidos?: () => void
  onCerrar: () => void
}) {
  const [confirmando, setConfirmando] = useState<Accion | null>(null)
  // La encargada maneja envasados y fraccionados; crear, editar, cancelar y controlar es del administrador.
  const modo = useModoPanel()
  const esEncargada = modo.modo === 'encargada'
  const acciones = accionesPosibles(fila.entidad, fila.estado, esEncargada ? 'encargada' : 'panel')
  const esFab = fila.entidad === 'fabricacion'
  // La liberación sí la ve la encargada (037): aprueba si tiene firma.
  if (esEncargada) onCargarEnvasado = onEditar = onAsignarTanque = undefined
  // Sin tanque no se inicia: primero se le asigna uno (la base responde SIN_TANQUE igual).
  const sinTanque = esFab && !fila.tanque_codigo
  const lista = esFab && fila.estado === 'para_envasar' && !!onCargarEnvasado
  const titulo = tituloTarea(fila)
  const etapasFila = etapasDe(fila.entidad, fila.estado)

  // Envasado y fraccionado no se hacen desde la tablet: la encargada (o el administrador) asigna operarias
  // y cada acción va por una operaria concreta.
  const esOperaria = fila.entidad !== 'fabricacion'
  const activas = fila.operarias ?? []
  const refPallets = useRef<HTMLDivElement>(null)
  const gestion = useGestionOperarias({
    orden: { entidad: fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado', id: fila.id, estado: fila.estado, producto_tipo: fila.producto_tipo, titulo: tituloOrden(fila), cantidad: fila.cantidad },
    activas,
    onCambio,
    // después de que el diálogo devuelva el foco al botón que lo abrió
    onFaltaCargar: () =>
      void setTimeout(() => {
        const pallets = refPallets.current?.querySelector<HTMLElement>('section')
        pallets?.scrollIntoView?.({ block: 'center' })
        pallets?.focus({ preventScroll: true })
      }),
    asignadas: esOperaria && !modoDemo ? (fila.asignadas ?? []) : [],
  })
  const enEspera = esOperaria && !modoDemo ? (fila.asignadas ?? []) : []
  const hayLibre = enEspera.some((x) => !x.ocupada_en)
  // Una fabricación no se inicia sin fabricante (031): el panel pregunta quién la fabrica.
  const [avisoInicio, setAvisoInicio] = useState<string | null>(null)
  const iniciar = useIniciarFabricacion({
    id: fila.id,
    tanque: fila.tanque_codigo,
    asignada: fila.operaria_1,
    onHecho: (error) => {
      setAvisoInicio(error)
      onCambio()
    },
  })
  // Cancelar una fabricación con envasados encima pregunta si se cancelan también.
  const cancelacion = useCancelarFabricacion({
    id: fila.id,
    envasados: () => envasados.map((e) => ({ id: e.id, estado: e.estado, texto: tituloTarea(e) })),
    onHecho: (error) => {
      setAvisoInicio(error)
      onCambio()
    },
  })
  const enMarcha = esOperaria && (fila.estado === 'activo' || fila.estado === 'pausado')
  const botonesPropios = acciones.filter((a) => !(esOperaria && a === 'iniciar') && !(sinTanque && a === 'iniciar'))
  const porOperaria = (a: Accion) => reglaPorOperaria({ entidad: fila.entidad, accion: a, activas: activas.length, esEncargada })

  const tocar = (a: Accion) => {
    // fabricación: iniciar, o reanudar una que quedó sin nadie, pide la fabricante (031/033)
    if (esFab && (a === 'iniciar' || (a === 'reanudar' && activas.length === 0))) {
      setConfirmando(null)
      setAvisoInicio(null)
      void iniciar.pedir(a)
      return
    }
    if (porOperaria(a)) {
      setConfirmando(null)
      void gestion.ejecutar(a as 'pausar' | 'reanudar' | 'finalizar')
      return
    }
    if (CONFIRMAR.includes(a) && confirmando !== a) {
      setConfirmando(a)
      return
    }
    setConfirmando(null)
    if (esFab && a === 'cancelar') {
      setAvisoInicio(null)
      void cancelacion.pedir()
      return
    }
    onAccion(a)
  }

  const hayAcciones = acciones.length > 0 || enMarcha || !!onControlar || lista || !!onEditar || !!onAsignarTanque

  return (
    <Modal
      titulo={titulo}
      etiqueta={`Detalle de ${titulo}`}
      clase="modal-flujo"
      volverA={volverA}
      // con un diálogo de operarias abierto, Escape es de ese diálogo
      onCerrar={() => !gestion.abierto && onCerrar()}
    >
      <div className="detalle-tanque-grande">
        {fila.tanque_codigo && (
          <Tanque
            estado={estadoMini(fila)}
            color={fila.color ?? undefined}
            tipo={fila.producto_tipo}
            nivel={nivelMini(fila)}
            ancho={72}
            etiqueta={`Tanque ${fila.tanque_codigo}`}
          />
        )}
        <dl className="detalle-datos">
          <dt>Estado</dt>
          <dd className="df-estado">
            <Chip estado={chipDe(fila)} />
            {['cola', 'activo', 'pausado'].includes(fila.estado) && !modoDemo && <ChipEspera asignadas={fila.asignadas} />}
            <Cronometro tarea={fila} cargadoEn={cargadoEn} />
            {etapasFila && <Etapas etapas={etapasFila} />}
          </dd>
          {fila.tanque_codigo && (
            <>
              <dt>Tanque</dt>
              <dd className="mono">{fila.tanque_codigo}</dd>
            </>
          )}
          {fila.lote && (
            <>
              <dt>Lote</dt>
              <dd className="mono">{fila.lote}</dd>
            </>
          )}
          {esFab && fila.litros !== null && (
            <>
              <dt>{unidadDeProducto(fila.producto_tipo) === 'kg' ? 'Kilos' : 'Litros'}</dt>
              <dd>
                {fila.litros} {unidadDeProducto(fila.producto_tipo)}
                {fila.litros_restantes !== null && ` · quedan ${fila.litros_restantes} ${unidadDeProducto(fila.producto_tipo)}`}
              </dd>
            </>
          )}
          {fila.entidad === 'envasado' && (
            <>
              <dt>Envasado</dt>
              <dd>
                {fila.cantidad ?? '?'} × {fila.presentacion ?? '?'}
              </dd>
            </>
          )}
          {fila.entidad === 'fraccionado' ? (
            <VencimientoOrden
              id={fila.id}
              vencimiento={fila.vencimiento}
              editable={!modoDemo && ['cola', 'activo', 'pausado'].includes(fila.estado)}
              habilitado={habilitado}
              onCambio={onCambio}
            />
          ) : (
            fila.vencimiento && (
              <>
                <dt>Vencimiento</dt>
                <dd className="mono">{fechaVence(fila.vencimiento)}</dd>
              </>
            )
          )}
          {fila.inicio && (
            <>
              <dt>Inicio</dt>
              <dd>{hora(fila.inicio)}</dd>
            </>
          )}
          {fila.control_rechazo && (
            <>
              <dt>Rechazo</dt>
              <dd>{fila.control_rechazo}</dd>
            </>
          )}
        </dl>
      </div>

      {!habilitado && <p className="df-aviso">Sin conexión: las acciones vuelven cuando se reconecte.</p>}

      {exceso && (
        <AvisoGranel texto={exceso.texto} pendientes={pendientes} unidad={unidadDeProducto(fila.producto_tipo)} habilitado={habilitado} onBorrar={onBorrarExcedidos} />
      )}

      {avisoInicio && (
        <p className="aviso-panel" role="alert">
          {avisoInicio}
        </p>
      )}

      {gestion.aviso && (
        <p className="aviso-panel" role="alert">
          {gestion.aviso}
        </p>
      )}

      {hayAcciones && (
        <section className="detalle-seccion" aria-label="Acciones">
          <h3>Acciones</h3>
          {sinTanque && (
            <p className="df-sin-tanque">
              {onAsignarTanque ? 'Asignale un tanque para que la tablet la muestre y se pueda iniciar.' : 'Sin tanque: el administrador se lo asigna.'}
            </p>
          )}
          {fila.tanque_ocupado && fila.tanque_codigo && (
            <p className="df-sin-tanque">Tanque {fila.tanque_codigo} ocupado: se inicia cuando se libere.</p>
          )}
          <div className="detalle-acciones">
            {onAsignarTanque && (
              <button type="button" className={`boton-mini${sinTanque ? ' principal' : ''}`} disabled={!habilitado} onClick={onAsignarTanque}>
                {sinTanque ? 'Asignar tanque' : 'Cambiar tanque'}
              </button>
            )}
            {onControlar && (
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={onControlar}>
                Parámetros de liberación
              </button>
            )}
            {lista && (
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={onCargarEnvasado}>
                Cargar envasado
              </button>
            )}
            {onEditar && (
              <button type="button" className="boton-mini discreto" disabled={!habilitado} onClick={onEditar}>
                Editar
              </button>
            )}
            {esOperaria && fila.estado === 'cola' && enEspera.length === 0 && (
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.ejecutar('asignar')}>
                Asignar operarias
              </button>
            )}
            {esOperaria && fila.estado === 'cola' && enEspera.length > 0 && (
              <>
                <button
                  type="button"
                  className="boton-mini principal"
                  disabled={!habilitado || !hayLibre}
                  title={hayLibre ? undefined : 'Esperando a que se liberen'}
                  onClick={() => void gestion.ejecutar('asignar')}
                >
                  Iniciar
                </button>
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('cambiarEspera')}>
                  Cambiar asignación
                </button>
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('quitarEspera')}>
                  Quitar asignación
                </button>
              </>
            )}
            {enMarcha && (
              <>
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('sumar')}>
                  Sumar operaria
                </button>
                {enEspera
                  .filter((x) => !x.ocupada_en)
                  .map((x) => (
                    <button key={x.empleado_id} type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.sumarA(x.empleado_id)}>
                      {`Sumar a ${x.nombre}`}
                    </button>
                  ))}
                {enEspera.length > 0 && (
                  <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('quitarEspera')}>
                    Quitar asignación
                  </button>
                )}
                <button
                  type="button"
                  className="boton-mini"
                  // a la última también se la saca: el envasado queda pausado para que siga otra (033)
                  disabled={!habilitado || activas.length === 0}
                  onClick={() => void gestion.ejecutar('sacar')}
                >
                  Sacar operaria
                </button>
              </>
            )}
            {botonesPropios.map((a) => (
              <button
                key={a}
                type="button"
                className={`boton-mini${confirmando === a ? ' confirmar' : ''}${lista && a === 'finalizar' ? ' discreto' : ''}`}
                disabled={!habilitado}
                onClick={() => tocar(a)}
              >
                {confirmando === a ? confirmacionPanel(fila.entidad, fila.estado, a) : etiquetaPanel(fila.entidad, fila.estado, a)}
              </button>
            ))}
          </div>
        </section>
      )}

      {esFab && (
        <section className="detalle-seccion" aria-label="Envasados cargados">
          <h3>Envasados cargados</h3>
          {envasados.length === 0 ? (
            <p className="operarias-vacio">Todavía no se cargó ningún envasado.</p>
          ) : (
            <ul className="df-envasados">
              {envasados.map((e) => {
                const quienes = nombresOperarias(e, nombres)
                return (
                  <li key={e.id}>
                    <span className="df-env-nombre">{tituloTarea(e)}</span>
                    <Chip estado={chipDe(e)} />
                    {quienes.length > 0 && <span className="df-env-quien">{quienes.join(' · ')}</span>}
                    <Cronometro tarea={e} cargadoEn={cargadoEn} />
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {esOperaria && !modoDemo && (
        <div ref={refPallets}>
          <PalletsOrden fila={fila} habilitado={habilitado} onAccion={(a) => (porOperaria(a) ? void gestion.ejecutar(a, { desdePallet: true }) : tocar(a))} />
        </div>
      )}
      {esOperaria && !modoDemo && <SobranteMermaOrden fila={fila} habilitado={habilitado} />}

      <section className="detalle-seccion" aria-label="Operarias">
        <h3>Operarias</h3>
        <OperariasOrden entidad={fila.entidad} id={fila.id} pesoPresentacion={fila.peso_presentacion} />
      </section>

      {/* el etiquetado es una orden aparte, con sus propias operarias y botones */}
      {(fila.entidad === 'envasado' || fila.entidad === 'fraccionado') && (
        <EtiquetadoDeOrden entidad={fila.entidad} id={fila.id} habilitado={habilitado} onCambio={onCambio} />
      )}

      {esOperaria && (
        <section className="detalle-seccion" aria-label="Consumibles">
          <h3>Consumibles</h3>
          <ListaConsumibles entidad={fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'} entidadId={fila.id} />
        </section>
      )}

      {gestion.dialogos}
      {iniciar.dialogo}
      {cancelacion.dialogo}

      {esFab && !esEncargada && (
        <div className="detalle-plegables">
          <TablaMp fabricacionId={fila.id} estado={fila.estado} plegable />
          <details className="detalle-seccion detalle-operarias detalle-control">
            <summary>Parámetros de liberación</summary>
            <ControlesOrden fabricacionId={fila.id} />
          </details>
        </div>
      )}
    </Modal>
  )
}
