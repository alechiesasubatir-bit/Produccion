import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asignar, candidatasDe } from './asignar'

const m = vi.hoisted(() => ({ accionPorOperaria: vi.fn(), asignarEnEspera: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPorOperaria: m.accionPorOperaria, asignarEnEspera: m.asignarEnEspera }))

const nombres = new Map([
  ['e2', 'Laura Paz'],
  ['e5', 'Inés Gil'],
  ['e6', 'Ana Rey'],
])
const orden = { entidad: 'envasado' as const, id: 'v1', estado: 'cola' }

describe('asignar', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.asignarEnEspera.mockReset().mockResolvedValue({ ok: true, movidas: [] })
  })

  it('inicia con la primera y suma a las demás, en orden', async () => {
    expect(await asignar(orden, ['e2', 'e5'], nombres, 'E1')).toEqual({ ok: true })
    expect(m.accionPorOperaria.mock.calls.map(([p]) => [p.accion, p.empleadoId, p.registra])).toEqual([
      ['iniciar', 'e2', 'E1'],
      ['sumarse', 'e5', 'E1'],
    ])
  })

  it('en admin va sin registra', async () => {
    await asignar(orden, ['e2'], nombres)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', accion: 'iniciar', empleadoId: 'e2' })
  })

  it('si la orden ya está en marcha o pausada, todas entran con sumarse', async () => {
    await asignar({ ...orden, estado: 'activo' }, ['e2', 'e5'], nombres)
    expect(m.accionPorOperaria.mock.calls.map(([p]) => p.accion)).toEqual(['sumarse', 'sumarse'])
  })

  it('corta en la primera falla y dice a quién no pudo sumar', async () => {
    m.accionPorOperaria
      .mockResolvedValueOnce({ ok: true, fabricacionCerrada: false })
      .mockResolvedValueOnce({ ok: false, codigo: 'OPERARIA_OCUPADA', texto: 'Ya estás envasando Lavandina 5 L.', detalle: 'Lavandina 5 L' })
    expect(await asignar(orden, ['e2', 'e5', 'e6'], nombres)).toEqual({
      ok: false,
      texto: 'No pude sumar a Inés Gil: ya está en Lavandina 5 L.',
    })
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(2)
  })

  it('sin detalle usa «otra orden»', async () => {
    m.accionPorOperaria
      .mockResolvedValueOnce({ ok: true, fabricacionCerrada: false })
      .mockResolvedValueOnce({ ok: false, codigo: 'OPERARIA_OCUPADA', texto: 'Ya estás en otro envasado.' })
    expect(await asignar(orden, ['e2', 'e5'], nombres)).toEqual({ ok: false, texto: 'No pude sumar a Inés Gil: ya está en otra orden.' })
  })

  it('otras fallas al sumar muestran el texto del error', async () => {
    m.accionPorOperaria
      .mockResolvedValueOnce({ ok: true, fabricacionCerrada: false })
      .mockResolvedValueOnce({ ok: false, codigo: 'PAUSA_GENERAL', texto: 'La planta está en pausa general desde las 16:30.' })
    expect(await asignar(orden, ['e2', 'e5'], nombres)).toEqual({
      ok: false,
      texto: 'No pude sumar a Inés Gil: La planta está en pausa general desde las 16:30.',
    })
  })

  it('si falla el iniciar devuelve el texto tal cual (pausa general con su hora)', async () => {
    m.accionPorOperaria.mockResolvedValueOnce({ ok: false, codigo: 'PAUSA_GENERAL', texto: 'La planta está en pausa general desde las 16:30.' })
    expect(await asignar(orden, ['e2', 'e5'], nombres)).toEqual({ ok: false, texto: 'La planta está en pausa general desde las 16:30.' })
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
  })

  it('VENCIMIENTO_FALTA: a la encargada le pide que lo cargue un administrador; al admin, el texto de siempre', async () => {
    const falta = { ok: false, codigo: 'VENCIMIENTO_FALTA', texto: 'Falta la fecha de vencimiento: cargala para iniciar.' }
    m.accionPorOperaria.mockResolvedValueOnce(falta)
    expect(await asignar(orden, ['e2'], nombres, 'E1')).toEqual({
      ok: false,
      texto: 'Falta el vencimiento: pedile a un administrador que lo cargue.',
    })
    m.accionPorOperaria.mockResolvedValueOnce(falta)
    expect(await asignar(orden, ['e2'], nombres)).toEqual({ ok: false, texto: 'Falta la fecha de vencimiento: cargala para iniciar.' })
  })

  it('un NO_AUTORIZADO se propaga con su código para que la encargada vuelva a elegir quién es', async () => {
    m.accionPorOperaria.mockResolvedValueOnce({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso para esta acción.' })
    expect(await asignar(orden, ['e2'], nombres, 'E1')).toEqual({
      ok: false,
      codigo: 'NO_AUTORIZADO',
      texto: 'No tenés permiso para esta acción.',
    })
  })
})

