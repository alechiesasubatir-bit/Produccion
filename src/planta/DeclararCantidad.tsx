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
  onConfirmar,
  onCancelar,
}: {
  personas: OperariaEnOrden[]
  unidad: Unidad
  titulo: string
  /** Aviso con todo cargado (p. ej. lo declarado no llega a la cantidad): no bloquea confirmar. */
  aviso?: (total: number) => string | null
  onConfirmar: (c: Cantidad[]) => void
  onCancelar: () => void
}) {
  const [textos, setTextos] = useState<Record<string, string>>({})

  const valores = personas.map((p) => parsearCantidad(textos[p.empleado_id] ?? ''))
  const completo = valores.every((v) => v !== null)
  const textoAviso = completo && aviso ? aviso(valores.reduce<number>((a, v) => a + (v ?? 0), 0)) : null

  function confirmar() {
    if (!completo) return
    onConfirmar(personas.map((p, i) => ({ empleadoId: p.empleado_id, cantidad: valores[i] as number, unidad })))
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
