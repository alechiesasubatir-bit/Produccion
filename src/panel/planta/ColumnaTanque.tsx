import type { CSSProperties } from 'react'
import { etapasDe } from '../../domain/etapas'
import type { FilaFlujo } from '../../domain/flujo'
import { nivelTanque } from '../../domain/tanque'
import { unidadDeProducto } from '../../domain/unidades'
import type { EstadoTanqueFila } from '../../pages/ParedTanques'
import { Cronometro } from '../../planta/TarjetaTarea'
import { Chip } from '../../ui/Chip'
import { Etapas } from '../../ui/Etapas'
import { Tanque } from '../../ui/Tanque'
import { varianteEstado } from '../../ui/estados'
import { useSalto } from '../../ui/useSalto'

const litrosTexto = (n: number, unidad: 'L' | 'kg' = 'L') => `${n.toLocaleString('es-UY')} ${unidad}`

// Un tanque del sinóptico (escalado por su capacidad) y su columna de datos, siempre a la vista.
export function ColumnaTanque({
  tanque: t,
  orden,
  operarias,
  ancho,
  cargadoEn,
  elegido,
  onElegir,
  onUsar,
}: {
  tanque: EstadoTanqueFila
  /** La orden activa del tanque (null si está libre o su fila todavía no llegó). */
  orden: FilaFlujo | null
  operarias: string[]
  ancho: number
  cargadoEn: number
  elegido: boolean
  /** Sin esto el tanque es solo para mirar (tablet de fabricantes): no se puede tocar. */
  onElegir?: () => void
  /** Sin esto no hay «Usar T-xx» (la encargada no crea órdenes). */
  onUsar?: () => void
}) {
  const clave = `tanque-${t.tanque_id}`
  // salta la ficha de datos (no el dibujo con su tramo de cañería, que tiene que quedar alineado)
  const datos = useSalto<HTMLSpanElement>(t.estado, clave)
  const libre = t.estado === 'libre'
  const etapas = orden ? etapasDe(orden.entidad, orden.estado) : null
  const litros = t.litros === null ? null : litrosTexto(t.litros, unidadDeProducto(t.producto_tipo))
  // lo que queda por envasar en su propia línea: es un dato de trabajo y no puede quedar recortado
  const quedan =
    t.litros !== null && t.litros_restantes !== null && t.litros_restantes < t.litros ? `quedan ${litrosTexto(t.litros_restantes, unidadDeProducto(t.producto_tipo))}` : null
  const quienes = operarias.join(' · ')
  const nombre = `Tanque ${t.codigo}: ${libre ? 'libre' : `${t.producto ?? 'sin producto'}, ${varianteEstado(t.estado).texto.toLowerCase()}`}`
  const contenido = (
    <>
      <span className="col-tanque-dibujo">
        <Tanque
          estado={t.estado}
          color={t.color ?? undefined}
          tipo={t.producto_tipo}
          ancho={ancho}
          nivel={nivelTanque({ estado: t.estado, capacidad: t.capacidad_l, litros: t.litros, litrosRestantes: t.litros_restantes })}
        />
      </span>
      <span className="col-tanque-caneria" aria-hidden="true" />
      <span ref={datos} className="col-tanque-datos">
        <span className="col-tanque-codigo">
          <span className="mono">{t.codigo}</span> · {litrosTexto(Number(t.capacidad_l))}
        </span>
        <Chip estado={t.estado} clave={clave} />
        {t.producto && (
          <span className="col-tanque-producto" title={t.producto}>
            {t.producto}
          </span>
        )}
        {litros && <span className="col-tanque-litros mono">{litros}</span>}
        {quedan && <span className="col-tanque-quedan mono">{quedan}</span>}
        {quienes && (
          <span className="col-tanque-operarias" title={quienes}>
            {quienes}
          </span>
        )}
        {orden && <Cronometro tarea={orden} cargadoEn={cargadoEn} />}
        {etapas && <Etapas etapas={etapas} />}
      </span>
    </>
  )

  return (
    <div
      className={`col-tanque${elegido ? ' elegido' : ''}`}
      style={{ '--producto': t.color ?? undefined } as CSSProperties}
    >
      {onElegir ? (
        <button type="button" className="col-tanque-abrir" aria-label={nombre} aria-pressed={elegido} onClick={onElegir}>
          {contenido}
        </button>
      ) : (
        <div role="group" className="col-tanque-abrir solo-mirar" aria-label={nombre}>
          {contenido}
        </div>
      )}
      {libre && onUsar && (
        <button type="button" className="boton boton-sec col-tanque-usar" onClick={onUsar}>
          Usar {t.codigo}
        </button>
      )}
    </div>
  )
}
