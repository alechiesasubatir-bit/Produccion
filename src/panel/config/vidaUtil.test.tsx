import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Configuracion } from './Configuracion'

const m = vi.hoisted(() => ({
  filas: [] as unknown[],
  actualizar: vi.fn(),
}))

vi.mock('./datosCatalogo', () => ({
  listar: () => Promise.resolve(m.filas),
  insertar: vi.fn(),
  actualizar: m.actualizar,
}))
vi.mock('./Operarias', () => ({ Operarias: () => <p>operarias</p> }))
vi.mock('./Usuarios', () => ({ Usuarios: () => <p>usuarios</p> }))

const prod = (id: string, nombre: string, vida_util_meses: number | null, extra: Record<string, unknown> = {}) => ({
  id, nombre, codigo: null, color: '#0284c7', tipo: 'liquido', litros_hora_std: null, activo: true, vida_util_meses, ...extra,
})

async function montar() {
  render(<Configuracion />)
  await act(async () => {})
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Vencimientos' })))
  await act(async () => {})
}
const campo = (nombre: string) => screen.getByLabelText(`Vida útil de ${nombre} (meses)`)
const filas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)

describe('Configuración · Vencimientos', () => {
  beforeEach(() => {
    m.filas = [
      prod('p2', 'Suavizante Clásico', 12, { codigo: 'F8' }),
      prod('p1', 'Ácido Muriático', null),
      prod('p3', 'Cera Roja', 24),
      prod('p4', 'Viejo', 6, { activo: false }),
    ]
    m.actualizar.mockReset().mockResolvedValue({ error: null })
  })

  it('lista solo los activos, por nombre, con código y plazo', async () => {
    await montar()
    expect(filas().map((f) => f.textContent)).toEqual([
      expect.stringContaining('Ácido Muriático'),
      expect.stringContaining('Cera Roja'),
      expect.stringContaining('Suavizante Clásico'),
    ])
    expect(screen.getByText('F8')).toBeInTheDocument()
    expect(campo('Suavizante Clásico')).toHaveValue('12')
    expect(campo('Ácido Muriático')).toHaveValue('')
  })

  it('el buscador filtra por nombre o código, sin mayúsculas ni acentos', async () => {
    await montar()
    fireEvent.change(screen.getByLabelText('Buscar producto'), { target: { value: 'acido' } })
    expect(filas()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Buscar producto'), { target: { value: 'f8' } })
    expect(filas()[0]).toHaveTextContent('Suavizante Clásico')
  })

  it('«Sin plazo» deja solo los que faltan cargar', async () => {
    await montar()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin plazo' }))
    expect(filas()).toHaveLength(1)
    expect(filas()[0]).toHaveTextContent('Ácido Muriático')
  })

  it('guarda al salir del campo y avisa', async () => {
    await montar()
    fireEvent.change(campo('Ácido Muriático'), { target: { value: '24' } })
    await act(async () => fireEvent.blur(campo('Ácido Muriático')))
    expect(m.actualizar).toHaveBeenCalledWith('productos', 'p1', { vida_util_meses: 24 })
    expect(within(filas()[0]).getByText('Guardado')).toBeInTheDocument()
  })

  it('Enter también guarda; sin cambios no guarda', async () => {
    await montar()
    await act(async () => fireEvent.blur(campo('Cera Roja')))
    expect(m.actualizar).not.toHaveBeenCalled()
    fireEvent.change(campo('Cera Roja'), { target: { value: '18' } })
    await act(async () => fireEvent.keyDown(campo('Cera Roja'), { key: 'Enter' }))
    expect(m.actualizar).toHaveBeenCalledWith('productos', 'p3', { vida_util_meses: 18 })
  })

  it('vaciar el campo deja el producto sin plazo', async () => {
    await montar()
    fireEvent.change(campo('Cera Roja'), { target: { value: '' } })
    await act(async () => fireEvent.blur(campo('Cera Roja')))
    expect(m.actualizar).toHaveBeenCalledWith('productos', 'p3', { vida_util_meses: null })
  })

  it('valor inválido: error en la fila y no guarda', async () => {
    await montar()
    fireEvent.change(campo('Cera Roja'), { target: { value: '12,5' } })
    await act(async () => fireEvent.blur(campo('Cera Roja')))
    expect(m.actualizar).not.toHaveBeenCalled()
    expect(within(filas()[1]).getByText('Entero de 1 a 120 meses (vacío = manual).')).toBeInTheDocument()
  })

  it('error de la base: muestra el texto de mensajeError', async () => {
    m.actualizar.mockResolvedValue({ error: { message: 'Failed to fetch' } })
    await montar()
    fireEvent.change(campo('Cera Roja'), { target: { value: '30' } })
    await act(async () => fireEvent.blur(campo('Cera Roja')))
    expect(within(filas()[1]).getByText('Sin conexión. Revisá el WiFi.')).toBeInTheDocument()
  })
})
