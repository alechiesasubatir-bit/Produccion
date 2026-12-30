import { textoResumen, type ResumenOperaria } from '../domain/palletAbierto'
import { Modal } from './Modal'

/** Lo cargado por cada operaria, una por renglón. */
export function FilasResumen({ filas }: { filas: ResumenOperaria[] }) {
  return (
    <ul className="resumen-carga">
      {filas.map((f) => (
        <li key={f.empleado_id} className={f.sinCargarDesde ? 'sin-cargar' : undefined}>
          <strong>{f.nombre}</strong> <span>{textoResumen(f)}</span>
        </li>
      ))}
    </ul>
  )
}

// Antes de pausar, finalizar o sacar (078): lo ya cargado, para mirar y confirmar. No se escribe nada acá: las
// unidades se cargan en los cuadros de Pallets («Falta cargar algo» lleva ahí).
export function ResumenCarga({
  titulo,
  boton,
  filas,
  error,
  nota,
  onConfirmar,
  onFalta,
  onCancelar,
}: {
  titulo: string
  boton: string
  /** null mientras se lee. */
  filas: ResumenOperaria[] | null
  /** Si no se pudo leer lo cargado; se puede confirmar igual. */
  error: string | null
  nota?: string
  onConfirmar: () => void
  onFalta?: () => void
  onCancelar: () => void
}) {
  return (
    <Modal titulo={titulo} clase="modal-declarar" onCerrar={onCancelar}>
      {error ? (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      ) : filas ? (
        <FilasResumen filas={filas} />
      ) : (
        <p className="apagado">Leyendo lo cargado…</p>
      )}
      {nota && <p className="apagado">{nota}</p>}
      <div className="declarar-acciones resumen-botones">
        <button type="button" className="boton" onClick={onConfirmar}>
          {boton}
        </button>
        {onFalta && (
          <button type="button" className="boton boton-sec" onClick={onFalta}>
            Falta cargar algo
          </button>
        )}
      </div>
    </Modal>
  )
}
