import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../../domain/flujo'
import type { EstadoTanqueFila } from '../../pages/ParedTanques'
import { Monitor } from './Monitor'

const m = vi.hoisted(() => ({ pausa: null as { id: string; inicio: string } | null, flujo: [] as unknown[], tanques: [] as unknown[], canales: {} as Record<string, string[]>, pallets: [] as unknown[], etiquetados: [] as unknown[] }))

vi.mock('../datosPausaGeneral', () => ({ usePausaGeneral: () => m.pausa }))
vi.mock('../../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../../lib/useRealtime', () => ({
  useRealtime: (tabla: string, _cargar: unknown, canales: string[]) => ({
    ...(m.canales[tabla] = canales, {}),
    datos: tabla === 'v_flujo' ? m.flujo : tabla === 'v_tanque_estado' ? m.tanques : tabla === 'pallets' ? m.pallets : tabla === 'v_etiquetados' ? m.etiquetados : [{ empleado_id: 'E1', nombre: 'Laura Paz' }],
    cargado: true,
    conectado: true,
    enVivo: true,
    error: null,
    recargar: vi.fn(),
  }),
}))

let n = 0
function fila(over: Partial<FilaFlujo> = {}): FilaFlujo {
  n += 1
  return {
    entidad: 'fabricacion', id: `f${n}`, estado: 'fabricando', producto: 'Lavandina', color: '#facc15', producto_tipo: null, operarias: [], etiqueta: null, control_intento: null, control_rechazo: null, lote_doc: null, granel_id: null, origen: null, peso_presentacion: null, orden_cola: null, prioritaria: false, tanque_ocupado: false, vencimiento: null, asignadas: [], tanque_codigo: 'T-01',
    presentacion: null, cantidad: null, litros: 900, lote: `L-${n}`, descripcion: null, operaria_1: 'E1', operaria_2: null,
    listo: true, inicio: '2026-10-21T12:00:00Z', min_efectivos: 12, corriendo: true, created_at: `2026-10-21T10:${String(n).padStart(2, '0')}:00Z`,
    fin: null, fabricacion_id: null, litros_restantes: 900, ...over,
  }
}

function tanque(over: Partial<EstadoTanqueFila>): EstadoTanqueFila {
  return {
    tanque_id: 't1', codigo: 'T-01', capacidad_l: 2000, orden: 1, estado: 'fabricando', fabricacion_id: 'f1', producto_id: 'p1',
    producto: 'Lavandina', color: '#facc15', litros: 900, litros_restantes: 900, envasado_id: null, operaria_id: null, inicio: null, producto_tipo: null, ...over,
  }
}

const montar = () =>
  render(
    <MemoryRouter>
      <Monitor salir="/panel" />
    </MemoryRouter>,
  )

