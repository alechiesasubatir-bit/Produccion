import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PanelApp } from './PanelApp'

// las pestañas de arriba (en el celular hay además una barra abajo con las mismas secciones)
const pestanas = () => within(screen.getByRole('navigation', { name: 'Secciones del panel' }))

vi.mock('./Flujo', () => ({ Flujo: () => <p>vista flujo</p> }))
vi.mock('./Tanques', () => ({ Tanques: () => <p>vista tanques</p> }))
vi.mock('./config/Configuracion', () => ({ Configuracion: () => <p>vista configuración</p> }))
vi.mock('./monitor/Monitor', () => ({ Monitor: ({ salir }: { salir: string }) => <p>vista monitor (salir a {salir})</p> }))
vi.mock('../planta/PlantaApp', () => ({
  PlantaApp: ({ embebida }: { embebida?: boolean }) => <p>vista planta{embebida ? ' embebida' : ''}</p>,
}))
vi.mock('../demo/BarraDemo', () => ({ BarraDemo: () => <p>controles de la demo</p> }))
vi.mock('./alertas/useAlertas', () => ({ useAlertas: () => ({ todas: [], activas: [{ id: 'a' }, { id: 'b' }], recargar: vi.fn() }) }))
vi.mock('./alertas/useAvisoSonoro', () => ({ useAvisoSonoro: () => {} }))
const pausa = vi.hoisted(() => ({ abierta: null as { id: string; inicio: string } | null }))
vi.mock('./datosPausaGeneral', () => ({ usePausaGeneralEnVivo: () => ({ pausa: pausa.abierta, recargar: () => {} }) }))
vi.mock('./PausaGeneral', async (original) => ({
  ...(await original<typeof import('./PausaGeneral')>()),
  BotonPausaGeneral: ({ pausa: p }: { pausa: unknown }) => <button type="button">{p ? 'Arranque' : 'Pausa General'}</button>,
}))
const drive = vi.hoisted(() => ({ tomar: vi.fn(async () => null) }))
vi.mock('./drive/datosDrive', () => ({ tomar: drive.tomar, bytesDe: vi.fn(), subir: vi.fn(), listo: vi.fn(), fallo: vi.fn() }))
vi.mock('../auth/useSesion', () => ({ useSesion: () => ({ usuario: { email: 'enc@x.uy' } }), salir: vi.fn() }))

function montar(ruta: string) {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/panel/*" element={<PanelApp />} />
        <Route path="/demo/*" element={<PanelApp base="/demo" demo />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PanelApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    pausa.abierta = null
    drive.tomar.mockClear()
  })

  it('en el panel toma pendientes de Drive al abrir', async () => {
    montar('/panel')
    await act(async () => {})
    expect(drive.tomar).toHaveBeenCalled()
  })

  it('en demo no toma pendientes de Drive', async () => {
    montar('/demo')
    await act(async () => {})
    expect(drive.tomar).not.toHaveBeenCalled()
  })

  it('muestra la vista de la ruta y marca su pestaña', () => {
    montar('/panel/tanques')
    expect(screen.getByText('vista tanques')).toBeInTheDocument()
    expect(pestanas().getByRole('link', { name: 'Planta' })).toHaveAttribute('aria-current', 'page')
    expect(pestanas().getByRole('link', { name: 'Flujo' })).not.toHaveAttribute('aria-current')
  })

  it('en /panel muestra el flujo', () => {
    montar('/panel')
    expect(screen.getByText('vista flujo')).toBeInTheDocument()
  })

  it('sin red muestra la banda', async () => {
    montar('/panel')
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.getByText(/Sin conexión/)).toBeInTheDocument()
  })

  it('la pestaña Alertas muestra cuántas hay activas', () => {
    montar('/panel')
    expect(pestanas().getByRole('link', { name: /Alertas/ })).toHaveTextContent('2')
  })

  it('se llama Control de Producción', () => {
    montar('/panel')
    expect(screen.getByText('Control de Producción')).toBeInTheDocument()
  })

  it('después de Configuración vienen Monitor, Tablet y DEMO; DEMO abre la demo en otra pestaña', () => {
    montar('/panel')
    const nombres = pestanas().getAllByRole('link').map((l) => l.textContent)
    expect(nombres.slice(-4)).toEqual(['Configuración', 'Monitor', 'Tablet', 'DEMO'])
    const demo = pestanas().getByRole('link', { name: 'DEMO' })
    expect(demo).toHaveAttribute('href', '/demo')
    expect(demo).toHaveAttribute('target', '_blank')
  })

  it('en /panel/monitor muestra el monitor, que vuelve al panel', () => {
    montar('/panel/monitor')
    expect(screen.getByText('vista monitor (salir a /panel)')).toBeInTheDocument()
  })

  it('en /panel/tablet muestra la app de la tablet embebida, con datos reales', () => {
    montar('/panel/tablet')
    expect(screen.getByText('vista planta embebida')).toBeInTheDocument()
    expect(screen.getByText(/Vista real de la tablet/)).toBeInTheDocument()
    expect(pestanas().getByRole('link', { name: 'Tablet' })).toHaveAttribute('aria-current', 'page')
  })

  it('en la demo: solo Flujo, Planta, KPIs, Monitor y Tablet, con los controles de la demo y sin usuario', () => {
    montar('/demo/tanques')
    expect(screen.getByText('vista tanques')).toBeInTheDocument()
    expect(pestanas().getAllByRole('link').map((l) => l.textContent)).toEqual(['Flujo', 'Planta', 'KPIs', 'Monitor', 'Tablet'])
    expect(pestanas().getByRole('link', { name: 'Planta' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('controles de la demo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salir' })).not.toBeInTheDocument()
  })

  it('con pausa general abierta muestra la franja y el botón Arranque', () => {
    pausa.abierta = { id: 'p1', inicio: '2026-11-16T21:30:00Z' }
    montar('/panel')
    expect(screen.getByRole('status')).toHaveTextContent('Planta en pausa general desde 18:30')
    expect(screen.getByRole('button', { name: 'Arranque' })).toBeInTheDocument()
  })

  it('sin pausa no hay franja; el botón Pausa General está también en la demo', () => {
    montar('/demo')
    expect(screen.queryByText(/Planta en pausa general/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pausa General' })).toBeInTheDocument()
  })
})
