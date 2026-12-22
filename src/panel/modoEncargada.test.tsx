import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { PanelApp } from './PanelApp'

const m = vi.hoisted(() => ({
  filas: [] as unknown[],
  accionPanel: vi.fn(),
  accionPorOperaria: vi.fn(),
}))

const operarias = [
  { empleado_id: 'E1', nombre: 'Marta Sol', rol: 'encargada', foto_url: null, color_avatar: null },
  { empleado_id: 'E2', nombre: 'Laura Paz', rol: 'operaria', foto_url: null, color_avatar: null },
  { empleado_id: 'E3', nombre: 'Ruth Gil', rol: 'fabricante', foto_url: null, color_avatar: null },
  { empleado_id: 'E4', nombre: 'Ines Rey', rol: 'encargada', foto_url: null, color_avatar: null },
]

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPanel: m.accionPanel, accionPorOperaria: m.accionPorOperaria, registrarControl: vi.fn() }))
vi.mock('../lib/useRealtime', () => ({
  useCambios: () => {},
  useRealtime: (tabla: string) => ({
    datos: tabla === 'v_flujo' ? m.filas : tabla === 'v_operarias' ? operarias : [],
    cargado: true,
    conectado: true,
    enVivo: true,
    error: null,
    recargar: vi.fn(),
  }),
}))
vi.mock('./config/Configuracion', () => ({
  Configuracion: ({ soloAvisos }: { soloAvisos?: boolean }) => <p>{soloAvisos ? 'vista avisos' : 'vista configuración'}</p>,
}))
vi.mock('./kpis/Kpis', () => ({ Kpis: () => <p>vista kpis</p> }))
vi.mock('./monitor/Monitor', () => ({ Monitor: () => <p>vista monitor</p> }))
vi.mock('./NuevaOrden', () => ({ NuevaOrden: () => null }))
vi.mock('./historial/datosHistorial', () => ({ cargarEstandares: () => Promise.resolve([]) }))
vi.mock('./TablaMp', () => ({ TablaMp: () => <p>tabla mp</p> }))
vi.mock('./ControlesOrden', () => ({ ControlesOrden: () => <p>controles</p> }))
vi.mock('./datosTanque', () => ({
  cargarParticipaciones: () => Promise.resolve([]),
  cargarOperariasLegacy: () => Promise.resolve([]),
  cargarMpPorOperaria: () => Promise.resolve(new Map()),
  cargarCantidadOrden: () => Promise.resolve(null),
  cargarControles: () => Promise.resolve([]),
}))
vi.mock('./Tanques', () => ({ Tanques: () => <p>vista tanques</p> }))
vi.mock('./historial/Historial', () => ({ Historial: () => <p>vista historial</p> }))
vi.mock('./alertas/Alertas', () => ({ Alertas: () => <p>vista alertas</p> }))
vi.mock('./alertas/useAlertas', () => ({ useAlertas: () => ({ todas: [], activas: [{ id: 'a' }], cargado: true, recargar: vi.fn() }) }))
vi.mock('./alertas/useAvisoSonoro', () => ({ useAvisoSonoro: () => {} }))
vi.mock('./datosPausaGeneral', () => ({ usePausaGeneralEnVivo: () => ({ pausa: null, recargar: () => {} }) }))
vi.mock('./PausaGeneral', async (original) => ({
  ...(await original<typeof import('./PausaGeneral')>()),
  BotonPausaGeneral: () => <button type="button">Pausa General</button>,
}))
vi.mock('../auth/useSesion', () => ({ useSesion: () => ({ usuario: { email: 'enc@x.uy' } }), salir: vi.fn() }))

let n = 0
function fila(over: Partial<FilaFlujo> = {}): FilaFlujo {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `f${n}`,
    estado: 'cola',
    producto: 'Lavandina',
    color: '#0284c7',
    producto_tipo: null,
    operarias: [],
    etiqueta: null,
    control_intento: null,
    control_rechazo: null,
    lote_doc: null,
    granel_id: null,
    origen: null, peso_presentacion: null, orden_cola: null, prioritaria: false, tanque_ocupado: false, vencimiento: null, asignadas: [],
    tanque_codigo: 'T-01',
    presentacion: null,
    cantidad: null,
    litros: 1000,
    lote: null,
    descripcion: null,
    operaria_1: null,
    operaria_2: null,
    listo: true,
    inicio: null,
    min_efectivos: null,
    corriendo: false,
    created_at: `2026-10-21T10:${String(n).padStart(2, '0')}:00Z`,
    fin: null,
    fabricacion_id: null,
    litros_restantes: null,
    ...over,
  }
}

