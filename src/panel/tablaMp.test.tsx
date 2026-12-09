import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaMp } from '../lib/datosMp'
import { ModoPanelProvider } from './modo'
import { TablaMp } from './TablaMp'

const m = vi.hoisted(() => ({
  cargarMp: vi.fn(),
  guardarMp: vi.fn(),
  agregarMp: vi.fn(),
  quitarMp: vi.fn(),
  operarias: [] as { empleado_id: string; nombre: string }[],
  cambios: { canales: [] as string[], avisar: () => {} },
}))

vi.mock('../lib/datosMp', () => ({ cargarMpDe: m.cargarMp }))
vi.mock('../lib/acciones', () => ({ guardarMp: m.guardarMp, agregarMp: m.agregarMp, quitarMp: m.quitarMp }))
vi.mock('../lib/useRealtime', () => ({
  useCambios: (canales: string[], alCambiar: () => void) => {
    m.cambios.canales = canales
    m.cambios.avisar = alCambiar
  },
}))
vi.mock('../lib/supabase', () => ({
  db: { from: () => ({ select: () => Promise.resolve({ data: m.operarias, error: null }) }) },
}))

const filaMp = (over: Partial<FilaMp> = {}): FilaMp => ({
  id: 'mp1',
  orden: 1,
  codigo: '900101',
  descripcion: 'Esencia Floral Prueba',
  cantidad: 6.5,
  lote: 'L-55',
  pesado: true,
  sin_lote: false,
  cargado_por: 'E1',
  cargado_at: '2026-10-21T13:15:00Z',
  ...over,
})

async function montar(fabricacionId = 'f1', estado?: string, plegable = false) {
  render(<TablaMp fabricacionId={fabricacionId} estado={estado} plegable={plegable} />)
  await act(async () => {})
}

beforeEach(() => {
  m.guardarMp.mockReset().mockResolvedValue({ ok: true })
})

