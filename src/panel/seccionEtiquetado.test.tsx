import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etiquetado } from '../domain/etiquetado'
import { ModoPanelProvider, type ModoPanel } from './modo'
import { SeccionEtiquetado } from './SeccionEtiquetado'

const m = vi.hoisted(() => ({
  accionPorOperaria: vi.fn(),
  asignarEnEspera: vi.fn(),
  quitarAsignacion: vi.fn(),
  cargarCandidatas: vi.fn(),
  operariasOrden: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({
  accionPorOperaria: m.accionPorOperaria,
  asignarEnEspera: m.asignarEnEspera,
  quitarAsignacion: m.quitarAsignacion,
}))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))
vi.mock('./OperariasOrden', () => ({
  OperariasOrden: (p: Record<string, unknown>) => {
    m.operariasOrden(p)
    return <p>operarias del etiquetado</p>
  },
}))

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

const montar = (lista: Etiquetado[], modo: ModoPanel = { modo: 'admin' }, habilitado = true) =>
  render(
    <ModoPanelProvider valor={modo}>
      <SeccionEtiquetado etiquetados={lista} habilitado={habilitado} onCambio={onCambio} />
    </ModoPanelProvider>,
  )

const clic = async (nombre: string | RegExp, dentro: HTMLElement = document.body) =>
  act(async () => fireEvent.click(within(dentro).getByRole('button', { name: nombre })))

