import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Articulos } from './Articulos'

const m = vi.hoisted(() => ({ listar: vi.fn(), consumibles: vi.fn(), con: vi.fn(), guardar: vi.fn(), guardarConsumibles: vi.fn() }))
vi.mock('../datosArticulos', () => ({ listarArticulos: m.listar, consumiblesDe: m.consumibles, codigosConConsumibles: m.con }))
vi.mock('../../lib/acciones', () => ({ guardarArticulo: m.guardar, guardarConsumibles: m.guardarConsumibles }))

const art = (codigo: string, descripcion: string, presentacion: string | null, contenido: number | null) => ({
  codigo, descripcion, producto_base: descripcion.toLowerCase(), presentacion, contenido, activo: true,
})

async function montar() {
  await act(async () => render(<Articulos />))
}
const filas = () => screen.getAllByRole('row').slice(1)

describe('Configuración → Artículos (042)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.listar.mockResolvedValue([
      art('212505', 'Pino x 5 L', '5 L', 5),
      art('218301', 'Aromatizador en Bolsita', null, null),
      art('219733', 'Shampoo de Mascotas x 5 L', '5 L', 5),
    ])
    m.con.mockResolvedValue(new Set(['212505']))
    m.consumibles.mockResolvedValue([{ codigo: 'E-50', descripcion: 'Bidón 5 L', cantidad: 1 }])
    m.guardar.mockResolvedValue({ ok: true })
    m.guardarConsumibles.mockResolvedValue({ ok: true, completados: 0 })
  })

  it('lista con presentación y si tiene consumibles', async () => {
    await montar()
    expect(filas()).toHaveLength(3)
    expect(within(filas()[0]).getByText('212505')).toBeInTheDocument()
    expect(within(filas()[0]).getByText('Sí')).toBeInTheDocument()
    expect(within(filas()[1]).getAllByText('—')).toHaveLength(2)
    expect(within(filas()[2]).getAllByText('—')).toHaveLength(1)
  })

  it('filtros «Sin presentación» y «Sin consumibles»', async () => {
    await montar()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin presentación' }))
    expect(filas()).toHaveLength(1)
    expect(within(filas()[0]).getByText('218301')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin presentación' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin consumibles' }))
    expect(filas().map((f) => within(f).getAllByRole('cell')[0].textContent)).toEqual(['218301', '219733'])
  })

  it('buscar por código', async () => {
    await montar()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar artículo' }), { target: { value: '2197' } })
    expect(filas()).toHaveLength(1)
    expect(within(filas()[0]).getByText('219733')).toBeInTheDocument()
  })

  it('ficha: edita la presentación y muestra los consumibles', async () => {
    await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pino x 5 L' })))
    expect(m.consumibles).toHaveBeenCalledWith('212505')
    expect((screen.getByLabelText('Código del consumible') as HTMLInputElement).value).toBe('E-50')
    fireEvent.change(screen.getByLabelText('Presentación'), { target: { value: '5 Lts' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar artículo' })))
    expect(m.guardar).toHaveBeenCalledWith({
      codigo: '212505', descripcion: 'Pino x 5 L', presentacion: '5 Lts', contenido: 5, productoBase: 'pino x 5 l', activo: true,
    })
  })

  it('nuevo artículo: la base deduce presentación y producto', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo artículo' }))
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: 'X1' } })
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Cera x 1 L' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear artículo' })))
    expect(m.guardar).toHaveBeenCalledWith({ codigo: 'X1', descripcion: 'Cera x 1 L', presentacion: null, contenido: null, productoBase: null, activo: true })
    expect(m.listar).toHaveBeenCalledTimes(2)
  })

  it('contenido con coma; inválido avisa sin guardar', async () => {
    await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pino x 5 L' })))
    fireEvent.change(screen.getByLabelText('Contenido (L o kg)'), { target: { value: '0,5' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar artículo' })))
    expect(m.guardar).toHaveBeenLastCalledWith(expect.objectContaining({ contenido: 0.5 }))
    fireEvent.change(screen.getByLabelText('Contenido (L o kg)'), { target: { value: 'abc' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar artículo' })))
    expect(m.guardar).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('contenido')
  })
})
