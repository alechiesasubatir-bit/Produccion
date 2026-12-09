import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clasificarTareas, type Tarea } from '../domain/tareas'
import { MisTareas, type ParametrosEnviados } from './MisTareas'

const m = vi.hoisted(() => ({ registrarControl: vi.fn(), enviarParametros: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: {} }))
vi.mock('../lib/acciones', () => ({
  registrarControl: m.registrarControl,
  enviarParametros: m.enviarParametros,
  setVencimientoOrden: vi.fn(),
  guardarMp: vi.fn(),
}))

let n = 0
function tarea(over: Partial<Tarea> = {}): Tarea {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `t${n}`,
    estado: 'cola',
    producto: 'Lavandina',
    color: '#0284c7',
    producto_tipo: null,
    operarias: [],
    etiqueta: null,
    control_intento: null,
    control_rechazo: null,
    vencimiento: null,
    tanque_codigo: 'T-01',
    presentacion: null,
    cantidad: null,
    litros: 1000,
    lote: 'L-1',
    descripcion: null,
    operaria_1: null,
    operaria_2: null,
    listo: true,
    inicio: null,
    min_efectivos: null,
    corriendo: false,
    created_at: `2026-10-21T10:${String(n).padStart(2, '0')}:00Z`,
    mp_total: 0,
    mp_completas: 0,
    ...over,
  } as Tarea
}

function montar(tareas: Tarea[], onControlado = vi.fn(), enviados: Map<string, ParametrosEnviados> = new Map()) {
  render(
    <MisTareas
      enviados={enviados}
      nombre="Laura Paz"
      tareas={tareas}
      empleadoId="E1"
      tanque={null}
      conectado
      cargadoEn={0}
      aviso={null}
      onAccion={vi.fn()}
      onControlado={onControlado}
      onSalir={vi.fn()}
    />,
  )
  return onControlado
}

const enControl = () => tarea({ estado: 'en_control', control_intento: 2, operaria_1: 'E1', operarias: [{ empleado_id: 'E1', nombre: 'Laura Paz', desde: '' }] })
const marcar = (grupo: string, op: 'OK' | 'No OK') =>
  fireEvent.click(within(screen.getByRole('group', { name: grupo })).getByRole('button', { name: op }))

describe('control para liberación en la tablet', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('en_control no es "en curso" ni mía: va solo al grupo En control', () => {
    const t = enControl()
    const c = clasificarTareas([t], 'E1')
    expect(c.enControl).toEqual([t])
    expect(c.mias).toEqual([])
    expect(clasificarTareas([t], 'E2').enCurso).toEqual([])
  })

  it('grupo «Parámetros de liberación» debajo de «Mías», con Intento N y solo Controlar', () => {
    montar([enControl()])
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(titulos.slice(0, 2)).toEqual(['Mías', 'Parámetros de liberación'])
    const g = within(screen.getByRole('region', { name: 'Parámetros de liberación' }))
    expect(g.getByText('Intento 2')).toBeInTheDocument()
    expect(g.getAllByRole('button').map((b) => b.textContent)).toEqual(['Parámetros de liberación'])
  })

  it('flujo: la fabricante carga los parámetros y los envía a liberación (no aprueba)', async () => {
    m.enviarParametros.mockResolvedValue({ ok: true })
    const t = enControl()
    const onControlado = montar([t])
    fireEvent.click(screen.getByRole('button', { name: 'Parámetros de liberación' }))
    expect(screen.getByText(/Parámetros de liberación — Intento 2/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprobar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Rechazar' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lleva parámetros' }))
    fireEvent.change(screen.getByLabelText('pH'), { target: { value: '7,5' } })
    fireEvent.change(screen.getByLabelText('Densidad'), { target: { value: '1,02' } })
    fireEvent.change(screen.getByLabelText('Viscosidad'), { target: { value: '850' } })
    marcar('Perfume', 'OK')
    marcar('Visual', 'OK')
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a liberación' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, enviar' })))
    expect(m.enviarParametros).toHaveBeenCalledWith(
      expect.objectContaining({ fabricacionId: t.id, empleadoId: 'E1', conParametros: true, ph: 7.5, densidad: 1.02, viscosidad: 850, perfumeOk: true, visualOk: true }),
    )
    expect(m.registrarControl).not.toHaveBeenCalled()
    await waitFor(() => expect(onControlado).toHaveBeenCalledWith(t, 'enviado'))
  })

  it('con los parámetros ya enviados: «Esperando liberación» y al reabrir aparecen cargados', () => {
    const t = enControl()
    const enviado: ParametrosEnviados = {
      fabricacion_id: t.id, con_parametros: true, ph: 7.5, densidad: 1.02, viscosidad: null, perfume_ok: true, perfume_comentario: null,
      visual_ok: false, visual_comentario: 'turbio', observaciones: 'ok', cargado_empleado: 'E1', cargado_at: '2026-12-08T10:00:00Z',
    }
    montar([t], vi.fn(), new Map([[t.id, enviado]]))
    const g = within(screen.getByRole('region', { name: 'Parámetros de liberación' }))
    expect(g.getByText('Esperando liberación')).toBeInTheDocument()
    fireEvent.click(g.getByRole('button', { name: 'Volver a enviar parámetros' }))
    expect(screen.getByLabelText('pH')).toHaveValue('7,5')
    expect(screen.getByLabelText('¿Qué está mal con lo visual?')).toHaveValue('turbio')
  })

  it('fabricación rechazada vuelve sin nadie: aparece en «En curso — sumarme» también para quien la empezó', () => {
    // Tras el rechazo la vista trae operarias = [] y operaria_1 sigue siendo quien la fabricó (E1 = la que mira).
    const t = tarea({ estado: 'fabricando', operaria_1: 'E1', operarias: [], control_intento: 2, control_rechazo: 'pH alto', corriendo: true })
    montar([t])
    const g = within(screen.getByRole('region', { name: 'En curso para sumarme' }))
    expect(g.getByText('Rechazado: pH alto')).toBeInTheDocument()
    expect(g.getByRole('button', { name: 'Sumarme' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Mis tareas' })).queryByText('Rechazado: pH alto')).toBeNull()
  })
})

describe('tablet: orden asignada a otra fabricante', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })
  it('aparece en Disponibles con «Asignada a …» y se puede iniciar', () => {
    const t = tarea({ operaria_1: 'E7' })
    render(
      <MisTareas
        nombre="Laura Paz"
        tareas={[t]}
        empleadoId="E1"
        tanque={null}
        conectado
        cargadoEn={0}
        aviso={null}
        operarias={[{ empleado_id: 'E7', nombre: 'Noelia Bentancur' } as never]}
        onAccion={vi.fn()}
        onSalir={vi.fn()}
      />,
    )
    const g = within(screen.getByRole('region', { name: 'Disponibles para tomar' }))
    expect(g.getByText('Asignada a Noelia Bentancur')).toBeInTheDocument()
    expect(g.getByRole('button', { name: 'Tomar' })).toBeEnabled()
  })
})

