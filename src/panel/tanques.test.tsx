import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EstadoTanqueFila } from '../pages/ParedTanques'
import { Tanques } from './Tanques'

const tanque = (over: Partial<EstadoTanqueFila>): EstadoTanqueFila => ({
  tanque_id: 't1',
  codigo: 'T-01',
  producto_tipo: null,
  capacidad_l: 2000,
  orden: 1,
  estado: 'libre',
  fabricacion_id: null,
  producto_id: null,
  producto: null,
  color: null,
  litros: null,
  litros_restantes: null,
  envasado_id: null,
  operaria_id: null,
  inicio: null,
  ...over,
})

const m = vi.hoisted(() => ({ tanques: [] as unknown[] }))
const m2 = vi.hoisted(() => ({ fabricacion: null as { lote: string | null; vencimiento: string | null } | null, controles: [] as unknown[] }))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPanel: vi.fn() }))
vi.mock('./datosFirmas', () => ({
  miFirma: () => Promise.resolve({ id: 'S1', nombre: 'Ana Admin' }),
  parametrosEnviadosDe: () => Promise.resolve(null),
}))
vi.mock('./NuevaOrden', () => ({
  NuevaOrden: (p: { abierta: boolean; tipoInicial?: string; fabricacionInicial?: string }) =>
    p.abierta ? <p>{`nueva orden ${p.tipoInicial ?? 'fabricacion'} ${p.fabricacionInicial ?? ''}`.trim()}</p> : null,
}))
vi.mock('./datosTanque', () => ({
  cargarRecorrido: () =>
    Promise.resolve([{ at: '2026-10-21T13:15:00Z', accion: 'iniciar', quien: 'Laura Paz', entidad: 'fabricacion' }]),
  cargarFabricacion: () => Promise.resolve(m2.fabricacion),
  cargarParticipaciones: () => Promise.resolve([]),
  cargarOperariasLegacy: () => Promise.resolve([]),
  cargarMpPorOperaria: () => Promise.resolve(new Map()),
  cargarCantidadOrden: () => Promise.resolve(null),
  cargarControles: () => Promise.resolve(m2.controles),
  cargarEnvasadosDeFabricacion: () => Promise.resolve([]),
}))
vi.mock('./datosEtiquetados', () => ({ cargarEtiquetados: () => Promise.resolve([]) }))
vi.mock('./TablaMp', () => ({
  TablaMp: (p: { fabricacionId: string; estado?: string | null; plegable?: boolean }) => (
    <p>{`mp de ${p.fabricacionId} (${p.estado ?? '-'})${p.plegable ? ' plegable' : ''}`}</p>
  ),
}))
vi.mock('../lib/useRealtime', () => ({
  // solo la vista de tanques trae filas; v_flujo y v_operarias vienen vacías
  useRealtime: (tabla: string) => ({
    datos: tabla === 'v_tanque_estado' ? m.tanques : [],
    conectado: true,
    enVivo: true,
    error: null,
    recargar: vi.fn(),
  }),
  useCambios: () => {},
}))

async function elegir(codigo: string) {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: new RegExp(`Tanque ${codigo}`) })))
  await act(async () => {})
  return screen.getByRole('complementary', { name: `Tanque ${codigo}` })
}

