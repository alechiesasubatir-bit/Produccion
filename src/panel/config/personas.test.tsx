import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Operarias } from './Operarias'
import { Usuarios } from './Usuarios'

const m = vi.hoisted(() => ({
  altaOperaria: vi.fn(),
  cambiarActiva: vi.fn(),
  cambiarRol: vi.fn(),
  editarOperaria: vi.fn(),
  quitarOperaria: vi.fn(),
  setRol: vi.fn(),
}))

vi.mock('./datosPersonas', () => ({
  listarFuncionarios: () =>
    Promise.resolve([
      { id: 'F1', nombre: 'Laura Paz', foto_url: null, sector: 'Producción', estado: 'activo' },
      { id: 'F2', nombre: 'Rosa Díaz', foto_url: null, sector: 'Producción', estado: 'activo' },
      { id: 'F3', nombre: 'Juan Logística', foto_url: null, sector: 'Logística', estado: 'activo' },
    ]),
  listarOperarias: () => Promise.resolve([{ empleado_id: 'F1', categoria: 'A', color_avatar: '#0284c7', activo: true, rol: 'operaria' }]),
  altaOperaria: m.altaOperaria,
  cambiarActiva: m.cambiarActiva,
  cambiarRol: m.cambiarRol,
  editarOperaria: m.editarOperaria,
  quitarOperaria: m.quitarOperaria,
  listarUsuarios: () =>
    Promise.resolve([
      { id: 'U1', email: 'enc@x.uy', nombre: 'Encargada', rol: 'sin_acceso', rol_produccion: 'panel', activo: true },
      { id: 'U2', email: 'tablet@x.uy', nombre: 'Tablet', rol: 'sin_acceso', rol_produccion: null, activo: true },
      { id: 'U3', email: 'admin@x.uy', nombre: 'Admin', rol: 'admin', rol_produccion: null, activo: true },
    ]),
  setRol: m.setRol,
}))
vi.mock('../../auth/useSesion', () => ({ useSesion: () => ({ usuario: { id: 'U1' } }) }))

async function montar(c: React.ReactElement) {
  render(c)
  await act(async () => {})
}

const cambiar = (etiqueta: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })

async function elegirRosa() {
  await montar(<Operarias />)
  fireEvent.click(screen.getByRole('button', { name: '+ Agregar operaria' }))
  fireEvent.click(screen.getByRole('button', { name: /Rosa Díaz/ }))
  cambiar('Categoría', 'A')
  cambiar('Color', '#db2777')
}

