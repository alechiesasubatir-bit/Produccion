import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etiquetado } from '../domain/etiquetado'
import { FranjaEtiquetado } from './FranjaEtiquetado'
import { ModoPanelProvider, type ModoPanel } from './modo'

const m = vi.hoisted(() => ({
  accionPorOperaria: vi.fn(),
  asignarEnEspera: vi.fn(),
  quitarAsignacion: vi.fn(),
  cargarCandidatas: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({
  accionPorOperaria: m.accionPorOperaria,
  asignarEnEspera: m.asignarEnEspera,
  quitarAsignacion: m.quitarAsignacion,
}))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))

const OK = { ok: true, fabricacionCerrada: false }
const laura = { empleado_id: 'e2', nombre: 'Laura Paz', desde: '2026-12-18T10:00:00Z' }
const ines = { empleado_id: 'e5', nombre: 'Inés Gil', desde: '2026-12-18T10:00:00Z' }

function etq(over: Partial<Etiquetado> = {}): Etiquetado {
  return {
    id: 'q1',
    estado: 'cola',
    origen_entidad: 'envasado',
    origen_id: 'v1',
    etiqueta: 'Frente Lavandina 1 L',
    producto: 'Lavandina',
    color: null,
    presentacion: '1 L',
    lote: 'L-100',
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
  }
}

const encargada: ModoPanel = { modo: 'encargada', encargada: { empleado_id: 'E1', nombre: 'Marta Sol' }, olvidar: vi.fn() }
const onCambio = vi.fn()

const montar = (lista: Etiquetado[], habilitado = true, modo: ModoPanel = { modo: 'admin' }) =>
  render(
    <ModoPanelProvider valor={modo}>
      <FranjaEtiquetado etiquetados={lista} habilitado={habilitado} onCambio={onCambio} />
    </ModoPanelProvider>,
  )

const franja = () => screen.getByRole('group', { name: /^🏷 Etiquetado/ })
const botones = () => within(franja()).queryAllByRole('button').map((b) => b.textContent)

describe('FranjaEtiquetado', () => {
  beforeEach(() => {
    for (const f of [m.accionPorOperaria, m.asignarEnEspera, m.quitarAsignacion, m.cargarCandidatas, onCambio]) f.mockReset()
    m.accionPorOperaria.mockResolvedValue(OK)
    m.cargarCandidatas.mockResolvedValue([{ empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null }])
  })

  it('sin etiquetados (o solo cancelados) no muestra nada', () => {
    expect(montar([]).container).toBeEmptyDOMElement()
    expect(montar([etq({ estado: 'cancelado' as Etiquetado['estado'] })]).container).toBeEmptyDOMElement()
  })

  it('en cola: «En cola», «hecho / total», Asignar e Iniciar', () => {
    montar([etq()])
    expect(within(franja()).getByText('🏷 Etiquetado')).toBeInTheDocument()
    expect(within(franja()).getByText('En cola')).toBeInTheDocument()
    expect(within(franja()).getByText('30 / 100')).toBeInTheDocument()
    expect(botones()).toEqual(['Asignar', 'Iniciar'])
  })

  it('en cola con asignadas muestra sus avatares', () => {
    montar([etq({ asignadas: [{ empleado_id: 'e5', nombre: 'Inés Gil', ocupada_en: null }] })])
    expect(within(franja()).getByTitle('Inés Gil')).toHaveTextContent('IG')
  })

  it('activo: «Etiquetando», avatares de las que etiquetan, Pausar y Terminar', () => {
    montar([etq({ estado: 'activo', operarias: [laura, ines] })])
    expect(within(franja()).getByText('Etiquetando')).toBeInTheDocument()
    expect(within(franja()).getByTitle('Laura Paz')).toHaveTextContent('LP')
    expect(within(franja()).getByTitle('Inés Gil')).toHaveTextContent('IG')
    expect(botones()).toEqual(['Pausar', 'Terminar'])
  })

  it('pausado: «En pausa», Reanudar y Terminar', () => {
    montar([etq({ estado: 'pausado', operarias: [laura] })])
    expect(within(franja()).getByText('En pausa')).toBeInTheDocument()
    expect(botones()).toEqual(['Reanudar', 'Terminar'])
  })

  it('terminado: «Terminado» y sin botones', () => {
    montar([etq({ estado: 'finalizado', hecho: 100 })])
    expect(within(franja()).getByText('Terminado')).toBeInTheDocument()
    expect(within(franja()).getByText('100 / 100')).toBeInTheDocument()
    expect(botones()).toEqual([])
  })

  it('sin conexión los botones quedan deshabilitados', () => {
    montar([etq()], false)
    for (const b of within(franja()).getAllByRole('button')) expect(b).toBeDisabled()
  })

  it('«Pausar» acciona el etiquetado por una operaria (no el envasado)', async () => {
    montar([etq({ estado: 'activo', operarias: [laura] })], true, encargada)
    await act(async () => fireEvent.click(within(franja()).getByRole('button', { name: 'Pausar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'etiquetado', id: 'q1', accion: 'pausar', empleadoId: 'e2', registra: 'E1' })
    expect(onCambio).toHaveBeenCalled()
  })

  it('«Iniciar» abre el diálogo de operarias del etiquetado', async () => {
    montar([etq()])
    await act(async () => fireEvent.click(within(franja()).getByRole('button', { name: 'Iniciar' })))
    expect(screen.getByRole('dialog', { name: 'Asignar operarias' })).toBeInTheDocument()
  })

  it('con varios etiquetados muestra cada uno con su etiqueta y suma el total en el encabezado', () => {
    montar([etq(), etq({ id: 'q2', etiqueta: 'Dorso', cantidad: 50, hecho: 50, estado: 'finalizado' })])
    expect(franja()).toHaveAccessibleName('🏷 Etiquetado · 80 / 150')
    expect(within(franja()).getByText('Dorso')).toBeInTheDocument()
    expect(within(franja()).getByText('Frente Lavandina 1 L')).toBeInTheDocument()
  })
})
