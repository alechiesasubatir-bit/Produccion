import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tarea } from '../domain/tareas'
import { Confirmacion } from './Confirmacion'
import { MisTareas } from './MisTareas'
import { TarjetaTarea } from './TarjetaTarea'

const m = vi.hoisted(() => ({ setVencimientoOrden: vi.fn(), verificarTanqueLimpio: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: {} }))
vi.mock('../lib/acciones', () => ({ setVencimientoOrden: m.setVencimientoOrden, verificarTanqueLimpio: m.verificarTanqueLimpio, guardarMp: vi.fn() }))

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

describe('MisTareas', () => {
  // la banda «Sin conexión» la muestra PlantaApp, junto con la franja de pausa
  it('sin conexión: botones deshabilitados', () => {
    const tareas = [tarea(), tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1' })]
    render(<MisTareas {...base} tareas={tareas} conectado={false} />)
    for (const b of screen.getAllByRole('button', { name: /Tomar|Pausar|Finalizar/ })) expect(b).toBeDisabled()
  })

  it('la tarea del tanque del QR va primera en disponibles', () => {
    const tareas = [tarea({ tanque_codigo: 'T-01' }), tarea({ tanque_codigo: 'T-03' })]
    render(<MisTareas {...base} tareas={tareas} tanque="T-03" />)
    const disponibles = screen.getByRole('region', { name: 'Disponibles para tomar' })
    expect(within(disponibles).getAllByRole('article')[0]).toHaveTextContent('T-03')
  })

  it('en cola con el tanque todavía ocupado, la tarjeta lo dice (061)', () => {
    render(<MisTareas {...base} tareas={[tarea({ tanque_codigo: 'T-03', tanque_ocupado: true }), tarea({ tanque_codigo: 'T-04' })]} />)
    const [ocupada, libre] = within(screen.getByRole('region', { name: 'Disponibles para tomar' })).getAllByRole('article')
    expect(within(ocupada).getByText('Tanque T-03 ocupado')).toBeInTheDocument()
    expect(within(libre).queryByText(/ocupado/)).toBeNull()
  })

  it('muestra el aviso como alerta', () => {
    render(<MisTareas {...base} tareas={[]} aviso="Esta tarea ya la finalizó Rosa Díaz a las 10:15." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Rosa Díaz')
  })
})

describe('antes de iniciar: tanque limpio (034) y vencimiento', () => {
  afterEach(() => {
    m.setVencimientoOrden.mockReset()
    m.verificarTanqueLimpio.mockReset()
  })
  const tanqueLimpio = (d: HTMLElement) => within(d).getByRole('checkbox', { name: 'Verifiqué que el tanque T-01 está limpio' })

  it('pide verificar el tanque limpio: sin la casilla no inicia; con ella verifica y recién ahí inicia', async () => {
    m.verificarTanqueLimpio.mockResolvedValue({ ok: true })
    const onAccion = vi.fn()
    const t = tarea({ vida_util_meses: 12 })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    const d = screen.getByRole('dialog', { name: 'Antes de iniciar' })
    expect(within(d).queryByLabelText('Fecha de vencimiento')).toBeNull()
    const iniciar = within(d).getByRole('button', { name: 'Iniciar' })
    expect(iniciar).toBeDisabled()
    fireEvent.click(tanqueLimpio(d))
    await act(async () => fireEvent.click(iniciar))
    expect(m.verificarTanqueLimpio).toHaveBeenCalledWith(t.id, 'E1')
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sin vencimiento ni plazo: la fecha va en el mismo paso y se guarda antes de iniciar', async () => {
    m.setVencimientoOrden.mockResolvedValue({ ok: true })
    m.verificarTanqueLimpio.mockResolvedValue({ ok: true })
    const onAccion = vi.fn()
    const t = tarea()
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    const d = screen.getByRole('dialog', { name: 'Antes de iniciar' })
    fireEvent.click(tanqueLimpio(d))
    expect(within(d).getByRole('button', { name: 'Iniciar' })).toBeDisabled()
    fireEvent.change(within(d).getByLabelText('Fecha de vencimiento'), { target: { value: '2027-12-02' } })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Iniciar' })))
    expect(m.setVencimientoOrden).toHaveBeenCalledWith({ entidad: 'fabricacion', id: t.id, fecha: '2027-12-02', empleadoId: 'E1' })
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
  })

  it('si no se puede guardar, no inicia y muestra el error', async () => {
    m.verificarTanqueLimpio.mockResolvedValue({ ok: false, codigo: 'RED', texto: 'Sin conexión. Revisá el WiFi.' })
    const onAccion = vi.fn()
    render(<MisTareas {...base} tareas={[tarea({ vida_util_meses: 12 })]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    const d = screen.getByRole('dialog', { name: 'Antes de iniciar' })
    fireEvent.click(tanqueLimpio(d))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Iniciar' })))
    expect(onAccion).not.toHaveBeenCalled()
    expect(within(d).getByRole('alert')).toHaveTextContent('Sin conexión')
  })
})

describe('operarias múltiples', () => {
  const ana = { empleado_id: 'E2', nombre: 'Ana', desde: '2026-10-21T10:00:00Z' }
  const laura = { empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z' }

  it('secciones Mías, En curso — sumarme y Disponibles; «Con: Ana» en compartidas', () => {
    const tareas = [
      tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura, ana] }),
      tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E2', operarias: [ana], producto: 'Detergente' }),
      tarea({ producto: 'Suavizante' }),
    ]
    render(<MisTareas {...base} tareas={tareas} />)
    expect(screen.getByRole('heading', { name: 'Mías' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'En curso — sumarme' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Disponibles' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Mis tareas' })).getByText('Con: Ana')).toBeInTheDocument()
    const en = screen.getByRole('region', { name: 'En curso para sumarme' })
    expect(within(en).getByRole('article')).toHaveTextContent('Detergente')
  })

  it('Sumarme pide confirmación y manda sumarse', () => {
    const onAccion = vi.fn()
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E2', operarias: [ana] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    expect(onAccion).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onAccion).toHaveBeenCalledWith(t, 'sumarse')
  })

  it('salir de una fabricación pide el motivo, no los litros (064)', () => {
    const onAccion = vi.fn()
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura, ana] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Salir de la orden' }))
    expect(screen.queryByRole('dialog', { name: /Cuántos/ })).toBeNull()
    const d = screen.getByRole('dialog', { name: '¿Por qué dejás la fabricación?' })
    fireEvent.click(within(d).getByRole('button', { name: 'Otra tarea' }))
    fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' }))
    expect(onAccion).toHaveBeenCalledWith(t, 'salir', undefined, 'Otra tarea')
  })

  it('pausar una fabricación pide el motivo (064)', () => {
    const onAccion = vi.fn()
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
    expect(onAccion).not.toHaveBeenCalled()
    const d = screen.getByRole('dialog', { name: '¿Por qué se pausa la fabricación?' })
    fireEvent.click(within(d).getByRole('button', { name: 'Falta MP' }))
    fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' }))
    expect(onAccion).toHaveBeenCalledWith(t, 'pausar', undefined, 'Falta MP')
  })

  it('siendo la última, puede «Dejar sin terminar» con un motivo (033, 064)', () => {
    const onAccion = vi.fn()
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    const dejar = screen.getByRole('button', { name: 'Dejar sin terminar' })
    expect(dejar).toBeEnabled()
    expect(dejar).toHaveAccessibleDescription('Si la dejás, queda pausada para que otra la siga')
    fireEvent.click(dejar)
    const d = screen.getByRole('dialog', { name: '¿Por qué dejás la fabricación?' })
    fireEvent.click(within(d).getByRole('button', { name: 'Fin de turno' }))
    fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' }))
    expect(onAccion).toHaveBeenCalledWith(t, 'salir', undefined, 'Fin de turno')
  })
})