describe('Tanques', () => {
  beforeEach(() => {
    m2.fabricacion = null
    m2.controles = []
  })

  it('la pestaña se titula Planta', () => {
    m.tanques = [tanque({})]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: 'Planta' })).toBeInTheDocument()
  })

  it('el sinóptico muestra 16 tanques en 2 filas, cada uno con su capacidad', () => {
    m.tanques = Array.from({ length: 16 }, (_, i) =>
      tanque({ tanque_id: `t${i + 1}`, codigo: `T-${String(i + 1).padStart(2, '0')}`, orden: i + 1, capacidad_l: i === 15 ? 200 : 2000 }),
    )
    const { container } = render(<MemoryRouter><Tanques /></MemoryRouter>)
    expect(container.querySelectorAll('.sinoptico-fila')).toHaveLength(2)
    expect(within(screen.getByRole('button', { name: /Tanque T-01/ })).getByText(/2\.000 L/)).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Tanque T-16/ })).getByText(/200 L/)).toBeInTheDocument()
  })

  it('Usar en un tanque libre abre Nueva orden con ese tanque', async () => {
    m.tanques = [tanque({})]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Usar T-01' })))
    expect(screen.getByText('nueva orden fabricacion')).toBeInTheDocument()
  })

  it('un ?tanque= que no existe no abre nada', async () => {
    m.tanques = [tanque({})]
    render(
      <MemoryRouter initialEntries={['/panel/tanques?tanque=T-99']}>
        <Tanques />
      </MemoryRouter>,
    )
    await act(async () => {})
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('al elegir un tanque abre el panel lateral con su QR', async () => {
    m.tanques = [tanque({})]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    expect(within(aside).getByRole('heading', { name: 'T-01' })).toBeInTheDocument()
    expect(aside.querySelector('.qr svg')).not.toBeNull()
    expect(within(aside).getByText(/\/planta\?tanque=T-01$/)).toBeInTheDocument()
  })

  it('tanque en liberación: el botón abre el formulario con el intento siguiente y la sección está plegada', async () => {
    m2.controles = [{ intento: 1, resultado: 'rechazado', ph: 7, densidad: 1, perfume_ok: false, perfume_comentario: 'flojo', visual_ok: true, visual_comentario: null, observaciones: null, firmado_nombre: 'Maria', origen: 'tablet', created_at: '2026-10-21T13:15:00Z' }]
    m.tanques = [tanque({ estado: 'en_control', fabricacion_id: 'fab1', producto: 'Lavandina', color: '#0284c7', litros: 1200 })]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    const control = within(aside).getByText('Parámetros de liberación', { selector: 'summary' }).closest('details')!
    expect(control).not.toHaveAttribute('open')
    expect(within(control).getByText('Intento 1')).toBeInTheDocument()
    await act(async () => fireEvent.click(within(aside).getByRole('button', { name: 'Parámetros de liberación' })))
    expect(within(screen.getByRole('dialog', { name: 'Parámetros de liberación' })).getByText(/Intento 2/)).toBeInTheDocument()
  })

  it('tanque libre: ofrece nueva orden', async () => {
    m.tanques = [tanque({})]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    expect(within(aside).getByRole('button', { name: 'Nueva orden en este tanque' })).toBeInTheDocument()
  })

  it('recorrido con hora de Montevideo, acción y quién', async () => {
    m.tanques = [
      tanque({ estado: 'fabricando', fabricacion_id: 'fab1', producto: 'Lavandina', color: '#0284c7', litros: 1200 }),
    ]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    expect(within(aside).getByText('10:15 · inició · Laura Paz')).toBeInTheDocument()
    expect(within(aside).getByRole('button', { name: 'Pausar' })).toBeInTheDocument()
  })

  it('un "¿Seguro?" pendiente no pasa a otro tanque', async () => {
    m.tanques = [
      tanque({ estado: 'fabricando', fabricacion_id: 'fab1', producto: 'Lavandina', litros: 1200 }),
      tanque({ tanque_id: 't2', codigo: 'T-02', orden: 2, estado: 'fabricando', fabricacion_id: 'fab2', producto: 'Cloro', litros: 800 }),
    ]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const t1 = await elegir('T-01')
    fireEvent.click(within(t1).getByRole('button', { name: 'Cancelar' }))
    expect(within(t1).getByRole('button', { name: '¿Seguro?' })).toBeInTheDocument()
    const t2 = await elegir('T-02')
    expect(within(t2).queryByRole('button', { name: '¿Seguro?' })).toBeNull()
    expect(within(t2).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
  })

  it('abre el tanque que viene en ?tanque= (desde el historial)', async () => {
    m.tanques = [tanque({})]
    render(
      <MemoryRouter initialEntries={['/panel/tanques?tanque=T-01']}>
        <Tanques />
      </MemoryRouter>,
    )
    await act(async () => {})
    expect(screen.getByRole('complementary', { name: 'Tanque T-01' })).toBeInTheDocument()
  })

  it('el tanque abierto por ?tanque= se puede cerrar', async () => {
    m.tanques = [tanque({})]
    render(
      <MemoryRouter initialEntries={['/panel/tanques?tanque=T-01']}>
        <Tanques />
      </MemoryRouter>,
    )
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cerrar panel' })))
    expect(screen.queryByRole('complementary', { name: 'Tanque T-01' })).toBeNull()
  })

  it('tanque listo para envasar: Cargar envasado abre el envasado de ese tanque; el cierre es Cerrar con merma', async () => {
    m.tanques = [tanque({ estado: 'para_envasar', fabricacion_id: 'fab9', producto: 'Lavandina', litros: 1000, litros_restantes: 1000 })]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    expect(within(aside).queryByRole('button', { name: 'Finalizar' })).not.toBeInTheDocument()
    expect(within(aside).getByRole('button', { name: 'Cerrar con merma' })).toBeInTheDocument()
    await act(async () => fireEvent.click(within(aside).getByRole('button', { name: 'Cargar envasado' })))
    expect(screen.getByText('nueva orden envasado fab9')).toBeInTheDocument()
  })

  it('muestra el lote, el vencimiento y la tabla de MP de la fabricación en curso', async () => {
    m2.fabricacion = { lote: '17702', vencimiento: '2028-10-21' }
    m.tanques = [
      tanque({ estado: 'fabricando', fabricacion_id: 'fab1', producto: 'Lavandina', color: '#0284c7', litros: 1200 }),
    ]
    render(<MemoryRouter><Tanques /></MemoryRouter>)
    const aside = await elegir('T-01')
    expect(within(aside).getByText('Lote 17702 · Vence 21/10/2028')).toBeInTheDocument()
    // en curso: la tabla recibe el estado para dejar cargar lote y pesado desde el panel
    expect(within(aside).getByText('mp de fab1 (fabricando) plegable')).toBeInTheDocument()
  })
})
