import { motion } from 'motion/react'
import { useRef, useState, type CSSProperties } from 'react'
import type { Accion } from '../domain/acciones'
import type { ExcesoGranel } from '../domain/alertas'
import { tipoPallet } from '../domain/etiquetaPallet'
import type { FilaFlujo } from '../domain/flujo'
import { nivelTanque, type EstadoTanque } from '../domain/tanque'
import { tituloTarea } from '../domain/tareas'
import { unidadDeProducto } from '../domain/unidades'
import { BotonPallet } from '../ui/BotonPallet'
import { Chip } from '../ui/Chip'
import { faltaEtiquetado, type Etiquetado } from '../domain/etiquetado'
import { Tanque } from '../ui/Tanque'
import { DetalleFlujo } from './DetalleFlujo'
import { nombresOperarias } from './flujoMini'

const num = (n: number) => n.toLocaleString('es-UY', { maximumFractionDigits: 1 })
const ORDEN: Record<string, number> = { activo: 0, pausado: 1, cola: 2, finalizado: 3 }

/** El tanque se dibuja envasando si algún envasado está en marcha; pausado si alguno está pausado. */
export function estadoTanqueListo(envasados: FilaFlujo[]): EstadoTanque {
  if (envasados.some((e) => e.estado === 'activo')) return 'envasando'
  if (envasados.some((e) => e.estado === 'pausado')) return 'env_pausado'
  return 'para_envasar'
}