describe('TarjetaTarea', () => {
  it('el lote del documento no se repite cuando es el mismo lote (fraccionados)', () => {
    render(<TarjetaTarea tarea={tarea({ entidad: 'fraccionado', lote: '99003', lote_doc: '99003' })} disponible habilitado cargadoEn={Date.now()} onAccion={() => {}} />)
    expect(screen.getAllByText(/99003/)).toHaveLength(1)
  })

  it('el lote del documento se muestra aparte si difiere del de la fabricación', () => {
    render(<TarjetaTarea tarea={tarea({ entidad: 'envasado', lote: 'L-FAB', lote_doc: '99001' })} disponible habilitado cargadoEn={Date.now()} onAccion={() => {}} />)
    expect(screen.getByText('Lote L-FAB')).toBeInTheDocument()
    expect(screen.getByText('Lote doc. 99001')).toBeInTheDocument()
  })

  it('disponible: botón Tomar que inicia', () => {
    const onAccion = vi.fn()
    render(<TarjetaTarea tarea={tarea()} disponible habilitado cargadoEn={Date.now()} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tomar' }))
    expect(onAccion).toHaveBeenCalledWith('iniciar')
  })

  it('fabricando: Pausar y Finalizar, nunca Cancelar', () => {
    render(
      <TarjetaTarea
        tarea={tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1' })}
        disponible={false}
        habilitado
        cargadoEn={Date.now()}
        onAccion={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
  })

  describe('cronómetro', () => {
    afterEach(() => vi.useRealTimers())
    it('avanza cada segundo si está corriendo', () => {
      vi.useFakeTimers()
      render(
        <TarjetaTarea
          tarea={tarea({ estado: 'fabricando', corriendo: true, min_efectivos: 1, operaria_1: 'E1' })}
          disponible={false}
          habilitado
          cargadoEn={Date.now()}
          onAccion={() => {}}
        />,
      )
      expect(screen.getByRole('timer')).toHaveTextContent('01:00')
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.getByRole('timer')).toHaveTextContent('01:05')
    })
  })
})

describe('Confirmacion', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('con reduced motion el mensaje se ve igual (sin animación) antes de volver', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    const onFin = vi.fn()
    render(<Confirmacion color="#db2777" texto="Listo: finalizaste Lavandina · 1000 L" onFin={onFin} />)
    expect(screen.getByText('Listo: finalizaste Lavandina · 1000 L')).toBeInTheDocument()
    expect(onFin).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1300))
    expect(onFin).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('vencimiento y etiqueta', () => {
  const laura = { empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z' }
  const propia = (over: Partial<Tarea> = {}) =>
    tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura], ...over })

  it('muestra «Vence: 12/05/2027» con botón para cambiarlo', () => {
    render(<MisTareas {...base} tareas={[propia({ vencimiento: '2027-05-12' })]} />)
    expect(screen.getByText('Vence: 12/05/2027')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar vencimiento' })).toBeInTheDocument()
  })

  it('sin vencimiento ofrece «Cargar vencimiento» y guarda la fecha elegida', async () => {
    m.setVencimientoOrden.mockReset().mockResolvedValue({ ok: true })
    const t = propia()
    render(<MisTareas {...base} tareas={[t]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cargar vencimiento' }))
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-05-12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() =>
      expect(m.setVencimientoOrden).toHaveBeenCalledWith({ entidad: 'fabricacion', id: t.id, fecha: '2027-05-12', empleadoId: 'E1' }),
    )
    expect(await screen.findByText('Vence: 12/05/2027')).toBeInTheDocument()
  })

  it('muestra el error del servidor', async () => {
    m.setVencimientoOrden.mockReset().mockResolvedValue({ ok: false, codigo: 'NO_PARTICIPA', texto: 'No estás en esta orden.' })
    render(<MisTareas {...base} tareas={[propia()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cargar vencimiento' }))
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-05-12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('No estás en esta orden.')).toBeInTheDocument()
  })

  it('no hay vencimiento en tarjetas ajenas o disponibles', () => {
    render(<MisTareas {...base} tareas={[tarea({ vencimiento: '2027-05-12' })]} />)
    expect(screen.queryByText(/Vence:/)).not.toBeInTheDocument()
  })

  it('Mis tareas no muestra envasados ni fraccionados ni su checklist de consumibles', () => {
    const e = { estado: 'activo' as const, corriendo: true, operaria_1: 'E1', operarias: [laura], consumibles_total: 2, tanque_codigo: null }
    render(<MisTareas {...base} tareas={[tarea({ ...e, entidad: 'envasado' }), tarea({ ...e, entidad: 'fraccionado' })]} />)
    expect(screen.getByText('No tenés tareas en curso.')).toBeInTheDocument()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(screen.queryByText(/consumibles/i)).toBeNull()
  })
})
