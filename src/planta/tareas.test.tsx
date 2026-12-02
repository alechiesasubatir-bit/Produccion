import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tarea } from '../domain/tareas'
import { Confirmacion } from './Confirmacion'
import { MisTareas } from './MisTareas'
import { TarjetaTarea } from './TarjetaTarea'

const m = vi.hoisted(() => ({ setVencimientoOrden: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: {} }))
vi.mock('../lib/acciones', () => ({ setVencimientoOrden: m.setVencimientoOrden, guardarMp: vi.fn() }))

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
    vida_util_meses: null,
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

  it('muestra el aviso como alerta', () => {
    render(<MisTareas {...base} tareas={[]} aviso="Esta tarea ya la finalizó Rosa Díaz a las 10:15." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Rosa Díaz')
  })
})

describe('vencimiento al iniciar', () => {
  afterEach(() => m.setVencimientoOrden.mockReset())

  it('fabricación sin vencimiento: lo pide, lo guarda y recién ahí inicia', async () => {
    m.setVencimientoOrden.mockResolvedValue({ ok: true })
    const onAccion = vi.fn()
    const t = tarea()
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    expect(onAccion).not.toHaveBeenCalled()
    const d = screen.getByRole('dialog', { name: 'Fecha de vencimiento' })
    const guardar = within(d).getByRole('button', { name: 'Guardar e iniciar' })
    expect(guardar).toBeDisabled()
    fireEvent.change(within(d).getByLabelText('Fecha de vencimiento'), { target: { value: '2027-12-02' } })
    await act(async () => fireEvent.click(guardar))
    expect(m.setVencimientoOrden).toHaveBeenCalledWith({ entidad: 'fabricacion', id: t.id, fecha: '2027-12-02', empleadoId: 'E1' })
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('si no se puede guardar el vencimiento, no inicia y muestra el error', async () => {
    m.setVencimientoOrden.mockResolvedValue({ ok: false, codigo: 'RED', texto: 'Sin conexión. Revisá el WiFi.' })
    const onAccion = vi.fn()
    render(<MisTareas {...base} tareas={[tarea()]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    const d = screen.getByRole('dialog', { name: 'Fecha de vencimiento' })
    fireEvent.change(within(d).getByLabelText('Fecha de vencimiento'), { target: { value: '2027-12-02' } })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Guardar e iniciar' })))
    expect(onAccion).not.toHaveBeenCalled()
    expect(within(d).getByRole('alert')).toHaveTextContent('Sin conexión')
  })

  it('con vencimiento cargado inicia directo', () => {
    const onAccion = vi.fn()
    const t = tarea({ vencimiento: '2027-12-02' })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
    expect(m.setVencimientoOrden).not.toHaveBeenCalled()
  })

  it('sin fecha pero con plazo en el producto: inicia directo (la fecha la pone la base)', () => {
    const onAccion = vi.fn()
    const t = tarea({ vida_util_meses: 12 })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    ['envasado', { entidad: 'envasado' as const }],
    ['fraccionado', { entidad: 'fraccionado' as const, tanque_codigo: null }],
  ])('%s sin fecha ni plazo: pide la fecha y la guarda en esa orden', async (entidad, over) => {
    m.setVencimientoOrden.mockResolvedValue({ ok: true })
    const onAccion = vi.fn()
    const t = tarea(over)
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    const d = screen.getByRole('dialog', { name: 'Fecha de vencimiento' })
    fireEvent.change(within(d).getByLabelText('Fecha de vencimiento'), { target: { value: '2027-12-02' } })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Guardar e iniciar' })))
    expect(m.setVencimientoOrden).toHaveBeenCalledWith({ entidad, id: t.id, fecha: '2027-12-02', empleadoId: 'E1' })
    expect(onAccion).toHaveBeenCalledWith(t, 'iniciar')
  })

  it('si el plazo se borró mientras tanto: tras el aviso y la recarga, el siguiente toque pide la fecha', () => {
    const onAccion = vi.fn()
    const vieja = tarea({ vida_util_meses: 12 })
    const { rerender } = render(<MisTareas {...base} tareas={[vieja]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    expect(onAccion).toHaveBeenCalledWith(vieja, 'iniciar')
    rerender(
      <MisTareas
        {...base}
        tareas={[{ ...vieja, vida_util_meses: null }]}
        onAccion={onAccion}
        aviso="Falta la fecha de vencimiento: cargala para iniciar."
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Falta la fecha de vencimiento')
    fireEvent.click(screen.getByRole('button', { name: /Tomar/ }))
    expect(screen.getByRole('dialog', { name: 'Fecha de vencimiento' })).toBeInTheDocument()
    expect(onAccion).toHaveBeenCalledTimes(1)
  })
})

describe('operarias múltiples', () => {
  const ana = { empleado_id: 'E2', nombre: 'Ana', desde: '2026-10-21T10:00:00Z' }
  const laura = { empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z' }
  const rosa = { empleado_id: 'E3', nombre: 'Rosa', desde: '2026-10-21T10:00:00Z' }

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

  it('Salir en envasado abre un campo y manda cantidades', () => {
    const onAccion = vi.fn()
    const t = tarea({ entidad: 'envasado', estado: 'activo', corriendo: true, operaria_1: 'E1', operarias: [laura, ana] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Salir de la orden' }))
    const d = screen.getByRole('dialog', { name: '¿Cuánto envasaste?' })
    expect(within(d).getAllByRole('textbox')).toHaveLength(1)
    expect(d).toHaveTextContent('Laura Paz')
    fireEvent.change(within(d).getByRole('textbox'), { target: { value: '12' } })
    fireEvent.click(within(d).getByRole('button', { name: /Confirmar|Listo|Aceptar/ }))
    expect(onAccion).toHaveBeenCalledWith(t, 'salir', [{ empleadoId: 'E1', cantidad: 12, unidad: 'L' }])
  })

  it('Salir en fabricación confirma y manda sin cantidades', () => {
    const onAccion = vi.fn()
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura, ana] })
    render(<MisTareas {...base} tareas={[t]} onAccion={onAccion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Salir de la orden' }))
    expect(screen.getByText('Tus MP cargadas quedan registradas a tu nombre')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onAccion).toHaveBeenCalledWith(t, 'salir')
  })

  it('siendo la última, Salir está deshabilitado con el motivo', () => {
    const t = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [laura] })
    render(<MisTareas {...base} tareas={[t]} />)
    expect(screen.getByRole('button', { name: 'Salir de la orden' })).toBeDisabled()
    expect(screen.getByText('Sos la última: pausá o finalizá')).toBeInTheDocument()
  })

  it('Finalizar envasado con 2 operarias abre 2 campos con sus nombres', () => {
    const t = tarea({ entidad: 'envasado', estado: 'activo', corriendo: true, operaria_1: 'E1', operarias: [laura, rosa] })
    render(<MisTareas {...base} tareas={[t]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    const d = screen.getByRole('dialog', { name: '¿Cuánto envasó cada una?' })
    expect(within(d).getAllByRole('textbox')).toHaveLength(2)
    expect(d).toHaveTextContent('Laura Paz')
    expect(d).toHaveTextContent('Rosa')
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

  it('fraccionado propio: muestra la fecha y deja cambiarla', () => {
    render(<MisTareas {...base} tareas={[propia({ entidad: 'fraccionado', estado: 'activo', tanque_codigo: null, vencimiento: '2027-12-02' })]} />)
    expect(screen.getByText('Vence: 02/12/2027')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar vencimiento' })).toBeInTheDocument()
  })

  it('envasado propio: la fecha se ve pero no se edita (es la del granel)', () => {
    render(<MisTareas {...base} tareas={[propia({ entidad: 'envasado', estado: 'activo', vencimiento: '2027-12-02' })]} />)
    expect(screen.getByText('Vence: 02/12/2027')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cambiar vencimiento' })).toBeNull()
  })

  it('envasado propio sin fecha (granel sin fecha, iniciado desde el panel): deja cargarla en el envasado', async () => {
    m.setVencimientoOrden.mockReset().mockResolvedValue({ ok: true })
    const t = propia({ entidad: 'envasado', estado: 'activo' })
    render(<MisTareas {...base} tareas={[t]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cargar vencimiento' }))
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), { target: { value: '2027-05-12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() =>
      expect(m.setVencimientoOrden).toHaveBeenCalledWith({ entidad: 'envasado', id: t.id, fecha: '2027-05-12', empleadoId: 'E1' }),
    )
  })

  it('no hay vencimiento en tarjetas ajenas o disponibles', () => {
    render(<MisTareas {...base} tareas={[tarea({ vencimiento: '2027-05-12' })]} />)
    expect(screen.queryByText(/Vence:/)).not.toBeInTheDocument()
  })

  it('envasado muestra la etiqueta o «Sin etiquetar»', () => {
    const e = { entidad: 'envasado' as const, estado: 'cola' as const, tanque_codigo: null }
    render(<MisTareas {...base} tareas={[tarea({ ...e, etiqueta: 'Etiqueta-test' }), tarea({ ...e, etiqueta: null })]} />)
    expect(screen.getByText('Etiqueta: Etiqueta-test')).toBeInTheDocument()
    expect(screen.getByText('Sin etiquetar')).toBeInTheDocument()
  })
})
