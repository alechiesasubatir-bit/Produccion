import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { ModoPanelProvider } from './modo'
import { PalletsOrden } from './PalletsOrden'

const m = vi.hoisted(() => ({ pallets: vi.fn(), tramos: vi.fn(), declarar: vi.fn(), editar: vi.fn(), borrar: vi.fn(), guardar: vi.fn(), abiertos: vi.fn(), declarado: vi.fn(), aporte: vi.fn(), cerrar: vi.fn(), editarAporte: vi.fn(), borrarAporte: vi.fn(), cambio: { fn: () => {} } }))
vi.mock('./datosPallets', () => ({ palletsDe: m.pallets, tramosDe: m.tramos, abiertosDe: m.abiertos }))
vi.mock('./datosTanque', () => ({ cargarDeclarado: m.declarado }))
vi.mock('../lib/useRealtime', () => ({ useCambios: (_: string[], cb: () => void) => void (m.cambio.fn = cb) }))
vi.mock('../lib/acciones', () => ({ declararPallet: m.declarar, editarPallet: m.editar, borrarPallet: m.borrar, cargarAporte: m.aporte, cerrarPalletAbierto: m.cerrar, editarAporte: m.editarAporte, borrarAporte: m.borrarAporte }))
vi.mock('./etiquetaPallet', () => ({ guardarEtiquetaPallet: m.guardar }))

const fila = (over: Partial<FilaFlujo> = {}) =>
  ({ entidad: 'envasado', id: 'V1', estado: 'activo', cantidad: 200, producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null, producto_tipo: 'liquido', ...over }) as FilaFlujo
const pallet = (over: object = {}) => ({
  id: 'P1', entidad: 'envasado', entidad_id: 'V1', numero: 1, unidades: 120, declarado_por: null, declarado_empleado: null,
  declarado_at: '2026-12-09T13:05:00Z', retirado_at: null, retirado_por: null, retirado_empleado: null, ...over,
})

beforeEach(() => {
  m.abiertos.mockReset().mockResolvedValue([])
  m.declarado.mockReset().mockResolvedValue({})
})

async function montar(f = fila(), encargada = false, onAccion?: (a: 'pausar' | 'finalizar') => void) {
  render(
    <ModoPanelProvider valor={encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() } : { modo: 'admin' }}>
      <PalletsOrden fila={f} habilitado onAccion={onAccion} />
    </ModoPanelProvider>,
  )
  await act(async () => {})
}

