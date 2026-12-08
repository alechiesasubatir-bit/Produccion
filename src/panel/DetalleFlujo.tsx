import { useState, type RefObject } from 'react'
import { accionesPosibles, type Accion } from '../domain/acciones'
import type { ExcesoGranel } from '../domain/alertas'
import type { FilaFlujo } from '../domain/flujo'
import { unidadDeProducto } from '../domain/unidades'
import { confirmacionPanel, etiquetaPanel, tituloTarea } from '../domain/tareas'
import { ListaConsumibles } from '../planta/ListaConsumibles'
import { Cronometro } from '../planta/TarjetaTarea'
import { etapasDe } from '../domain/etapas'
import { Chip } from '../ui/Chip'
import { Etapas } from '../ui/Etapas'
import { Tanque } from '../ui/Tanque'
import { ControlesOrden } from './ControlesOrden'
import { useGestionOperarias } from './GestionOperarias'
import { useIniciarFabricacion } from './IniciarFabricacion'
import { Modal } from './Modal'
import { useModoPanel } from './modo'
import { OperariasOrden } from './OperariasOrden'
import { TablaMp } from './TablaMp'
import { estadoMini, nivelMini, nombresOperarias } from './flujoMini'

const CONFIRMAR: Accion[] = ['cancelar', 'finalizar']

const hora = (at: string) =>
  new Date(at).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' })

const chipDe = (f: FilaFlujo) => (f.entidad === 'fraccionado' && f.estado === 'activo' ? 'fraccionado' : f.estado)

// Todo lo de una orden del flujo: datos, acciones, envasados cargados, operarias, MP y control.
// La tarjeta queda chica; esto se abre al tocarla.
// Hasta 3 decimales, sin ceros de más (105, 2.5).
const numeroCorto = (n: number) => String(Math.round(n * 1000) / 1000)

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
  const [confirmandoBorrar, setConfirmandoBorrar] = useState(false)
  const [confirmando, setConfirmando] = useState<Accion | null>(null)
  // La encargada maneja envasados y fraccionados; crear, editar, cancelar y controlar es del administrador.
  const modo = useModoPanel()
  const esEncargada = modo.modo === 'encargada'
  const acciones = accionesPosibles(fila.entidad, fila.estado, esEncargada ? 'encargada' : 'panel')
  const esFab = fila.entidad === 'fabricacion'
  if (esEncargada) onControlar = onCargarEnvasado = onEditar = onAsignarTanque = undefined
  // Sin tanque no se inicia: primero se le asigna uno (la base responde SIN_TANQUE igual).
  const sinTanque = esFab && !fila.tanque_codigo
  const lista = esFab && fila.estado === 'para_envasar' && !!onCargarEnvasado
  const titulo = tituloTarea(fila)
  const etapasFila = etapasDe(fila.entidad, fila.estado)

  // Envasado y fraccionado no se hacen desde la tablet: la encargada (o el administrador) asigna operarias
  // y cada acción va por una operaria concreta.
  const esOperaria = fila.entidad !== 'fabricacion'
  const activas = fila.operarias ?? []
  const gestion = useGestionOperarias({
    orden: { entidad: fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado', id: fila.id, estado: fila.estado, producto_tipo: fila.producto_tipo },
    activas,
    onCambio,
  })
  // Una fabricación no se inicia sin fabricante (031): el panel pregunta quién la fabrica.
  const [avisoInicio, setAvisoInicio] = useState<string | null>(null)
  const iniciar = useIniciarFabricacion({
    id: fila.id,
    tanque: fila.tanque_codigo,
    onHecho: (error) => {
      setAvisoInicio(error)
      onCambio()
    },
  })
  const enMarcha = esOperaria && (fila.estado === 'activo' || fila.estado === 'pausado')
  const botonesPropios = acciones.filter((a) => !(esOperaria && a === 'iniciar') && !(sinTanque && a === 'iniciar'))
  // Quien no es encargada pausa y reanuda por el panel (sin operaria); finalizar con operarias pide sus cantidades.
  // Reanudar va siempre por una operaria: si quedó sin nadie (033) se elige quién lo retoma.
  const porOperaria = (a: Accion) =>
    esOperaria &&
    (a === 'finalizar' ? activas.length > 0 || esEncargada : a === 'reanudar' ? esEncargada || activas.length === 0 : esEncargada && a === 'pausar')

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
        <div className="df-granel" role="alert">
          <p>{exceso.texto}</p>
          {onBorrarExcedidos &&
            (confirmandoBorrar ? (
              <section role="alertdialog" aria-label="Borrar envasados" className="df-granel-confirmar">
                <p>Se borran los envasados de este lote que todavía no empezaron:</p>
                {pendientes.length > 0 && (
                  <ul>
                    {pendientes.map((p) => (
                      <li key={p.id}>{`${p.cantidad ?? 0} × ${p.presentacion ?? ''}`}</li>
                    ))}
                  </ul>
                )}
                {pendientes.length > 0 && (
                  <p>{`Total: ${numeroCorto(pendientes.reduce((a, p) => a + (p.cantidad ?? 0) * (p.peso_presentacion ?? 0), 0))} ${unidadDeProducto(fila.producto_tipo)}`}</p>
                )}
                <p>Después hay que cargar el envasado correcto.</p>
                <span className="df-granel-botones">
                  <button type="button" className="boton-mini confirmar" disabled={!habilitado} onClick={onBorrarExcedidos}>
                    Borrar
                  </button>
                  <button type="button" className="boton-mini" onClick={() => setConfirmandoBorrar(false)}>
                    No
                  </button>
                </span>
              </section>
            ) : (
              <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => setConfirmandoBorrar(true)}>
                Borrar envasados sin iniciar
              </button>
            ))}
        </div>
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
            {esOperaria && fila.estado === 'cola' && (
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.ejecutar('asignar')}>
                Asignar operarias
              </button>
            )}
            {enMarcha && (
              <>
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('sumar')}>
                  Sumar operaria
                </button>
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

      <section className="detalle-seccion" aria-label="Operarias">
        <h3>Operarias</h3>
        <OperariasOrden entidad={fila.entidad} id={fila.id} pesoPresentacion={fila.peso_presentacion} />
      </section>

      {esOperaria && (
        <section className="detalle-seccion" aria-label="Consumibles">
          <h3>Consumibles</h3>
          <ListaConsumibles entidad={fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'} entidadId={fila.id} />
        </section>
      )}

      {gestion.dialogos}
      {iniciar.dialogo}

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
