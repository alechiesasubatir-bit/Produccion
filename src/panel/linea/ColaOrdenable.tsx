import { Reorder, useDragControls } from 'motion/react'
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import { tituloTarea } from '../../domain/tareas'

// La Cola del Flujo con orden manual (030): el administrador arrastra cada tarjeta por su asa
// (o la mueve con ↑/↓ desde el asa) y al soltar se guarda el orden nuevo de toda la cola.
export function ColaOrdenable({
  ordenes,
  tarjeta,
  onOrdenar,
}: {
  ordenes: FilaFlujo[]
  tarjeta: (f: FilaFlujo) => ReactNode
  /** Recibe todos los ids de la cola en el orden nuevo (la primera arriba). */
  onOrdenar: (ids: string[]) => void
}) {
  const clave = ordenes.map((f) => f.id).join(',')
  const [orden, setOrden] = useState(() => ordenes.map((f) => f.id))
  // Lo guardado manda: si la cola cambia (otra orden, otro admin, recarga) se toma el orden que llega.
  const [claveVista, setClaveVista] = useState(clave)
  if (clave !== claveVista) {
    setClaveVista(clave)
    setOrden(clave ? clave.split(',') : [])
  }
  const porId = new Map(ordenes.map((f) => [f.id, f]))

  const guardar = (ids: string[]) => {
    if (ids.join(',') !== clave) onOrdenar(ids)
  }
  const mover = (id: string, paso: -1 | 1) => {
    const i = orden.indexOf(id)
    const j = i + paso
    if (i < 0 || j < 0 || j >= orden.length) return
    const nuevo = [...orden]
    ;[nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]]
    setOrden(nuevo)
    guardar(nuevo)
  }

  return (
    <Reorder.Group as="div" axis="y" values={orden} onReorder={setOrden} className="linea-tarjetas cola-ordenable">
      {orden.map((id, i) => {
        const f = porId.get(id)
        return f ? (
          <ItemCola
            key={id}
            fila={f}
            posicion={i + 1}
            total={orden.length}
            onSoltar={() => guardar(orden)}
            onMover={(paso) => mover(id, paso)}
          >
            {tarjeta(f)}
          </ItemCola>
        ) : null
      })}
    </Reorder.Group>
  )
}

function ItemCola({
  fila,
  posicion,
  total,
  children,
  onSoltar,
  onMover,
}: {
  fila: FilaFlujo
  posicion: number
  total: number
  children: ReactNode
  onSoltar: () => void
  onMover: (paso: -1 | 1) => void
}) {
  const controles = useDragControls()
  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      onMover(e.key === 'ArrowUp' ? -1 : 1)
    }
  }
  return (
    <Reorder.Item
      as="div"
      value={fila.id}
      dragListener={false}
      dragControls={controles}
      onDragEnd={onSoltar}
      className="cola-item"
      whileDrag={{ scale: 1.02, zIndex: 3 }}
    >
      <button
        type="button"
        className="cola-asa"
        aria-label={`Mover ${tituloTarea(fila)} (puesto ${posicion} de ${total}). Arrastrá o usá las flechas.`}
        title="Arrastrá para cambiar el orden"
        onPointerDown={(e) => {
          e.preventDefault()
          controles.start(e)
        }}
        onKeyDown={teclas}
      >
        <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
          {[3, 8, 13].map((y) => (
            <g key={y}>
              <circle cx="2.5" cy={y} r="1.4" />
              <circle cx="7.5" cy={y} r="1.4" />
            </g>
          ))}
        </svg>
      </button>
      {children}
    </Reorder.Item>
  )
}
