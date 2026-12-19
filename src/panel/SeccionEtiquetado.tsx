import { claveOrigen, estadoChip, porOrigen, progreso, type Etiquetado } from '../domain/etiquetado'
import { useState, type RefObject } from 'react'
import { accionPanel } from '../lib/acciones'
import { useRealtime } from '../lib/useRealtime'
import { Chip } from '../ui/Chip'
import { cargarEtiquetados } from './datosEtiquetados'
import { Modal } from './Modal'
import { useModoPanel } from './modo'
import { OperariasOrden } from './OperariasOrden'
import { useGestionEtiquetado } from './useGestionEtiquetado'
import { unirNombres } from './asignar'

type Gestion = ReturnType<typeof useGestionEtiquetado>

// Un etiquetado de la orden: estado, «hecho / cantidad», sus botones (separados de los del envasado) y sus
// operarias. Lo acciona la encargada o el administrador, siempre por una operaria, como el envasado.
function UnEtiquetado({ e, habilitado, onCambio }: { e: Etiquetado; habilitado: boolean; onCambio: () => void }) {
  const g = useGestionEtiquetado(e, onCambio)
  return <CuerpoEtiquetado e={e} habilitado={habilitado} onCambio={onCambio} {...g} />
}

function CuerpoEtiquetado({ e, habilitado, onCambio, gestion, asignadas }: { e: Etiquetado; habilitado: boolean; onCambio: () => void } & Gestion) {
  const enMarcha = e.estado === 'activo' || e.estado === 'pausado'
  // Cancelar es solo del administrador (accion() no se lo deja a la encargada), con «¿Seguro?» como en el detalle.
  const esAdmin = useModoPanel().modo === 'admin'
  const [confirmaCancelar, setConfirmaCancelar] = useState(false)
  const [avisoCancelar, setAvisoCancelar] = useState<string | null>(null)
  const cancelar = async () => {
    if (!confirmaCancelar) return setConfirmaCancelar(true)
    setConfirmaCancelar(false)
    const r = await accionPanel({ entidad: 'etiquetado', id: e.id, accion: 'cancelar' })
    setAvisoCancelar(r.ok ? null : r.texto)
    onCambio()
  }

  return (
    <div className="df-etiquetado">
      <div className="df-etq-cabeza">
        <span className="df-env-nombre">{e.etiqueta}</span>
        <Chip estado={estadoChip('etiquetado', e.estado)} clave={`etiquetado-${e.id}`} />
        <span className="df-etq-progreso">{`${e.hecho} / ${e.cantidad}`}</span>
      </div>
      {asignadas.length > 0 && <p className="df-etq-asignadas">{`Asignadas: ${unirNombres(asignadas.map((x) => x.nombre))}`}</p>}
      {(gestion.aviso ?? avisoCancelar) && (
        <p className="aviso-panel" role="alert">
          {gestion.aviso ?? avisoCancelar}
        </p>
      )}
      {(e.estado === 'cola' || enMarcha) && (
        <div className="detalle-acciones">
          {e.estado === 'cola' && (
            <>
              <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('cambiarEspera')}>
                Asignar
              </button>
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.ejecutar('asignar')}>
                Iniciar
              </button>
              {asignadas.length > 0 && (
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('quitarEspera')}>
                  Quitar asignación
                </button>
              )}
            </>
          )}
          {enMarcha && (
            <>
              <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('sumar')}>
                Sumar operaria
              </button>
              <button type="button" className="boton-mini" disabled={!habilitado || e.operarias.length === 0} onClick={() => void gestion.ejecutar('sacar')}>
                Sacar operaria
              </button>
              {e.estado === 'activo' ? (
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('pausar')}>
                  Pausar
                </button>
              ) : (
                <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('reanudar')}>
                  Reanudar
                </button>
              )}
              <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.ejecutar('finalizar')}>
                Terminar
              </button>
            </>
          )}
          {esAdmin && (
            <button
              type="button"
              className={`boton-mini${confirmaCancelar ? ' confirmar' : ''}`}
              disabled={!habilitado}
              onClick={() => void cancelar()}
            >
              {confirmaCancelar ? '¿Seguro?' : 'Cancelar etiquetado'}
            </button>
          )}
        </div>
      )}
      <OperariasOrden entidad="etiquetado" id={e.id} cantidad={e.cantidad} />
      {gestion.dialogos}
    </div>
  )
}

