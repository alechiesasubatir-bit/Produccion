import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { Flujo } from './Flujo'
import { ModoPanelProvider } from './modo'

function Ubicacion() {
  const l = useLocation()
  return <p data-testid="url">{l.pathname + l.search}</p>
}

const m = vi.hoisted(() => ({
  filas: [] as unknown[],
  alertas: [] as unknown[],
  pallets: [] as unknown[],
  etiquetados: [] as unknown[],
  borrarEnvasadosExcedidos: vi.fn(),
  accionPanel: vi.fn(),
  registrarControl: vi.fn(),
  asignarTanque: vi.fn(),
  ordenarCola: vi.fn(),
  ejecutarAccion: vi.fn(),
  verificarTanqueLimpio: vi.fn(),
  cargarFabricantes: vi.fn(),
  recargar: vi.fn(),
  canales: {} as Record<string, string[]>,
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({
  accionPanel: m.accionPanel,
  registrarControl: m.registrarControl,
  asignarTanque: m.asignarTanque,
  ordenarCola: m.ordenarCola,
  ejecutarAccion: m.ejecutarAccion,
  verificarTanqueLimpio: m.verificarTanqueLimpio,
  borrarEnvasadosExcedidos: m.borrarEnvasadosExcedidos,
}))
vi.mock('./datosFirmas', () => ({
  miFirma: () => Promise.resolve({ id: 'S1', nombre: 'Ana Admin' }),
  parametrosEnviadosDe: () => Promise.resolve(null),
}))
vi.mock('./datosFlujo', async (original) => ({
  ...(await original<typeof import('./datosFlujo')>()),
  cargarFabricantes: m.cargarFabricantes,
}))
vi.mock('./datosAsignarTanque', () => ({
  cargarTanques: () =>
    Promise.resolve([
      { tanque_id: 't1', codigo: 'T-01', capacidad_l: 2000, estado: 'fabricando' },
      { tanque_id: 't4', codigo: 'T-04', capacidad_l: 2000, estado: 'libre' },
      { tanque_id: 't9', codigo: 'T-09', capacidad_l: 500, estado: 'libre' },
    ]),
}))
vi.mock('../lib/useRealtime', () => ({
  useCambios: () => {},
  useRealtime: (tabla: string, _cargar: unknown, canales: string[]) => ({
    ...(m.canales[tabla] = canales, {}),
    datos: tabla === 'v_flujo' ? m.filas : tabla === 'alertas' ? m.alertas : tabla === 'pallets' ? m.pallets : tabla === 'v_etiquetados' ? m.etiquetados : [{ empleado_id: 'E1', nombre: 'Laura Paz' }],
    cargado: true,
    conectado: true,
    enVivo: true,
    error: null,
    recargar: m.recargar,
  }),
}))
vi.mock('./NuevaOrden', () => ({
  NuevaOrden: (p: { abierta: boolean; tipoInicial?: string; fabricacionInicial?: string }) =>
    p.abierta ? <p>{`nueva orden ${p.tipoInicial ?? 'fabricacion'} ${p.fabricacionInicial ?? ''}`.trim()}</p> : null,
}))
vi.mock('./historial/datosHistorial', () => ({
  cargarEstandares: () =>
    Promise.resolve([{ entidad: 'fabricacion', clave: 'Lavandina', velocidad: 10, muestras: 3, litros_hora_std: null }]),
}))

vi.mock('./TablaMp', () => ({ TablaMp: () => null }))
vi.mock('./ControlesOrden', () => ({ ControlesOrden: () => null }))

vi.mock('./datosTanque', () => ({
  cargarParticipaciones: () => Promise.resolve([]),
  cargarOperariasLegacy: () => Promise.resolve(['Laura Paz']),
  cargarMpPorOperaria: () => Promise.resolve(new Map()),
  cargarCantidadOrden: () => Promise.resolve(null),
  cargarControles: () => Promise.resolve([]),
  cargarFabricacion: () => Promise.resolve({ lote: 'L1', vencimiento: '2028-12-31' }),
}))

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

const columna = (titulo: string) => screen.getByRole('region', { name: titulo })
// La tarjeta es chica: las acciones y el resto están en el detalle que abre al tocarla.
const abrir = async (dentro: HTMLElement = document.body) => {
  // el primero: en la tarjeta del tanque, el tanque (sus envasados van después)
  await act(async () => fireEvent.click(within(dentro).getAllByRole('button', { name: /^Ver detalle de / })[0]))
  return screen.getByRole('dialog', { name: /^Detalle de / })
}

describe('Flujo', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    m.alertas = []
    m.etiquetados = []
  })

  it('la cola sigue el orden guardado y la prioritaria lleva el chip «Alta»', () => {
    m.filas = [
      fila({ producto: 'Cloro', orden_cola: 2 }),
      fila({ producto: 'Jabón', orden_cola: 0, prioritaria: true }),
      fila({ producto: 'Suavizante', orden_cola: 1 }),
    ]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjetas = within(columna('Cola')).getAllByRole('article')
    expect(tarjetas.map((t) => t.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/Jabón/),
      expect.stringMatching(/Suavizante/),
      expect.stringMatching(/Cloro/),
    ])
    expect(within(tarjetas[0]).getByText('Alta')).toBeInTheDocument()
    expect(within(tarjetas[1]).queryByText('Alta')).toBeNull()
  })

  it('el administrador mueve una orden de la cola con las flechas desde el asa y se guarda el orden', async () => {
    m.ordenarCola.mockReset().mockResolvedValue({ ok: true })
    m.recargar.mockReset()
    const [a, b, c] = [fila({ producto: 'Cloro', orden_cola: 1 }), fila({ producto: 'Jabón', orden_cola: 2 }), fila({ producto: 'Suavizante', orden_cola: 3 })]
    m.filas = [a, b, c]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const asa = within(columna('Cola')).getByRole('button', { name: /^Mover Cloro.*puesto 1 de 3/ })
    await act(async () => fireEvent.keyDown(asa, { key: 'ArrowDown' }))
    expect(m.ordenarCola).toHaveBeenCalledWith([b.id, a.id, c.id])
    expect(m.recargar).toHaveBeenCalled()
    // la primera no sube más
    m.ordenarCola.mockClear()
    await act(async () => fireEvent.keyDown(within(columna('Cola')).getByRole('button', { name: /^Mover Jabón/ }), { key: 'ArrowUp' }))
    expect(m.ordenarCola).not.toHaveBeenCalled()
  })

  it('si la cola cambió mientras se ordenaba, avisa y recarga', async () => {
    m.ordenarCola.mockReset().mockResolvedValue({ ok: false, codigo: 'COLA_CAMBIO', texto: 'La cola cambió mientras la ordenabas.' })
    m.recargar.mockReset()
    m.filas = [fila({ orden_cola: 1 }), fila({ orden_cola: 2 })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => fireEvent.keyDown(within(columna('Cola')).getAllByRole('button', { name: /^Mover / })[0], { key: 'ArrowDown' }))
    expect(screen.getByRole('alert')).toHaveTextContent('La cola cambió')
    expect(m.recargar).toHaveBeenCalled()
  })

  it('fabricación en cola sin tanque: «Sin tanque», sin Iniciar, y Asignar tanque elige uno que alcance (aunque esté ocupado)', async () => {
    m.asignarTanque.mockReset().mockResolvedValue({ ok: true })
    m.recargar.mockReset()
    m.filas = [fila({ estado: 'cola', tanque_codigo: null, litros: 1000 })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = screen.getByRole('article', { name: /Lavandina/ })
    expect(within(tarjeta).getByText('Sin tanque')).toBeInTheDocument()
    const detalle = await abrir(tarjeta)
    expect(within(detalle).queryByRole('button', { name: 'Iniciar' })).toBeNull()
    expect(within(detalle).getByText(/Asignale un tanque/)).toBeInTheDocument()
    await act(async () => fireEvent.click(within(detalle).getByRole('button', { name: 'Asignar tanque' })))
    const dialogo = screen.getByRole('dialog', { name: 'Asignar tanque' })
    // el ocupado se elige igual (la orden espera en cola, 061) y se marca; el chico, deshabilitado con el motivo
    expect(within(dialogo).getByRole('radio', { name: /T-01.*ocupado/ })).toBeEnabled()
    expect(within(dialogo).getByRole('radio', { name: /T-09.*no entra/ })).toBeDisabled()
    fireEvent.click(within(dialogo).getByRole('radio', { name: /T-04/ }))
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Asignar T-04' })))
    expect(m.asignarTanque).toHaveBeenCalledWith(m.filas[0] && (m.filas[0] as FilaFlujo).id, 't4')
    expect(screen.queryByRole('dialog', { name: 'Asignar tanque' })).toBeNull()
    expect(m.recargar).toHaveBeenCalled()
  })

  it('fabricación en cola con tanque: Cambiar tanque ofrece dejarla sin tanque; el error queda en el diálogo', async () => {
    m.asignarTanque.mockReset().mockResolvedValue({ ok: false, codigo: 'TANQUE_OCUPADO', texto: 'Ese tanque ya tiene una orden abierta.' })
    m.filas = [fila({ estado: 'cola', tanque_codigo: 'T-02' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const detalle = await abrir(screen.getByRole('article', { name: /Lavandina/ }))
    expect(within(detalle).getByRole('button', { name: 'Iniciar' })).toBeInTheDocument()
    await act(async () => fireEvent.click(within(detalle).getByRole('button', { name: 'Cambiar tanque' })))
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar tanque' })
    fireEvent.click(within(dialogo).getByRole('radio', { name: /Sin tanque/ }))
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Dejar sin tanque' })))
    expect(m.asignarTanque).toHaveBeenCalledWith((m.filas[0] as FilaFlujo).id, null)
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Ese tanque ya tiene una orden abierta.')
  })

  it('en cola con el tanque ocupado: la tarjeta y el detalle lo dicen (061)', async () => {
    m.filas = [fila({ estado: 'cola', tanque_codigo: 'T-02', tanque_ocupado: true })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = screen.getByRole('article', { name: /Lavandina/ })
    expect(within(tarjeta).getByText('Tanque T-02 ocupado')).toBeInTheDocument()
    const detalle = await abrir(tarjeta)
    expect(within(detalle).getByText(/Tanque T-02 ocupado: se inicia cuando se libere/)).toBeInTheDocument()
  })

  it('en cola con el tanque libre no dice nada de más', () => {
    m.filas = [fila({ estado: 'cola', tanque_codigo: 'T-02', tanque_ocupado: false })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.queryByText(/ocupado/)).toBeNull()
  })

  it('una fabricación ya iniciada no ofrece cambiar el tanque', async () => {
    m.filas = [fila({ estado: 'fabricando', corriendo: true, inicio: '2026-10-21T10:00:00Z' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const detalle = await abrir(screen.getByRole('article', { name: /Lavandina/ }))
    expect(within(detalle).queryByRole('button', { name: /tanque/i })).toBeNull()
  })

  it('escucha los cambios de participaciones para ver el equipo al día', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(m.canales.v_flujo).toContain('participaciones')
  })

  it('escucha los cambios de asignaciones para ver las esperas al día', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(m.canales.v_flujo).toContain('asignaciones')
  })

  it('escucha los cambios de controles', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(m.canales.v_flujo).toContain('controles')
  })

  it('en liberación: chip y botón abren el formulario; aprueba sin firmante y Escape cierra', async () => {
    m.registrarControl.mockReset().mockResolvedValue({ ok: true, intento: 2 })
    m.filas = [fila({ estado: 'en_control', corriendo: false, control_intento: 2, producto_tipo: 'polvo' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = within(columna('Tanques')).getByRole('article')
    expect(within(tarjeta).getByText('En liberación')).toBeInTheDocument()
    await act(async () => fireEvent.click(within(await abrir(tarjeta)).getByRole('button', { name: 'Parámetros de liberación' })))
    expect(screen.queryByRole('dialog', { name: /^Detalle de / })).not.toBeInTheDocument()
    const dialogo = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    expect(within(dialogo).getByText(/Intento 2/)).toBeInTheDocument()
    await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('dialog', { name: 'Parámetros de liberación' })).not.toBeInTheDocument()

    await act(async () => fireEvent.click(within(await abrir(tarjeta)).getByRole('button', { name: 'Parámetros de liberación' })))
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    await act(async () => fireEvent.click(within(d).getByRole('checkbox', { name: 'Lleva parámetros' })))
    await act(async () => fireEvent.click(within(within(d).getByRole('group', { name: 'Perfume' })).getByRole('button', { name: 'OK' })))
    await act(async () => fireEvent.click(within(within(d).getByRole('group', { name: 'Visual' })).getByRole('button', { name: 'OK' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, aprobar' })))
    expect(m.registrarControl).toHaveBeenCalledTimes(1)
    const arg = m.registrarControl.mock.calls[0][0]
    expect(arg).toMatchObject({ resultado: 'aprobado', conParametros: true, ph: null, densidad: null, viscosidad: null, perfumeOk: true })
    expect('firmante' in arg).toBe(false)
    expect(screen.queryByRole('dialog', { name: 'Parámetros de liberación' })).not.toBeInTheDocument()
  })

  it('muestra la línea con 4 estaciones y la lengüeta de Terminadas hoy cerrada', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    for (const nombre of ['Cola', 'Tanques', 'Envasado', 'Fraccionado']) expect(columna(nombre)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Terminadas hoy', hidden: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Terminadas hoy/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('la tarjeta muestra las 3 operarias y al tocarla abre el detalle con las operarias', async () => {
    m.filas = [
      fila({
        id: 'tres',
        estado: 'activo',
        corriendo: true,
        operarias: ['Ana', 'Beto', 'Cora'].map((nombre, i) => ({ empleado_id: `X${i}`, nombre, desde: '2026-10-21T13:00:00Z' })),
      }),
    ]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByText('Ana · Beto · Cora')).toBeTruthy()
    const dialogo = await abrir()
    expect(within(within(dialogo).getByRole('region', { name: 'Operarias' })).getByText('Laura Paz')).toBeTruthy()
    const boton = screen.getByRole('button', { name: /^Ver detalle de / })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(boton)
  })

  const terminada = (id: string) => fila({ id, estado: 'finalizada', corriendo: false, fin: '2026-10-22T12:00:00Z' })
  const botonTerminadas = () => screen.getByRole('button', { name: /Terminadas hoy/ })

  it('Terminadas hoy se despliega desde la lengüeta y se cierra con Escape o tocando afuera', () => {
    m.filas = [terminada('listo')]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(screen.getByRole('region', { name: 'Terminadas hoy', hidden: true })).queryAllByRole('article', { hidden: true })).toHaveLength(0)
    fireEvent.click(botonTerminadas())
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
    expect(within(columna('Terminadas hoy')).getAllByRole('article')).toHaveLength(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(botonTerminadas())
    fireEvent.pointerDown(document.body)
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'false')
  })

  it('tocar una tarjeta terminada no cierra el cajón', () => {
    m.filas = [terminada('listo')]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(botonTerminadas())
    fireEvent.pointerDown(within(columna('Terminadas hoy')).getByRole('button', { name: /^Ver detalle de / }))
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
  })

  it('el detalle de una terminada no cierra el cajón: ni tocándolo ni con Escape', async () => {
    m.filas = [terminada('listo')]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(botonTerminadas())
    const dialogo = await abrir(columna('Terminadas hoy'))
    fireEvent.pointerDown(dialogo)
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
  })

  it('con Terminadas abierta, una orden nueva no la cierra', () => {
    m.filas = [terminada('uno')]
    const { rerender } = render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(botonTerminadas())
    m.filas = [terminada('uno'), terminada('dos')]
    rerender(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
    expect(within(columna('Terminadas hoy')).getAllByRole('article')).toHaveLength(2)
  })

  it('al terminar la fabricación su tanque pasa a Envasado sin duplicarse', () => {
    const f = fila({ id: 'tanque', estado: 'fabricando', corriendo: true })
    m.filas = [f]
    const { rerender } = render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(columna('Tanques')).getAllByRole('article')).toHaveLength(1)
    m.filas = [{ ...f, estado: 'para_envasar', corriendo: false }]
    rerender(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(within(columna('Envasado')).getAllByRole('article')).toHaveLength(1)
  })

  it('una tarea que cambia de estado aparece una sola vez, en su nueva columna', () => {
    const f = fila({ id: 'mover', estado: 'cola' })
    m.filas = [f]
    const { rerender } = render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(columna('Cola')).getAllByRole('article')).toHaveLength(1)
    m.filas = [{ ...f, estado: 'fabricando', corriendo: true, operaria_1: 'E1' }]
    rerender(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(within(columna('Tanques')).getByRole('article')).toHaveTextContent('Laura Paz')
  })

  const etq = (over: Record<string, unknown> = {}) => ({
    id: 'q1',
    estado: 'cola',
    origen_entidad: 'envasado',
    origen_id: 'env1',
    etiqueta: 'Frente',
    producto: 'Lavandina',
    color: null,
    presentacion: '1 L',
    lote: 'L-1',
    cantidad: 100,
    hecho: 30,
    inicio: null,
    fin: null,
    created_at: '2026-12-18T09:00:00Z',
    min_efectivos: null,
    corriendo: false,
    operarias: [],
    asignadas: [],
    participaciones: [],
    ...over,
  })
  const envasadoTerminado = () =>
    fila({ id: 'env1', entidad: 'envasado', estado: 'finalizado', fabricacion_id: 'F1', tanque_codigo: null, cantidad: 100, fin: '2026-12-18T11:00:00Z' })

  it('el botón de la barra se llama «Etiquetado»', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const boton = screen.getByRole('button', { name: /^Etiquetado: 0 pendientes/ })
    expect(boton).toHaveTextContent('Etiquetado')
    expect(boton).not.toHaveTextContent('Etiquetas')
  })

  it('escucha los etiquetados (y sus participaciones y asignaciones)', () => {
    m.filas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(m.canales.v_etiquetados).toEqual(['etiquetados', 'participaciones', 'asignaciones'])
  })

  it('un envasado terminado con etiquetado pendiente sigue en Envasado con la franja; el detalle se abre igual', async () => {
    m.filas = [envasadoTerminado()]
    m.etiquetados = [etq()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = within(columna('Envasado')).getByRole('article')
    const franja = within(tarjeta).getByRole('group', { name: /^🏷 Etiquetado/ })
    expect(within(franja).getByText('En cola')).toBeInTheDocument()
    expect(within(franja).getByText('30 / 100')).toBeInTheDocument()
    expect(within(tarjeta).getByRole('button', { name: /^Ver detalle de / })).toBeInTheDocument()
    // tocar un botón de la franja no abre el detalle del envasado
    await act(async () => fireEvent.click(within(franja).getByRole('button', { name: 'Asignar' })))
    expect(screen.queryByRole('dialog', { name: /^Detalle de / })).toBeNull()
  })

  it('envasado terminado con el etiquetado pendiente dice «Falta etiquetado» (063)', () => {
    m.filas = [envasadoTerminado()]
    m.etiquetados = [etq({ estado: 'activo' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(columna('Envasado')).getByRole('article')).toHaveTextContent('Falta etiquetado')
  })

  it('envasado en marcha con etiquetado en cola no dice «Falta etiquetado»', () => {
    m.filas = [fila({ id: 'env1', entidad: 'envasado', estado: 'activo', fabricacion_id: 'F1', tanque_codigo: null, cantidad: 100, corriendo: true })]
    m.etiquetados = [etq()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.queryByText('Falta etiquetado')).toBeNull()
  })

  it('con el etiquetado terminado el envasado pasa a Terminadas hoy', () => {
    m.filas = [envasadoTerminado()]
    m.etiquetados = [etq({ estado: 'finalizado', hecho: 100 })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(columna('Envasado')).queryAllByRole('article')).toHaveLength(0)
    fireEvent.click(botonTerminadas())
    expect(within(columna('Terminadas hoy')).getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByText('Falta etiquetado')).toBeNull()
  })

  it('el botón Etiquetas muestra los pendientes y su cajón abre el detalle de la orden de origen', () => {
    m.filas = [envasadoTerminado()]
    m.etiquetados = [etq()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const boton = screen.getByRole('button', { name: /^Etiquetado: 1 pendiente/ })
    fireEvent.click(boton)
    const cajon = screen.getByRole('region', { name: 'Etiquetado: Pendientes' })
    fireEvent.click(within(cajon).getByRole('button', { name: /Lavandina/ }))
    expect(screen.getByRole('dialog', { name: /^Detalle de / })).toBeInTheDocument()
  })

  it('la fila del cajón abre el mismo detalle que la tarjeta (con Editar) y los cajones no se superponen', async () => {
    m.filas = [fila({ id: 'env1', entidad: 'envasado', estado: 'activo', fabricacion_id: 'f9', cantidad: 4, presentacion: '5L' })]
    m.etiquetados = [etq()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(botonTerminadas())
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: /^Etiquetado: 1 pendiente/ }))
    expect(botonTerminadas()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(within(screen.getByRole('region', { name: 'Etiquetado: Pendientes' })).getByRole('button', { name: /Lavandina/ }))
    const dialogo = await screen.findByRole('dialog', { name: /^Detalle de / })
    expect(within(dialogo).getByRole('button', { name: 'Editar' })).toBeInTheDocument()
  })

  it('un etiquetado cuya orden ya no está en el flujo se abre solo, con sus botones y «Cancelar etiquetado»', () => {
    m.filas = []
    m.etiquetados = [etq({ estado: 'activo', corriendo: true, operarias: [{ empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-12-18T09:00:00Z' }] })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /^Etiquetado: 0 pendientes/ }))
    fireEvent.click(within(screen.getByRole('region', { name: 'Etiquetado: En curso' })).getByRole('button', { name: /Lavandina/ }))
    const d = screen.getByRole('dialog', { name: 'Etiquetado de Lavandina' })
    expect(within(d).getByRole('button', { name: 'Pausar' })).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Terminar' })).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Cancelar etiquetado' })).toBeInTheDocument()
    fireEvent.click(within(d).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('un envasado que espera fabricación no está en la línea: su etiquetado se abre solo', () => {
    m.filas = [fila({ id: 'env1', entidad: 'envasado', estado: 'cola', fabricacion_id: null, tanque_codigo: null, cantidad: 100 })]
    m.etiquetados = [etq()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /^Etiquetado: 1 pendiente/ }))
    fireEvent.click(within(screen.getByRole('region', { name: 'Etiquetado: Pendientes' })).getByRole('button', { name: /Lavandina/ }))
    expect(screen.getByRole('dialog', { name: 'Etiquetado de Lavandina' })).toBeInTheDocument()
  })

  it('KPIs con reduced motion muestran el valor final', () => {
    m.filas = [fila(), fila()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByText('en cola').previousElementSibling).toHaveTextContent('2')
  })

  it('cancelar pide confirmación', async () => {
    m.accionPanel.mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.filas = [fila({ id: 'c1' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(m.accionPanel).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '¿Seguro?' })))
    expect(m.accionPanel).toHaveBeenCalledWith({ entidad: 'fabricacion', id: 'c1', accion: 'cancelar' })
  })

  it('cancelar una fabricación con envasados pregunta si se cancelan también', async () => {
    m.accionPanel.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.filas = [
      fila({ id: 'c2', estado: 'fabricando', corriendo: true }),
      fila({ entidad: 'envasado', id: 'e1', fabricacion_id: 'c2', estado: 'cola', cantidad: 100, presentacion: '1 L' }),
      fila({ entidad: 'envasado', id: 'e2', fabricacion_id: 'c2', estado: 'finalizado', cantidad: 50, presentacion: '5 L', descripcion: 'Ya envasado' }),
    ]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: /^Ver detalle de Lavandina · \d+ L/ })[0]))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '¿Seguro?' })))
    expect(m.accionPanel).not.toHaveBeenCalled()
    const pregunta = screen.getByRole('dialog', { name: 'Cancelar fabricación' })
    // el finalizado no se ofrece
    expect(within(pregunta).getAllByRole('listitem')).toHaveLength(1)
    await act(async () => fireEvent.click(within(pregunta).getByRole('button', { name: 'Sí, cancelar también el envasado' })))
    expect(m.accionPanel.mock.calls).toEqual([
      [{ entidad: 'fabricacion', id: 'c2', accion: 'cancelar' }],
      [{ entidad: 'envasado', id: 'e1', accion: 'cancelar' }],
    ])
  })

  it('«No, solo la fabricación» deja los envasados', async () => {
    m.accionPanel.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.filas = [
      fila({ id: 'c3', estado: 'fabricando', corriendo: true }),
      fila({ entidad: 'envasado', id: 'e3', fabricacion_id: 'c3', estado: 'cola', cantidad: 100, presentacion: '1 L' }),
    ]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: /^Ver detalle de Lavandina · \d+ L/ })[0]))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '¿Seguro?' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'No, solo la fabricación' })))
    expect(m.accionPanel.mock.calls).toEqual([[{ entidad: 'fabricacion', id: 'c3', accion: 'cancelar' }]])
  })

  it('pausar una fabricación pide el motivo y lo manda (064)', async () => {
    m.accionPanel.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.filas = [fila({ estado: 'fabricando', corriendo: true })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pausar' })))
    expect(m.accionPanel).not.toHaveBeenCalled()
    const motivo = screen.getByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })
    fireEvent.click(within(motivo).getByRole('button', { name: 'Problema de equipo' }))
    await act(async () => fireEvent.click(within(motivo).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPanel).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'fabricacion', accion: 'pausar', motivo: 'Problema de equipo' }))
  })

  it('cancelar el motivo no pausa (064)', async () => {
    m.accionPanel.mockReset()
    m.filas = [fila({ estado: 'fabricando', corriendo: true })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pausar' })))
    const motivo = screen.getByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })
    fireEvent.click(within(motivo).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })).toBeNull()
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('si la acción falla muestra el motivo y recarga', async () => {
    m.accionPanel.mockResolvedValue({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Esta tarea ya la pausó Laura Paz a las 10:15.' })
    m.recargar.mockClear()
    m.filas = [fila({ estado: 'fabricando', corriendo: true })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pausar' })))
    const motivo = screen.getByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })
    fireEvent.click(within(motivo).getByRole('button', { name: 'Fin de turno' }))
    await act(async () => fireEvent.click(within(motivo).getByRole('button', { name: 'Confirmar' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Laura Paz a las 10:15')
    expect(m.recargar).toHaveBeenCalled()
  })

  it('si la orden tiene fabricante asignada, «¿Quién la fabrica?» viene con ella marcada', async () => {
    m.cargarFabricantes.mockReset().mockResolvedValue([
      { empleado_id: 'E1', nombre: 'Laura Paz', ocupadaEn: null },
      { empleado_id: 'E7', nombre: 'Noelia B', ocupadaEn: null },
    ])
    m.filas = [fila({ operaria_1: 'E7' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Iniciar' })))
    const dialogo = screen.getByRole('dialog', { name: '¿Quién la fabrica?' })
    expect(within(dialogo).getByRole('radio', { name: /Noelia B/ })).toBeChecked()
    expect(within(dialogo).getByRole('radio', { name: /Laura Paz/ })).not.toBeChecked()
  })

  it('iniciar una fabricación pregunta quién la fabrica (solo fabricantes) y la inicia a su nombre (031)', async () => {
    m.cargarFabricantes.mockReset().mockResolvedValue([{ empleado_id: 'E1', nombre: 'Laura Paz', ocupadaEn: null }])
    m.ejecutarAccion.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.verificarTanqueLimpio.mockReset().mockResolvedValue({ ok: true })
    m.accionPanel.mockReset()
    m.recargar.mockClear()
    m.filas = [fila()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Iniciar' })))
    const dialogo = screen.getByRole('dialog', { name: '¿Quién la fabrica?' })
    fireEvent.click(within(dialogo).getByRole('radio', { name: /Laura Paz/ }))
    // el tanque limpio es obligatorio (034)
    expect(within(dialogo).getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Verificó que el tanque T-01 está limpio' }))
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar' })))
    expect(m.verificarTanqueLimpio).toHaveBeenCalledWith((m.filas[0] as FilaFlujo).id, 'E1')
    expect(m.ejecutarAccion).toHaveBeenCalledWith({ entidad: 'fabricacion', id: (m.filas[0] as FilaFlujo).id, accion: 'iniciar', empleadoId: 'E1' })
    expect(m.accionPanel).not.toHaveBeenCalled()
    expect(m.recargar).toHaveBeenCalled()
  })

  it('una fabricación que quedó sin nadie lo muestra y «Reanudar» pide quién la retoma (033)', async () => {
    m.cargarFabricantes.mockReset().mockResolvedValue([{ empleado_id: 'E1', nombre: 'Laura Paz', ocupadaEn: null }])
    m.ejecutarAccion.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.accionPanel.mockReset()
    m.filas = [fila({ estado: 'pausada', operarias: [] })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(screen.getByRole('article', { name: /Lavandina/ })).getByText('Sin nadie: asigná quién sigue')).toBeInTheDocument()
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reanudar' })))
    const dialogo = screen.getByRole('dialog', { name: '¿Quién la retoma?' })
    fireEvent.click(within(dialogo).getByRole('radio', { name: /Laura Paz/ }))
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar' })))
    expect(m.ejecutarAccion).toHaveBeenCalledWith({ entidad: 'fabricacion', id: (m.filas[0] as FilaFlujo).id, accion: 'reanudar', empleadoId: 'E1' })
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('sin fabricantes activas lo dice y no inicia nada', async () => {
    m.cargarFabricantes.mockReset().mockResolvedValue([])
    m.ejecutarAccion.mockReset()
    m.filas = [fila()]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await abrir()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Iniciar' })))
    const dialogo = screen.getByRole('dialog', { name: '¿Quién la fabrica?' })
    expect(within(dialogo).getByText(/No hay fabricantes activas/)).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    expect(m.ejecutarAccion).not.toHaveBeenCalled()
  })

  it('barra de avance contra el tiempo estimado', async () => {
    m.filas = [fila({ estado: 'fabricando', corriendo: true, litros: 800, min_efectivos: 40, operaria_1: 'E1' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => {})
    expect(screen.getByRole('progressbar', { name: /Avance estimado/ })).toHaveAttribute('aria-valuenow', '50')
  })

  it('la barra de avance avanza con el tiempo, sin recargar datos', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    m.filas = [fila({ estado: 'fabricando', corriendo: true, litros: 800, min_efectivos: 40, operaria_1: 'E1' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => {})
    act(() => vi.advanceTimersByTime(20 * 60_000))
    expect(screen.getByRole('progressbar', { name: /Avance estimado/ })).toHaveAttribute('aria-valuenow', '75')
    vi.useRealTimers()
  })

  it('una fabricación en Para envasar ofrece Cargar envasado y Cerrar con merma (no "Finalizar")', async () => {
    m.accionPanel.mockResolvedValue({ ok: true, fabricacionCerrada: true })
    m.filas = [fila({ id: 'p1', estado: 'para_envasar' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const col = await abrir(columna('Envasado'))
    expect(within(col).queryByRole('button', { name: 'Finalizar' })).not.toBeInTheDocument()
    await act(async () => fireEvent.click(within(col).getByRole('button', { name: 'Cargar envasado' })))
    expect(screen.getByText('nueva orden envasado p1')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /^Detalle de / })).not.toBeInTheDocument()
    const det = await abrir(columna('Envasado'))
    fireEvent.click(within(det).getByRole('button', { name: 'Cerrar con merma' }))
    expect(m.accionPanel).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(det).getByRole('button', { name: '¿Cerrar sin envasar?' })))
    expect(m.accionPanel).toHaveBeenCalledWith({ entidad: 'fabricacion', id: 'p1', accion: 'finalizar' })
  })
  it('un envasado esperando fabricación va a su sección: no ocupa columnas ni KPIs', () => {
    m.filas = [fila({ id: 'w1', entidad: 'envasado', estado: 'cola', fabricacion_id: null, tanque_codigo: null, cantidad: 4, presentacion: '5L', descripcion: 'Lavandina 5L' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByRole('region', { name: 'Esperando fabricación' })).toBeInTheDocument()
    for (const t of ['Cola', 'Tanques', 'Envasado']) expect(within(columna(t)).queryByRole('article')).toBeNull()
    expect(screen.getByRole('button', { name: 'Asignar tanque' })).toBeInTheDocument()
  })

  it('sin esperando no hay sección y un envasado en curso ofrece Editar', async () => {
    m.filas = [fila({ id: 'e1', entidad: 'envasado', estado: 'activo', fabricacion_id: 'f9', cantidad: 4, presentacion: '5L' })]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.queryByRole('region', { name: 'Esperando fabricación' })).toBeNull()
    expect(within(await abrir(columna('Envasado'))).getByRole('button', { name: 'Editar' })).toBeInTheDocument()
  })

  it('la fabricación terminada es un tanque en Envasado: nivel por lo que queda, sus envasados adentro y cada uno abre su detalle', async () => {
    m.filas = [
      fila({ id: 'fab', estado: 'para_envasar', litros: 1000, litros_restantes: 250, lote: 'L-77', tanque_codigo: 'T-16' }),
      fila({ id: 'env1', entidad: 'envasado', estado: 'activo', corriendo: true, fabricacion_id: 'fab', cantidad: 50, presentacion: '5L', producto: 'Lavandina', operarias: [{ empleado_id: 'X1', nombre: 'Ana', desde: '2026-10-21T13:00:00Z' }] }),
      fila({ id: 'env2', entidad: 'envasado', estado: 'finalizado', fabricacion_id: 'fab', cantidad: 100, presentacion: '1L', producto: 'Lavandina', fin: '2026-10-21T14:00:00Z' }),
    ]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(columna('Tanques')).queryByRole('article')).toBeNull()
    // una sola tarjeta: los envasados de ese tanque no van sueltos
    const tarjeta = within(columna('Envasado')).getByRole('article')
    expect(tarjeta).toHaveTextContent('Quedan 250 L de 1.000')
    expect(tarjeta).toHaveTextContent('Lote L-77')
    const envasados = within(within(tarjeta).getByRole('list', { name: /^Envasados de / })).getAllByRole('listitem')
    expect(envasados.map((li) => li.textContent)).toEqual([expect.stringMatching(/Lavandina · 50 × 5L.*Ana/), expect.stringMatching(/Lavandina · 100 × 1L/)])
    // el tanque abre el detalle de la fabricación, con sus envasados cargados
    const dialogo = await abrir(tarjeta)
    expect(within(dialogo).getByText('L-77')).toBeInTheDocument()
    expect(within(within(dialogo).getByRole('region', { name: 'Envasados cargados' })).getAllByRole('listitem')).toHaveLength(2)
    await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    // y un envasado, el suyo
    await act(async () => fireEvent.click(within(tarjeta).getByRole('button', { name: 'Ver detalle de Lavandina · 50 × 5L' })))
    expect(screen.getByRole('dialog', { name: 'Detalle de Lavandina · 50 × 5L' })).toBeInTheDocument()
  })

  describe('?orden=', () => {
    const montarEn = (url: string) =>
      render(
        <MemoryRouter initialEntries={[url]}>
          <Flujo />
        </MemoryRouter>,
      )

    it('abre el detalle de la orden que trae la URL', async () => {
      m.filas = [fila({ entidad: 'envasado', id: 'x', estado: 'cola', fabricacion_id: 'fab', producto: 'Lavandina', presentacion: '1 L', cantidad: 10, tanque_codigo: null })]
      montarEn('/panel?orden=envasado:x')
      await act(async () => {})
      expect(screen.getByRole('dialog', { name: /^Detalle de / })).toBeInTheDocument()
    })

    it('si la orden no está en el tablero no abre nada ni rompe', async () => {
      m.filas = [fila({ entidad: 'envasado', id: 'x', estado: 'cola', fabricacion_id: 'fab', presentacion: '1 L', cantidad: 10, tanque_codigo: null })]
      montarEn('/panel?orden=envasado:otra')
      await act(async () => {})
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('un aviso de etiquetado (etiquetado:<id>) abre el detalle de su orden si está en la línea', async () => {
      m.filas = [envasadoTerminado()]
      m.etiquetados = [etq()]
      montarEn('/panel?orden=etiquetado:q1')
      await act(async () => {})
      expect(screen.getByRole('dialog', { name: /^Detalle de / })).toBeInTheDocument()
    })

    it('un aviso de etiquetado cuya orden ya no está abre el etiquetado solo y limpia la URL', async () => {
      m.filas = []
      m.etiquetados = [etq()]
      render(
        <MemoryRouter initialEntries={['/panel?orden=etiquetado:q1']}>
          <Flujo />
          <Ubicacion />
        </MemoryRouter>,
      )
      await act(async () => {})
      expect(screen.getByRole('dialog', { name: 'Etiquetado de Lavandina' })).toBeInTheDocument()
      expect(screen.getByTestId('url')).not.toHaveTextContent('orden=')
    })

    it('un aviso de un etiquetado que ya no existe no abre nada', async () => {
      m.filas = []
      m.etiquetados = []
      montarEn('/panel?orden=etiquetado:q1')
      await act(async () => {})
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('«Falta etiquetado» de una orden que ya salió de la línea (otro día) abre su etiquetado (063)', async () => {
      m.filas = []
      m.etiquetados = [etq()]
      render(
        <MemoryRouter initialEntries={['/panel?orden=envasado:env1']}>
          <Flujo />
          <Ubicacion />
        </MemoryRouter>,
      )
      await act(async () => {})
      expect(screen.getByRole('dialog', { name: 'Etiquetado de Lavandina' })).toBeInTheDocument()
      expect(screen.getByTestId('url')).not.toHaveTextContent('orden=')
    })

    it('si la orden no está en el tablero, el parámetro se descarta de la URL', async () => {
      m.filas = [fila({ entidad: 'envasado', id: 'x', estado: 'cola', fabricacion_id: 'fab', presentacion: '1 L', cantidad: 10, tanque_codigo: null })]
      render(
        <MemoryRouter initialEntries={['/panel?orden=envasado:otra']}>
          <Flujo />
          <Ubicacion />
        </MemoryRouter>,
      )
      await act(async () => {})
      expect(screen.getByTestId('url')).toHaveTextContent('/panel')
      expect(screen.getByTestId('url')).not.toHaveTextContent('orden=')
    })
  })
})

describe('Flujo: envasados que se pasan del granel (036)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    m.borrarEnvasadosExcedidos.mockReset()
    m.recargar.mockReset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    m.alertas = []
  })
  const texto = 'Los envasados del lote 18 (Lavandina) suman 105 L y el granel es 100 L.'
  const armar = () => {
    const fab = fila({ id: 'FX', estado: 'para_envasar', litros: 100 })
    const e1 = fila({ entidad: 'envasado', id: 'EX1', estado: 'cola', fabricacion_id: 'FX', presentacion: '5 L', cantidad: 15, peso_presentacion: 5, tanque_codigo: 'T-01' })
    const e2 = fila({ entidad: 'envasado', id: 'EX2', estado: 'cola', fabricacion_id: 'FX', presentacion: '1 L', cantidad: 30, peso_presentacion: 1, tanque_codigo: 'T-01' })
    m.filas = [fab, e1, e2]
    m.alertas = [{ id: 'al', tipo: 'granel_excedido', entidad: 'fabricacion', entidad_id: 'FX', texto, creada: '2026-12-08T10:00:00Z', leida: false, pospuesta_hasta: null }]
  }

  it('el tanque (con sus envasados adentro) muestra «No coincide con el granel»', () => {
    armar()
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(within(screen.getByRole('article')).getByText('No coincide con el granel')).toBeInTheDocument()
  })

  it('sin alerta no hay chip', () => {
    armar()
    m.alertas = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.queryByText('No coincide con el granel')).not.toBeInTheDocument()
  })

  it('el detalle avisa y «Borrar envasados sin iniciar» confirma con la lista antes de borrar', async () => {
    armar()
    m.borrarEnvasadosExcedidos.mockResolvedValue({ ok: true, borrados: 2 })
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = screen.getAllByRole('article').find((a) => a.getAttribute('aria-label')?.includes('Lavandina') && !a.getAttribute('aria-label')?.includes('5 L') && !a.getAttribute('aria-label')?.includes('1 L'))!
    const dialogo = await abrir(tarjeta)
    expect(within(dialogo).getByText(texto)).toBeInTheDocument()
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Borrar envasados sin iniciar' })))
    expect(m.borrarEnvasadosExcedidos).not.toHaveBeenCalled()
    const confirmar = screen.getByRole('alertdialog', { name: 'Borrar envasados' })
    expect(within(confirmar).getByText('15 × 5 L')).toBeInTheDocument()
    expect(within(confirmar).getByText('30 × 1 L')).toBeInTheDocument()
    expect(within(confirmar).getByText('Total: 105 L')).toBeInTheDocument()
    await act(async () => fireEvent.click(within(confirmar).getByRole('button', { name: 'Borrar' })))
    expect(m.borrarEnvasadosExcedidos).toHaveBeenCalledWith({ entidad: 'fabricacion', id: 'FX' })
    expect(screen.getByText('Se borraron 2 envasados. Cargá el envasado correcto.')).toBeInTheDocument()
    expect(m.recargar).toHaveBeenCalled()
  })

  it('la encargada también borra, firmando ella; el aviso le pide avisar al administrador', async () => {
    armar()
    m.borrarEnvasadosExcedidos.mockResolvedValue({ ok: true, borrados: 2 })
    render(
      <MemoryRouter>
        <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta Sol' }, olvidar: vi.fn() }}>
          <Flujo />
        </ModoPanelProvider>
      </MemoryRouter>,
    )
    const tarjeta = screen.getByRole('article', { name: 'Lavandina · 100 L' })
    await act(async () => fireEvent.click(within(tarjeta).getByRole('button', { name: 'Ver detalle de Lavandina · 100 L' })))
    const dialogo = screen.getByRole('dialog', { name: 'Detalle de Lavandina · 100 L' })
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Borrar envasados sin iniciar' })))
    await act(async () => fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Borrar envasados' })).getByRole('button', { name: 'Borrar' })))
    expect(m.borrarEnvasadosExcedidos).toHaveBeenCalledWith({ entidad: 'fabricacion', id: 'FX', registra: 'E4' })
    expect(screen.getByText('Se borraron 2 envasados. Avisá a un administrador para cargar el correcto.')).toBeInTheDocument()
  })

  it('si falla, el motivo queda a la vista', async () => {
    armar()
    m.borrarEnvasadosExcedidos.mockResolvedValue({ ok: false, codigo: 'SIN_EXCESO', texto: 'Ya está corregido.' })
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tarjeta = screen.getByRole('article', { name: 'Lavandina · 100 L' })
    await act(async () => fireEvent.click(within(tarjeta).getByRole('button', { name: 'Ver detalle de Lavandina · 100 L' })))
    const dialogo = screen.getByRole('dialog', { name: 'Detalle de Lavandina · 100 L' })
    await act(async () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Borrar envasados sin iniciar' })))
    await act(async () => fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Borrar envasados' })).getByRole('button', { name: 'Borrar' })))
    expect(screen.getByText('Ya está corregido.')).toBeInTheDocument()
  })
})

describe('Flujo: una tarjeta por lote', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    m.alertas = []
  })
  // envasados cargados antes de que termine la fabricación: van sueltos (en lote) hasta que el tanque esté listo
  const lote = (estados: FilaFlujo['estado'][], fabEstado: FilaFlujo['estado'] = 'fabricando') => {
    const fab = fila({ id: 'FL', estado: fabEstado, lote: '135', producto: 'Pino', litros: 2000 })
    const envs = estados.map((estado, i) =>
      fila({ entidad: 'envasado', id: `VL${i}`, estado, fabricacion_id: 'FL', producto: 'Pino', lote: '135', descripcion: `Pino x ${i + 1} L`, cantidad: 10, presentacion: `${i + 1} L`, peso_presentacion: i + 1 }),
    )
    return [fab, ...envs]
  }

  it('3 envasados del mismo lote: una sola tarjeta y la estación sigue contando 3', () => {
    m.filas = lote(['cola', 'cola', 'cola'])
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getAllByRole('article', { name: 'Lote 135 · Pino' })).toHaveLength(1)
    expect(screen.queryByRole('article', { name: 'Pino x 1 L · 10' })).not.toBeInTheDocument()
    expect(document.querySelector('.estacion-envasado .estacion-n')).toHaveTextContent('3')
  })

  it('?orden= de un miembro abre el detalle del lote', () => {
    m.filas = lote(['cola', 'cola'])
    render(<MemoryRouter initialEntries={['/panel?orden=envasado:VL1']}><Flujo /></MemoryRouter>)
    expect(screen.getByRole('dialog', { name: /^Detalle del Lote 135/ })).toBeInTheDocument()
  })

  it('con exceso de granel la tarjeta del lote lleva el chip y su detalle ofrece borrar', async () => {
    m.filas = lote(['cola', 'cola'])
    m.alertas = [{ id: 'al', tipo: 'granel_excedido', entidad: 'fabricacion', entidad_id: 'FL', texto: 'se pasa', creada: '2026-12-08T10:00:00Z', leida: false, pospuesta_hasta: null }]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const t = screen.getByRole('article', { name: 'Lote 135 · Pino' })
    expect(within(t).getByText('No coincide con el granel')).toBeInTheDocument()
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: /^Ver detalle de Lote/ })))
    expect(screen.getByRole('button', { name: 'Borrar envasados sin iniciar' })).toBeInTheDocument()
  })

  it('cuando la fabricación termina, el lote pasa a ir dentro de su tanque', () => {
    m.filas = lote(['cola', 'cola'])
    const v = render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getAllByRole('article', { name: 'Lote 135 · Pino' })).toHaveLength(1)
    m.filas = lote(['cola', 'activo'], 'para_envasar')
    v.rerender(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.queryByRole('article', { name: 'Lote 135 · Pino' })).not.toBeInTheDocument()
    const tanque = within(columna('Envasado')).getByRole('article')
    expect(within(tanque).getAllByRole('listitem')).toHaveLength(2)
  })
})

describe('Flujo por lote: arreglos de la revisión', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => vi.unstubAllGlobals())
  const lote = (estados: FilaFlujo['estado'][], fabEstado: FilaFlujo['estado'] = 'fabricando') => [
    fila({ id: 'FR', estado: fabEstado, lote: '200', producto: 'Pino', litros: 2000 }),
    ...estados.map((estado, i) =>
      fila({ entidad: 'envasado', id: `VR${i}`, estado, fabricacion_id: 'FR', producto: 'Pino', lote: '200', descripcion: `Pino x ${i + 1} L`, cantidad: 10, presentacion: `${i + 1} L`, peso_presentacion: i + 1, fin: estado === 'finalizado' ? new Date().toISOString() : null }),
    ),
  ]

  const etqDe = (origen: string, estado = 'activo') => ({
    id: `q-${origen}`, estado, origen_entidad: 'envasado', origen_id: origen, etiqueta: 'Pino · 1 L', producto: 'Pino', color: null,
    presentacion: '1 L', lote: '200', cantidad: 10, hecho: 0, inicio: null, fin: null, created_at: '2026-12-18T09:00:00Z',
    min_efectivos: null, corriendo: false, operarias: [], asignadas: [], participaciones: [],
  })

  it('la tarjeta del lote marca «Falta etiquetado» en el envasado terminado sin etiquetar (063)', () => {
    m.filas = lote(['finalizado', 'cola'])
    m.etiquetados = [etqDe('VR0'), etqDe('VR1', 'cola')]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const t = screen.getByRole('article', { name: 'Lote 200 · Pino' })
    const items = within(t).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Falta etiquetado')
    expect(items[1]).not.toHaveTextContent('Falta etiquetado')
    m.etiquetados = []
  })

  it('el tanque marca «Falta etiquetado» en su envasado terminado sin etiquetar (063)', () => {
    m.filas = lote(['finalizado', 'activo'], 'para_envasar')
    m.etiquetados = [etqDe('VR0'), etqDe('VR1', 'cola')]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const tanque = within(columna('Envasado')).getByRole('article')
    const conAviso = within(tanque).getAllByRole('listitem').filter((li) => li.textContent?.includes('Falta etiquetado'))
    expect(conAviso).toHaveLength(1)
    expect(conAviso[0]).toHaveTextContent('Pino x 1 L')
    m.etiquetados = []
  })

  it('«Últimas terminadas» cuenta cada orden terminada, aunque vayan juntas en una tarjeta', () => {
    m.filas = lote(['finalizado', 'finalizado', 'finalizado'], 'para_envasar')
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    const panel = screen.getByRole('region', { name: 'Últimas terminadas' })
    expect(within(panel).getByText('3', { selector: '.hoy-contador' })).toBeInTheDocument()
  })

  it('el detalle del lote sigue abierto cuando el lote cambia de columna', async () => {
    m.filas = lote(['cola', 'cola'])
    const v = render(<MemoryRouter><Flujo /></MemoryRouter>)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Ver detalle de Lote 200 · Pino' })))
    expect(screen.getByRole('dialog', { name: 'Detalle del Lote 200 · Pino' })).toBeInTheDocument()
    m.filas = lote(['activo', 'cola'])
    v.rerender(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByRole('dialog', { name: 'Detalle del Lote 200 · Pino' })).toBeInTheDocument()
  })
})

describe('Flujo: liberación (037)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    m.alertas = []
  })
  const liberar = { id: 'al', tipo: 'liberar', entidad: 'fabricacion', entidad_id: 'FC', texto: 'lista', creada: '2026-12-08T10:00:00Z', leida: false, pospuesta_hasta: null }

  it('con la alerta «liberar» la tarjeta muestra «Falta firma de liberación»', () => {
    m.filas = [fila({ id: 'FC', estado: 'en_control', corriendo: false, control_intento: 1 })]
    m.alertas = [liberar]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByText('Falta firma de liberación')).toBeInTheDocument()
  })

  it('?liberar=1 abre directo el diálogo de liberación', async () => {
    m.filas = [fila({ id: 'FC', estado: 'en_control', corriendo: false, control_intento: 1 })]
    await act(async () => render(<MemoryRouter initialEntries={['/panel?orden=fabricacion:FC&liberar=1']}><Flujo /></MemoryRouter>))
    expect(screen.getByRole('dialog', { name: 'Parámetros de liberación' })).toBeInTheDocument()
  })

  it('la encargada también abre la liberación desde el detalle', async () => {
    m.filas = [fila({ id: 'FC', estado: 'en_control', corriendo: false, control_intento: 1 })]
    render(
      <MemoryRouter>
        <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta Sol' }, olvidar: vi.fn() }}>
          <Flujo />
        </ModoPanelProvider>
      </MemoryRouter>,
    )
    const d = await abrir(screen.getByRole('article'))
    expect(within(d).getByRole('button', { name: 'Parámetros de liberación' })).toBeInTheDocument()
  })
})