describe('Monitor (TV)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    m.pausa = null
  })

  it('con la planta en pausa general muestra la franja; sin pausa, no', () => {
    m.flujo = []
    m.tanques = []
    const v = montar()
    expect(screen.queryByText(/Planta en pausa general/)).not.toBeInTheDocument()
    v.unmount()
    m.pausa = { id: 'P1', inicio: '2026-11-16T15:30:00Z' }
    montar()
    expect(screen.getByText('Planta en pausa general desde 12:30')).toBeInTheDocument()
  })

  it('la tarjeta de una orden en cola muestra el chip «Espera a…»', () => {
    m.flujo = [fila({ estado: 'cola', corriendo: false, asignadas: [{ empleado_id: 'E1', nombre: 'Ana', ocupada_en: null }] })]
    m.tanques = []
    montar()
    expect(screen.getByText('Lista: Ana libre')).toHaveClass('chip-espera', 'lista')
  })

  it('la tarjeta de una orden ya iniciada también muestra el chip «Espera a…»', () => {
    m.flujo = [fila({ estado: 'activo', asignadas: [{ empleado_id: 'E1', nombre: 'Ana', ocupada_en: 'Envasado T-03' }] })]
    m.tanques = []
    montar()
    expect(screen.getByText('Espera a: Ana (en Envasado T-03)')).toHaveClass('chip-espera')
  })

  it('muestra las columnas sin botones de acción, sin la fila de estaciones ni Terminadas', () => {
    m.flujo = [
      fila({}),
      fila({ estado: 'cola', corriendo: false, min_efectivos: null, inicio: null }),
      fila({ estado: 'finalizada', corriendo: false, litros: 900, fin: '2026-11-30T15:00:00Z' }),
    ]
    m.tanques = []
    montar()
    for (const nombre of ['Cola', 'Tanques', 'Envasado', 'Fraccionado']) expect(screen.getByRole('region', { name: nombre })).toBeInTheDocument()
    const fabricando = screen.getByRole('region', { name: 'Tanques' })
    expect(within(fabricando).getByRole('article', { name: 'Lavandina · 900 L' })).toBeInTheDocument()
    expect(within(fabricando).getByText('Laura Paz')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Terminadas hoy', hidden: true })).not.toBeInTheDocument()
    expect(screen.queryByText(/L esperando/)).not.toBeInTheDocument()
    expect(screen.queryByText('1 · Cola')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pausar|Iniciar|Finalizar|Cancelar/ })).not.toBeInTheDocument()
  })

  it('los tanques listos van a Envasado, cada columna con su límite', () => {
    m.flujo = [
      ...Array.from({ length: 8 }, () => fila({})),
      ...Array.from({ length: 7 }, () => fila({ estado: 'para_envasar', corriendo: false })),
    ]
    montar()
    expect(within(screen.getByRole('region', { name: 'Tanques' })).getAllByRole('article')).toHaveLength(6)
    expect(within(screen.getByRole('region', { name: 'Envasado' })).getAllByRole('article')).toHaveLength(6)
    expect(screen.getByText('+2 más')).toBeInTheDocument()
    expect(screen.getByText('+1 más')).toBeInTheDocument()
  })

  it('con muchas tarjetas en una columna muestra las primeras y cuántas más hay', () => {
    m.flujo = Array.from({ length: 11 }, () => fila({ estado: 'cola', corriendo: false, inicio: null, min_efectivos: null }))
    montar()
    const cola = screen.getByRole('region', { name: 'Cola' })
    expect(within(cola).getAllByRole('article')).toHaveLength(6)
    expect(within(cola).getByText('+5 más')).toBeInTheDocument()
  })

  it('escucha los cambios de participaciones para ver el equipo al día', () => {
    m.flujo = []
    montar()
    expect(m.canales.v_flujo).toContain('participaciones')
  })

  it('escucha los cambios de asignaciones para ver las esperas al día', () => {
    m.flujo = []
    montar()
    expect(m.canales.v_flujo).toContain('asignaciones')
  })

  it('una fabricación en control muestra el chip y ningún botón, y escucha los controles', () => {
    m.flujo = [fila({ estado: 'en_control', control_intento: 1 })]
    m.tanques = [tanque({ estado: 'en_control' })]
    montar()
    const fabricando = screen.getByRole('region', { name: 'Tanques' })
    expect(within(fabricando).getByText('En liberación')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Parámetros de liberación' })).not.toBeInTheDocument()
    expect(m.canales.v_flujo).toContain('controles')
    // sin la tira de tanques abajo: las columnas usan todo el alto
    expect(screen.queryByRole('list', { name: 'Tanques' })).not.toBeInTheDocument()
  })

  it('tiene los contadores, la hora y se puede salir o pasar a pantalla completa', async () => {
    m.flujo = [fila({})]
    const pantallaCompleta = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = pantallaCompleta
    montar()
    expect(screen.getByText('fabricando')).toBeInTheDocument()
    expect(screen.getByRole('timer', { name: 'Hora' })).toHaveTextContent(/^\d{2}:\d{2}$/)
    expect(screen.getByRole('link', { name: 'Salir del monitor' })).toHaveAttribute('href', '/panel')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' })))
    expect(pantallaCompleta).toHaveBeenCalled()
  })
})

