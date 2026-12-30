import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModoPanelProvider } from '../modo'
import { PalletsFicha } from './PalletsFicha'

const m = vi.hoisted(() => ({ pallets: vi.fn(), tramos: vi.fn(), adjudicar: vi.fn(), guardar: vi.fn().mockResolvedValue(undefined), editar: vi.fn(), borrar: vi.fn(), abiertos: vi.fn(), editarAporte: vi.fn() }))
vi.mock('../datosPallets', () => ({ palletsDe: m.pallets, tramosDe: m.tramos, abiertosDe: m.abiertos }))
vi.mock('../etiquetaPallet', () => ({ guardarEtiquetaPallet: m.guardar }))
vi.mock('../../lib/acciones', () => ({ editarPallet: m.editar, borrarPallet: m.borrar, adjudicarPallet: m.adjudicar, editarAporte: m.editarAporte, borrarAporte: vi.fn() }))

const orden = { entidad: 'envasado' as const, id: 'V1', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null }

describe('PalletsFicha (Historial, 039)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.tramos.mockResolvedValue([])
    m.abiertos.mockResolvedValue([])
  })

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
    expect(screen.queryByText(/Pendiente|Retirado/)).toBeNull()
    fireEvent.click(within(filas[0]).getByRole('button', { name: 'Etiqueta' }))
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ numero: 1, unidades: 1200, lote: '18015', titulo: 'Lavandina 5 L' }))
  })

  it('el admin edita unidades y borra (066)', async () => {
    m.pallets.mockResolvedValue([
      { id: 'P1', numero: 1, unidades: 1200, declarado_at: '2026-12-09T13:05:00Z' },
      { id: 'P2', numero: 2, unidades: 80, declarado_at: '2026-12-09T14:00:00Z' },
    ])
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
    render(<PalletsFicha orden={orden} />)
    await act(async () => {})
    const fila = (i: number) => within(screen.getByRole('region', { name: 'Pallets' })).getAllByRole('row')[i + 1]
    fireEvent.click(within(fila(0)).getByRole('button', { name: 'Editar unidades' }))
    fireEvent.change(within(fila(0)).getByLabelText('Unidades del pallet 1'), { target: { value: '1100' } })
    await act(async () => fireEvent.click(within(fila(0)).getByRole('button', { name: 'Guardar' })))
    expect(m.editar).toHaveBeenCalledWith({ id: 'P1', unidades: 1100 })
    fireEvent.click(within(fila(1)).getByRole('button', { name: 'Borrar' }))
    m.pallets.mockResolvedValue([{ id: 'P1', numero: 1, unidades: 1100, declarado_at: '2026-12-09T13:05:00Z' }])
    await act(async () => fireEvent.click(within(fila(1)).getByRole('button', { name: 'Sí, borrar' })))
    expect(m.borrar).toHaveBeenCalledWith({ id: 'P2' })
    expect(within(screen.getByRole('region', { name: 'Pallets' })).getAllByRole('row')).toHaveLength(2)
  })

  it('la encargada edita y borra firmando ella (067)', async () => {
    m.pallets.mockResolvedValue([{ id: 'P1', numero: 1, unidades: 10, declarado_at: '2026-12-09T13:05:00Z' }])
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
    render(
      <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() }}>
        <PalletsFicha orden={orden} />
      </ModoPanelProvider>,
    )
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Editar unidades' }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet 1'), { target: { value: '12' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editar).toHaveBeenCalledWith({ id: 'P1', unidades: 12, registra: 'E4' })
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' })))
    expect(m.borrar).toHaveBeenCalledWith({ id: 'P1', registra: 'E4' })
  })

  it('un pallet armado entre dos muestra lo de cada una y se corrige por separado (078)', async () => {
    m.pallets.mockResolvedValue([{ id: 'P1', numero: 1, unidades: 103, declarado_at: '2026-12-09T13:05:00Z', empleado_id: null, participacion_id: null }])
    const aporte = (id: string, empleado_id: string, unidades: number) => ({ id, empleado_id, unidades, creado_at: '2026-12-09T12:30:00Z' })
    m.abiertos.mockResolvedValue([{ id: 'AB1', entidad_id: 'V1', abierto_at: '2026-12-09T12:00:00Z', pallet_id: 'P1', aportes: [aporte('a1', 'A', 75), aporte('a2', 'L', 28)] }])
    m.tramos.mockResolvedValue([
      { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
      { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T12:00:00Z', hasta: null },
    ])
    m.editarAporte.mockResolvedValue({ ok: true })
    render(<PalletsFicha orden={orden} />)
    await act(async () => {})
    expect(screen.getByText('Ana 75 u')).toBeInTheDocument()
    expect(screen.getByText('Laura 28 u')).toBeInTheDocument()
    expect(screen.queryByText(/Sin adjudicar/)).toBeNull()
    expect(screen.queryByText(/suelto/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Editar unidades' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Editar unidades de Laura' }))
    fireEvent.change(screen.getByLabelText('Unidades que agregó Laura'), { target: { value: '25' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editarAporte).toHaveBeenCalledWith({ id: 'a2', unidades: 25 })
  })

  it('sin pallets no ocupa lugar', async () => {
    m.pallets.mockResolvedValue([])
    const { container } = render(<PalletsFicha orden={orden} />)
    await act(async () => {})
    expect(container).toBeEmptyDOMElement()
  })

  it('columna Operaria: de quién es, y adjudicar un pallet viejo entre las que pasaron (075)', async () => {
    m.pallets.mockResolvedValue([
      { id: 'P1', numero: 1, unidades: 100, declarado_at: '2026-12-09T13:05:00Z', empleado_id: 'A', participacion_id: 't1' },
      { id: 'P2', numero: 2, unidades: 50, declarado_at: '2026-12-09T18:00:00Z', empleado_id: null, participacion_id: null },
    ])
    m.tramos.mockResolvedValue([
      { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: '2026-12-09T15:00:00Z' },
      { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T12:00:00Z', hasta: '2026-12-09T19:00:00Z' },
    ])
    m.adjudicar.mockResolvedValue({ ok: true })
    render(<PalletsFicha orden={{ ...orden, entidad: 'fraccionado' }} />)
    await act(async () => {})
    expect(screen.getByRole('columnheader', { name: 'Operaria' })).toBeInTheDocument()
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('De Ana')).toBeInTheDocument()
    expect(within(filas[1]).getByText(/Sin adjudicar · estaban Laura/)).toBeInTheDocument()
    fireEvent.click(within(filas[1]).getByRole('button', { name: 'Adjudicar' }))
    fireEvent.change(within(filas[1]).getByLabelText('De qué operaria es el pallet'), { target: { value: 'L' } })
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Adjudicar' })))
    expect(m.adjudicar).toHaveBeenCalledWith({ id: 'P2', empleado: 'L' })
  })
})
