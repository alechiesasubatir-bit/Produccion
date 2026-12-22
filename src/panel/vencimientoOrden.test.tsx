import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModoPanelProvider } from './modo'
import { VencimientoOrden } from './VencimientoOrden'

const m = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock('../lib/acciones', () => ({ setVencimientoOrden: m.set }))

function montar(p: { vencimiento?: string | null; editable?: boolean; encargada?: boolean; olvidar?: () => void } = {}) {
  const onCambio = vi.fn()
  render(
    <ModoPanelProvider
      valor={p.encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: p.olvidar ?? vi.fn() } : { modo: 'admin' }}
    >
      <dl>
        <VencimientoOrden id="X1" vencimiento={p.vencimiento ?? null} editable={p.editable ?? true} habilitado onCambio={onCambio} />
      </dl>
    </ModoPanelProvider>,
  )
  return onCambio
}

describe('VencimientoOrden (068)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.set.mockResolvedValue({ ok: true })
  })

  it('el admin carga la fecha de un fraccionado sin vencimiento', async () => {
    const onCambio = montar()
    expect(screen.getByText('Sin cargar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar vencimiento' }))
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-08-01' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.set).toHaveBeenCalledWith({ entidad: 'fraccionado', id: 'X1', fecha: '2027-08-01' })
    expect(onCambio).toHaveBeenCalled()
  })

  it('la encargada la cambia firmando ella', async () => {
    montar({ vencimiento: '2027-06-01', encargada: true })
    expect(screen.getByText('01/06/2027')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    expect(screen.getByLabelText('Fecha de vencimiento')).toHaveValue('2027-06-01')
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-09-01' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.set).toHaveBeenCalledWith({ entidad: 'fraccionado', id: 'X1', fecha: '2027-09-01', registra: 'E4' })
  })

  it('sin fecha avisa sin llamar a la base; un rechazo se muestra', async () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar vencimiento' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.set).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí la fecha de vencimiento.')
    m.set.mockResolvedValue({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya terminó.' })
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-08-01' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Ya terminó.')
  })

  it('terminado: solo muestra la fecha', () => {
    montar({ vencimiento: '2027-06-01', editable: false })
    expect(screen.getByText('01/06/2027')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
