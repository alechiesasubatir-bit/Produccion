import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PalletsFicha } from './PalletsFicha'

const m = vi.hoisted(() => ({ pallets: vi.fn(), guardar: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../datosPallets', () => ({ palletsDe: m.pallets }))
vi.mock('../etiquetaPallet', () => ({ guardarEtiquetaPallet: m.guardar }))

const orden = { entidad: 'envasado' as const, id: 'V1', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null }

describe('PalletsFicha (Historial, 039)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lista los pallets del lote y guarda la etiqueta', async () => {
    m.pallets.mockResolvedValue([
      { id: 'P1', numero: 1, unidades: 1200, declarado_at: '2026-12-09T13:05:00Z', retirado_at: '2026-12-09T15:00:00Z' },
      { id: 'P2', numero: 2, unidades: 80, declarado_at: '2026-12-09T14:00:00Z', retirado_at: null },
    ])
    render(<PalletsFicha orden={orden} />)
    await act(async () => {})
    const seccion = screen.getByRole('region', { name: 'Pallets' })
    const filas = within(seccion).getAllByRole('row').slice(1)
    expect(filas).toHaveLength(2)
    expect(within(filas[0]).getByText('1.200')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Pendiente')).toBeInTheDocument()
    fireEvent.click(within(filas[0]).getByRole('button', { name: 'Etiqueta' }))
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ numero: 1, unidades: 1200, lote: '18015', titulo: 'Lavandina 5 L' }))
  })

  it('sin pallets no ocupa lugar', async () => {
    m.pallets.mockResolvedValue([])
    const { container } = render(<PalletsFicha orden={orden} />)
    await act(async () => {})
    expect(container).toBeEmptyDOMElement()
  })
})
