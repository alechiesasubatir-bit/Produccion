import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { DetalleFlujo } from './DetalleFlujo'
import { ModoPanelProvider, type ModoPanel } from './modo'

const m = vi.hoisted(() => ({
  accionPorOperaria: vi.fn(),
  accionPanel: vi.fn(),
  asignarEnEspera: vi.fn(),
  quitarAsignacion: vi.fn(),
  cargarCandidatas: vi.fn(),
  checklist: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({
  accionPorOperaria: m.accionPorOperaria,
  accionPanel: m.accionPanel,
  asignarEnEspera: m.asignarEnEspera,
  quitarAsignacion: m.quitarAsignacion,
}))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))
vi.mock('./PalletsOrden', () => ({
  PalletsOrden: (p: { onAccion?: (a: 'pausar' | 'finalizar') => void }) => (
    <section aria-label="Pallets" tabIndex={-1}>
      <button type="button" onClick={() => p.onAccion?.('pausar')}>
        Tras un pallet
      </button>
    </section>
  ),
}))
vi.mock('./OperariasOrden', () => ({ OperariasOrden: () => <p>operarias de la orden</p> }))
vi.mock('./SeccionEtiquetado', () => ({ EtiquetadoDeOrden: () => null }))
vi.mock('./TablaMp', () => ({ TablaMp: () => null }))
vi.mock('./ControlesOrden', () => ({ ControlesOrden: () => null }))
vi.mock('../planta/ListaConsumibles', () => ({
  ListaConsumibles: (p: Record<string, unknown>) => {
    m.checklist(p)
    return <p>lista de consumibles</p>
  },
}))

