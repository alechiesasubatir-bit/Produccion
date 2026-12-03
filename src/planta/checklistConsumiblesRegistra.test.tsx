import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChecklistConsumibles } from './ChecklistConsumibles'

// Sin mockear lib/acciones: lo que se verifica es lo que sale hacia la base.
const m = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: { rpc: m.rpc } }))
vi.mock('../lib/datosConsumibles', () => ({
  cargarConsumiblesDe: () =>
    Promise.resolve([{ id: 'c1', orden: 1, codigo: '300001', descripcion: 'Envase', cantidad: 10, lote: null, cargado_por: null, cargado_at: null }]),
}))

const props = { entidad: 'envasado' as const, entidadId: 'V1', empleadoId: 'E2', habilitado: true }

const cargarLote = async () => {
  const campo = await screen.findByRole('textbox', { name: 'Lote de 300001' })
  fireEvent.focus(campo)
  fireEvent.change(campo, { target: { value: 'L-7' } })
  fireEvent.blur(campo)
}

describe('ChecklistConsumibles con encargada', () => {
  beforeEach(() => m.rpc.mockReset())

  it('manda p_registra junto con la operaria', async () => {
    m.rpc.mockResolvedValue({ data: { ok: true }, error: null })
    render(<ChecklistConsumibles {...props} registra="E1" />)
    await cargarLote()
    await waitFor(() =>
      expect(m.rpc).toHaveBeenCalledWith('cargar_consumible', { p_id: 'c1', p_lote: 'L-7', p_empleado_id: 'E2', p_registra: 'E1' }),
    )
  })

  it('sin registra (tablet o administrador) no manda p_registra', async () => {
    m.rpc.mockResolvedValue({ data: { ok: true }, error: null })
    render(<ChecklistConsumibles {...props} />)
    await cargarLote()
    await waitFor(() => expect(m.rpc).toHaveBeenCalled())
    expect(m.rpc.mock.calls[0][1]).not.toHaveProperty('p_registra')
  })

  it('NO_AUTORIZADO llama onNoAutorizado', async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, codigo: 'NO_AUTORIZADO' }, error: null })
    const onNoAutorizado = vi.fn()
    render(<ChecklistConsumibles {...props} registra="E1" onNoAutorizado={onNoAutorizado} />)
    await cargarLote()
    await waitFor(() => expect(onNoAutorizado).toHaveBeenCalledTimes(1))
  })
})