describe('Operarias', () => {
  beforeEach(() => {
    m.altaOperaria.mockReset()
    m.cambiarRol.mockReset()
  })

  it('el buscador no ofrece a quien ya es operaria ni a otros sectores', async () => {
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar operaria' }))
    const candidatas = screen.getByRole('list', { name: 'Personas disponibles' })
    expect(within(candidatas).queryByRole('button', { name: /Laura Paz/ })).toBeNull()
    expect(within(candidatas).queryByRole('button', { name: /Juan Logística/ })).toBeNull()
    expect(within(candidatas).getByRole('button', { name: /Rosa Díaz/ })).toBeInTheDocument()
  })

  it('el alta no pide PIN', async () => {
    await elegirRosa()
    expect(screen.queryByLabelText('PIN inicial')).toBeNull()
  })

  it('alta válida', async () => {
    m.altaOperaria.mockResolvedValue({ error: null })
    await elegirRosa()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Dar de alta' })))
    expect(m.altaOperaria).toHaveBeenCalledWith({ empleado_id: 'F2', categoria: 'A', color_avatar: '#db2777', rol: 'operaria' })
  })

  it('el alta manda el rol elegido', async () => {
    m.altaOperaria.mockResolvedValue({ error: null })
    await elegirRosa()
    expect(screen.getByLabelText('Rol')).toHaveValue('operaria')
    cambiar('Rol', 'encargada')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Dar de alta' })))
    expect(m.altaOperaria).toHaveBeenCalledWith({ empleado_id: 'F2', categoria: 'A', color_avatar: '#db2777', rol: 'encargada' })
  })

  it('la tabla muestra el rol y permite cambiarlo', async () => {
    m.cambiarRol.mockResolvedValue({ error: null })
    await montar(<Operarias />)
    const sel = screen.getByRole('combobox', { name: 'Rol de Laura Paz' })
    expect(sel).toHaveValue('operaria')
    await act(async () => cambiar('Rol de Laura Paz', 'fabricante'))
    expect(m.cambiarRol).toHaveBeenCalledWith('F1', 'fabricante')
  })

  it('si cambiarRol falla muestra el error', async () => {
    m.cambiarRol.mockResolvedValue({ error: { code: 'XX', message: 'boom' } })
    await montar(<Operarias />)
    await act(async () => cambiar('Rol de Laura Paz', 'fabricante'))
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('si ya era operaria: mensaje humano', async () => {
    m.altaOperaria.mockResolvedValue({
      error: { code: '23505', message: 'duplicate key value violates unique constraint "operarias_pkey"' },
    })
    await elegirRosa()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Dar de alta' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Esa persona ya es operaria.')
  })
})

describe('Operarias: editar y quitar', () => {
  beforeEach(() => {
    m.editarOperaria.mockReset()
    m.quitarOperaria.mockReset()
  })

  it('edita categoría y color de una fila', async () => {
    m.editarOperaria.mockResolvedValue({ error: null })
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    cambiar('Categoría de Laura Paz', ' B ')
    cambiar('Color de Laura Paz', '#16a34a')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editarOperaria).toHaveBeenCalledWith('F1', { categoria: 'B', color_avatar: '#16a34a' })
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
  })

  it('categoría vacía se guarda como null y un color inválido no se envía', async () => {
    m.editarOperaria.mockResolvedValue({ error: null })
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    cambiar('Categoría de Laura Paz', '')
    cambiar('Color de Laura Paz', 'rojo')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editarOperaria).not.toHaveBeenCalled()
    expect(screen.getByText('Color inválido.')).toBeInTheDocument()
    cambiar('Color de Laura Paz', '#0284c7')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.editarOperaria).toHaveBeenCalledWith('F1', { categoria: null, color_avatar: '#0284c7' })
  })

  it('quitar pide confirmación y borra', async () => {
    m.quitarOperaria.mockResolvedValue({ error: null })
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    expect(m.quitarOperaria).not.toHaveBeenCalled()
    expect(screen.getByText('¿Quitar a Laura Paz?')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' })))
    expect(m.quitarOperaria).toHaveBeenCalledWith('F1')
  })

  it('«No» cancela el quitar', async () => {
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(m.quitarOperaria).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Quitar' })).toBeInTheDocument()
  })

  it('con trabajos en el historial sugiere desactivar', async () => {
    m.quitarOperaria.mockResolvedValue({ error: { code: '23503', message: 'violates foreign key constraint' } })
    await montar(<Operarias />)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Laura Paz tiene trabajos en el historial')
    expect(screen.getByRole('alert')).toHaveTextContent('Desactivala')
  })
})

describe('Usuarios', () => {
  it('ofrece los roles Panel y Encargada y asigna encargada', async () => {
    m.setRol.mockResolvedValue({ error: null })
    await montar(<Usuarios />)
    const sel = screen.getByLabelText('Rol de tablet@x.uy')
    expect(within(sel).getByRole('option', { name: 'Panel (administración)' })).toBeInTheDocument()
    await act(async () => cambiar('Rol de tablet@x.uy', 'encargada'))
    expect(m.setRol).toHaveBeenCalledWith('U2', 'encargada')
    expect(within(sel).getByRole('option', { name: 'Encargada (tablet)' })).toBeInTheDocument()
  })

  it('asigna rol de planta', async () => {
    m.setRol.mockResolvedValue({ error: null })
    await montar(<Usuarios />)
    await act(async () => cambiar('Rol de tablet@x.uy', 'planta'))
    expect(m.setRol).toHaveBeenCalledWith('U2', 'planta')
  })

  it('no se puede cambiar el propio rol y los admin son panel fijo', async () => {
    await montar(<Usuarios />)
    expect(screen.getByLabelText('Rol de enc@x.uy')).toBeDisabled()
    expect(screen.getByText('(vos)')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /admin@x.uy/ })).getByText('Panel (admin)')).toBeInTheDocument()
  })
})