describe('SeccionEtiquetado', () => {
  beforeEach(() => {
    for (const f of [m.accionPorOperaria, m.asignarEnEspera, m.quitarAsignacion, m.cargarCandidatas, m.operariasOrden, onCambio]) f.mockReset()
    m.accionPorOperaria.mockResolvedValue(OK)
    m.asignarEnEspera.mockResolvedValue({ ok: true, movidas: [] })
    m.cargarCandidatas.mockResolvedValue([
      { empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null },
      // envasando: para etiquetar no cuenta como ocupada (puede hacer las dos cosas a la vez)
      { empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
    ])
  })

  it('sin etiquetados no muestra nada', () => {
    const { container } = montar([])
    expect(container).toBeEmptyDOMElement()
  })

  it('muestra el progreso, la etiqueta y las operarias del etiquetado', () => {
    montar([etq()])
    expect(screen.getByRole('heading', { name: 'Etiquetado · 30 / 100' })).toBeInTheDocument()
    expect(screen.getByText('Frente Lavandina 1 L')).toBeInTheDocument()
    expect(screen.getByText('operarias del etiquetado')).toBeInTheDocument()
    expect(m.operariasOrden).toHaveBeenCalledWith(expect.objectContaining({ entidad: 'etiquetado', id: 'q1', cantidad: 100 }))
  })

  it('en cola muestra «Asignar» e «Iniciar»; sin conexión, deshabilitados', () => {
    montar([etq()], { modo: 'admin' }, false)
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Pausar' })).not.toBeInTheDocument()
  })

  it('«Iniciar» elige operarias (las que envasan también) e inicia el etiquetado por la primera', async () => {
    montar([etq()], encargada)
    await clic('Iniciar')
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    const ines = within(d).getByRole('checkbox', { name: /Inés Gil/ })
    expect(ines).toBeEnabled()
    fireEvent.click(ines)
    fireEvent.click(within(d).getByRole('checkbox', { name: /Laura Paz/ }))
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).toHaveBeenNthCalledWith(1, { entidad: 'etiquetado', id: 'q1', accion: 'iniciar', empleadoId: 'e5', registra: 'E1' })
    expect(m.accionPorOperaria).toHaveBeenNthCalledWith(2, { entidad: 'etiquetado', id: 'q1', accion: 'sumarse', empleadoId: 'e2', registra: 'E1' })
    expect(m.asignarEnEspera).not.toHaveBeenCalled()
    expect(onCambio).toHaveBeenCalled()
  })

  it('«Asignar» deja operarias asignadas sin iniciar', async () => {
    montar([etq()])
    await clic('Asignar')
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    fireEvent.click(within(d).getByRole('checkbox', { name: /Laura Paz/ }))
    await clic('Confirmar', d)
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'etiquetado', id: 'q1', empleados: ['e2'] })
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })

  it('la espera de un envasado no se mueve al asignar al etiquetado (057): sin aviso «estaba en espera de…»', async () => {
    m.cargarCandidatas.mockResolvedValue([{ empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: null, asignadaEn: 'Envasado Lavandina 5 L' }])
    montar([etq()])
    await clic('Asignar')
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    fireEvent.click(within(d).getByRole('checkbox', { name: /Inés Gil/ }))
    expect(within(d).queryByText(/estaba en espera de/)).not.toBeInTheDocument()
  })

  it('«Quitar asignación» quita solo la espera de etiquetado (057)', async () => {
    m.quitarAsignacion.mockResolvedValue({ ok: true })
    montar([etq({ asignadas: [{ empleado_id: 'e5', nombre: 'Inés Gil', ocupada_en: null }] })])
    await clic('Quitar asignación')
    expect(m.quitarAsignacion).toHaveBeenCalledWith({ empleadoId: 'e5', entidad: 'etiquetado' })
  })

  it('activo muestra «Pausar» y «Terminar»; pausar va por una operaria', async () => {
    montar([etq({ estado: 'activo', operarias: [laura] })], encargada)
    expect(screen.getByRole('button', { name: 'Terminar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Iniciar' })).not.toBeInTheDocument()
    await clic('Pausar')
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'etiquetado', id: 'q1', accion: 'pausar', empleadoId: 'e2', registra: 'E1' })
  })

  it('pausado muestra «Reanudar»', () => {
    montar([etq({ estado: 'pausado', operarias: [laura] })])
    expect(screen.getByRole('button', { name: 'Reanudar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pausar' })).not.toBeInTheDocument()
  })

  it('«Terminar» pide lo que etiquetó cada una y finaliza en unidades', async () => {
    montar([etq({ estado: 'activo', hecho: 30, operarias: [laura, ines] })])
    await clic('Terminar')
    const d = screen.getByRole('dialog', { name: '¿Cuántas unidades etiquetó cada una?' })
    fireEvent.change(within(d).getByLabelText('Laura Paz'), { target: { value: '40' } })
    fireEvent.change(within(d).getByLabelText('Inés Gil'), { target: { value: '30' } })
    expect(within(d).queryByRole('status')).not.toBeInTheDocument()
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'etiquetado',
      id: 'q1',
      accion: 'finalizar',
      empleadoId: 'e2',
      cantidades: [
        { empleadoId: 'e2', cantidad: 40, unidad: 'u' },
        { empleadoId: 'e5', cantidad: 30, unidad: 'u' },
      ],
    })
  })

  it('si lo declarado no llega a la cantidad avisa, pero deja confirmar (sin merma)', async () => {
    montar([etq({ estado: 'activo', hecho: 30, operarias: [laura] })])
    await clic('Terminar')
    const d = screen.getByRole('dialog', { name: '¿Cuántas unidades etiquetó cada una?' })
    fireEvent.change(within(d).getByLabelText('Laura Paz'), { target: { value: '50' } })
    expect(within(d).getByRole('status')).toHaveTextContent('Quedan 80 de 100 etiquetadas')
    const confirmar = within(d).getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeEnabled()
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar', cantidades: [{ empleadoId: 'e2', cantidad: 50, unidad: 'u' }] }))
  })

  it('con varios etiquetados suma el progreso y muestra cada uno', () => {
    montar([etq(), etq({ id: 'q2', etiqueta: 'Dorso', cantidad: 50, hecho: 50, estado: 'finalizado' })])
    expect(screen.getByRole('heading', { name: 'Etiquetado · 80 / 150' })).toBeInTheDocument()
    expect(screen.getByText('Dorso')).toBeInTheDocument()
  })
})
