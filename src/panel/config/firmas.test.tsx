import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Firmas } from './Firmas'
import { validarImagenFirma } from '../datosFirmas'

const m = vi.hoisted(() => ({ listar: vi.fn(), subir: vi.fn(), quitar: vi.fn(), url: vi.fn(), usuarios: vi.fn(), encargadas: vi.fn() }))
vi.mock('../datosFirmas', async (original) => ({
  ...(await original<typeof import('../datosFirmas')>()),
  listarFirmas: m.listar,
  subirFirma: m.subir,
  quitarFirma: m.quitar,
  urlFirma: m.url,
  personasHabilitables: async () => ({ usuarios: await m.usuarios(), encargadas: await m.encargadas() }),
}))
vi.mock('../../lib/supabase', () => ({ db: {}, supabase: {} }))

const archivo = (tipo: string, bytes: number) => new File([new Uint8Array(bytes)], tipo === 'image/png' ? 'f.png' : 'f.jpg', { type: tipo })

describe('validarImagenFirma', () => {
  it('JPG o PNG de hasta 1 MB', () => {
    expect(validarImagenFirma(archivo('image/jpeg', 1000))).toBeNull()
    expect(validarImagenFirma(archivo('image/png', 1000))).toBeNull()
    expect(validarImagenFirma(archivo('application/pdf', 1000))).toBe('La firma tiene que ser JPG o PNG de hasta 1 MB.')
    expect(validarImagenFirma(archivo('image/jpeg', 1024 * 1024 + 1))).toBe('La firma tiene que ser JPG o PNG de hasta 1 MB.')
  })
})

describe('Configuración → Firmas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.listar.mockResolvedValue([
      { id: 'S1', perfil_id: 'U1', empleado_id: null, nombre: 'Ana Admin', archivo: 'U1/1.png', activo: true, actualizada_at: '' },
      { id: 'S2', perfil_id: null, empleado_id: 'E4', nombre: 'Marta Sol', archivo: 'E4/1.jpg', activo: true, actualizada_at: '' },
    ])
    m.url.mockResolvedValue('blob:firma')
    m.usuarios.mockResolvedValue([{ id: 'U2', email: 'jefe@x.com', nombre: 'Jefe' }])
    m.encargadas.mockResolvedValue([{ empleado_id: 'E5', nombre: 'Inés Gil' }])
    m.subir.mockResolvedValue({ ok: true })
    m.quitar.mockResolvedValue({ ok: true })
  })

  it('lista las habilitadas con su firma', async () => {
    await act(async () => render(<Firmas />))
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('Ana Admin')).toBeInTheDocument()
    expect(within(filas[0]).getByText('Usuario del panel')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Encargada')).toBeInTheDocument()
    expect(within(filas[0]).getByRole('img', { name: 'Firma de Ana Admin' })).toHaveAttribute('src', 'blob:firma')
  })

  it('agrega la firma de una encargada', async () => {
    await act(async () => render(<Firmas />))
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: 'empleado:E5' } })
    expect(screen.getByLabelText('Nombre en la firma')).toHaveValue('Inés Gil')
    const f = archivo('image/jpeg', 2000)
    fireEvent.change(screen.getByLabelText('Imagen de la firma (JPG o PNG)'), { target: { files: [f] } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar firma' })))
    expect(m.subir).toHaveBeenCalledWith({ empleado: 'E5', nombre: 'Inés Gil', archivo: f })
  })

  it('no deja subir un archivo que no es imagen', async () => {
    await act(async () => render(<Firmas />))
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: 'perfil:U2' } })
    fireEvent.change(screen.getByLabelText('Imagen de la firma (JPG o PNG)'), { target: { files: [archivo('application/pdf', 10)] } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar firma' })))
    expect(screen.getByRole('alert')).toHaveTextContent('La firma tiene que ser JPG o PNG de hasta 1 MB.')
    expect(m.subir).not.toHaveBeenCalled()
  })

  it('quitar pide confirmación', async () => {
    await act(async () => render(<Firmas />))
    const fila = screen.getAllByRole('row')[1]
    fireEvent.click(within(fila).getByRole('button', { name: 'Quitar' }))
    expect(m.quitar).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(fila).getByRole('button', { name: 'Sí, quitar' })))
    expect(m.quitar).toHaveBeenCalledWith('S1')
  })
})
