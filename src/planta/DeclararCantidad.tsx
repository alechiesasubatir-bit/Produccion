import { Fragment, useState } from 'react'
import { parsearCantidad } from '../domain/tareas'
import type { Cantidad, OperariaEnOrden, Unidad } from '../domain/participaciones'
import { horaMontevideo } from '../lib/hora'

const SUFIJO: Record<Unidad, string> = { u: 'u', L: 'L', kg: 'kg' }

// Teclado numérico grande para declarar cuánto hizo cada persona (una sola al salir). La unidad la
// fija la orden (032): unidades en envasado/fraccionado; L o kg en fabricación.
// `porTramo` (072): cada pausa cierra un tramo, así que se declara solo lo hecho desde que empezó el
// tramo (su hora), no el total; `previo` muestra lo que ya declaró cada una y avisa si se repite.
export function DeclararCantidad({
  personas,
  unidad,
  titulo,
  aviso,
  permitirCero = false,
  porTramo = false,
  previo,
  enPallets,
  onConfirmar,
  onCancelar,
}: {
  personas: OperariaEnOrden[]
  unidad: Unidad
  titulo: string
  /** Aviso con todo cargado (p. ej. lo declarado no llega a la cantidad): no bloquea confirmar. */
  aviso?: (total: number) => string | null
  /** Sacar a una operaria (070): acepta 0 si se escribe por qué (no llegó a hacer nada). */
  permitirCero?: boolean
  /** Se declara solo lo hecho en el tramo abierto: muestra desde qué hora cuenta. */
  porTramo?: boolean
  /** Lo ya declarado por cada una en tramos anteriores de la orden. */
  previo?: Record<string, number>
  /** 075: unidades que ya fueron a pallets a nombre de cada una (están dentro de `previo`). */
  enPallets?: Record<string, number>
  onConfirmar: (c: Cantidad[], motivo?: string) => void
  onCancelar: () => void
}) {
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [motivo, setMotivo] = useState('')

  const valores = personas.map((p) => parsearCantidad(textos[p.empleado_id] ?? '', permitirCero))
  const hayCero = valores.some((v) => v === 0)
  const completo = valores.every((v) => v !== null) && (!hayCero || motivo.trim() !== '')
  const textoAviso = completo && aviso ? aviso(valores.reduce<number>((a, v) => a + (v ?? 0), 0)) : null

  function confirmar() {
    if (!completo) return
    const c = personas.map((p, i) => ({ empleadoId: p.empleado_id, cantidad: valores[i] as number, unidad }))
    if (hayCero) onConfirmar(c, motivo.trim())
    else onConfirmar(c)
  }

  const detalle = (p: OperariaEnOrden) => {
    const partes: string[] = []
    if (porTramo && p.desde) partes.push(`desde las ${horaMontevideo(Date.parse(p.desde))}`)
    const ya = previo?.[p.empleado_id] ?? 0
    if (ya > 0) partes.push(`ya declaró ${ya} ${SUFIJO[unidad]}`)
    const pal = enPallets?.[p.empleado_id] ?? 0
    if (pal > 0) partes.push(`${pal} ${SUFIJO[unidad]} en pallets`)
    return partes.join(' · ')
  }

  return (
    <div className="declarar" role="dialog" aria-label={titulo}>
      <h2 className="declarar-titulo">{titulo}</h2>
      {porTramo && (
        <p className="declarar-ayuda">
          Solo lo hecho desde la hora indicada (su última pausa, su último pallet o cuando entró), no el total: lo ya declarado y lo que fue a
          pallets se suma solo.
        </p>
      )}
      {personas.map((p, i) => {
        const d = detalle(p)
        const ya = previo?.[p.empleado_id] ?? 0
        const repite = ya > 0 && valores[i] === ya
        return (
          <Fragment key={p.empleado_id}>
            <label className="declarar-campo">
              <span className="declarar-nombre">
                {p.nombre}
                {d && <small className="declarar-previo">{d}</small>}
              </span>
              <span className="declarar-con-unidad">
                <input
                  className="declarar-input"
                  aria-label={p.nombre}
                  type="text"
                  inputMode={unidad === 'u' ? 'numeric' : 'decimal'}
                  autoComplete="off"
                  value={textos[p.empleado_id] ?? ''}
                  onChange={(e) => setTextos((t) => ({ ...t, [p.empleado_id]: e.target.value }))}
                />
                <span className="declarar-sufijo" aria-hidden="true">
                  {SUFIJO[unidad]}
                </span>
              </span>
            </label>
            {repite && (
              <p className="declarar-aviso" role="status">
                {`Es lo mismo que ya declaró ${p.nombre}. Si es su total, poné solo lo hecho desde la última pausa.`}
              </p>
            )}
          </Fragment>
        )
      })}
      {permitirCero && !hayCero && <p className="declarar-ayuda">Si no llegó a hacer nada, poné 0.</p>}
      {hayCero && (
        <label className="declarar-campo">
          <span className="declarar-nombre">¿Por qué 0?</span>
          <input
            className="declarar-motivo"
            aria-label="Por qué 0"
            type="text"
            autoComplete="off"
            placeholder="Por ejemplo: no llegó a hacer nada, cambio de operaria"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </label>
      )}
      {textoAviso && (
        <p className="declarar-aviso" role="status">
          {textoAviso}
        </p>
      )}
      <div className="declarar-acciones">
        <button type="button" className="boton" disabled={!completo} onClick={confirmar}>
          Confirmar
        </button>
        <button type="button" className="boton boton-sec" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
