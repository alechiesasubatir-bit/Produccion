import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FormConsumibles } from './FormConsumibles'

const m = vi.hoisted(() => ({ guardar: vi.fn() }))
vi.mock('../lib/acciones', () => ({ guardarConsumibles: m.guardar }))

const articulo = { codigo: '212505', descripcion: 'Pino x 5 L', producto_base: 'pino', presentacion: '5 L', contenido: 5, activo: true }

function montar(onGuardado = vi.fn(), registra?: string) {
  render(<FormConsumibles articulo={articulo} inicial={[]} registra={registra} onGuardado={onGuardado} onCancelar={() => {}} />)
  return onGuardado
}
const llenar = (codigo: string, descripcion: string, cantidad: string, i = 0) => {
  fireEvent.change(screen.getAllByLabelText('Código del consumible')[i], { target: { value: codigo } })
  fireEvent.change(screen.getAllByLabelText('Descripción del consumible')[i], { target: { value: descripcion } })
  fireEvent.change(screen.getAllByLabelText('Cantidad por unidad')[i], { target: { value: cantidad } })
}

describe('FormConsumibles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.guardar.mockResolvedValue({ ok: true, completados: 0 })
  })

  it('acepta coma decimal y agrega filas', async () => {
    const onGuardado = montar(vi.fn(), 'E4')
    llenar('E-50', 'Bidón 5 L', '1')
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar consumible' }))
    llenar('CJ-4', 'Caja x4', '0,25', 1)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar consumibles' })))
    expect(m.guardar).toHaveBeenCalledWith({
      articulo: '212505',
      consumibles: [
        { codigo: 'E-50', descripcion: 'Bidón 5 L', cantidad: 1 },
        { codigo: 'CJ-4', descripcion: 'Caja x4', cantidad: 0.25 },
      ],
      registra: 'E4',
    })
    expect(onGuardado).toHaveBeenCalledWith(0)
  })

  it.each(['', '0', 'x'])('cantidad «%s»: avisa sin llamar', async (c) => {
    montar()
    llenar('E-50', 'Bidón', c)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar consumibles' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Completá código, descripción y cantidad por unidad (mayor que 0)')
    expect(m.guardar).not.toHaveBeenCalled()
  })

  it('quitar una fila', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar consumible' }))
    expect(screen.getAllByLabelText('Código del consumible')).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Quitar consumible' })[1])
    expect(screen.getAllByLabelText('Código del consumible')).toHaveLength(1)
  })

  it('avisa los renglones completados', async () => {
    m.guardar.mockResolvedValue({ ok: true, completados: 2 })
    montar()
    llenar('E-50', 'Bidón', '1')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar consumibles' })))
    expect(screen.getByText('Se completaron 2 renglones.')).toBeInTheDocument()
  })
})