describe('TablaMp', () => {
  it('agua sin lote: muestra «Sin lote» en vez del campo, también en curso', async () => {
    m.cargarMp.mockResolvedValue([filaMp({ codigo: '220215', lote: null, pesado: false, sin_lote: true })])
    await montar('f1', 'fabricando')
    expect(screen.getByText('Sin lote')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Lote de 220215' })).toBeNull()
  })

  it('muestra las filas con código, lote, pesado, quién cargó y la hora', async () => {
    m.operarias = [{ empleado_id: 'E1', nombre: 'Laura Paz' }]
    m.cargarMp.mockResolvedValue([
      filaMp({ id: 'mp1' }),
      filaMp({ id: 'mp2', codigo: '220066', lote: null, pesado: false, cargado_por: null, cargado_at: null }),
    ])
    await montar()

    const filas = screen.getAllByRole('row')
    const fila1 = within(filas[1])
    expect(fila1.getByText('L-55')).toBeInTheDocument()
    expect(fila1.getByText('✓')).toBeInTheDocument()
    expect(fila1.getByText('Laura Paz')).toBeInTheDocument()
    expect(fila1.getByText('10:15')).toBeInTheDocument()

    const fila2 = within(filas[2])
    expect(fila2.getByText('—', { selector: 'td:nth-child(4)' })).toBeInTheDocument()
  })

  it('sin materias primas muestra el aviso de orden cargada a mano', async () => {
    m.cargarMp.mockResolvedValue([])
    await montar()
    expect(screen.getByText('Sin materias primas (orden cargada a mano)')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('si falla la carga muestra un aviso', async () => {
    m.cargarMp.mockRejectedValue(new Error('boom'))
    await montar()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('finalizada (o historial): solo lectura, sin campos para editar', async () => {
    m.cargarMp.mockResolvedValue([filaMp()])
    await montar('f1', 'para_envasar')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('TablaMp editable (fabricación en curso sin operaria en la tablet)', () => {
  const pendiente = () => filaMp({ lote: null, pesado: false, cargado_por: null, cargado_at: null })

  it('fabricando: guarda el lote al salir del campo y el pesado al tildar, sin operaria ni PIN', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    await montar('f1', 'fabricando')
    const lote = screen.getByRole('textbox', { name: 'Lote de 900101' })
    fireEvent.change(lote, { target: { value: 'L-778' } })
    fireEvent.blur(lote)
    await waitFor(() => expect(m.guardarMp).toHaveBeenCalledWith({ id: 'mp1', lote: 'L-778', pesado: false }))
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pesado 900101' }))
    await waitFor(() => expect(m.guardarMp).toHaveBeenLastCalledWith({ id: 'mp1', lote: 'L-778', pesado: true }))
    expect(screen.getByRole('checkbox', { name: 'Pesado 900101' })).toBeChecked()
  })

  it('pausada también se puede editar', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    await montar('f1', 'pausada')
    expect(screen.getByRole('textbox', { name: 'Lote de 900101' })).toBeEnabled()
  })

  it('si guardar falla muestra el error en la fila', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    m.guardarMp.mockResolvedValue({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya no está en curso.' })
    await montar('f1', 'fabricando')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pesado 900101' }))
    const fila = screen.getByRole('checkbox', { name: 'Pesado 900101' }).closest('tr') as HTMLElement
    expect(await within(fila).findByRole('alert')).toHaveTextContent('Ya no está en curso.')
  })

  it('lote y pesado seguidos: el segundo guardado espera al primero y manda ambos', async () => {
    let responder: (r: unknown) => void = () => {}
    m.cargarMp.mockResolvedValue([pendiente()])
    m.guardarMp.mockReturnValueOnce(new Promise((r) => (responder = r))).mockResolvedValue({ ok: true })
    await montar('f1', 'fabricando')
    const lote = screen.getByRole('textbox', { name: 'Lote de 900101' })
    fireEvent.change(lote, { target: { value: 'L-9' } })
    fireEvent.blur(lote)
    await new Promise((r) => setTimeout(r, 0))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pesado 900101' }))
    await new Promise((r) => setTimeout(r, 0))
    expect(m.guardarMp).toHaveBeenCalledTimes(1)
    await act(async () => responder({ ok: true }))
    await waitFor(() => expect(m.guardarMp).toHaveBeenCalledTimes(2))
    expect(m.guardarMp).toHaveBeenLastCalledWith({ id: 'mp1', lote: 'L-9', pesado: true })
  })
})

describe('TablaMp en vivo', () => {
  const pendiente = () => filaMp({ lote: null, pesado: false, cargado_por: null, cargado_at: null })

  it('lo que carga la tablet aparece sin reabrir (escucha fabricacion_mp)', async () => {
    m.operarias = [{ empleado_id: 'E1', nombre: 'Laura Paz' }]
    m.cargarMp.mockResolvedValue([pendiente()])
    await montar('f1', 'fabricando')
    expect(m.cambios.canales).toEqual(['fabricacion_mp'])

    m.cargarMp.mockResolvedValue([filaMp({ lote: 'L-55', pesado: true })])
    await act(async () => m.cambios.avisar())

    expect(screen.getByRole('textbox', { name: 'Lote de 900101' })).toHaveValue('L-55')
    expect(screen.getByRole('checkbox', { name: 'Pesado 900101' })).toBeChecked()
    expect(screen.getByText('Laura Paz')).toBeInTheDocument()
  })

  it('al recargar no pisa el lote que la encargada está escribiendo', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    await montar('f1', 'fabricando')
    fireEvent.change(screen.getByRole('textbox', { name: 'Lote de 900101' }), { target: { value: 'L-mio' } })

    m.cargarMp.mockResolvedValue([filaMp({ lote: 'L-tablet', pesado: true })])
    await act(async () => m.cambios.avisar())

    expect(screen.getByRole('textbox', { name: 'Lote de 900101' })).toHaveValue('L-mio')
    expect(screen.getByRole('checkbox', { name: 'Pesado 900101' })).toBeChecked()
  })

  it('si guardar el lote falla, salir del campo sin cambiarlo lo vuelve a intentar', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    m.guardarMp.mockResolvedValueOnce({ ok: false, codigo: 'RED', texto: 'Sin conexión.' })
    await montar('f1', 'fabricando')
    const lote = screen.getByRole('textbox', { name: 'Lote de 900101' })
    fireEvent.change(lote, { target: { value: 'L-7' } })
    fireEvent.blur(lote)
    await screen.findByText('Sin conexión.')

    fireEvent.blur(lote)
    await waitFor(() => expect(m.guardarMp).toHaveBeenCalledTimes(2))
    expect(m.guardarMp).toHaveBeenLastCalledWith({ id: 'mp1', lote: 'L-7', pesado: false })
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
  })

  it('un lote ya guardado no se vuelve a mandar al salir del campo', async () => {
    m.cargarMp.mockResolvedValue([pendiente()])
    await montar('f1', 'fabricando')
    const lote = screen.getByRole('textbox', { name: 'Lote de 900101' })
    fireEvent.change(lote, { target: { value: 'L-7' } })
    fireEvent.blur(lote)
    await screen.findByText('Guardado')
    fireEvent.blur(lote)
    await act(async () => {})
    expect(m.guardarMp).toHaveBeenCalledTimes(1)
  })
})

describe('TablaMp plegable (detalle de tanque)', () => {
  const completa = filaMp()
  const pendiente = filaMp({ id: 'mp2', codigo: '220066', lote: null, pesado: false, cargado_por: null, cargado_at: null })

  it('por defecto plegada: «Ver MP (N)» y al tocar muestra la tabla y «Ocultar MP»', async () => {
    m.cargarMp.mockResolvedValue([completa, pendiente])
    await montar('f1', 'para_envasar', true)
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver MP (2)' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar MP' }))
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('en curso y con MP incompletas arranca desplegada (hay que cargarlas)', async () => {
    m.cargarMp.mockResolvedValue([completa, pendiente])
    await montar('f1', 'fabricando', true)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ocultar MP' })).toBeInTheDocument()
  })

  it('en curso pero con todas las MP completas arranca plegada', async () => {
    m.cargarMp.mockResolvedValue([completa])
    await montar('f1', 'pausada', true)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ver MP (1)' })).toBeInTheDocument()
  })

  it('sin MP y terminada no ocupa lugar: ni sección ni botón', async () => {
    m.cargarMp.mockResolvedValue([])
    await montar('f1', 'finalizada', true)
    expect(screen.queryByRole('region', { name: 'Materias primas' })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/Sin m/i)).toBeNull()
  })

  it('sin MP y en curso: el administrador ve «Agregar materia prima» (sin MP no se finaliza, 038)', async () => {
    m.cargarMp.mockResolvedValue([])
    await montar('f1', 'fabricando', true)
    expect(screen.getByRole('region', { name: 'Materias primas' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agregar materia prima' })).toBeInTheDocument()
  })

  it('con MP es su propia sección «Materias primas»', async () => {
    m.cargarMp.mockResolvedValue([completa])
    await montar('f1', 'para_envasar', true)
    expect(screen.getByRole('region', { name: 'Materias primas' })).toContainElement(screen.getByRole('button', { name: 'Ver MP (1)' }))
  })
})

describe('TablaMp · agregar y quitar materias primas (038)', () => {
  beforeEach(() => {
    m.agregarMp.mockReset().mockResolvedValue({ ok: true })
    m.quitarMp.mockReset().mockResolvedValue({ ok: true })
  })

  it('sin MP y en curso: el administrador agrega una', async () => {
    m.cargarMp.mockResolvedValue([])
    await montar('f1', 'fabricando')
    expect(screen.getByText('Sin materias primas (orden cargada a mano)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Agregar materia prima' }))
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: 'A1' } })
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Agua' } })
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '12,5' } })
    m.cargarMp.mockResolvedValue([filaMp({ id: 'n1', codigo: 'A1', descripcion: 'Agua', cantidad: 12.5, lote: null, pesado: false })])
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.agregarMp).toHaveBeenCalledWith({ fabricacionId: 'f1', codigo: 'A1', descripcion: 'Agua', cantidad: 12.5 })
    expect(screen.getByText('Agua')).toBeInTheDocument()
  })

  it('«Quitar» solo en filas sin lote ni pesado', async () => {
    m.cargarMp.mockResolvedValue([filaMp(), filaMp({ id: 'mp2', codigo: 'B2', lote: null, pesado: false })])
    await montar('f1', 'cola')
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).queryByRole('button', { name: 'Quitar' })).toBeNull()
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Quitar' })))
    expect(m.quitarMp).toHaveBeenCalledWith('mp2')
  })

  it('en liberación o terminada: sin agregar ni quitar', async () => {
    m.cargarMp.mockResolvedValue([filaMp({ lote: null, pesado: false })])
    await montar('f1', 'en_control')
    expect(screen.queryByRole('button', { name: 'Agregar materia prima' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
  })

  it('la encargada no agrega ni quita', async () => {
    m.cargarMp.mockResolvedValue([filaMp({ lote: null, pesado: false })])
    render(
      <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() }}>
        <TablaMp fabricacionId="f1" estado="fabricando" />
      </ModoPanelProvider>,
    )
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Agregar materia prima' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
  })
})