describe('PalletsOrden (039)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.pallets.mockResolvedValue([])
    m.tramos.mockResolvedValue([])
    m.declarar.mockImplementation(async (p: { unidades: number; empleado?: string }) => ({ ok: true, id: 'P9', numero: 1, unidades: p.unidades, empleado: p.empleado ?? 'A', suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' }))
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
    m.guardar.mockResolvedValue(undefined)
  })

  it('declara un pallet; la etiqueta no se baja: va sola a Drive (052)', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ pallet: expect.any(String), entidad: 'envasado', id: 'V1', unidades: 120 })
    expect(m.guardar).not.toHaveBeenCalled()
  })

  it('si se pasa de la orden avisa y deja declarar igual', async () => {
    m.pallets.mockResolvedValue([pallet({ unidades: 150 })])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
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
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '10' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ pallet: expect.any(String), entidad: 'envasado', id: 'V1', unidades: 10, registra: 'E4' })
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
    expect(screen.queryByRole('button', { name: /Pallet cerrado/ })).toBeNull()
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
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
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
  })

  it('con dos trabajando pregunta de quién es el pallet (075)', async () => {
    m.pallets.mockResolvedValue([])
    m.declarar.mockImplementation(async (p: { unidades: number; empleado?: string }) => ({ ok: true, id: 'P9', numero: 1, unidades: p.unidades, empleado: p.empleado ?? 'A', suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' }))
    m.tramos.mockResolvedValue([
      { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: null },
      { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
    ])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    fireEvent.click(screen.getByRole('button', { name: 'Declarar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí de qué operaria es el pallet.')
    expect(m.declarar).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: 'Laura' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ pallet: expect.any(String), entidad: 'envasado', id: 'V1', unidades: 120, empleado: 'L' })
  })

  it('con una sola trabajando no pregunta: dice a quién suma (075)', async () => {
    m.pallets.mockResolvedValue([])
    m.declarar.mockImplementation(async (p: { unidades: number; empleado?: string }) => ({ ok: true, id: 'P9', numero: 1, unidades: p.unidades, empleado: p.empleado ?? 'A', suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' }))
    m.tramos.mockResolvedValue([{ empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null }])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('Suma a lo hecho por Ana.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Unidades del pallet'), { target: { value: '120' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Declarar' })))
    expect(m.declarar).toHaveBeenCalledWith({ pallet: expect.any(String), entidad: 'envasado', id: 'V1', unidades: 120, empleado: 'A' })
  })

  it('sin los tramos el pallet se muestra igual', async () => {
    m.pallets.mockResolvedValue([pallet()])
    m.tramos.mockRejectedValue(new Error('x'))
    await montar(fila({ entidad: 'fraccionado' }))
    expect(screen.getByText('Nº 1 · 120 u')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

const tramo = (empleado_id: string, nombre: string, hasta: string | null = null) => ({ empleado_id, nombre, desde: '2026-12-09T11:00:00Z', hasta })
const aporte = (id: string, empleado_id: string, unidades: number) => ({ id, empleado_id, unidades, creado_at: '2026-12-09T12:00:00Z' })
const abierto = (over: object = {}) => ({ id: 'AB1', entidad_id: 'V1', abierto_at: '2026-12-09T12:00:00Z', pallet_id: null, aportes: [aporte('a1', 'B', 75)], ...over })
const tocar = (nombre: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name: nombre })))
const escribir = (v: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: v } })

describe('PalletsOrden · pallet abierto (078)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.pallets.mockResolvedValue([])
    m.abiertos.mockResolvedValue([abierto()])
    m.tramos.mockResolvedValue([tramo('A', 'Ana'), tramo('B', 'Bea', '2026-12-09T13:00:00Z')])
    m.declarar.mockImplementation(async (p: { unidades: number; empleado?: string }) => ({ ok: true, id: 'P9', numero: 1, unidades: p.unidades, empleado: p.empleado ?? 'A', suma: 120, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z' }))
    m.aporte.mockImplementation(async (p: { unidades: number; empleado?: string }) => ({ ok: true, total: 75 + p.unidades, unidades: p.unidades, empleado: p.empleado ?? 'A' }))
    m.cerrar.mockResolvedValue({ ok: true, id: 'P1', numero: 2, unidades: 103 })
    m.editarAporte.mockResolvedValue({ ok: true })
    m.borrarAporte.mockResolvedValue({ ok: true })
  })

  it('muestra cómo queda antes de confirmar y guarda solo lo que agregó', async () => {
    await montar()
    await tocar('Agregar')
    escribir('28')
    expect(screen.getByRole('status')).toHaveTextContent('Ya tiene 75 u. Con esto queda en 103 u: contalo y verificá.')
    await tocar('Guardar')
    expect(m.aporte).toHaveBeenCalledWith({ id: expect.any(String), abierto: 'AB1', entidad: 'envasado', ordenId: 'V1', unidades: 28, empleado: 'A' })
  })

  it('avisa si pasa del pallet cerrado más grande, sin bloquear', async () => {
    m.pallets.mockResolvedValue([pallet({ unidades: 103 })])
    await montar(fila({ cantidad: 900 }))
    await tocar('Agregar')
    escribir('103')
    expect(screen.getByText(/Es más que el pallet cerrado más grande de esta orden \(103 u\)/)).toBeInTheDocument()
    await tocar('Guardar')
    expect(m.aporte).toHaveBeenCalledTimes(1)
  })

  it('reintentar usa el mismo id; el siguiente aporte, otro', async () => {
    m.aporte.mockResolvedValueOnce({ ok: false, codigo: 'RED', texto: 'Sin conexión.' })
    await montar()
    await tocar(/^Pallet abierto/)
    escribir('28')
    await tocar('Guardar')
    expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión.')
    await tocar('Guardar')
    await tocar(/^Pallet abierto/)
    escribir('5')
    await tocar('Guardar')
    const [a, b, c] = m.aporte.mock.calls.map((x) => x[0])
    expect([b.id, b.abierto]).toEqual([a.id, a.abierto])
    expect(c.id).not.toBe(a.id)
    expect(c.abierto).not.toBe(a.abierto)
  })

  it('pallet cerrado: reintentar tras un corte usa el mismo id; el siguiente, otro', async () => {
    m.abiertos.mockResolvedValue([])
    m.declarar.mockResolvedValueOnce({ ok: false, codigo: 'RED', texto: 'Sin conexión.' })
    await montar()
    await tocar(/^Pallet cerrado/)
    escribir('28')
    await tocar('Declarar')
    await tocar('Declarar')
    await tocar(/^Pallet cerrado/)
    escribir('5')
    await tocar('Declarar')
    const [x, y, z] = m.declarar.mock.calls.map((c) => c[0].pallet)
    expect(x).toEqual(expect.any(String))
    expect(y).toBe(x)
    expect(z).not.toBe(x)
  })

  it('pallet cerrado: si había llegado con otro número, lo dice', async () => {
    m.abiertos.mockResolvedValue([])
    m.declarar.mockResolvedValue({ ok: true, id: 'P9', numero: 1, unidades: 28, empleado: 'A', suma: 28, cantidadOrden: 200, declaradoAt: '' })
    await montar()
    await tocar(/^Pallet cerrado/)
    escribir('30')
    await tocar('Declarar')
    expect(screen.getByRole('alert')).toHaveTextContent('Ya se había guardado con 28 u de Ana')
  })

  it('si el primer envío había llegado con otro número, lo dice', async () => {
    m.aporte.mockResolvedValue({ ok: true, total: 103, unidades: 28, empleado: 'A' })
    await montar()
    await tocar('Agregar')
    escribir('30')
    await tocar('Guardar')
    expect(screen.getByRole('alert')).toHaveTextContent('Ya se había guardado con 28 u')
  })

  it('si el primer envío había quedado a nombre de otra, lo dice (revisión)', async () => {
    m.aporte.mockResolvedValue({ ok: true, total: 103, unidades: 28, empleado: 'B' })
    await montar()
    await tocar('Agregar')
    escribir('28')
    await tocar('Guardar')
    expect(screen.getByRole('alert')).toHaveTextContent('Ya se había guardado con 28 u de Bea')
  })

  it('el total a verificar sigue lo que agregan desde otra tablet (revisión)', async () => {
    await montar()
    await tocar('Agregar')
    escribir('28')
    m.abiertos.mockResolvedValue([abierto({ aportes: [aporte('a1', 'B', 75), aporte('a9', 'B', 10)] })])
    await act(async () => m.cambio.fn())
    expect(screen.getByRole('status')).toHaveTextContent('Ya tiene 85 u. Con esto queda en 113 u')
  })

  it('en una orden finalizada solo se cargan pallets cerrados (revisión)', async () => {
    m.abiertos.mockResolvedValue([])
    await montar(fila({ estado: 'finalizado' }))
    expect(screen.getByRole('button', { name: /^Pallet cerrado/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pallet abierto/ })).toBeNull()
  })

  it('con uno abierto, «Pallet cerrado» pregunta si es ese', async () => {
    await montar()
    await tocar(/^Pallet cerrado/)
    expect(screen.getByText('¿Es el que estaba abierto con 75 u?')).toBeInTheDocument()
    await tocar('No, es otro')
    expect(screen.getByLabelText('Unidades del pallet')).toBeInTheDocument()
    await tocar('Cancelar')
    await tocar(/^Pallet cerrado/)
    await tocar('Sí, es ese')
    escribir('28')
    await tocar(/^Cerrar pallet$/)
    expect(m.declarar).not.toHaveBeenCalled()
    expect(m.aporte).toHaveBeenCalledWith(expect.objectContaining({ abierto: 'AB1', unidades: 28 }))
    expect(m.cerrar).toHaveBeenCalledWith({ id: 'AB1' })
  })

  it('cerrar sin agregar nada no carga un aporte; si el aporte falla, no cierra', async () => {
    await montar()
    await tocar('Cerrar pallet')
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar pallet' })[0])
    await act(async () => {})
    expect(m.aporte).not.toHaveBeenCalled()
    expect(m.cerrar).toHaveBeenCalledTimes(1)
    m.aporte.mockResolvedValue({ ok: false, codigo: 'PALLET_CERRADO', texto: 'Ese pallet ya se cerró.' })
    await tocar('Cerrar pallet')
    escribir('5')
    await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar pallet' })[0]))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese pallet ya se cerró.')
    expect(m.cerrar).toHaveBeenCalledTimes(1)
  })

  it('«¿Y ahora?» con la orden activa: Pausar avisa, Seguir lo cierra', async () => {
    const onAccion = vi.fn()
    await montar(fila(), false, onAccion)
    await tocar('Agregar')
    escribir('28')
    await tocar('Guardar')
    expect(screen.getByRole('group', { name: '¿Y ahora?' })).toHaveTextContent('Pallet abierto: 103 u.')
    await tocar('Seguir')
    expect(onAccion).not.toHaveBeenCalled()
    expect(screen.queryByRole('group', { name: '¿Y ahora?' })).toBeNull()
    await tocar('Agregar')
    escribir('2')
    await tocar('Guardar')
    await tocar('Pausar')
    expect(onAccion).toHaveBeenCalledWith('pausar')
  })

  it('con la orden pausada se guarda y listo', async () => {
    await montar(fila({ estado: 'pausado' }), false, vi.fn())
    await tocar('Agregar')
    escribir('28')
    await tocar('Guardar')
    expect(m.aporte).toHaveBeenCalled()
    expect(screen.queryByRole('group', { name: '¿Y ahora?' })).toBeNull()
  })

  it('se puede cargar a nombre de una que ya salió', async () => {
    await montar()
    await tocar(/^Pallet abierto/)
    escribir('10')
    expect(screen.getByText('Suma a lo hecho por Ana.')).toBeInTheDocument()
    await tocar('Es de otra operaria')
    fireEvent.click(screen.getByRole('radio', { name: 'Bea' }))
    await tocar('Guardar')
    expect(m.aporte).toHaveBeenCalledWith(expect.objectContaining({ unidades: 10, empleado: 'B' }))
  })

  it('un pallet cerrado entre dos muestra a cada una; se corrige lo de cada una, no el total', async () => {
    m.pallets.mockResolvedValue([pallet({ unidades: 103, empleado_id: null, participacion_id: null })])
    m.abiertos.mockResolvedValue([abierto({ pallet_id: 'P1', aportes: [aporte('a1', 'B', 75), aporte('a2', 'A', 28)] })])
    await montar(fila(), true)
    const li = screen.getByRole('listitem')
    expect(within(li).getByText('Bea 75 u')).toBeInTheDocument()
    expect(within(li).getByText('Ana 28 u')).toBeInTheDocument()
    expect(within(li).queryByText(/Sin adjudicar/)).toBeNull()
    expect(within(li).queryByRole('button', { name: 'Editar unidades' })).toBeNull()
    await tocar('Editar unidades de Ana')
    fireEvent.change(screen.getByLabelText('Unidades que agregó Ana'), { target: { value: '30' } })
    await tocar('Guardar')
    expect(m.editarAporte).toHaveBeenCalledWith({ id: 'a2', unidades: 30, registra: 'E4' })
    await tocar('Borrar de Bea')
    await tocar('Sí, borrar')
    expect(m.borrarAporte).toHaveBeenCalledWith({ id: 'a1', registra: 'E4' })
  })

  it('el total incluye lo declarado antes sin pallet', async () => {
    m.declarado.mockResolvedValue({ A: 206, B: 75 })
    await montar(fila({ cantidad: 400 }))
    expect(screen.getByText('281 de 400 u')).toBeInTheDocument()
  })

  it('si no se pueden leer los abiertos, avisa', async () => {
    m.abiertos.mockRejectedValue(new Error('x'))
    await montar()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