function montar(ruta = '/encargada') {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/encargada/*" element={<PanelApp base="/encargada" modo="encargada" />} />
      </Routes>
    </MemoryRouter>,
  )
}

const elegirMarta = async () => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Marta Sol/ })))
}

const abrir = async (titulo: RegExp) => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Ver detalle de / })))
  return screen.getByRole('dialog', { name: titulo })
}

describe('PanelApp en modo encargada', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    m.filas = []
    m.accionPanel.mockReset()
    m.accionPorOperaria.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('primero pregunta «¿Quién sos?» y lista solo a las encargadas', () => {
    montar()
    expect(screen.getByRole('heading', { name: '¿Quién sos?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Marta Sol/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Ines Rey/ })).toBeInTheDocument()
    expect(screen.queryByText(/Laura Paz/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Ruth Gil/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Flujo' })).not.toBeInTheDocument()
  })

  it('al elegirse: barra con su nombre, Cambiar y solo las pestañas Flujo, Planta, Historial, Alertas y Configuración', async () => {
    montar()
    await elegirMarta()
    expect(screen.getByText('Encargada: Marta Sol')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Secciones del panel' })).getAllByRole('link').map((l) => l.textContent?.replace(/\d+$/, ''))).toEqual(['Flujo', 'Planta', 'Historial', 'Alertas', 'Configuración'])
    expect(screen.getByRole('button', { name: 'Pausa General' })).toBeInTheDocument()
    for (const no of ['+ Nueva orden', 'KPIs', 'Monitor', 'Tablet', 'DEMO']) {
      expect(screen.queryByText(no)).not.toBeInTheDocument()
    }
  })

  it('Cambiar vuelve a «¿Quién sos?»', async () => {
    montar()
    await elegirMarta()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cambiar' })))
    expect(screen.getByRole('heading', { name: '¿Quién sos?' })).toBeInTheDocument()
  })

  it('Configuración de la encargada muestra solo los avisos del dispositivo', async () => {
    montar('/encargada/config')
    await elegirMarta()
    expect(screen.getByText('vista avisos')).toBeInTheDocument()
  })

  it('las rutas de administrador no existen: config, kpis y monitor quedan vacías', async () => {
    for (const ruta of ['config', 'kpis', 'monitor']) {
      const { unmount } = montar(`/encargada/${ruta}`)
      await elegirMarta()
      expect(screen.queryByText(/^vista (configuración|kpis|monitor)$/)).not.toBeInTheDocument()
      unmount()
    }
  })

  it('«Esperando fabricación» (asignar tanque, editar, cancelar) no se muestra', async () => {
    m.filas = [fila({ entidad: 'envasado', estado: 'cola', fabricacion_id: null, tanque_codigo: null, cantidad: 4, presentacion: '5L', descripcion: 'Lavandina 5L' })]
    montar()
    await elegirMarta()
    expect(screen.queryByRole('region', { name: 'Esperando fabricación' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Asignar tanque|Editar|Cancelar/ })).not.toBeInTheDocument()
  })

  it('la cola se ve en el orden del administrador pero no se puede reordenar', async () => {
    m.filas = [fila({ estado: 'cola', orden_cola: 1, prioritaria: true }), fila({ estado: 'cola', orden_cola: 2 })]
    montar()
    await elegirMarta()
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(screen.getByText('Alta')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Mover / })).not.toBeInTheDocument()
  })

  it('en el detalle de una fabricación: sin acciones, Cargar envasado ni Editar; la liberación sí (037)', async () => {
    m.filas = [fila({ estado: 'en_control' }), fila({ estado: 'para_envasar' })]
    montar()
    await elegirMarta()
    for (const tarjeta of screen.getAllByRole('article')) {
      const enControl = /liberación/i.test(tarjeta.textContent ?? '')
      await act(async () => fireEvent.click(within(tarjeta).getByRole('button', { name: /^Ver detalle de / })))
      const detalle = screen.getByRole('dialog', { name: /^Detalle de / })
      expect(within(detalle).queryByRole('button', { name: /Cargar envasado|Editar|Cancelar|Finalizar|Iniciar|Pausar/ })).not.toBeInTheDocument()
      expect(within(detalle).queryAllByRole('button', { name: 'Parámetros de liberación' })).toHaveLength(enControl ? 1 : 0)
      await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    }
  })

  it('en el detalle de un envasado activo: Pausar y Finalizar, pero no Cancelar ni Editar', async () => {
    m.filas = [fila({ entidad: 'envasado', estado: 'activo', fabricacion_id: 'f9', presentacion: '1 L', cantidad: 100 })]
    montar()
    await elegirMarta()
    const detalle = await abrir(/^Detalle de /)
    expect(within(detalle).getByRole('button', { name: /Pausar/ })).toBeInTheDocument()
    expect(within(detalle).getByRole('button', { name: /Finalizar/ })).toBeInTheDocument()
    expect(within(detalle).queryByRole('button', { name: /Cancelar|Editar/ })).not.toBeInTheDocument()
  })

  it('una acción rechazada con NO_AUTORIZADO vuelve a «¿Quién sos?»', async () => {
    m.accionPorOperaria.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso para esta acción.' })
    m.filas = [
      fila({
        entidad: 'envasado',
        estado: 'activo',
        fabricacion_id: 'f9',
        presentacion: '1 L',
        cantidad: 100,
        operarias: [{ empleado_id: 'E2', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z' }],
      }),
    ]
    montar()
    await elegirMarta()
    const detalle = await abrir(/^Detalle de /)
    await act(async () => fireEvent.click(within(detalle).getByRole('button', { name: /Pausar/ })))
    const c = screen.getByRole('dialog', { name: /Antes de pausar/ })
    fireEvent.change(within(c).getByRole('textbox'), { target: { value: '9' } })
    await act(async () => fireEvent.click(within(c).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'pausar', empleadoId: 'E2', registra: 'E1' }))
    expect(screen.getByRole('heading', { name: '¿Quién sos?' })).toBeInTheDocument()
  })

  it('sin uso no vuelve a «¿Quién sos?»: la encargada sigue elegida', async () => {
    vi.useFakeTimers()
    montar()
    await elegirMarta()
    await act(async () => {
      vi.advanceTimersByTime(10 * 60_000)
    })
    expect(screen.getByText('Encargada: Marta Sol')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '¿Quién sos?' })).toBeNull()
  })
})
