import type { CSSProperties } from 'react'
import type { FilaFlujo } from '../../domain/flujo'
import { anchoTanque, filasDeOcho, ordenDelTanque } from '../../domain/sinoptico'
import type { EstadoTanqueFila } from '../../pages/ParedTanques'
import { nombresOperarias } from '../flujoMini'
import { ColumnaTanque } from './ColumnaTanque'

// Sinóptico de la planta: los tanques en filas de 8, apoyados sobre una cañería; el tamaño de
// cada tanque sigue su capacidad y debajo va su columna de datos (siempre a la vista, sin tooltips).
export function Sinoptico({
  tanques,
  flujo,
  nombres,
  cargadoEn,
  elegido,
  onElegir,
  onUsar,
}: {
  tanques: EstadoTanqueFila[]
  flujo: FilaFlujo[]
  nombres: Map<string, string>
  cargadoEn: number
  elegido: string | null
  onElegir: (id: string) => void
  onUsar: (id: string) => void
}) {
  const capacidades = tanques.map((t) => Number(t.capacidad_l))
  const min = Math.min(...capacidades)
  const max = Math.max(...capacidades)
  return (
    <section className="sinoptico" aria-label="Planta">
      {filasDeOcho(tanques).map((fila) => (
        <div
          key={fila[0].tanque_id}
          className="sinoptico-fila"
          // la zona del dibujo es tan alta como el tanque más alto de la fila (alto = 2 × ancho)
          style={{ '--alto-fila': `${Math.ceil(2 * Math.max(...fila.map((t) => anchoTanque(Number(t.capacidad_l), min, max)))) + 16}px` } as CSSProperties}
        >
          {/* cada columna trae su tramo de cañería: pegadas, forman una sola cañería por fila */}
          {fila.map((t) => {
            const orden = ordenDelTanque(t, flujo)
            return (
              <ColumnaTanque
                key={t.tanque_id}
                tanque={t}
                orden={orden}
                operarias={orden ? nombresOperarias(orden, nombres) : []}
                ancho={anchoTanque(Number(t.capacidad_l), min, max)}
                cargadoEn={cargadoEn}
                elegido={elegido === t.tanque_id}
                onElegir={() => onElegir(t.tanque_id)}
                onUsar={() => onUsar(t.tanque_id)}
              />
            )
          })}
        </div>
      ))}
    </section>
  )
}