describe('Monitor: tanque listo con sus envasados', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('los envasados de la fabricación van dentro de su tanque, sin botones para abrir', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    m.tanques = []
    m.flujo = [
      fila({ id: 'F9', estado: 'para_envasar', lote: '135', producto: 'Pino', litros: 900, litros_restantes: 600 }),
      fila({ entidad: 'envasado', id: 'V1', estado: 'activo', fabricacion_id: 'F9', producto: 'Pino', lote: '135', descripcion: 'Pino x 10 L', cantidad: 135 }),
      fila({ entidad: 'envasado', id: 'V2', estado: 'cola', fabricacion_id: 'F9', producto: 'Pino', lote: '135', descripcion: 'Pino x 5 L', cantidad: 40 }),
    ]
    montar()
    const tanque = within(screen.getByRole('region', { name: 'Envasado' })).getByRole('article')
    expect(tanque).toHaveTextContent('Quedan 600 L de 900')
    expect(within(tanque).getByText('Pino x 10 L · 135')).toBeInTheDocument()
    expect(within(tanque).getByText('Pino x 5 L · 40')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^Ver detalle de / })).not.toBeInTheDocument()
  })
})

describe('Monitor: pallets pendientes (039)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    m.pallets = []
  })
  it('muestra las unidades pendientes, sin botón', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    m.tanques = []
    m.flujo = [fila({ entidad: 'envasado', id: 'VM', estado: 'activo', fabricacion_id: 'F1', presentacion: '5 L', cantidad: 100 })]
    m.pallets = [{ id: 'p1', entidad: 'envasado', entidad_id: 'VM', numero: 1, unidades: 60, retirado_at: null }]
    montar()
    expect(screen.getByText('60 u')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pallet disponible' })).toBeNull()
  })
})


const etq = (over: Record<string, unknown> = {}) => ({
  id: 'q1', estado: 'activo', origen_entidad: 'envasado', origen_id: 'VM', etiqueta: 'Frente', producto: 'Limpiador Pino', color: null, presentacion: '5 L', lote: '135',
  cantidad: 100, hecho: 40, inicio: null, fin: null, created_at: '2026-12-18T10:00:00Z', min_efectivos: null, corriendo: true,
  operarias: [{ empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-12-18T10:00:00Z' }], asignadas: [], participaciones: [], ...over,
})

describe('Monitor: franja Etiquetando', () => {
  afterEach(() => {
    m.etiquetados = []
  })
  it('muestra producto, operarias y avance de cada etiquetado en curso', () => {
    m.tanques = []
    m.flujo = []
    m.etiquetados = [etq(), etq({ id: 'q2', estado: 'cola', producto: 'Cloro' }), etq({ id: 'q3', estado: 'pausado', corriendo: false, producto: 'Soda' })]
    montar()
    const f = screen.getByRole('region', { name: 'Etiquetando' })
    expect(within(f).getByText('Limpiador Pino · 5 L')).toBeInTheDocument()
    expect(within(f).getByText('Laura Paz')).toBeInTheDocument()
    expect(within(f).getByText('40 / 100')).toBeInTheDocument()
    expect(within(f).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
    expect(within(f).queryByText(/Cloro/)).toBeNull()
    // pausado no se está etiquetando: la TV no lo muestra en la franja
    expect(within(f).queryByText(/Soda/)).toBeNull()
  })
  it('sin etiquetados en curso no hay franja', () => {
    m.tanques = []
    m.flujo = []
    m.etiquetados = [etq({ estado: 'cola' }), etq({ id: 'q3', estado: 'pausado', corriendo: false })]
    montar()
    expect(screen.queryByRole('region', { name: 'Etiquetando' })).toBeNull()
  })
})
