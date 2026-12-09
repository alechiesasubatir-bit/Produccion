import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModoPanelProvider } from '../modo'
import { PalletsHistorial } from './PalletsHistorial'

const m = vi.hoisted(() => ({ listar: vi.fn(), abrir: vi.fn(), retirar: vi.fn() }))
vi.mock('../datosPallets', () => ({ palletsDelRango: m.listar }))
vi.mock('../etiquetaPallet', () => ({ abrirEtiquetaPallet: m.abrir }))
vi.mock('../../lib/acciones', () => ({ retirarPallet: m.retirar }))

const fila = (over: object = {}) => ({
  id: 'P1', entidad: 'envasado', entidad_id: 'V1', numero: 1, unidades: 1200,
  declarado_at: '2026-12-09T13:05:00Z', retirado_at: '2026-12-09T15:00:00Z',
  orden: { entidad: 'envasado', id: 'V1', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null, color: '#0284c7' },
  ...over,
})

describe('Historial → Pallets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lista los pallets del rango con lote, producto, unidades y estado; reimprime la etiqueta', async () => {
    m.listar.mockResolvedValue([
      fila(),
      fila({ id: 'P2', entidad: 'fraccionado', numero: 2, unidades: 80, retirado_at: null, orden: { ...fila().orden, entidad: 'fraccionado', producto: 'Soda', presentacion: '900 g', lote: 'LF1' } }),
    ])
    render(<PalletsHistorial rango={{ desde: '2026-12-01', hasta: '2026-12-31' }} texto="" />)
    await act(async () => {})
    expect(m.listar).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(2)
    expect(filas[0]).toHaveTextContent('18015')
    expect(filas[0]).toHaveTextContent('Lavandina 5 L')
    expect(filas[0]).toHaveTextContent('1.200')
    expect(filas[0]).toHaveTextContent('Retirado')
    expect(filas[1]).toHaveTextContent('Pendiente')
    expect(filas[1]).toHaveTextContent('Fraccionado')
    fireEvent.click(within(filas[0]).getByRole('button', { name: 'Etiqueta' }))
    expect(m.abrir).toHaveBeenCalledWith(expect.objectContaining({ lote: '18015', unidades: 1200, numero: 1, titulo: 'Lavandina 5 L' }))
  })

  it('el buscador filtra por lote o producto', async () => {
    m.listar.mockResolvedValue([fila(), fila({ id: 'P2', orden: { ...fila().orden, producto: 'Soda', lote: 'LF1' } })])
    render(<PalletsHistorial rango={{ desde: '2026-12-01', hasta: '2026-12-31' }} texto="lf1" />)
    await act(async () => {})
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
  })

  it('sin pallets lo dice', async () => {
    m.listar.mockResolvedValue([])
    render(<PalletsHistorial rango={{ desde: '2026-12-01', hasta: '2026-12-31' }} texto="" />)
    await act(async () => {})
    expect(screen.getByText('No hay pallets en este rango.')).toBeInTheDocument()
  })
})

describe('Historial → Pallets: Retirado', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.retirar.mockResolvedValue({ ok: true })
  })
  const rango = { desde: '2026-12-01', hasta: '2026-12-31' }

  it('solo los pendientes tienen «Retirado», al lado de Etiqueta; al marcarlo recarga', async () => {
    m.listar.mockResolvedValue([fila(), fila({ id: 'P2', numero: 2, retirado_at: null })])
    render(<PalletsHistorial rango={rango} texto="" />)
    await act(async () => {})
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).queryByRole('button', { name: 'Retirado' })).toBeNull()
    const botones = within(filas[1]).getAllByRole('button').map((b) => b.textContent)
    expect(botones).toEqual(['Etiqueta', 'Retirado'])
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Retirado' })))
    expect(m.retirar).toHaveBeenCalledWith({ id: 'P2' })
    expect(m.listar).toHaveBeenCalledTimes(2)
  })

  it('la encargada lo marca firmando ella; si ya no está habilitada, vuelve a pedir quién es', async () => {
    m.listar.mockResolvedValue([fila({ retirado_at: null })])
    m.retirar.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'x' })
    const olvidar = vi.fn()
    render(
      <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar }}>
        <PalletsHistorial rango={rango} texto="" />
      </ModoPanelProvider>,
    )
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retirado' })))
    expect(m.retirar).toHaveBeenCalledWith({ id: 'P1', registra: 'E4' })
    expect(olvidar).toHaveBeenCalled()
  })

  it('si falla, muestra el error', async () => {
    m.listar.mockResolvedValue([fila({ retirado_at: null })])
    m.retirar.mockResolvedValue({ ok: false, codigo: 'SIN_CAMBIOS', texto: 'Ese pallet ya estaba retirado.' })
    render(<PalletsHistorial rango={rango} texto="" />)
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retirado' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese pallet ya estaba retirado.')
  })
})