describe('asignar con operarias ocupadas', () => {
  const nom = new Map([
    ['e1', 'Ana'],
    ['e2', 'Rosa'],
    ['e3', 'Eva'],
  ])
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true, fabricacionCerrada: false })
    m.asignarEnEspera.mockReset().mockResolvedValue({ ok: true, movidas: [] })
  })

  it('en cola con alguna ocupada: una sola llamada asignarEnEspera con todas', async () => {
    expect(await asignar(orden, ['e1', 'e2'], nom, undefined, new Set(['e2']))).toEqual({ ok: true, enEspera: ['Ana', 'Rosa'] })
    expect(m.asignarEnEspera).toHaveBeenCalledTimes(1)
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e1', 'e2'] })
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })

  it('con todas libres es igual que hoy', async () => {
    expect(await asignar(orden, ['e1', 'e2'], nom, 'E9', new Set(['e7']))).toEqual({ ok: true })
    expect(m.accionPorOperaria.mock.calls.map(([p]) => p.accion)).toEqual(['iniciar', 'sumarse'])
    expect(m.asignarEnEspera).not.toHaveBeenCalled()
  })

  it('en una orden activa suma las libres y deja en espera las ocupadas más las que ya esperaban', async () => {
    const r = await asignar({ ...orden, estado: 'activo', esperando: ['e3'] }, ['e1', 'e2'], nom, 'E9', new Set(['e2']))
    expect(r).toEqual({ ok: true, enEspera: ['Eva', 'Rosa'] })
    expect(m.accionPorOperaria.mock.calls.map(([p]) => [p.accion, p.empleadoId])).toEqual([['sumarse', 'e1']])
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e3', 'e2'], registra: 'E9' })
  })

  it('no repite a una que ya esperaba y se vuelve a elegir ocupada', async () => {
    const r = await asignar({ ...orden, estado: 'activo', esperando: ['e2'] }, ['e2'], nom, undefined, new Set(['e2']))
    expect(r).toEqual({ ok: true, enEspera: ['Rosa'] })
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e2'] })
  })

  it('en una orden activa, la libre que se suma deja de esperar (no vuelve a la lista de espera)', async () => {
    const r = await asignar({ ...orden, estado: 'activo', esperando: ['e1', 'e2'] }, ['e1', 'e3'], new Map([...nom, ['e3', 'Eva']]), undefined, new Set(['e3']))
    expect(r).toEqual({ ok: true, enEspera: ['Rosa', 'Eva'] })
    expect(m.accionPorOperaria.mock.calls.map(([p]) => [p.accion, p.empleadoId])).toEqual([['sumarse', 'e1']])
    expect(m.asignarEnEspera).toHaveBeenCalledWith({ entidad: 'envasado', id: 'v1', empleados: ['e2', 'e3'] })
  })

  it('si falla sumar a una libre corta y no llama a asignarEnEspera', async () => {
    m.accionPorOperaria.mockResolvedValueOnce({ ok: false, codigo: 'PAUSA_GENERAL', texto: 'Pausa.' })
    const r = await asignar({ ...orden, estado: 'activo' }, ['e1', 'e2'], nom, undefined, new Set(['e2']))
    expect(r.ok).toBe(false)
    expect(m.asignarEnEspera).not.toHaveBeenCalled()
  })

  it('si asignarEnEspera falla devuelve su texto', async () => {
    m.asignarEnEspera.mockResolvedValueOnce({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso.' })
    expect(await asignar(orden, ['e2'], nom, 'E1', new Set(['e2']))).toEqual({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso.' })
  })
})

describe('candidatasDe', () => {
  const ops = [
    { empleado_id: 'e2', nombre: 'Laura Paz', rol: 'operaria', activo: true },
    { empleado_id: 'e3', nombre: 'Ruth Gil', rol: 'fabricante', activo: true },
    { empleado_id: 'e4', nombre: 'Marta Sol', rol: 'encargada', activo: true },
    { empleado_id: 'e5', nombre: 'Inés Gil', rol: 'operaria', activo: true },
    { empleado_id: 'e6', nombre: 'Baja Vieja', rol: 'operaria', activo: false },
  ]
  const flujo = [
    { entidad: 'envasado', estado: 'activo', tanque_codigo: 'T-03', operarias: [{ empleado_id: 'e5', nombre: 'Inés Gil', desde: 'x' }] },
    { entidad: 'envasado', estado: 'pausado', tanque_codigo: 'T-04', operarias: [{ empleado_id: 'e2', nombre: 'Laura Paz', desde: 'x' }] },
    { entidad: 'fabricacion', estado: 'fabricando', tanque_codigo: 'T-05', operarias: [{ empleado_id: 'e2', nombre: 'Laura Paz', desde: 'x' }] },
  ]

  it('solo operarias activas; ocupada = activa en otro envasado o fraccionado', () => {
    expect(candidatasDe(ops, flujo as never)).toEqual([
      { empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null },
      { empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
    ])
  })

  it('nombra fraccionados como Fraccionado y excluye a las ya presentes en la orden', () => {
    const f = [{ entidad: 'fraccionado', estado: 'activo', tanque_codigo: null, descripcion: 'Pulidor 500 g', operarias: [{ empleado_id: 'e2', nombre: 'Laura Paz', desde: 'x' }] }]
    expect(candidatasDe(ops, f as never, ['e5'])).toEqual([{ empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: 'Fraccionado Pulidor 500 g', asignadaEn: null }])
  })

  it('asignadaEn: la orden donde espera, salvo la propia', () => {
    const f = [{ id: 'ENV9', entidad: 'envasado', estado: 'cola', tanque_codigo: null, descripcion: 'Lavandina 5 L', operarias: [], asignadas: [{ empleado_id: 'e2', nombre: 'Laura Paz', ocupada_en: null }] }]
    expect(candidatasDe(ops, f as never)[0]).toMatchObject({ empleado_id: 'e2', asignadaEn: 'Envasado Lavandina 5 L' })
    expect(candidatasDe(ops, f as never, [], 'ENV9')[0]).toMatchObject({ empleado_id: 'e2', asignadaEn: null })
  })
})
