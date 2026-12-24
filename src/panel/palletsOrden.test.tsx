import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { ModoPanelProvider } from './modo'
import { PalletsOrden } from './PalletsOrden'

const m = vi.hoisted(() => ({ pallets: vi.fn(), tramos: vi.fn(), declarar: vi.fn(), editar: vi.fn(), borrar: vi.fn(), guardar: vi.fn() }))
vi.mock('./datosPallets', () => ({ palletsDe: m.pallets, tramosDe: m.tramos }))
vi.mock('../lib/acciones', () => ({ declararPallet: m.declarar, editarPallet: m.editar, borrarPallet: m.borrar }))
vi.mock('./etiquetaPallet', () => ({ guardarEtiquetaPallet: m.guardar }))

const fila = (over: Partial<FilaFlujo> = {}) =>
  ({ entidad: 'envasado', id: 'V1', estado: 'activo', cantidad: 200, producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null, producto_tipo: 'liquido', ...over }) as FilaFlujo
const pallet = (over: object = {}) => ({
  id: 'P1', entidad: 'envasado', entidad_id: 'V1', numero: 1, unidades: 120, declarado_por: null, declarado_empleado: null,
  declarado_at: '2026-12-09T13:05:00Z', retirado_at: null, retirado_por: null, retirado_empleado: null, ...over,
})

async function montar(f = fila(), encargada = false) {
  render(
    <ModoPanelProvider valor={encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() } : { modo: 'admin' }}>
      <PalletsOrden fila={f} habilitado />
    </ModoPanelProvider>,
  )
  await act(async () => {})
}

