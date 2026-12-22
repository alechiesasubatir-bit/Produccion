import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EstadoTanqueFila } from '../pages/ParedTanques'
import { DetalleTanque } from './DetalleTanque'
import { ModoPanelProvider, type ModoPanel } from './modo'

const m = vi.hoisted(() => ({
  accionPorOperaria: vi.fn(),
  accionPanel: vi.fn(),
  cargarCandidatas: vi.fn(),
  participaciones: [] as unknown[],
  envasadosFab: [] as unknown[],
  etiquetados: [] as unknown[],
}))

vi.mock('../lib/supabase', () => ({ db: {}, supabase: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPorOperaria: m.accionPorOperaria, accionPanel: m.accionPanel }))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))
vi.mock('./datosTanque', () => ({
  cargarRecorrido: () => Promise.resolve([]),
  cargarFabricacion: () => Promise.resolve(null),
  cargarParticipaciones: () => Promise.resolve(m.participaciones),
  cargarOperariasLegacy: () => Promise.resolve([]),
  cargarMpPorOperaria: () => Promise.resolve(new Map()),
  cargarCantidadOrden: () => Promise.resolve(null),
  cargarControles: () => Promise.resolve([]),
  cargarEnvasadosDeFabricacion: () => Promise.resolve(m.envasadosFab),
}))
vi.mock('./datosEtiquetados', () => ({ cargarEtiquetados: () => Promise.resolve(m.etiquetados) }))
vi.mock('../lib/useRealtime', () => ({
  useCambios: () => {},
  useRealtime: (tabla: string) => ({ datos: tabla === 'v_etiquetados' ? m.etiquetados : [], conectado: true, recargar: vi.fn() }),
}))
vi.mock('./QrTanque', () => ({ QrTanque: () => null }))
vi.mock('./TablaMp', () => ({ TablaMp: () => null }))
vi.mock('./ControlesOrden', () => ({ ControlesOrden: () => null }))

const OK = { ok: true, fabricacionCerrada: false }
const tanque = (estado: EstadoTanqueFila['estado']): EstadoTanqueFila => ({
  tanque_id: 't1',
  codigo: 'T-01',
  producto_tipo: null,
  capacidad_l: 2000,
  orden: 1,
  estado,
  fabricacion_id: 'fab1',
  producto_id: null,
  producto: 'Lavandina',
  color: null,
  litros: 1000,
  litros_restantes: 500,
  envasado_id: 'v1',
  operaria_id: null,
  inicio: null,
})
const part = (empleado_id: string, nombre: string, hasta: string | null = null) => ({ id: `p-${empleado_id}`, empleado_id, nombre, desde: '2026-10-21T10:00:00Z', hasta })
const encargada: ModoPanel = { modo: 'encargada', encargada: { empleado_id: 'E1', nombre: 'Marta Sol' }, olvidar: vi.fn() }

const montar = (estado: EstadoTanqueFila['estado'], modo: ModoPanel = encargada) =>
  render(
    <ModoPanelProvider valor={modo}>
      <DetalleTanque tanque={tanque(estado)} onCerrar={() => {}} onCambio={() => {}} />
    </ModoPanelProvider>,
  )
const clic = async (nombre: string | RegExp) => act(async () => fireEvent.click(screen.getByRole('button', { name: nombre })))

