import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { ModoPanelProvider } from './modo'
import { SobranteMermaOrden } from './SobranteMermaOrden'

const m = vi.hoisted(() => ({
  renglones: vi.fn(), articulos: vi.fn(), con: vi.fn(), codigo: vi.fn(), consumiblesDe: vi.fn(),
  registrar: vi.fn(), editar: vi.fn(), borrar: vi.fn(), guardarConsumibles: vi.fn(), olvidar: vi.fn(),
}))
vi.mock('./datosArticulos', () => ({
  renglonesDe: m.renglones, listarArticulos: m.articulos, codigosConConsumibles: m.con, codigoDeOrden: m.codigo, consumiblesDe: m.consumiblesDe,
}))
vi.mock('../lib/acciones', () => ({
  registrarSobranteMerma: m.registrar, editarSobranteMerma: m.editar, borrarSobranteMerma: m.borrar, guardarConsumibles: m.guardarConsumibles,
}))

const fila = (over: Partial<FilaFlujo> = {}) =>
  ({ entidad: 'envasado', id: 'V1', estado: 'activo', cantidad: 200, producto: 'Pino', presentacion: '5 L', descripcion: null, lote: '18015', ...over }) as FilaFlujo
const art = (codigo: string, descripcion: string, contenido: number) => ({ codigo, descripcion, producto_base: 'pino', presentacion: null, contenido, activo: true })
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

async function abrir(tipo: 'Sobró' | 'Faltó') {
  fireEvent.click(screen.getByRole('button', { name: 'Sobrante/Merma' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: tipo })))
}

describe('SobranteMermaOrden (042)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.renglones.mockResolvedValue([])
    m.articulos.mockResolvedValue([art('212505', 'Pino x 5 L', 5), art('212507', 'Pino x 1.5 L', 1.5)])
    m.con.mockResolvedValue(new Set(['212505']))
    m.codigo.mockResolvedValue('212505')
    m.consumiblesDe.mockResolvedValue([])
    m.registrar.mockResolvedValue({ ok: true, ids: ['S9'] })
    m.editar.mockResolvedValue({ ok: true })
    m.borrar.mockResolvedValue({ ok: true })
    m.guardarConsumibles.mockResolvedValue({ ok: true, completados: 1 })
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

  it('Sobró: carga y guarda con tipo sobrante', async () => {
    await montar()
    await abrir('Sobró')
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '12' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.registrar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', tipo: 'sobrante', renglones: [{ articulo: '212505', unidades: 12 }] })
    expect(m.renglones).toHaveBeenCalledTimes(2)
    expect(screen.queryByLabelText('Unidades de Pino x 5 L')).toBeNull()
  })

  it('la encargada carga con registra, no corrige ni borra; sin permiso se olvida', async () => {
    m.renglones.mockResolvedValue([renglon()])
    await montar(fila({ entidad: 'fraccionado' }), true)
    expect(screen.queryByRole('button', { name: 'Corregir' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull()
    await abrir('Faltó')
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '2' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.registrar).toHaveBeenCalledWith({ entidad: 'fraccionado', id: 'V1', tipo: 'merma', renglones: [{ articulo: '212505', unidades: 2 }], registra: 'E4' })
    m.registrar.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No' })
    await abrir('Faltó')
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '2' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.olvidar).toHaveBeenCalled()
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

  it('«Sin consumibles · Cargar» abre el formulario y al guardar recarga', async () => {
    await montar(fila(), true)
    await abrir('Sobró')
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 1.5 L'), { target: { value: '4' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sin consumibles · Cargar' })))
    expect(m.consumiblesDe).toHaveBeenCalledWith('212507')
    fireEvent.change(screen.getByLabelText('Código del consumible'), { target: { value: 'E-15' } })
    fireEvent.change(screen.getByLabelText('Descripción del consumible'), { target: { value: 'Botella' } })
    fireEvent.change(screen.getByLabelText('Cantidad por unidad'), { target: { value: '1' } })
    m.con.mockResolvedValue(new Set(['212505', '212507']))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar consumibles' })))
    expect(m.guardarConsumibles).toHaveBeenCalledWith({ articulo: '212507', consumibles: [{ codigo: 'E-15', descripcion: 'Botella', cantidad: 1 }], registra: 'E4' })
    expect(screen.queryByLabelText('Código del consumible')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sin consumibles · Cargar' })).toBeNull()
    expect((screen.getByLabelText('Unidades de Pino x 1.5 L') as HTMLInputElement).value).toBe('4')
    expect(m.renglones).toHaveBeenCalledTimes(2)
  })

  it('en cola no hay botones; sin renglones no se muestra', async () => {
    await montar(fila({ estado: 'cola' }))
    expect(screen.queryByRole('button', { name: 'Sobrante/Merma' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Sobrante y merma' })).toBeNull()
  })

  it('finalizado con renglones: lista y deja agregar', async () => {
    m.renglones.mockResolvedValue([renglon()])
    await montar(fila({ estado: 'finalizado' }))
    expect(screen.getByRole('button', { name: 'Sobrante/Merma' })).toBeInTheDocument()
  })
})
