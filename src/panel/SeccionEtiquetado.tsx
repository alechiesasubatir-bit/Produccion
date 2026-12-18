import { claveOrigen, porOrigen, progreso, type Etiquetado } from '../domain/etiquetado'
import { useRealtime } from '../lib/useRealtime'
import { Chip } from '../ui/Chip'
import { cargarEtiquetados } from './datosEtiquetados'
import { useGestionOperarias } from './GestionOperarias'
import { OperariasOrden } from './OperariasOrden'
import { unirNombres } from './asignar'

// Un etiquetado de la orden: estado, «hecho / cantidad», sus botones (separados de los del envasado) y sus
// operarias. Lo acciona la encargada o el administrador, siempre por una operaria, como el envasado.
function UnEtiquetado({ e, habilitado, onCambio }: { e: Etiquetado; habilitado: boolean; onCambio: () => void }) {
  // Etiquetar se puede a la vez que se envasa: «ocupada en» un envasado no frena al etiquetado.
  const asignadas = e.asignadas.map((x) => ({ ...x, ocupada_en: null }))
  const gestion = useGestionOperarias({
    orden: {
      entidad: 'etiquetado',
      id: e.id,
      estado: e.estado,
      producto_tipo: null,
      titulo: e.etiqueta,
      esperado: { cantidad: e.cantidad, hecho: e.hecho },
    },
    activas: e.operarias,
    onCambio,
    asignadas,
  })
  const enMarcha = e.estado === 'activo' || e.estado === 'pausado'

  return (
    <div className="df-etiquetado">
      <div className="df-etq-cabeza">
        <span className="df-env-nombre">{e.etiqueta}</span>
        <Chip estado={e.estado} clave={`etiquetado-${e.id}`} />
        <span className="df-etq-progreso">{`${e.hecho} / ${e.cantidad}`}</span>
      </div>
      {asignadas.length > 0 && <p className="df-etq-asignadas">{`Asignadas: ${unirNombres(asignadas.map((x) => x.nombre))}`}</p>}
      {gestion.aviso && (
        <p className="aviso-panel" role="alert">
          {gestion.aviso}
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