describe('DetalleTanque: envasado de la encargada', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue(OK)
    m.accionPanel.mockReset()
    m.cargarCandidatas.mockReset().mockResolvedValue([{ empleado_id: 'e6', nombre: 'Ana Rey', ocupadaEn: null, asignadaEn: null }, { empleado_id: 'e7', nombre: 'Rosa Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null }])
    m.participaciones = [part('e1', 'Vieja Salida', '2026-10-21T09:00:00Z'), part('e2', 'Laura Paz'), part('e5', 'Inés Gil')]
  })

  it('pausa declarando lo de cada una (072), por la primera operaria activa (no por accionPanel)', async () => {
    montar('envasando')
    await clic('Pausar')
    const c = screen.getByRole('dialog', { name: 'Antes de pausar: ¿Cuántas unidades envasó cada una?' })
    const campos = within(c).getAllByRole('textbox')
    fireEvent.change(campos[0], { target: { value: '10' } })
    fireEvent.change(campos[1], { target: { value: '7' } })
    await act(async () => fireEvent.click(within(c).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado',
      id: 'v1',
      accion: 'pausar',
      empleadoId: 'e2',
      registra: 'E1',
      cantidades: [
        { empleadoId: 'e2', cantidad: 10, unidad: 'u' },
        { empleadoId: 'e5', cantidad: 7, unidad: 'u' },
      ],
    })
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('finaliza declarando la cantidad de las que siguen', async () => {
    montar('envasando')
    await clic('Finalizar')
    const c = screen.getByRole('dialog', { name: '¿Cuántas unidades envasó cada una?' })
    const campos = within(c).getAllByRole('textbox')
    expect(campos).toHaveLength(2)
    fireEvent.change(campos[0], { target: { value: '30' } })
    fireEvent.change(campos[1], { target: { value: '20' } })
    await act(async () => fireEvent.click(within(c).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado',
      id: 'v1',
      accion: 'finalizar',
      empleadoId: 'e2',
      cantidades: [
        { empleadoId: 'e2', cantidad: 30, unidad: 'u' },
        { empleadoId: 'e5', cantidad: 20, unidad: 'u' },
      ],
      registra: 'E1',
    })
  })

  it('reanuda eligiendo quién', async () => {
    m.participaciones = []
    montar('env_pausado')
    await clic('Reanudar')
    const d = screen.getByRole('dialog', { name: '¿Quién reanuda?' })
    fireEvent.click(within(d).getByRole('radio', { name: /Ana Rey/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'reanudar', empleadoId: 'e6', registra: 'E1' })
  })

  it('en cola, una operaria ocupada sigue deshabilitada (el tanque no asigna en espera)', async () => {
    montar('cola_env')
    await clic('Asignar operarias')
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    expect(within(d).getByRole('checkbox', { name: /Rosa Gil/ })).toBeDisabled()
    expect(within(d).getByRole('checkbox', { name: /Ana Rey/ })).toBeEnabled()
  })

  it('en cola ofrece Asignar operarias en lugar de Iniciar', async () => {
    montar('cola_env')
    expect(screen.queryByRole('button', { name: 'Iniciar' })).not.toBeInTheDocument()
    await clic('Asignar operarias')
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    fireEvent.click(within(d).getByRole('checkbox', { name: /Ana Rey/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'iniciar', empleadoId: 'e6', registra: 'E1' })
  })

  it('encargada: finalizar sin operarias avisa y no acciona (sin empleado volvería a «¿Quién sos?»)', async () => {
    m.participaciones = []
    montar('envasando')
    await clic('Finalizar')
    expect(screen.getByRole('alert')).toHaveTextContent('Asigná operarias primero.')
    expect(m.accionPanel).not.toHaveBeenCalled()
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    expect(encargada.modo === 'encargada' && encargada.olvidar).not.toHaveBeenCalled()
  })

  it('el administrador cierra sin operarias por el panel', async () => {
    m.participaciones = []
    m.accionPanel.mockResolvedValue(OK)
    montar('envasando', { modo: 'admin' })
    await clic('Finalizar')
    expect(m.accionPanel).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'finalizar' })
  })

  it('el administrador también declara al pausar (072)', async () => {
    m.accionPanel.mockResolvedValue(OK)
    montar('envasando', { modo: 'admin' })
    await clic('Pausar')
    expect(screen.getByRole('dialog', { name: 'Antes de pausar: ¿Cuántas unidades envasó cada una?' })).toBeInTheDocument()
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('el administrador pausa por el panel si no hay nadie trabajando', async () => {
    m.accionPanel.mockResolvedValue(OK)
    m.participaciones = []
    montar('envasando', { modo: 'admin' })
    await clic('Pausar')
    expect(m.accionPanel).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'pausar' })
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })
})

describe('DetalleTanque: pausar una fabricación (064)', () => {
  beforeEach(() => {
    m.accionPanel.mockReset().mockResolvedValue(OK)
    m.participaciones = []
  })

  it('pide el motivo y lo manda', async () => {
    montar('fabricando', { modo: 'admin' })
    await clic('Pausar')
    expect(m.accionPanel).not.toHaveBeenCalled()
    const d = screen.getByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })
    fireEvent.click(within(d).getByRole('button', { name: 'Falta MP' }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPanel.mock.calls).toEqual([[{ entidad: 'fabricacion', id: 'fab1', accion: 'pausar', motivo: 'Falta MP' }]])
  })
})

describe('DetalleTanque: cancelar una fabricación', () => {
  beforeEach(() => {
    m.accionPanel.mockReset().mockResolvedValue(OK)
    m.participaciones = []
  })

  it('con envasados asociados pregunta si se cancelan también', async () => {
    m.envasadosFab = [
      { id: 'v8', estado: 'cola', texto: 'Lavandina · 100 × 1 L' },
      { id: 'v9', estado: 'cancelado', texto: 'Lavandina · 20 × 5 L' },
    ]
    montar('fabricando', { modo: 'admin' })
    await clic('Cancelar')
    await clic('¿Seguro?')
    const d = screen.getByRole('dialog', { name: 'Cancelar fabricación' })
    expect(within(d).getByRole('listitem')).toHaveTextContent('Lavandina · 100 × 1 L')
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, cancelar también el envasado' })))
    expect(m.accionPanel.mock.calls).toEqual([
      [{ entidad: 'fabricacion', id: 'fab1', accion: 'cancelar' }],
      [{ entidad: 'envasado', id: 'v8', accion: 'cancelar' }],
    ])
  })

  it('sin envasados abiertos cancela directo', async () => {
    m.envasadosFab = []
    montar('fabricando', { modo: 'admin' })
    await clic('Cancelar')
    await clic('¿Seguro?')
    expect(screen.queryByRole('dialog', { name: 'Cancelar fabricación' })).not.toBeInTheDocument()
    expect(m.accionPanel.mock.calls).toEqual([[{ entidad: 'fabricacion', id: 'fab1', accion: 'cancelar' }]])
  })

  it('si un envasado no se pudo cancelar, lo avisa', async () => {
    m.envasadosFab = [{ id: 'v8', estado: 'activo', texto: 'Lavandina · 100 × 1 L' }]
    m.accionPanel.mockImplementation(({ entidad }: { entidad: string }) =>
      Promise.resolve(entidad === 'envasado' ? { ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya no se puede cancelar.' } : OK),
    )
    montar('fabricando', { modo: 'admin' })
    await clic('Cancelar')
    await clic('¿Seguro?')
    await clic('Sí, cancelar también el envasado')
    expect(screen.getByRole('alert')).toHaveTextContent('no estos envasados — Lavandina · 100 × 1 L: Ya no se puede cancelar.')
  })
})

describe('DetalleTanque: etiquetado', () => {
  beforeEach(() => {
    m.participaciones = []
    m.envasadosFab = [{ id: 'v1' }, { id: 'v2' }]
  })
  it('muestra «Etiquetado hecho / total» sumando los envasados del tanque', async () => {
    m.etiquetados = [
      { origen_entidad: 'envasado', origen_id: 'v1', estado: 'activo', hecho: 10, cantidad: 40 },
      { origen_entidad: 'envasado', origen_id: 'v2', estado: 'cola', hecho: 0, cantidad: 20 },
      { origen_entidad: 'envasado', origen_id: 'otro', estado: 'cola', hecho: 0, cantidad: 500 },
    ]
    await act(async () => void montar('envasando'))
    expect(screen.getByText('Etiquetado 10 / 60')).toBeInTheDocument()
  })
  it('se actualiza en vivo cuando cambian los etiquetados', async () => {
    m.etiquetados = [{ origen_entidad: 'envasado', origen_id: 'v1', estado: 'activo', hecho: 10, cantidad: 40 }]
    let r!: ReturnType<typeof montar>
    await act(async () => void (r = montar('envasando')))
    expect(screen.getByText('Etiquetado 10 / 40')).toBeInTheDocument()
    m.etiquetados = [{ origen_entidad: 'envasado', origen_id: 'v1', estado: 'activo', hecho: 25, cantidad: 40 }]
    r.rerender(
      <ModoPanelProvider valor={encargada}>
        <DetalleTanque tanque={tanque('envasando')} onCerrar={() => {}} onCambio={() => {}} />
      </ModoPanelProvider>,
    )
    expect(screen.getByText('Etiquetado 25 / 40')).toBeInTheDocument()
  })
  it('sin etiquetados no hay línea', async () => {
    m.etiquetados = []
    await act(async () => void montar('envasando'))
    expect(screen.queryByText(/^Etiquetado \d/)).toBeNull()
  })
})