describe('Flujo: pallets pendientes (039)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    m.pallets = []
  })
  const pallet = (entidad_id: string, unidades: number) => ({ id: `p-${entidad_id}-${unidades}`, entidad: 'envasado', entidad_id, numero: 1, unidades, retirado_at: null })

  it('la tarjeta de una orden con pallets pendientes muestra las unidades', () => {
    m.filas = [fila({ entidad: 'envasado', id: 'VP', estado: 'activo', fabricacion_id: 'FP', presentacion: '5 L', cantidad: 300, producto_tipo: 'liquido' })]
    m.pallets = [pallet('VP', 120), pallet('VP', 100)]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(screen.getByText('220 u')).toBeInTheDocument()
  })

  it('sin pendientes no hay indicador', () => {
    m.filas = [fila({ entidad: 'envasado', id: 'VP', estado: 'activo', fabricacion_id: 'FP', presentacion: '5 L', cantidad: 300 })]
    m.pallets = []
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(document.querySelector('.bp-chico')).toBeNull()
  })

  it('la tarjeta de un lote suma los pallets de sus envasados', () => {
    m.filas = [
      fila({ entidad: 'envasado', id: 'V1', estado: 'activo', fabricacion_id: 'FL', producto: 'Pino', lote: '7', presentacion: '1 L', cantidad: 10 }),
      fila({ entidad: 'envasado', id: 'V2', estado: 'activo', fabricacion_id: 'FL', producto: 'Pino', lote: '7', presentacion: '5 L', cantidad: 10 }),
    ]
    m.pallets = [pallet('V1', 50), pallet('V2', 30)]
    render(<MemoryRouter><Flujo /></MemoryRouter>)
    expect(within(screen.getByRole('article', { name: 'Lote 7 · Pino' })).getByText('80 u')).toBeInTheDocument()
  })
})

