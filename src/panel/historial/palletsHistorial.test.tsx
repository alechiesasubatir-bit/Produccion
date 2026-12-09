import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModoPanelProvider } from '../modo'
import { PalletsHistorial } from './PalletsHistorial'

const m = vi.hoisted(() => ({ listar: vi.fn(), guardar: vi.fn().mockResolvedValue(undefined), retirar: vi.fn() }))
vi.mock('../datosPallets', () => ({ palletsDelRango: m.listar }))
vi.mock('../etiquetaPallet', () => ({ guardarEtiquetaPallet: m.guardar }))
vi.mock('../../lib/acciones', () => ({ retirarPallet: m.retirar }))

const orden = { entidad: 'envasado', id: 'V1', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null, color: '#0284c7' }
const fila = (over: object = {}) => ({
  id: 'P1', entidad: 'envasado', entidad_id: 'V1', numero: 1, unidades: 1200,
  declarado_at: '2026-12-09T13:05:00Z', retirado_at: '2026-12-09T15:00:00Z', orden, ...over,
})
const rango = { desde: '2026-12-01', hasta: '2026-12-31' }
// 18015: dos pallets del 5 L (uno retirado) y uno del 1 L pendiente · LF1: un fraccionado
const datos = () => [
  fila({ id: 'P3', entidad_id: 'V2', numero: 1, unidades: 300, retirado_at: null, declarado_at: '2026-12-09T16:00:00Z', orden: { ...orden, id: 'V2', presentacion: '1 L' } }),
  fila({ id: 'P2', numero: 2, unidades: 80, retirado_at: null, declarado_at: '2026-12-09T14:00:00Z' }),
  fila(),
  fila({ id: 'P9', entidad: 'fraccionado', entidad_id: 'X1', unidades: 50, retirado_at: null, orden: { ...orden, entidad: 'fraccionado', id: 'X1', producto: 'Soda', presentacion: '900 g', lote: 'LF1' } }),
]

async function montar(texto = '', modo?: Parameters<typeof ModoPanelProvider>[0]['valor']) {
  const el = <PalletsHistorial rango={rango} texto={texto} />
  render(modo ? <ModoPanelProvider valor={modo}>{el}</ModoPanelProvider> : el)
  await act(async () => {})
}
const lineas = () => screen.getAllByRole('button', { name: /^Lote / })
const abrirLote = (n: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Lote ${n}`) }))

describe('Historial → Pallets por lote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.listar.mockResolvedValue(datos())
    m.retirar.mockResolvedValue({ ok: true })
  })

  it('una línea por lote con cantidad de pallets, unidades y pendientes; el detalle cerrado', async () => {
    await montar()
    expect(m.listar).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
    expect(lineas().map((b) => b.textContent)).toEqual(['Lote 18015', 'Lote LF1'])
    const fila18015 = lineas()[0].closest('tr')!
    expect(fila18015).toHaveTextContent('Lavandina')
    expect(fila18015).toHaveTextContent('3 pallets')
    expect(fila18015).toHaveTextContent('1.580 u')
    expect(fila18015).toHaveTextContent('2 pendientes (380 u)')
    expect(lineas()[1].closest('tr')).toHaveTextContent('1 pallet')
    expect(lineas()[0]).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table', { name: /Pallets del lote/ })).toBeNull()
  })

  it('al tocar el lote se despliegan sus pallets y se vuelven a cerrar', async () => {
    await montar()
    abrirLote('18015')
    expect(lineas()[0]).toHaveAttribute('aria-expanded', 'true')
    const detalle = screen.getByRole('table', { name: 'Pallets del lote 18015' })
    const filas = within(detalle).getAllByRole('row').slice(1)
    expect(filas).toHaveLength(3)
    expect(filas[0]).toHaveTextContent('Lavandina 1 L')
    expect(filas[0]).toHaveTextContent('Pendiente')
    expect(filas[2]).toHaveTextContent('1.200')
    expect(filas[2]).toHaveTextContent('Retirado')
    fireEvent.click(within(filas[2]).getByRole('button', { name: 'Etiqueta' }))
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ lote: '18015', unidades: 1200, numero: 1, titulo: 'Lavandina 5 L' }))
    abrirLote('18015')
    expect(screen.queryByRole('table', { name: /Pallets del lote/ })).toBeNull()
  })

  it('el buscador filtra lotes', async () => {
    await montar('lf1')
    expect(lineas().map((b) => b.textContent)).toEqual(['Lote LF1'])
  })

  it('sin pallets lo dice', async () => {
    m.listar.mockResolvedValue([])
    await montar()
    expect(screen.getByText('No hay pallets en este rango.')).toBeInTheDocument()
  })
})

describe('Historial → Pallets: Retirado', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.listar.mockResolvedValue(datos())
    m.retirar.mockResolvedValue({ ok: true })
  })

  it('solo los pendientes tienen «Retirado», al lado de Etiqueta; al marcarlo recarga y el lote sigue abierto', async () => {
    await montar()
    abrirLote('18015')
    const filas = within(screen.getByRole('table', { name: 'Pallets del lote 18015' })).getAllByRole('row').slice(1)
    expect(within(filas[2]).queryByRole('button', { name: 'Retirado' })).toBeNull()
    expect(within(filas[1]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Etiqueta', 'Retirado'])
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Retirado' })))
    expect(m.retirar).toHaveBeenCalledWith({ id: 'P2' })
    expect(m.listar).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('table', { name: 'Pallets del lote 18015' })).toBeInTheDocument()
  })

  it('la encargada lo marca firmando ella; si ya no está habilitada, vuelve a pedir quién es', async () => {
    m.retirar.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'x' })
    const olvidar = vi.fn()
    await montar('', { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar })
    abrirLote('LF1')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retirado' })))
    expect(m.retirar).toHaveBeenCalledWith({ id: 'P9', registra: 'E4' })
    expect(olvidar).toHaveBeenCalled()
  })

  it('si falla, muestra el error', async () => {
    m.retirar.mockResolvedValue({ ok: false, codigo: 'SIN_CAMBIOS', texto: 'Ese pallet ya estaba retirado.' })
    await montar()
    abrirLote('LF1')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retirado' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese pallet ya estaba retirado.')
  })
})