// Fabricación terminada, en la estación Envasado: el tanque grande con lo que le queda (baja con cada
// envasado finalizado) y sus envasados debajo. El tanque abre el detalle de la fabricación; cada envasado,
// el suyo.
export function TarjetaTanque({
  fila,
  envasados,
  nombres,
  habilitado,
  cargadoEn,
  soloLectura = false,
  abrirAlMontar = null,
  onAccion,
  onCambio = () => {},
  onCargarEnvasado,
  onEditar,
  exceso = null,
  pendientes = [],
  onBorrarExcedidos,
  palletUnidades = 0,
  etiquetados = [],
}: {
  fila: FilaFlujo
  /** Envasados de esta fabricación (sin los cancelados). */
  envasados: FilaFlujo[]
  nombres: Map<string, string>
  habilitado: boolean
  cargadoEn: number
  /** Monitor de la TV: sin detalle ni botones. */
  soloLectura?: boolean
  /** Id de la orden (la fabricación o uno de sus envasados) cuyo detalle se abre al montar (?orden=). */
  abrirAlMontar?: string | null
  onAccion: (f: FilaFlujo, a: Accion) => void
  onCambio?: () => void
  /** Abre Nueva orden → Envasado con este tanque. */
  onCargarEnvasado?: () => void
  /** Envasado sin terminar: abre su edición (solo el administrador). */
  onEditar?: (f: FilaFlujo) => void
  exceso?: ExcesoGranel | null
  pendientes?: FilaFlujo[]
  onBorrarExcedidos?: () => void
  /** Unidades en pallets pendientes de sus envasados (039). */
  palletUnidades?: number
  /** Etiquetados de sus envasados: «Falta etiquetado» en el que terminó sin etiquetar (063). */
  etiquetados?: Etiquetado[]
}) {
  const [abierto, setAbierto] = useState<string | null>(abrirAlMontar)
  const disparador = useRef<HTMLButtonElement>(null)
  const lista = [...envasados].sort((a, b) => (ORDEN[a.estado] ?? 9) - (ORDEN[b.estado] ?? 9) || a.created_at.localeCompare(b.created_at))
  const unidad = unidadDeProducto(fila.producto_tipo)
  const litros = fila.litros ?? 0
  const quedan = fila.litros_restantes ?? litros
  const estado = estadoTanqueListo(lista)
  const nivel = nivelTanque({ estado, capacidad: litros || 1, litrosRestantes: quedan })
  const titulo = `${fila.producto ?? 'Fabricación'} · ${num(litros)} ${unidad}`
  // el miembro abierto, con sus datos al día; si ya no está, no se muestra
  const miembro = abierto && abierto !== fila.id ? (lista.find((e) => e.id === abierto) ?? null) : null
  const detalleFab = abierto === fila.id

  const cabecera = (
    <>
      <Tanque estado={estado} color={fila.color ?? undefined} tipo={fila.producto_tipo} nivel={nivel} ancho={46} etiqueta={`Tanque ${fila.tanque_codigo ?? ''}`.trim()} />
      <span className="tt-datos">
        <span className="tf-nombre" title={titulo}>
          {titulo}
        </span>
        <span className="tf-meta">
          {fila.tanque_codigo && <span className="mono">{fila.tanque_codigo}</span>}
          {fila.lote && <span className="mono">{`Lote ${fila.lote}`}</span>}
          {exceso && <span className="tf-granel">No coincide con el granel</span>}
          {palletUnidades > 0 && <BotonPallet tipo={tipoPallet(fila.producto_tipo)} chico unidades={palletUnidades} />}
        </span>
        <span className="tt-quedan">
          Quedan <strong>{`${num(quedan)} ${unidad}`}</strong>
          {` de ${num(litros)}`}
        </span>
      </span>
    </>
  )

  const filaEnvasado = (e: FilaFlujo) => {
    const quienes = e.estado === 'finalizado' ? [] : nombresOperarias(e, nombres)
    const contenido = (
      <>
        <span className="tt-env-nombre">{tituloTarea(e)}</span>
        <Chip estado={e.estado} clave={`envasado-${e.id}`} />
        {faltaEtiquetado(e, etiquetados) && <span className="tf-falta-etq">Falta etiquetado</span>}
        {quienes.length > 0 && <span className="tt-env-quien">{quienes.join(' · ')}</span>}
      </>
    )
    return (
      <li key={e.id} className={e.estado === 'finalizado' ? 'apagado' : undefined}>
        {soloLectura ? (
          <div className="tt-env">{contenido}</div>
        ) : (
          <button type="button" className="tt-env" aria-label={`Ver detalle de ${tituloTarea(e)}`} onClick={() => setAbierto(e.id)}>
            {contenido}
          </button>
        )}
      </li>
    )
  }

  return (
    <motion.article
      layout
      layoutId={`fabricacion-${fila.id}`}
      className="tarjeta-flujo tarjeta-tanque"
      aria-label={titulo}
      style={{ '--producto': fila.color ?? undefined } as CSSProperties}
    >
      {soloLectura ? (
        <div className="tt-cabecera">{cabecera}</div>
      ) : (
        <button
          ref={disparador}
          type="button"
          className="tt-cabecera tf-abrir"
          aria-haspopup="dialog"
          aria-label={`Ver detalle de ${titulo}`}
          onClick={() => setAbierto(fila.id)}
        >
          {cabecera}
        </button>
      )}
      {lista.length > 0 ? (
        <ul className="tt-envasados" aria-label={`Envasados de ${titulo}`}>
          {lista.map(filaEnvasado)}
        </ul>
      ) : (
        <p className="tt-sin">Sin envasados cargados</p>
      )}

      {detalleFab && (
        <DetalleFlujo
          fila={fila}
          envasados={lista}
          nombres={nombres}
          habilitado={habilitado}
          cargadoEn={cargadoEn}
          volverA={disparador}
          onAccion={(a) => onAccion(fila, a)}
          onCambio={onCambio}
          onCargarEnvasado={onCargarEnvasado && (() => (setAbierto(null), onCargarEnvasado()))}
          exceso={exceso}
          pendientes={pendientes}
          onBorrarExcedidos={onBorrarExcedidos && (() => (setAbierto(null), onBorrarExcedidos()))}
          onCerrar={() => setAbierto(null)}
        />
      )}
      {miembro && (
        <DetalleFlujo
          fila={miembro}
          envasados={[]}
          nombres={nombres}
          habilitado={habilitado}
          cargadoEn={cargadoEn}
          volverA={disparador}
          onAccion={(a) => onAccion(miembro, a)}
          onCambio={onCambio}
          onEditar={
            onEditar && miembro.estado !== 'finalizado'
              ? () => {
                  setAbierto(null)
                  onEditar(miembro)
                }
              : undefined
          }
          onCerrar={() => setAbierto(null)}
        />
      )}
    </motion.article>
  )
}
