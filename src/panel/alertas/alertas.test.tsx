import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ModoPanelProvider } from '../modo'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { separarAlertas, type Alerta } from '../../domain/alertas'
import { Alertas } from './Alertas'
import { useAvisoSonoro } from './useAvisoSonoro'

const m = vi.hoisted(() => ({ posponer: vi.fn(), marcarLeida: vi.fn(), sonar: vi.fn(), activado: true }))

vi.mock('./datosAlertas', () => ({ posponerAlerta: m.posponer, marcarLeida: m.marcarLeida }))
vi.mock('./sonido', () => ({
  sonarAlerta: m.sonar,
  sonidoActivado: () => m.activado,
  guardarSonido: vi.fn(),
}))

const alerta = (over: Partial<Alerta> = {}): Alerta => ({
  id: 'A1',
  tipo: 'exceso_9h',
  entidad: 'fabricacion',
  entidad_id: 'F1',
  texto: 'Fabricación de Lavandina en T-03 lleva más de 9 horas.',
  creada: '2026-10-15T10:00:00Z',
  leida: false,
  pospuesta_hasta: null,
  ...over,
})

const AHORA = new Date('2026-10-15T15:00:00Z')

describe('separarAlertas', () => {
  it('una pospuesta vencida vuelve a activas', () => {
    const r = separarAlertas(
      [alerta({ id: 'a', pospuesta_hasta: '2026-10-15T14:00:00Z' }), alerta({ id: 'b', pospuesta_hasta: '2026-10-15T16:00:00Z' }), alerta({ id: 'c', leida: true })],
      AHORA,
    )
    expect(r.activas.map((a) => a.id)).toEqual(['a'])
    expect(r.pospuestas.map((a) => a.id)).toEqual(['b'])
    expect(r.leidas.map((a) => a.id)).toEqual(['c'])
  })
})

describe('Alertas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(AHORA)
    m.posponer.mockReset().mockResolvedValue({ error: null })
  })
  afterEach(() => vi.useRealTimers())

  it('posponer 4 horas guarda ahora + 4 h y la pasa a pospuestas', async () => {
    const recargar = vi.fn()
    const { rerender } = render(
      <MemoryRouter>
        <Alertas todas={[alerta()]} recargar={recargar} />
      </MemoryRouter>,
    )
    const activas = screen.getByRole('region', { name: 'Activas' })
    await act(async () => fireEvent.click(within(activas).getByRole('button', { name: 'Posponer 4 horas' })))
    expect(m.posponer).toHaveBeenCalledWith('A1', '2026-10-15T19:00:00.000Z')
    expect(recargar).toHaveBeenCalled()
    rerender(
      <MemoryRouter>
        <Alertas todas={[alerta({ pospuesta_hasta: '2026-10-15T19:00:00.000Z' })]} recargar={recargar} />
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('region', { name: 'Pospuestas y leídas' })).getByText(/más de 9 horas/)).toBeInTheDocument()
  })
})

const Ubicacion = () => {
  const l = useLocation()
  return <p data-testid="ubicacion">{l.pathname + l.search}</p>
}
const montarModo = (todas: Alerta[], modo: 'admin' | 'encargada', base: string) =>
  render(
    <MemoryRouter initialEntries={[`${base}/alertas`]}>
      <ModoPanelProvider
        valor={modo === 'admin' ? { modo: 'admin' } : { modo: 'encargada', encargada: { empleado_id: 'E1', nombre: 'Marta Sol' }, olvidar: vi.fn() }}
      >
        <Routes>
          <Route path={`${base}/alertas`} element={<Alertas todas={todas} recargar={vi.fn()} base={base} />} />
          <Route path={base} element={<Ubicacion />} />
        </Routes>
      </ModoPanelProvider>
    </MemoryRouter>,
  )
const sinOperaria = (over: Partial<Alerta> = {}) =>
  alerta({ id: 'S1', tipo: 'sin_operaria', entidad: 'envasado', entidad_id: 'E9', texto: 'Envasado de Lavandina sin operaria.', ...over })

