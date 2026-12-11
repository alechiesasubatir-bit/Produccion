import { useState } from 'react'
import { unirNombres, type Candidata } from './asignar'
import { Modal } from './Modal'

// Elegir operarias para una orden de envasado o fraccionado. Las que ya están en otra orden se ven
// deshabilitadas con el lugar donde están: una operaria trabaja en una sola a la vez.
export function AsignarOperarias({
  titulo,
  operarias,
  multiple,
  onConfirmar,
  onCancelar,
  vacio = 'No hay operarias para elegir.',
  requisito,
  inicial = [],
  permitirOcupadas = false,
  soloEstas,
}: {
  titulo: string
  /** Texto cuando no hay nadie para elegir. */
  vacio?: string
  /** Casilla que hay que tildar para confirmar (p. ej. el tanque limpio, 034). */
  requisito?: string
  operarias: Candidata[]
  /** true: varias (casillas, en el orden en que se tocan); false: una sola. */
  multiple: boolean
  onConfirmar: (ids: string[]) => void
  onCancelar: () => void
  /** Las que vienen marcadas (p. ej. la fabricante asignada a la orden). */
  inicial?: string[]
  /** Las ocupadas se pueden elegir: la orden queda en espera de ellas (no en la DEMO). */
  permitirOcupadas?: boolean
  /** Lista solo a estas (iniciar una orden con asignadas). */
  soloEstas?: string[]
}) {
  const [elegidas, setElegidas] = useState<string[]>(inicial)
  const [cumple, setCumple] = useState(false)

  const tocar = (id: string) =>
    setElegidas((es) => (!multiple ? [id] : es.includes(id) ? es.filter((e) => e !== id) : [...es, id]))

  const lista = soloEstas ? operarias.filter((o) => soloEstas.includes(o.empleado_id)) : operarias
  const enEspera = permitirOcupadas ? lista.filter((o) => o.ocupadaEn && elegidas.includes(o.empleado_id)) : []
  const movidas = permitirOcupadas ? lista.filter((o) => o.asignadaEn && elegidas.includes(o.empleado_id)) : []

  return (
    <Modal titulo={titulo} clase="modal-asignar" onCerrar={onCancelar}>
      {lista.length === 0 ? (
        <p className="operarias-vacio">{vacio}</p>
      ) : (
        <ul className="asignar-lista">
          {lista.map((o) => (
            <li key={o.empleado_id}>
              <label className={`asignar-opcion${o.ocupadaEn ? ' ocupada' : ''}`}>
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name="operaria"
                  disabled={!!o.ocupadaEn && !permitirOcupadas}
                  checked={elegidas.includes(o.empleado_id)}
                  onChange={() => tocar(o.empleado_id)}
                />
                <span className="asignar-nombre">{o.nombre}</span>
                {o.ocupadaEn && <span className="asignar-donde">{`en ${o.ocupadaEn}`}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
      {enEspera.length > 0 && <p className="asignar-aviso">{`Quedará en espera de ${unirNombres(enEspera.map((o) => o.nombre))}.`}</p>}
      {movidas.map((o) => (
        <p key={o.empleado_id} className="asignar-aviso">{`${o.nombre} estaba en espera de ${o.asignadaEn}: pasa a esta.`}</p>
      ))}
      {requisito && (
        <label className="casilla-requisito">
          <input type="checkbox" checked={cumple} onChange={(e) => setCumple(e.target.checked)} />
          {requisito}
        </label>
      )}
      <div className="modal-pie">
        <button type="button" className="boton boton-sec" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="button" className="boton" disabled={elegidas.length === 0 || (!!requisito && !cumple)} onClick={() => onConfirmar(elegidas)}>
          Confirmar
        </button>
      </div>
    </Modal>
  )
}
