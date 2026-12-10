import { act, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SobranteMermaFicha } from './SobranteMermaFicha'

const m = vi.hoisted(() => ({ renglones: vi.fn() }))
vi.mock('../datosArticulos', () => ({ renglonesDe: m.renglones }))

const renglon = (over: object = {}) => ({
  id: 'S1', entidad: 'envasado', entidad_id: 'V1', tipo: 'sobrante', articulo_codigo: '212505', descripcion: 'Pino x 5 L', unidades: 12,
  consumibles: [
    { codigo: 'E-0050', descripcion: 'Bidón', por_unidad: 1, total: 12 },
    { codigo: 'T-0038', descripcion: 'Tapa', por_unidad: 1, total: 12 },
  ],
  cargado_at: '2026-12-10T13:05:00Z', cargado_por: null, cargado_empleado: null, ...over,
})

describe('SobranteMermaFicha (Historial, 042)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lista los renglones con sus consumibles y marca los que faltan', async () => {
    m.renglones.mockResolvedValue([renglon(), renglon({ id: 'S2', tipo: 'merma', unidades: 3, consumibles: null })])
    await act(async () => render(<SobranteMermaFicha entidad="envasado" id="V1" />))
    expect(m.renglones).toHaveBeenCalledWith('envasado', 'V1')
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('Sobrante')).toBeInTheDocument()
    expect(within(filas[0]).getByText('E-0050 × 12; T-0038 × 12')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Merma')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Falta consumible')).toBeInTheDocument()
  })

  it('sin renglones no muestra nada', async () => {
    m.renglones.mockResolvedValue([])
    const { container } = await act(async () => render(<SobranteMermaFicha entidad="fraccionado" id="F1" />))
    expect(container).toBeEmptyDOMElement()
  })
})