const OK = { ok: true, fabricacionCerrada: false }
const laura = { empleado_id: 'e2', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z' }
const ines = { empleado_id: 'e5', nombre: 'Inés Gil', desde: '2026-10-21T10:00:00Z' }

function fila(over: Partial<FilaFlujo> = {}): FilaFlujo {
  return {
    entidad: 'envasado',
    id: 'v1',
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
    presentacion: '1 L',
    cantidad: 100,
    litros: null,
    lote: null,
    descripcion: null,
    operaria_1: null,
    operaria_2: null,
    listo: true,
    inicio: null,
    min_efectivos: null,
    corriendo: false,
    created_at: '2026-10-21T10:00:00Z',
    fin: null,
    fabricacion_id: 'f9',
    litros_restantes: null,
    ...over,
  }
}

const encargada = (olvidar = vi.fn()): ModoPanel => ({ modo: 'encargada', encargada: { empleado_id: 'E1', nombre: 'Marta Sol' }, olvidar })
const onCambio = vi.fn()

function montar(f: FilaFlujo, modo: ModoPanel = { modo: 'admin' }) {
  return render(
    <ModoPanelProvider valor={modo}>
      <DetalleFlujo
        fila={f}
        envasados={[]}
        nombres={new Map()}
        habilitado
        cargadoEn={Date.now()}
        volverA={createRef()}
        onAccion={() => {}}
        onCambio={onCambio}
        onCerrar={() => {}}
      />
    </ModoPanelProvider>,
  )
}

const clic = async (nombre: string | RegExp, dentro: HTMLElement | Document = document.body) =>
  act(async () => fireEvent.click(within(dentro as HTMLElement).getByRole('button', { name: nombre })))
const dialogo = (nombre: string | RegExp) => screen.getByRole('dialog', { name: nombre })

describe.each([
  ['admin', { modo: 'admin' } as ModoPanel, undefined],
  ['encargada', encargada(), 'E1'],
])('detalle de envasado como %s', (_n, modo, registra) => {
  const extra = registra ? { registra } : {}
  beforeEach(() => {
    for (const f of [m.accionPorOperaria, m.accionPanel, m.asignarEnEspera, m.quitarAsignacion, m.cargarCandidatas, m.checklist, onCambio]) f.mockReset()
    m.accionPorOperaria.mockResolvedValue(OK)
    m.asignarEnEspera.mockResolvedValue({ ok: true, movidas: [] })
    m.quitarAsignacion.mockResolvedValue({ ok: true })
    m.cargarCandidatas.mockResolvedValue([
      { empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null },
      { empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
      { empleado_id: 'e6', nombre: 'Ana Rey', ocupadaEn: null, asignadaEn: null },
    ])
  })

  it('asignar una ocupada deja la orden en espera y lo avisa; no inicia', async () => {
    montar(fila(), modo)
    await clic('Asignar operarias')
    const d = dialogo('Asignar operarias')
    fireEvent.click(within(d).getByRole('checkbox', { name: /Inés Gil/ }))
    fireEvent.click(within(d).getByRole('checkbox', { name: /Ana Rey/ }))
    expect(within(d).getByText('Quedará en espera de Inés Gil.')).toBeInTheDocument()
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e5', 'e6'], ...extra })
    expect(screen.getByRole('alert')).toHaveTextContent('Quedó en espera de Inés Gil y Ana Rey.')
  })

  describe('con asignadas en espera', () => {
    const ana = { empleado_id: 'e6', nombre: 'Ana Rey', ocupada_en: null }
    const rosa = { empleado_id: 'e7', nombre: 'Rosa Gil', ocupada_en: 'Envasado T-03' }
    beforeEach(() => {
      m.cargarCandidatas.mockResolvedValue([
        { empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null },
        { empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
        { empleado_id: 'e6', nombre: 'Ana Rey', ocupadaEn: null, asignadaEn: null },
        { empleado_id: 'e7', nombre: 'Rosa Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
      ])
    })

    it('en cola el botón es «Iniciar»: lista solo a las asignadas, la libre marcada y la ocupada en gris', async () => {
      montar(fila({ asignadas: [ana, rosa] }), modo)
      expect(screen.queryByRole('button', { name: 'Asignar operarias' })).not.toBeInTheDocument()
      await clic('Iniciar')
      const d = dialogo('Iniciar con las asignadas')
      expect(within(d).queryByRole('checkbox', { name: /Laura Paz/ })).not.toBeInTheDocument()
      expect(within(d).getByRole('checkbox', { name: /Ana Rey/ })).toBeChecked()
      expect(within(d).getByRole('checkbox', { name: /Rosa Gil/ })).toBeDisabled()
      expect(within(d).getByText('en Envasado T-03')).toBeInTheDocument()
      await clic('Confirmar', d)
      expect(m.accionPorOperaria.mock.calls.map(([p]) => p)).toEqual([{ entidad: 'envasado', id: 'v1', accion: 'iniciar', empleadoId: 'e6', ...extra }])
      expect(m.asignarEnEspera).not.toHaveBeenCalled()
    })

    it('si ninguna está libre, «Iniciar» queda deshabilitado', () => {
      montar(fila({ asignadas: [rosa] }), modo)
      const b = screen.getByRole('button', { name: 'Iniciar' })
      expect(b).toBeDisabled()
      expect(b).toHaveAttribute('title', 'Esperando a que se liberen')
    })

    it('Quitar asignación quita a cada asignada', async () => {
      montar(fila({ asignadas: [ana, rosa] }), modo)
      await clic('Quitar asignación')
      expect(m.quitarAsignacion.mock.calls.map(([p]) => p)).toEqual([{ empleadoId: 'e6', entidad: 'envasado', ...extra }, { empleadoId: 'e7', entidad: 'envasado', ...extra }])
      expect(onCambio).toHaveBeenCalled()
    })

    it('Cambiar asignación abre el diálogo normal con las asignadas marcadas', async () => {
      montar(fila({ asignadas: [ana, rosa] }), modo)
      await clic('Cambiar asignación')
      const d = dialogo('Cambiar asignación')
      expect(within(d).getByRole('checkbox', { name: /Ana Rey/ })).toBeChecked()
      expect(within(d).getByRole('checkbox', { name: /Laura Paz/ })).not.toBeChecked()
      expect(within(d).getByRole('checkbox', { name: /Inés Gil/ })).toBeEnabled()
      fireEvent.click(within(d).getByRole('checkbox', { name: /Inés Gil/ }))
      await clic('Confirmar', d)
      expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e6', 'e7', 'e5'], ...extra })
    })

    it('Cambiar asignación reemplaza: destildar a Rosa deja solo a Ana y no inicia', async () => {
      montar(fila({ asignadas: [ana, rosa] }), modo)
      await clic('Cambiar asignación')
      const d = dialogo('Cambiar asignación')
      fireEvent.click(within(d).getByRole('checkbox', { name: /Rosa Gil/ }))
      await clic('Confirmar', d)
      expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e6'], ...extra })
      expect(m.accionPorOperaria).not.toHaveBeenCalled()
    })

    it('Cambiar asignación con todas libres tampoco inicia: reemplaza por Laura', async () => {
      montar(fila({ asignadas: [ana, rosa] }), modo)
      await clic('Cambiar asignación')
      const d = dialogo('Cambiar asignación')
      fireEvent.click(within(d).getByRole('checkbox', { name: /Ana Rey/ }))
      fireEvent.click(within(d).getByRole('checkbox', { name: /Rosa Gil/ }))
      expect(within(d).getByRole('button', { name: 'Confirmar' })).toBeDisabled()
      fireEvent.click(within(d).getByRole('checkbox', { name: /Laura Paz/ }))
      await clic('Confirmar', d)
      expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e2'], ...extra })
      expect(m.accionPorOperaria).not.toHaveBeenCalled()
    })

    it('NO_ASIGNADA al iniciar (datos viejos): muestra el aviso y el detalle sigue abierto', async () => {
      m.accionPorOperaria.mockResolvedValue({ ok: false, codigo: 'NO_ASIGNADA', texto: 'Esta orden espera a Ana Rey: iniciala con ellas o cambiá la asignación.' })
      montar(fila({ asignadas: [ana, rosa] }), modo)
      await clic('Iniciar')
      await clic('Confirmar', dialogo('Iniciar con las asignadas'))
      expect(screen.getByRole('alert')).toHaveTextContent('Esta orden espera a Ana Rey: iniciala con ellas o cambiá la asignación.')
      expect(screen.getByRole('dialog', { name: /Detalle de Lavandina/ })).toBeInTheDocument()
    })

    it('orden activa con una asignada ocupada: chip «Espera a…» y «Quitar asignación» la quita', async () => {
      montar(fila({ estado: 'activo', operarias: [laura], asignadas: [rosa] }), modo)
      expect(screen.getByText('Espera a: Rosa Gil (en Envasado T-03)')).toHaveClass('chip-espera')
      await clic('Quitar asignación')
      expect(m.quitarAsignacion.mock.calls.map(([p]) => p)).toEqual([{ empleadoId: 'e7', entidad: 'envasado', ...extra }])
      expect(onCambio).toHaveBeenCalled()
    })

    it('orden pausada con asignadas también ofrece «Quitar asignación»; sin asignadas, no', () => {
      const v = montar(fila({ estado: 'pausado', operarias: [laura], asignadas: [rosa] }), modo)
      expect(screen.getByRole('button', { name: 'Quitar asignación' })).toBeInTheDocument()
      v.unmount()
      montar(fila({ estado: 'activo', operarias: [laura] }), modo)
      expect(screen.queryByRole('button', { name: 'Quitar asignación' })).not.toBeInTheDocument()
    })

    it('orden activa con una asignada libre: «Sumar a …» la suma', async () => {
      montar(fila({ estado: 'activo', operarias: [laura], asignadas: [ana, rosa] }), modo)
      expect(screen.queryByRole('button', { name: /Sumar a Rosa/ })).not.toBeInTheDocument()
      await clic('Sumar a Ana Rey')
      expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'sumarse', empleadoId: 'e6', ...extra })
      expect(onCambio).toHaveBeenCalled()
    })
  })

  it('en cola ofrece «Asignar operarias» y no «Iniciar»', async () => {
    montar(fila(), modo)
    expect(screen.getByRole('button', { name: 'Asignar operarias' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Iniciar' })).not.toBeInTheDocument()
  })

  it('asignar en cola: el diálogo marca las ocupadas y al confirmar solo las asigna (no inicia)', async () => {
    montar(fila(), modo)
    await clic('Asignar operarias')
    const d = dialogo('Asignar operarias')
    expect(within(d).getByRole('checkbox', { name: /Inés Gil/ })).toBeEnabled()
    expect(within(d).getByText('en Envasado T-03')).toBeInTheDocument()
    fireEvent.click(within(d).getByRole('checkbox', { name: /Laura Paz/ }))
    fireEvent.click(within(d).getByRole('checkbox', { name: /Ana Rey/ }))
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e2', 'e6'], ...extra })
    expect(onCambio).toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'Asignar operarias' })).not.toBeInTheDocument()
  })

  it('si no puede sumar a una, lo dice en el detalle y recarga', async () => {
    m.accionPorOperaria
      .mockResolvedValueOnce(OK)
      .mockResolvedValueOnce({ ok: false, codigo: 'OPERARIA_OCUPADA', texto: 'Ya estás envasando Lavandina 5 L.', detalle: 'Lavandina 5 L' })
    // arranca con «Iniciar» (las asignadas): la primera inicia y la otra se suma
    montar(fila({ asignadas: [{ empleado_id: 'e2', nombre: 'Laura Paz', ocupada_en: null }, { empleado_id: 'e6', nombre: 'Ana Rey', ocupada_en: null }] }), modo)
    await clic('Iniciar')
    const d = dialogo('Iniciar con las asignadas')
    await clic('Confirmar', d)
    expect(screen.getByRole('alert')).toHaveTextContent('No pude sumar a Ana Rey: ya está en Lavandina 5 L.')
    expect(onCambio).toHaveBeenCalled()
  })

  it('PAUSA_GENERAL muestra el texto con la hora', async () => {
    m.accionPorOperaria.mockResolvedValue({ ok: false, codigo: 'PAUSA_GENERAL', texto: 'La planta está en pausa general desde las 16:30. La encargada la levanta con Arranque.' })
    montar(fila({ asignadas: [{ empleado_id: 'e2', nombre: 'Laura Paz', ocupada_en: null }] }), modo)
    await clic('Iniciar')
    await clic('Confirmar', dialogo('Iniciar con las asignadas'))
    expect(screen.getByRole('alert')).toHaveTextContent('desde las 16:30')
  })

  it('activo: Sumar operaria (de a una) suma con sumarse', async () => {
    montar(fila({ estado: 'activo', operarias: [laura] }), modo)
    await clic('Sumar operaria')
    const d = dialogo('Sumar operaria')
    expect(within(d).queryByRole('radio', { name: /Laura Paz/ })).not.toBeInTheDocument()
    fireEvent.click(within(d).getByRole('radio', { name: /Ana Rey/ }))
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'sumarse', empleadoId: 'e6', ...extra })
  })

  it('activo: Sacar operaria → elegir a quién → su resumen → salir (078)', async () => {
    montar(fila({ estado: 'activo', operarias: [laura, ines] }), modo)
    await clic('Sacar operaria')
    const d = dialogo('Sacar operaria')
    fireEvent.click(within(d).getByRole('radio', { name: /Inés Gil/ }))
    await clic('Confirmar', d)
    await clic('Sacar', dialogo('¿Sacar a Inés Gil?'))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado',
      id: 'v1',
      accion: 'salir',
      empleadoId: 'e5',
      cantidades: [{ empleadoId: 'e5', cantidad: 0, unidad: 'u' }],
      ...extra,
    })
  })

  it('activo: Finalizar muestra el resumen, sin cantidades, y finaliza (078)', async () => {
    montar(fila({ estado: 'activo', operarias: [laura, ines] }), modo)
    await clic('Finalizar')
    const c = dialogo('¿Finalizar la orden?')
    expect(within(c).queryByRole('textbox')).toBeNull()
    await clic('Finalizar', c)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado',
      id: 'v1',
      accion: 'finalizar',
      empleadoId: 'e2',
      cantidades: [
        { empleadoId: 'e2', cantidad: 0, unidad: 'u' },
        { empleadoId: 'e5', cantidad: 0, unidad: 'u' },
      ],
      ...extra,
    })
  })

  it('muestra los consumibles solo para ver (sin lote), en cualquier estado', () => {
    montar(fila({ estado: 'cola' }), modo)
    expect(screen.getByText('lista de consumibles')).toBeInTheDocument()
    expect(m.checklist).toHaveBeenCalledWith({ entidad: 'envasado', entidadId: 'v1' })
  })

  it('pausado: Reanudar y Sumar/Sacar operaria', async () => {
    montar(fila({ estado: 'pausado', operarias: [] }), modo)
    expect(screen.getByRole('button', { name: 'Reanudar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sumar operaria' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sacar operaria' })).toBeInTheDocument()
  })
})

describe('detalle de envasado: pausar y reanudar', () => {
  beforeEach(() => {
    for (const f of [m.accionPorOperaria, m.accionPanel, m.cargarCandidatas, m.checklist, onCambio]) f.mockReset()
    m.accionPorOperaria.mockResolvedValue(OK)
    m.cargarCandidatas.mockResolvedValue([{ empleado_id: 'e6', nombre: 'Ana Rey', ocupadaEn: null }])
  })

  it('la encargada pausa con el resumen, sin cantidades (078), por la primera operaria activa', async () => {
    montar(fila({ estado: 'activo', operarias: [laura, ines] }), encargada())
    await clic('Pausar')
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    await clic('Pausar', dialogo('¿Pausar la orden?'))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado',
      id: 'v1',
      accion: 'pausar',
      empleadoId: 'e2',
      registra: 'E1',
      cantidades: [
        { empleadoId: 'e2', cantidad: 0, unidad: 'u' },
        { empleadoId: 'e5', cantidad: 0, unidad: 'u' },
      ],
    })
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('«Falta cargar algo» lleva a Pallets sin pausar (078)', async () => {
    montar(fila({ estado: 'activo', operarias: [laura] }), encargada())
    await clic('Pausar')
    await clic('Falta cargar algo')
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
    expect(screen.getByRole('region', { name: 'Pallets' })).toHaveFocus()
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })

  it('«Pausar» después de un pallet, con una sola operaria, pausa sin preguntar (078)', async () => {
    montar(fila({ estado: 'activo', operarias: [laura] }), encargada())
    await clic('Tras un pallet')
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'pausar', empleadoId: 'e2' }))
  })

  it('el administrador también ve el resumen al pausar (078)', async () => {
    montar(fila({ estado: 'activo', operarias: [laura] }))
    await clic('Pausar')
    await clic('Pausar', dialogo('¿Pausar la orden?'))
    expect(m.accionPorOperaria).toHaveBeenCalledWith({
      entidad: 'envasado', id: 'v1', accion: 'pausar', empleadoId: 'e2', cantidades: [{ empleadoId: 'e2', cantidad: 0, unidad: 'u' }],
    })
  })

  it('la encargada reanuda eligiendo quién (nadie sigue activa en una orden pausada)', async () => {
    montar(fila({ estado: 'pausado', operarias: [] }), encargada())
    await clic('Reanudar')
    const d = dialogo('¿Quién reanuda?')
    fireEvent.click(within(d).getByRole('radio', { name: /Ana Rey/ }))
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'reanudar', empleadoId: 'e6', registra: 'E1' })
  })

  it('la encargada reanuda directo por la primera operaria si la orden pausada tiene abiertas', async () => {
    montar(fila({ estado: 'pausado', operarias: [laura, ines] }), encargada())
    await clic('Reanudar')
    expect(screen.queryByRole('dialog', { name: '¿Quién reanuda?' })).not.toBeInTheDocument()
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'reanudar', empleadoId: 'e2', registra: 'E1' })
  })

  it('a la última también se la puede sacar (queda sin terminar, 033); sin nadie no hay a quién', () => {
    for (const estado of ['activo', 'pausado'] as const) {
      const { unmount } = montar(fila({ estado, operarias: [laura] }), encargada())
      expect(screen.getByRole('button', { name: 'Sacar operaria' })).toBeEnabled()
      unmount()
    }
    montar(fila({ estado: 'pausado', operarias: [] }), encargada())
    expect(screen.getByRole('button', { name: 'Sacar operaria' })).toBeDisabled()
  })

  it('reanudar un envasado que quedó sin nadie pide quién lo retoma (también el administrador)', async () => {
    m.cargarCandidatas.mockResolvedValue([{ empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: null }])
    m.accionPorOperaria.mockResolvedValue(OK)
    m.accionPanel.mockReset()
    montar(fila({ estado: 'pausado', operarias: [] }))
    await clic('Reanudar')
    const d = screen.getByRole('dialog', { name: '¿Quién reanuda?' })
    fireEvent.click(within(d).getByRole('radio', { name: /Inés Gil/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    expect(m.accionPorOperaria).toHaveBeenLastCalledWith(expect.objectContaining({ accion: 'reanudar', empleadoId: 'e5' }))
    expect(m.accionPanel).not.toHaveBeenCalled()
  })

  it('el administrador pausa por el panel, sin operaria', async () => {
    montar(fila({ estado: 'activo', operarias: [laura] }))
    await clic('Pausar')
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })

  it('un NO_AUTORIZADO de la encargada la devuelve a «¿Quién sos?»', async () => {
    const olvidar = vi.fn()
    m.accionPorOperaria.mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso para esta acción.' })
    montar(fila({ estado: 'activo', operarias: [laura] }), encargada(olvidar))
    await clic('Pausar')
    await clic('Pausar', dialogo('¿Pausar la orden?'))
    expect(olvidar).toHaveBeenCalled()
  })
})

describe('detalle de fraccionado', () => {
  it('en cola también asigna operarias (sin iniciar)', async () => {
    m.cargarCandidatas.mockReset().mockResolvedValue([{ empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null }])
    m.accionPorOperaria.mockReset().mockResolvedValue(OK)
    montar(fila({ entidad: 'fraccionado', id: 'x1', fabricacion_id: null, descripcion: 'Pulidor 500 g' }), encargada())
    await clic('Asignar operarias')
    const d = dialogo('Asignar operarias')
    fireEvent.click(within(d).getByRole('checkbox', { name: /Laura Paz/ }))
    await clic('Confirmar', d)
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'fraccionado', id: 'x1', empleados: ['e2'], registra: 'E1' })
  })
})
