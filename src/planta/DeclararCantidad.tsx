import { useState } from 'react'
import { parsearCantidad } from '../domain/tareas'
import type { Cantidad, OperariaEnOrden, Unidad } from '../domain/participaciones'

const SUFIJO: Record<Unidad, string> = { u: 'u', L: 'L', kg: 'kg' }

// Teclado numérico grande para declarar cuánto hizo cada persona (una sola al salir). La unidad la
// fija la orden (032): unidades en envasado/fraccionado; L o kg en fabricación.
export function DeclararCantidad({
  personas,
  unidad,
  titulo,
  aviso,
  permitirCero = false,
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

  return (
    <div className="declarar" role="dialog" aria-label={titulo}>
      <h2 className="declarar-titulo">{titulo}</h2>
      {personas.map((p) => (
        <label key={p.empleado_id} className="declarar-campo">
          <span className="declarar-nombre">{p.nombre}</span>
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
      ))}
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
