import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Diferencia } from '../domain/sobranteMerma'
import { SobranteAlFinalizar } from './SobranteAlFinalizar'

const m = vi.hoisted(() => ({ articulos: vi.fn(), con: vi.fn(), codigo: vi.fn(), registrar: vi.fn() }))
vi.mock('./datosArticulos', () => ({ listarArticulos: m.articulos, codigosConConsumibles: m.con, codigoDeOrden: m.codigo }))
vi.mock('../lib/acciones', () => ({ registrarSobranteMerma: m.registrar }))

const art = (codigo: string, descripcion: string, contenido: number) => ({ codigo, descripcion, producto_base: 'pino', presentacion: null, contenido, activo: true })

async function montar(p: { registra?: string; onNoAutorizado?: () => void; diferencia?: Diferencia } = {}) {
  const onFin = vi.fn()
  render(<SobranteAlFinalizar entidad="envasado" id="V1" titulo="Pino · lote 18015" onFin={onFin} {...p} />)
  await act(async () => {})
  return onFin
}

describe('SobranteAlFinalizar (042)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.articulos.mockResolvedValue([art('212505', 'Pino x 5 L', 5), art('212507', 'Pino x 1.5 L', 1.5)])
    m.con.mockResolvedValue(new Set(['212505']))
    m.codigo.mockResolvedValue('212505')
    m.registrar.mockResolvedValue({ ok: true, ids: ['S1'] })
  })

  it('pregunta y «No» cierra sin cargar', async () => {
    const onFin = await montar()
    expect(screen.getByText('¿Sobró o faltó producto?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(onFin).toHaveBeenCalled()
    expect(m.registrar).not.toHaveBeenCalled()
  })

  it('Sobró: carga firmada por la encargada', async () => {
    const onFin = await montar({ registra: 'E4' })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sobró' })))
    expect(m.codigo).toHaveBeenCalledWith('envasado', 'V1')
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '7' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.registrar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', tipo: 'sobrante', renglones: [{ articulo: '212505', unidades: 7 }], registra: 'E4' })
    expect(onFin).toHaveBeenCalled()
  })

  it('Faltó: merma; «Ahora no» cierra sin guardar', async () => {
    const onFin = await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Faltó' })))
    expect(screen.getByText('Merma')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    expect(onFin).toHaveBeenCalled()
    expect(m.registrar).not.toHaveBeenCalled()
  })

  it('al finalizar solo avisa «Sin consumibles» (se cargan desde el botón Sobrante/Merma)', async () => {
    await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sobró' })))
    expect(screen.getByText('Sin consumibles')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sin consumibles · Cargar' })).toBeNull()
  })

  it('error del servidor: queda en la carga; sin permiso de encargada, se olvida', async () => {
    m.registrar.mockResolvedValue({ ok: false, codigo: 'DATOS_INVALIDOS', texto: 'Datos inválidos.' })
    const onNoAutorizado = vi.fn()
    const onFin = await montar({ registra: 'E4', onNoAutorizado })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sobró' })))
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '7' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Datos inválidos.')
    expect(onFin).not.toHaveBeenCalled()
    m.registrar.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No' })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(onNoAutorizado).toHaveBeenCalled()
  })
})

describe('SobranteAlFinalizar: diferencia sin declarar (045)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.articulos.mockResolvedValue([art('212505', 'Pino x 5 L', 5)])
    m.con.mockResolvedValue(new Set(['212505']))
    m.codigo.mockResolvedValue('212505')
    m.registrar.mockResolvedValue({ ok: true, ids: ['S1'] })
  })
  const dif: Diferencia = { tipo: 'sobrante', litros: 330, unidad: 'L' }

  it('dice cuánto falta, carga solo ese tipo y al guardar avisa que se guardó', async () => {
    const onFin = await montar({ diferencia: dif })
    expect(screen.getByText('Lo declarado no coincide con el PDF: faltan declarar 330 L como sobrante.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Faltó' })).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cargar sobrante' })))
    fireEvent.change(screen.getByLabelText('Unidades de Pino x 5 L'), { target: { value: '66' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.registrar).toHaveBeenCalledWith({ entidad: 'envasado', id: 'V1', tipo: 'sobrante', renglones: [{ articulo: '212505', unidades: 66 }] })
    expect(onFin).toHaveBeenCalledWith(true)
  })

  it('Cancelar (antes o dentro de la carga) cierra sin guardar', async () => {
    const onFin = await montar({ diferencia: dif })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onFin).toHaveBeenLastCalledWith(false)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cargar sobrante' })))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onFin).toHaveBeenLastCalledWith(false)
    expect(m.registrar).not.toHaveBeenCalled()
  })
})
