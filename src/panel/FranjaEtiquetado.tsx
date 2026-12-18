import { progreso, type Etiquetado } from '../domain/etiquetado'
import { useGestionEtiquetado } from './useGestionEtiquetado'

const ESTADO: Record<string, string> = { cola: 'En cola', activo: 'Etiquetando', pausado: 'En pausa', finalizado: 'Terminado' }

const iniciales = (nombre: string) =>
  nombre
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')

// Un etiquetado en la franja: estado, avatares, «hecho / cantidad» y sus botones (separados de los del envasado).
function FilaEtiquetado({ e, conNombre, habilitado, onCambio }: { e: Etiquetado; conNombre: boolean; habilitado: boolean; onCambio: () => void }) {
  const { gestion, asignadas } = useGestionEtiquetado(e, onCambio)
  // en marcha se ven las que etiquetan; en cola, las asignadas (más tenues)
  const personas = e.operarias.length > 0 ? e.operarias : e.estado === 'cola' ? asignadas : []
  return (
    <div className={`fe-fila fe-${e.estado}`}>
      {conNombre && <span className="fe-nombre">{e.etiqueta}</span>}
      <span className="fe-estado">{ESTADO[e.estado] ?? e.estado}</span>
      {personas.length > 0 && (
        <span className={`fe-avatares${e.operarias.length === 0 ? ' asignadas' : ''}`}>
          {personas.map((p) => (
            <span key={p.empleado_id} className="fe-avatar" title={p.nombre}>
              {iniciales(p.nombre)}
            </span>
          ))}
        </span>
      )}
      <span className="fe-progreso mono">{`${e.hecho} / ${e.cantidad}`}</span>
      {e.estado === 'cola' && (
        <span className="fe-botones">
          <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void gestion.ejecutar('cambiarEspera')}>
            Asignar
          </button>
          <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void gestion.ejecutar('asignar')}>
            Iniciar
          </button>
        </span>
      )}
      {(e.estado === 'activo' || e.estado === 'pausado') && (
        <span className="fe-botones">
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
        </span>
      )}
      {gestion.aviso && (
        <p className="fe-aviso" role="alert">
          {gestion.aviso}
        </p>
      )}
      {gestion.dialogos}
    </div>
  )
}

/** Franja «🏷 Etiquetado» al pie de la tarjeta del envasado/fraccionado (sumar/sacar operarias, en el detalle). */
export function FranjaEtiquetado({ etiquetados, habilitado, onCambio }: { etiquetados: Etiquetado[]; habilitado: boolean; onCambio: () => void }) {
  const vigentes = etiquetados.filter((e) => (e.estado as string) !== 'cancelado')
  if (vigentes.length === 0) return null
  const { hecho, total } = progreso(vigentes)
  return (
    <div className="franja-etiquetado" role="group" aria-label={`🏷 Etiquetado · ${hecho} / ${total}`}>
      <span className="fe-titulo" aria-hidden="true">
        🏷 Etiquetado
      </span>
      {vigentes.map((e) => (
        <FilaEtiquetado key={e.id} e={e} conNombre={vigentes.length > 1} habilitado={habilitado} onCambio={onCambio} />
      ))}
    </div>
  )
}
