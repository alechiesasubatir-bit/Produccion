import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tarea } from '../domain/tareas'
import { MisTareas } from './MisTareas'

const m = vi.hoisted(() => ({ asignarTanque: vi.fn(), cargarTanques: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: {} }))
vi.mock('../lib/acciones', () => ({ asignarTanque: m.asignarTanque, setVencimientoOrden: vi.fn(), verificarTanqueLimpio: vi.fn(), guardarMp: vi.fn() }))
vi.mock('../panel/datosAsignarTanque', () => ({ cargarTanques: m.cargarTanques }))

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
    lote_doc: null,
    consumibles_total: 0,
    consumibles_con_lote: 0,
    vencimiento: null,
    vida_util_meses: null, orden_cola: null, prioritaria: false, tanque_ocupado: false,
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
    mp_total: 0,
    mp_completas: 0,
    ...over,
  }
}

const base = {
  nombre: 'Laura Paz',
  empleadoId: 'E1',
  tanque: null,
  conectado: true,
  cargadoEn: Date.now(),
  aviso: null,
  onAccion: () => {},
  onSalir: () => {},
}

// La fabricante elige o cambia el tanque de una fabricación en cola (071)
describe('MisTareas: elegir tanque', () => {
  beforeEach(() => {
    m.asignarTanque.mockReset().mockResolvedValue({ ok: true })
    m.cargarTanques.mockReset().mockResolvedValue([
      { tanque_id: 'k1', codigo: 'T-01', capacidad_l: 2000, estado: 'libre' },
      { tanque_id: 'k2', codigo: 'T-02', capacidad_l: 500, estado: 'libre' },
      { tanque_id: 'k3', codigo: 'T-03', capacidad_l: 3000, estado: 'fabricando' },
    ])
  })

  it('sin tanque: «Elegir tanque», los chicos no se eligen y asigna con la fabricante', async () => {
    render(<MisTareas {...base} tareas={[tarea({ tanque_codigo: null })]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Elegir tanque' })))
    const d = screen.getByRole('dialog', { name: 'Elegir tanque' })
    expect(within(d).getByRole('button', { name: /T-02 · 500 L · no entra/ })).toBeDisabled()
    fireEvent.click(within(d).getByRole('button', { name: /T-01/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Asignar T-01' })))
    expect(m.asignarTanque).toHaveBeenCalledWith(expect.stringMatching(/^t/), 'k1', 'E1')
    expect(screen.queryByRole('dialog', { name: 'Elegir tanque' })).toBeNull()
  })

  it('con tanque: «Cambiar tanque»; el ocupado se elige con aviso', async () => {
    render(<MisTareas {...base} tareas={[tarea({ tanque_codigo: 'T-01' })]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cambiar tanque' })))
    const d = screen.getByRole('dialog', { name: 'Cambiar tanque' })
    fireEvent.click(within(d).getByRole('button', { name: /T-03 · 3000 L · ocupado/ }))
    expect(within(d).getByText(/la orden queda en cola/)).toBeInTheDocument()
  })

  it('si la base lo rechaza, muestra el motivo y no cierra', async () => {
    m.asignarTanque.mockResolvedValue({ ok: false, codigo: 'TANQUE_OCUPADO', texto: 'El tanque T-01 todavía está ocupado.' })
    render(<MisTareas {...base} tareas={[tarea({ tanque_codigo: null })]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Elegir tanque' })))
    const d = screen.getByRole('dialog', { name: 'Elegir tanque' })
    fireEvent.click(within(d).getByRole('button', { name: /T-01/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Asignar T-01' })))
    expect(within(d).getByRole('alert')).toHaveTextContent('T-01 todavía está ocupado')
  })

  it('en curso no aparece', () => {
    render(<MisTareas {...base} tareas={[tarea({ estado: 'fabricando', operaria_1: 'E1' })]} />)
    expect(screen.queryByRole('button', { name: /tanque/i })).toBeNull()
  })
})