describe('Alertas sin_operaria y modo encargada', () => {
  it('sin_operaria: «Asignar» navega a <base>?orden=envasado:<id> y muestra la etiqueta', () => {
    montarModo([sinOperaria()], 'admin', '/panel')
    expect(screen.getByText('Sin operaria')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/panel?orden=envasado:E9')
  })

  it('sin_operaria de un fraccionado arma la orden con su entidad', () => {
    montarModo([sinOperaria({ entidad: 'fraccionado', entidad_id: 'Z1' })], 'encargada', '/encargada')
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/encargada?orden=fraccionado:Z1')
  })

  it('operaria_libre: «Ir a la orden» abre la orden y muestra la etiqueta', () => {
    montarModo([sinOperaria({ id: 'L1', tipo: 'operaria_libre', texto: 'Ana quedó libre: puede iniciar Envasado Lavandina 5 L.' })], 'admin', '/panel')
    expect(screen.getByText('Operaria libre')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ir a la orden' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/panel?orden=envasado:E9')
  })

  it('tanque_libre (061): «Ir a la orden» abre la fabricación que puede iniciar', () => {
    montarModo(
      [sinOperaria({ id: 'TL1', tipo: 'tanque_libre', entidad: 'fabricacion', entidad_id: 'F7', texto: 'T-3 quedó libre: podés iniciar Lavandina (lote 17702).' })],
      'admin',
      '/panel',
    )
    expect(screen.getByText('Tanque libre')).toBeInTheDocument()
    expect(screen.getByText('T-3 quedó libre: podés iniciar Lavandina (lote 17702).')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ir a la orden' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/panel?orden=fabricacion:F7')
  })

  it('falta_envasado no ofrece Asignar', () => {
    montarModo([alerta({ tipo: 'falta_envasado', entidad: 'fabricacion' })], 'admin', '/panel')
    expect(screen.queryByRole('button', { name: 'Asignar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver en el flujo' })).toBeInTheDocument()
  })

  it('la encargada no ve Marcar leída ni Posponer pero sí Asignar', () => {
    montarModo([sinOperaria()], 'encargada', '/encargada')
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Marcar leída' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Posponer/ })).not.toBeInTheDocument()
  })

  it('falta_envasado para la encargada: nota de solo lectura y sin acciones de edición', () => {
    montarModo([alerta({ tipo: 'falta_envasado', entidad: 'fabricacion' })], 'encargada', '/encargada')
    expect(screen.getByText('Avisá a un administrador')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Marcar leída' })).not.toBeInTheDocument()
  })

  it('granel_excedido: etiqueta y «Corregir» abre la fabricación en el flujo (también la encargada)', () => {
    montarModo([alerta({ tipo: 'granel_excedido', entidad: 'fabricacion', entidad_id: 'F7' })], 'encargada', '/encargada')
    expect(screen.getByText('No coincide con el granel')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/encargada?orden=fabricacion:F7')
  })
})

describe('Alertas: falta firma de liberación (037, 040)', () => {
  it('«Liberar» abre la fabricación con el diálogo de liberación', () => {
    montarModo([alerta({ tipo: 'liberar', entidad: 'fabricacion', entidad_id: 'F8' })], 'encargada', '/encargada')
    expect(screen.getByText('Falta firma de liberación')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Liberar' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/encargada?orden=fabricacion:F8&liberar=1')
  })
})

describe('Alertas: falta etiquetado (063)', () => {
  it('«Ir a la orden» abre el envasado en el flujo', () => {
    montarModo([alerta({ tipo: 'falta_etiquetado', entidad: 'envasado', entidad_id: 'V7' })], 'encargada', '/encargada')
    expect(screen.getByText('Falta etiquetado')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ir a la orden' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/encargada?orden=envasado:V7')
    expect(screen.getByTestId('ubicacion')).not.toHaveTextContent('liberar')
  })
})

describe('Alertas: pallet disponible (039)', () => {
  it('«Ver pallets» abre la orden en el flujo', () => {
    montarModo([alerta({ tipo: 'pallet', entidad: 'envasado', entidad_id: 'V9' })], 'encargada', '/encargada')
    expect(screen.getByText('Pallet disponible')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver pallets' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/encargada?orden=envasado:V9')
  })
})

describe('useAvisoSonoro', () => {
  beforeEach(() => {
    m.sonar.mockReset()
    m.activado = true
  })

  it('no suena con las alertas que ya estaban al cargar; suena una vez con una nueva', () => {
    // como en la app: primero lista vacía sin cargar, después llega la carga inicial
    const { rerender } = renderHook(({ ids, listo }) => useAvisoSonoro(ids, listo), {
      initialProps: { ids: [] as string[], listo: false },
    })
    rerender({ ids: ['a', 'b'], listo: true })
    expect(m.sonar).not.toHaveBeenCalled()
    rerender({ ids: ['a', 'b', 'c'], listo: true })
    expect(m.sonar).toHaveBeenCalledTimes(1)
    rerender({ ids: ['a', 'b', 'c'], listo: true })
    expect(m.sonar).toHaveBeenCalledTimes(1)
  })

  it('con el sonido apagado no suena', () => {
    m.activado = false
    const { rerender } = renderHook(({ ids }) => useAvisoSonoro(ids, true), { initialProps: { ids: [] as string[] } })
    rerender({ ids: ['x'] })
    expect(m.sonar).not.toHaveBeenCalled()
  })
})
