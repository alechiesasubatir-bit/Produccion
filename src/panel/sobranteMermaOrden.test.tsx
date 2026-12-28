import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { ModoPanelProvider } from './modo'
import { SobranteMermaOrden } from './SobranteMermaOrden'

const m = vi.hoisted(() => ({ renglones: vi.fn(), editar: vi.fn(), borrar: vi.fn(), olvidar: vi.fn() }))
vi.mock('./datosArticulos', () => ({ renglonesDe: m.renglones }))
vi.mock('../lib/acciones', () => ({ editarSobranteMerma: m.editar, borrarSobranteMerma: m.borrar }))

const fila = (over: Partial<FilaFlujo> = {}) =>
  ({ entidad: 'envasado', id: 'V1', estado: 'activo', cantidad: 200, producto: 'Pino', presentacion: '5 L', descripcion: null, lote: '18015', ...over }) as FilaFlujo
const renglon = (over: object = {}) => ({
  id: 'S1', entidad: 'envasado', entidad_id: 'V1', tipo: 'sobrante', articulo_codigo: '212505', descripcion: 'Pino x 5 L', unidades: 12,
  consumibles: [{ codigo: 'E-50', descripcion: 'Bidón', por_unidad: 1, total: 12 }], cargado_at: '2026-12-10T13:05:00Z',
  cargado_por: null, cargado_empleado: null, ...over,
})

async function montar(f = fila(), encargada = false) {
  render(
    <ModoPanelProvider valor={encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: m.olvidar } : { modo: 'admin' }}>
      <SobranteMermaOrden fila={f} habilitado />
    </ModoPanelProvider>,
  )
  await act(async () => {})
}

describe('SobranteMermaOrden (042)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.renglones.mockResolvedValue([])
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
  })

  it('un renglón declarado a Macrosoft (050) dice cuándo y no se corrige ni se borra', async () => {
    m.renglones.mockResolvedValue([
      renglon({ declaracion_id: 'D1', declarado_at: '2026-12-11T13:00:00Z' }),
      renglon({ id: 'S2', declaracion_id: null, declarado_at: null }),
      renglon({ id: 'S3', declaracion_id: 'D2', declarado_at: null }),
    ])
    await montar()
    const filas = screen.getAllByRole('listitem')
    expect(within(filas[0]).getByText('Declarado a Macrosoft el 11/12')).toBeInTheDocument()
    expect(within(filas[0]).queryByRole('button', { name: 'Corregir' })).not.toBeInTheDocument()
    expect(within(filas[0]).queryByRole('button', { name: 'Borrar' })).not.toBeInTheDocument()
    expect(within(filas[1]).getByRole('button', { name: 'Corregir' })).toBeInTheDocument()
    expect(within(filas[1]).getByRole('button', { name: 'Borrar' })).toBeInTheDocument()
    expect(within(filas[1]).queryByText(/Declarado a Macrosoft/)).not.toBeInTheDocument()
    expect(within(filas[2]).getByText('Declarado a Macrosoft')).toBeInTheDocument()
    expect(within(filas[2]).queryByRole('button', { name: 'Corregir' })).not.toBeInTheDocument()
  })

  it('lista los renglones y marca los que no tienen consumibles', async () => {
    m.renglones.mockResolvedValue([renglon(), renglon({ id: 'S2', tipo: 'merma', articulo_codigo: '212507', descripcion: 'Pino x 1.5 L', unidades: 3, consumibles: null })])
    await montar()
    const filas = screen.getAllByRole('listitem')
    expect(within(filas[0]).getByText(/Sobrante/)).toBeInTheDocument()
    expect(within(filas[0]).getByText(/12 u/)).toBeInTheDocument()
    expect(within(filas[1]).getByText(/Merma/)).toBeInTheDocument()
    expect(within(filas[1]).getByText('Falta consumible')).toBeInTheDocument()
    expect(within(filas[0]).queryByText('Falta consumible')).toBeNull()
  })

  it('el admin corrige y borra', async () => {
    m.renglones.mockResolvedValue([renglon()])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }))
    fireEvent.change(screen.getByLabelText('Unidades del renglón 212505'), { target: { value: '10' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' })))
    expect(m.editar).toHaveBeenCalledWith({ id: 'S1', unidades: 10 })
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    expect(m.borrar).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' })))
    expect(m.borrar).toHaveBeenCalledWith('S1')
  })

  it('la encargada los ve pero no corrige ni borra', async () => {
    m.renglones.mockResolvedValue([renglon()])
    await montar(fila(), true)
    expect(screen.getByText(/12 u/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each(['activo', 'pausado', 'finalizado'] as const)('%s: no hay botón para cargar; sin renglones no se muestra', async (estado) => {
    await montar(fila({ estado }))
    expect(screen.queryByRole('button', { name: 'Sobrante/Merma' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Sobrante y merma' })).toBeNull()
  })
})