// Sección «Etiquetado» del detalle de un envasado o fraccionado: sus etiquetados (uno por renglón con etiqueta).
export function SeccionEtiquetado({ etiquetados, habilitado, onCambio }: { etiquetados: Etiquetado[]; habilitado: boolean; onCambio: () => void }) {
  const vigentes = etiquetados.filter((e) => (e.estado as string) !== 'cancelado')
  if (vigentes.length === 0) return null
  const { hecho, total } = progreso(vigentes)
  return (
    <section className="detalle-seccion" aria-label="Etiquetado">
      <h3>{`Etiquetado · ${hecho} / ${total}`}</h3>
      {vigentes.map((e) => (
        <UnEtiquetado key={e.id} e={e} habilitado={habilitado} onCambio={onCambio} />
      ))}
    </section>
  )
}

// Los etiquetados de una orden, en vivo (el detalle del envasado/fraccionado los monta con esto).
export function EtiquetadoDeOrden({
  entidad,
  id,
  habilitado,
  onCambio,
}: {
  entidad: 'envasado' | 'fraccionado'
  id: string
  habilitado: boolean
  onCambio: () => void
}) {
  const { datos, recargar } = useRealtime('v_etiquetados', cargarEtiquetados, ['etiquetados', 'participaciones', 'asignaciones'])
  const delaOrden = porOrigen(datos).get(claveOrigen({ origen_entidad: entidad, origen_id: id })) ?? []
  return (
    <SeccionEtiquetado
      etiquetados={delaOrden}
      habilitado={habilitado}
      onCambio={() => {
        recargar()
        onCambio()
      }}
    />
  )
}

// Un etiquetado abierto desde el cajón «Etiquetas» o desde un aviso, cuando su orden ya no está en la línea
// (terminó otro día, se canceló o se borró): se opera igual que en el detalle de la orden.
export function DialogoEtiquetado({
  e,
  habilitado,
  volverA,
  onCambio,
  onCerrar,
}: {
  e: Etiquetado
  habilitado: boolean
  volverA?: RefObject<HTMLElement | null>
  onCambio: () => void
  onCerrar: () => void
}) {
  const g = useGestionEtiquetado(e, onCambio)
  const titulo = `Etiquetado de ${e.producto ?? 'producto sin orden'}`
  return (
    <Modal
      titulo={titulo}
      clase="modal-flujo"
      volverA={volverA}
      // con un diálogo de operarias abierto, Escape es de ese diálogo
      onCerrar={() => !g.gestion.abierto && onCerrar()}
    >
      <dl className="detalle-datos">
        {e.presentacion && (
          <>
            <dt>Presentación</dt>
            <dd>{e.presentacion}</dd>
          </>
        )}
        {e.lote && (
          <>
            <dt>Lote</dt>
            <dd className="mono">{e.lote}</dd>
          </>
        )}
        <dt>Cantidad</dt>
        <dd>{`${e.cantidad} u`}</dd>
      </dl>
      {!habilitado && <p className="df-aviso">Sin conexión: las acciones vuelven cuando se reconecte.</p>}
      <section className="detalle-seccion" aria-label="Etiquetado">
        <h3>{`Etiquetado · ${e.hecho} / ${e.cantidad}`}</h3>
        <CuerpoEtiquetado e={e} habilitado={habilitado} onCambio={onCambio} {...g} />
      </section>
    </Modal>
  )
}
