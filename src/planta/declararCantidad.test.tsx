import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DeclararCantidad } from './DeclararCantidad'

const personas = [
  { empleado_id: 'E1', nombre: 'Ana', desde: '2026-10-21T10:00:00Z' },
  { empleado_id: 'E2', nombre: 'Bea', desde: '2026-10-21T10:00:00Z' },
]

describe('DeclararCantidad', () => {
  it('confirma recién con todos los campos y manda la unidad de la orden', () => {
    const onConfirmar = vi.fn()
    render(
      <DeclararCantidad
        personas={personas}
        unidad="u"
        titulo="¿Cuánto envasaste?"
        onConfirmar={onConfirmar}
        onCancelar={() => {}}
      />,
    )
    const confirmar = screen.getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: '12,5' } })
    expect(confirmar).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Bea'), { target: { value: '8' } })
    expect(confirmar).toBeEnabled()
    // la unidad la fija la orden: no hay selector L/kg
    expect(screen.queryByRole('button', { name: 'kg' })).toBeNull()
    expect(screen.getAllByText('u')).toHaveLength(2) // el sufijo junto a cada campo
    fireEvent.click(confirmar)
    expect(onConfirmar).toHaveBeenCalledWith([
      { empleadoId: 'E1', cantidad: 12.5, unidad: 'u' },
      { empleadoId: 'E2', cantidad: 8, unidad: 'u' },
    ])
  })

  it('cancelar avisa', () => {
    const onCancelar = vi.fn()
    render(
      <DeclararCantidad personas={personas.slice(0, 1)} unidad="u" titulo="t" onConfirmar={() => {}} onCancelar={onCancelar} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancelar).toHaveBeenCalled()
  })

  it.each(['0', '-3'])('«%s» no habilita Confirmar', (valor) => {
    render(
      <DeclararCantidad personas={personas.slice(0, 1)} unidad="u" titulo="t" onConfirmar={() => {}} onCancelar={() => {}} />,
    )
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: valor } })
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
  })

  it('sin permitirCero, 0 no se acepta (planta)', () => {
    render(<DeclararCantidad personas={[personas[0]]} unidad="u" titulo="t" onConfirmar={() => {}} onCancelar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: '0' } })
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    expect(screen.queryByLabelText('Por qué 0')).toBeNull()
  })

  it('con permitirCero, 0 pide el motivo y lo devuelve (070)', () => {
    const onConfirmar = vi.fn()
    render(<DeclararCantidad personas={[personas[0]]} unidad="u" titulo="t" permitirCero onConfirmar={onConfirmar} onCancelar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: '0' } })
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Por qué 0'), { target: { value: ' cambio de operaria ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onConfirmar).toHaveBeenCalledWith([{ empleadoId: 'E1', cantidad: 0, unidad: 'u' }], 'cambio de operaria')
  })
})