describe('PalletsOrden (039)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.pallets.mockResolvedValue([])
    m.tramos.mockResolvedValue([])
    m.declarar.mockResolvedValue({ ok: true, id: 'P9', numero: 1, suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' })
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
    m.guardar.mockResolvedValue(undefined)
  })

  it('declara un pallet; la etiqueta no se baja: va sola a Drive (052)', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', unidades: 120 })
    expect(m.guardar).not.toHaveBeenCalled()
  })

  it('si se pasa de la orden avisa y deja declarar igual', async () => {
    m.pallets.mockResolvedValue([pallet({ unidades: 150 })])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Declarar' }))
    expect(screen.getByText('Suman 250 u y la orden es de 200 u.')).toBeInTheDocument()
    expect(m.declarar).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar igual' })))
    expect(m.declarar).toHaveBeenCalledTimes(1)
  })

  it('la encargada declara, edita y borra firmando ella (067)', async () => {
    m.pallets.mockResolvedValue([pallet()])
    await montar(fila(), true)
    fireEvent.click(screen.getByRole('button', { name: 'Editar unidades' }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet 1'), { target: { value: '90' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editar).toHaveBeenCalledWith({ id: 'P1', unidades: 90, registra: 'E4' })
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' })))
    expect(m.borrar).toHaveBeenCalledWith({ id: 'P1', registra: 'E4' })
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '10' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', unidades: 10, registra: 'E4' })
  })

  it('lista los pallets sin Retirado ni Pendiente (041): editar (admin) y guardar de nuevo la etiqueta', async () => {
    m.pallets.mockResolvedValue([pallet(), pallet({ id: 'P2', numero: 2, unidades: 80, retirado_at: '2026-12-09T15:00:00Z' })])
    await montar()
    const filas = screen.getAllByRole('listitem')
    expect(within(filas[0]).getByText(/Nº 1 · 120 u/)).toBeInTheDocument()
    expect(screen.queryByText(/Retirado|Pendiente/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retirado' })).toBeNull()
    fireEvent.click(within(filas[1]).getByRole('button', { name: 'Editar unidades' }))
    fireEvent.change(within(filas[1]).getByLabelText('Unidades del pallet 2'), { target: { value: '90' } })
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Guardar' })))
    expect(m.editar).toHaveBeenCalledWith({ id: 'P2', unidades: 90 })
    await act(async () => fireEvent.click(within(filas[0]).getByRole('button', { name: 'Etiqueta' })))
    expect(m.guardar).toHaveBeenLastCalledWith(expect.objectContaining({ numero: 1, unidades: 120 }))
  })

  it('el admin borra un pallet confirmando (066); con «No» no se borra', async () => {
    m.pallets.mockResolvedValue([pallet(), pallet({ id: 'P2', numero: 2, unidades: 80 })])
    await montar()
    const fila2 = () => screen.getAllByRole('listitem')[1]
    fireEvent.click(within(fila2()).getByRole('button', { name: 'Borrar' }))
    expect(within(fila2()).getByText('¿Borrar el pallet Nº 2?')).toBeInTheDocument()
    fireEvent.click(within(fila2()).getByRole('button', { name: 'No' }))
    expect(m.borrar).not.toHaveBeenCalled()
    fireEvent.click(within(fila2()).getByRole('button', { name: 'Borrar' }))
    m.pallets.mockResolvedValue([pallet()])
    await act(async () => fireEvent.click(within(fila2()).getByRole('button', { name: 'Sí, borrar' })))
    expect(m.borrar).toHaveBeenCalledWith({ id: 'P2' })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('si la base rechaza el borrado, avisa', async () => {
    m.pallets.mockResolvedValue([pallet()])
    m.borrar.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso.' })
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' })))
    expect(screen.getByRole('alert')).toHaveTextContent('No tenés permiso.')
  })

  it('en cola no se puede declarar', async () => {
    await montar(fila({ estado: 'cola' }))
    expect(screen.queryByRole('button', { name: /Pallet disponible/ })).toBeNull()
  })
})

describe('PalletsOrden · detalles (039)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.guardar.mockResolvedValue(undefined)
  })

  it('unidades fuera de rango: avisa sin llamar a la base', async () => {
    m.pallets.mockResolvedValue([])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '99999999999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Declarar' }))
    expect(m.declarar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí las unidades del pallet')
  })

  it('cada pallet dice de quién es; los viejos sin dueña muestran quién estaba (075)', async () => {
    m.pallets.mockResolvedValue([
      pallet({ empleado_id: 'A', participacion_id: 't1' }),
      pallet({ id: 'P2', numero: 2, declarado_at: '2026-12-09T13:30:00Z', empleado_id: null }),
    ])
    m.tramos.mockResolvedValue([
      { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: '2026-12-09T14:00:00Z' },
      { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: '2026-12-09T15:00:00Z' },
    ])
    await montar()
    const items = screen.getAllByRole('listitem')
    expect(within(items[0]).getByText('De Ana')).toBeInTheDocument()
    expect(within(items[1]).getByText(/Sin adjudicar · estaban Ana y Laura/)).toBeInTheDocument()
    expect(screen.getByText(/suma a lo hecho por su operaria/)).toBeInTheDocument()
  })

  it('con dos trabajando pregunta de quién es el pallet (075)', async () => {
    m.pallets.mockResolvedValue([])
    m.declarar.mockResolvedValue({ ok: true, id: 'P9', numero: 1, suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' })
    m.tramos.mockResolvedValue([
      { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: null },
      { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
    ])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    fireEvent.click(screen.getByRole('button', { name: 'Declarar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí de qué operaria es el pallet.')
    expect(m.declarar).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: 'Laura' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', unidades: 120, empleado: 'L' })
  })

  it('con una sola trabajando no pregunta: dice a quién suma (075)', async () => {
    m.pallets.mockResolvedValue([])
    m.declarar.mockResolvedValue({ ok: true, id: 'P9', numero: 1, suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' })
    m.tramos.mockResolvedValue([{ empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null }])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet disponible/ }))
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('Suma a lo hecho por Ana.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', unidades: 120 })
  })

  it('sin los tramos el pallet se muestra igual', async () => {
    m.pallets.mockResolvedValue([pallet()])
    m.tramos.mockRejectedValue(new Error('x'))
    await montar(fila({ entidad: 'fraccionado' }))
    expect(screen.getByText('Nº 1 · 120 u')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
