import { describe, expect, it } from 'vitest'
import { columnaFlujo, type FilaFlujo } from '../domain/flujo'
import { TANQUES } from './catalogo'
import { crearSimulador } from './simulador'

const INICIO = Date.parse('2026-10-21T09:00:00-03:00')
type Tanque = { tanque_id: string; codigo: string; estado: string; fabricacion_id: string | null; litros: number | null; litros_restantes: number | null }

const tanques = (s: ReturnType<typeof crearSimulador>) => s.consultar('v_tanque_estado') as Tanque[]
const flujo = (s: ReturnType<typeof crearSimulador>) => s.consultar('v_flujo') as FilaFlujo[]

const CONTROL_OK = {
  ph: 7.2, densidad: 1.02, perfumeOk: true, perfumeComentario: null, visualOk: true, visualComentario: null,
  observaciones: null, resultado: 'aprobado', fabricacionId: '',
}

describe('simulador de la demo', () => {
  it('arranca con casi todos los tanques en producción y todas las columnas del flujo con algo', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 7 })
    const ocupados = tanques(s).filter((t) => t.estado !== 'libre')
    expect(tanques(s)).toHaveLength(TANQUES.length)
    expect(ocupados.length).toBeGreaterThanOrEqual(TANQUES.length - 3)
    const columnas = new Set(flujo(s).map((f) => columnaFlujo(f)))
    for (const c of ['cola', 'fabricando', 'para_envasar', 'envasando', 'fraccionado', 'terminadas']) {
      expect(columnas, c).toContain(c)
    }
  })

  it('con la misma semilla da exactamente lo mismo', () => {
    const a = crearSimulador({ inicio: INICIO, semilla: 3 })
    const b = crearSimulador({ inicio: INICIO, semilla: 3 })
    a.avanzar(90)
    b.avanzar(90)
    expect(flujo(a)).toEqual(flujo(b))
  })

  it('el reloj simulado avanza un minuto por minuto simulado', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 1, calentar: 0 })
    s.avanzar(30)
    expect(s.ahora() - INICIO).toBe(30 * 60_000)
  })

  it('una fabricación en cola sin tanque no llega a la tablet ni se inicia hasta que se le asigna uno (029)', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: null, producto_id: 'dp1', litros: 400, lote: 'L-SIN' })
    const id = flujo(s).find((f) => f.lote === 'L-SIN')!.id
    expect(flujo(s).find((f) => f.id === id)).toMatchObject({ estado: 'cola', tanque_codigo: null })
    expect((s.consultar('v_tareas') as { id: string }[]).some((t) => t.id === id)).toBe(false)
    expect(s.accion('fabricacion', id, 'iniciar')).toMatchObject({ ok: false, codigo: 'SIN_TANQUE' })
    const libre = tanques(s).find((t) => t.estado === 'libre')!
    expect(s.asignarTanque(id, libre.tanque_id)).toEqual({ ok: true })
    expect(flujo(s).find((f) => f.id === id)?.tanque_codigo).toBe(libre.codigo)
    expect((s.consultar('v_tareas') as { id: string }[]).some((t) => t.id === id)).toBe(true)
    expect(s.accion('fabricacion', id, 'iniciar')).toMatchObject({ ok: true })
    expect(s.asignarTanque(id, null)).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
  })

  it('varias en cola comparten un tanque ocupado; se inicia recién con el tanque libre (061)', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    const tq = tanques(s).find((t) => t.estado === 'libre')!
    s.insertar('fabricaciones', { tanque_id: tq.tanque_id, producto_id: 'dp1', litros: 300, lote: 'L-A' })
    const a = flujo(s).find((f) => f.lote === 'L-A')!.id
    expect(s.accion('fabricacion', a, 'iniciar')).toMatchObject({ ok: true })
    // en cola, a un tanque ocupado: al crearla, desde la fórmula y con asignarTanque
    expect(() => s.insertar('fabricaciones', { tanque_id: tq.tanque_id, producto_id: 'dp1', litros: 300, lote: 'L-B' })).not.toThrow()
    expect(s.crearFormula({ tanque_id: tq.tanque_id, producto_id: 'dp1', litros: 300, lote: 'L-C' }, [])).toMatchObject({ ok: true })
    s.insertar('fabricaciones', { tanque_id: null, producto_id: 'dp1', litros: 300, lote: 'L-D' })
    const d = flujo(s).find((f) => f.lote === 'L-D')!.id
    expect(s.asignarTanque(d, tq.tanque_id)).toEqual({ ok: true })
    const b = flujo(s).find((f) => f.lote === 'L-B')!
    expect(b.tanque_ocupado).toBe(true)
    expect(flujo(s).find((f) => f.id === a)!.tanque_ocupado).toBe(false)
    expect((s.consultar('v_tareas') as { id: string; tanque_ocupado: boolean }[]).find((t) => t.id === b.id)?.tanque_ocupado).toBe(true)
    // el tanque muestra a la que lo ocupa, una sola vez
    expect(tanques(s).filter((t) => t.tanque_id === tq.tanque_id)).toEqual([expect.objectContaining({ estado: 'fabricando', fabricacion_id: a })])
    // no se inicia ni se verifica con el tanque ocupado; el granel de stock tampoco entra
    expect(s.accion('fabricacion', b.id, 'iniciar')).toMatchObject({ ok: false, codigo: 'TANQUE_OCUPADO', detalle: tq.codigo })
    expect(s.verificarTanqueLimpio(b.id, 'do1')).toMatchObject({ ok: false, codigo: 'TANQUE_OCUPADO', detalle: tq.codigo })
    expect(s.crearGranelStock({ tanque_id: tq.tanque_id, producto_id: 'dp1', litros: 10, lote: null })).toMatchObject({ ok: false, codigo: 'TANQUE_OCUPADO' })
    // se libera: la primera de la cola se inicia y las demás vuelven a esperar
    expect(s.accion('fabricacion', a, 'cancelar')).toMatchObject({ ok: true })
    expect(flujo(s).find((f) => f.id === b.id)!.tanque_ocupado).toBe(false)
    expect(tanques(s).filter((t) => t.tanque_id === tq.tanque_id)).toEqual([expect.objectContaining({ estado: 'cola', fabricacion_id: b.id })])
    expect(s.accion('fabricacion', b.id, 'iniciar')).toMatchObject({ ok: true })
    expect(flujo(s).find((f) => f.id === d)!.tanque_ocupado).toBe(true)
  })

  it('cola con prioridad y orden manual (030): la prioritaria entra primera y ordenarCola guarda el orden', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    const cola = () => flujo(s).filter((f) => f.entidad === 'fabricacion' && f.estado === 'cola').sort((a, b) => (a.orden_cola ?? 0) - (b.orden_cola ?? 0))
    s.insertar('fabricaciones', { tanque_id: null, producto_id: 'dp1', litros: 400, lote: 'L-NORMAL' })
    s.insertar('fabricaciones', { tanque_id: null, producto_id: 'dp1', litros: 400, lote: 'L-ALTA', prioritaria: true })
    expect(cola()[0]).toMatchObject({ lote: 'L-ALTA', prioritaria: true })
    expect(cola().at(-1)).toMatchObject({ lote: 'L-NORMAL', prioritaria: false })
    const invertida = cola().map((f) => f.id).reverse()
    expect(s.ordenarCola(invertida.slice(1))).toMatchObject({ ok: false, codigo: 'COLA_CAMBIO' })
    expect(s.ordenarCola(invertida)).toEqual({ ok: true })
    expect(cola().map((f) => f.id)).toEqual(invertida)
    expect(cola()[0].lote).toBe('L-NORMAL')
  })

  it('verificar tanque limpio (034): solo una fabricante y en cola; queda en el historial', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 400, lote: 'L-LIMPIO' })
    const id = flujo(s).find((f) => f.lote === 'L-LIMPIO')!.id
    expect(s.verificarTanqueLimpio(id, 'do5')).toMatchObject({ ok: false, codigo: 'ROL_NO_PERMITIDO' })
    expect(s.verificarTanqueLimpio(id, 'do1')).toEqual({ ok: true })
    expect(s.accion('fabricacion', id, 'iniciar', 'do1')).toMatchObject({ ok: true })
    expect(s.verificarTanqueLimpio(id, 'do1')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    const h = (s.consultar('v_historial') as { id: string; tanque_limpio_nombre: string | null; documento_id: string | null }[]).find((x) => x.id === id)
    expect(h).toMatchObject({ tanque_limpio_nombre: 'Lucía Méndez', documento_id: null })
  })

  it('una fabricación recorre cola → fabricando → para envasar → envasado → finalizada y libera el tanque', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 400, lote: 'L-1' })
    const id = flujo(s).find((f) => f.lote === 'L-1')!.id
    expect(s.accion('fabricacion', id, 'iniciar')).toMatchObject({ ok: true })
    s.avanzar(25) // 400 L a 20 L/min = 20 min
    expect(flujo(s).find((f) => f.id === id)?.estado).toBe('en_control')
    expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.estado).toBe('en_control')
    expect(s.registrarControl({ ...CONTROL_OK, fabricacionId: id })).toEqual({ ok: true, intento: 1 })
    expect(flujo(s).find((f) => f.id === id)?.estado).toBe('para_envasar')
    s.insertar('envasados', { fabricacion_id: id, presentacion_id: 'dr4', cantidad: 80 }) // 80 × 5 L = 400 L
    const env = flujo(s).find((f) => f.entidad === 'envasado' && f.fabricacion_id === id)!
    expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.estado).toBe('cola_env')
    s.accion('envasado', env.id, 'iniciar')
    expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.estado).toBe('envasando')
    s.avanzar(30)
    expect(flujo(s).find((f) => f.id === env.id)?.estado).toBe('finalizado')
    expect(flujo(s).find((f) => f.id === id)?.estado).toBe('finalizada')
    expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.estado).toBe('libre')
  })

  it('con el envasado en cola, el tanque apunta a ese envasado (como la vista real)', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: 'dt3', producto_id: 'dp1', litros: 400, lote: 'L-3' })
    const id = flujo(s).find((f) => f.lote === 'L-3')!.id
    s.accion('fabricacion', id, 'iniciar')
    s.avanzar(25)
    s.registrarControl({ ...CONTROL_OK, fabricacionId: id })
    s.insertar('envasados', { fabricacion_id: id, presentacion_id: 'dr4', cantidad: 80 })
    const env = flujo(s).find((f) => f.entidad === 'envasado' && f.fabricacion_id === id)!
    const t = tanques(s).find((x) => x.tanque_id === 'dt3')!
    expect(t.estado).toBe('cola_env')
    expect((t as { envasado_id?: string | null }).envasado_id).toBe(env.id)
  })

  it('el tanque baja mientras se envasa', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp2', litros: 1000, lote: 'L-2' })
    const id = flujo(s).find((f) => f.lote === 'L-2')!.id
    s.accion('fabricacion', id, 'iniciar')
    s.avanzar(55)
    s.registrarControl({ ...CONTROL_OK, fabricacionId: id })
    s.insertar('envasados', { fabricacion_id: id, presentacion_id: 'dr4', cantidad: 200 })
    const env = flujo(s).find((f) => f.entidad === 'envasado')!
    s.accion('envasado', env.id, 'iniciar')
    s.avanzar(10)
    const t = tanques(s).find((x) => x.tanque_id === 'dt2')!
    expect(t.litros).toBe(1000)
    expect(t.litros_restantes).toBeLessThan(1000)
    expect(t.litros_restantes).toBeGreaterThan(0)
  })

  it('pausar detiene el avance y reanudar lo continúa; las acciones inválidas se rechazan', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 5, calentar: 0, autonomo: false })
    s.insertar('fabricaciones', { tanque_id: 'dt3', producto_id: 'dp3', litros: 600, lote: 'L-3' })
    const id = flujo(s).find((f) => f.lote === 'L-3')!.id
    expect(s.accion('fabricacion', id, 'pausar')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    s.accion('fabricacion', id, 'iniciar')
    s.avanzar(5)
    s.accion('fabricacion', id, 'pausar')
    s.avanzar(60)
    const pausada = flujo(s).find((f) => f.id === id)!
    expect(pausada.estado).toBe('pausada')
    expect(pausada.min_efectivos).toBe(5)
    s.accion('fabricacion', id, 'reanudar')
    s.avanzar(3)
    expect(flujo(s).find((f) => f.id === id)!.min_efectivos).toBe(8)
    expect(s.accion('fabricacion', 'no-existe', 'iniciar')).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
  })

  it('solo, la planta no para: con el tiempo se terminan tareas y se arrancan nuevas', () => {
    const s = crearSimulador({ inicio: INICIO, semilla: 9 })
    const antes = new Set(flujo(s).map((f) => f.id))
    s.avanzar(240)
    const nuevas = flujo(s).filter((f) => !antes.has(f.id))
    expect(nuevas.length).toBeGreaterThan(3)
    expect(flujo(s).some((f) => f.corriendo)).toBe(true)
  })

  describe('tipo de producto y peso de la presentación', () => {
    it('v_flujo y v_historial traen producto_tipo y v_flujo el peso (null en fabricación); hay polvo con presentación en kg', () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 21, calentar: 0, autonomo: false })
      s.insertar('fraccionados', { producto_id: 'dp22', presentacion_id: 'dr6', cantidad: 500 })
      s.insertar('fabricaciones', { producto_id: 'dp1', tanque_id: 'dt1', litros: 300, lote: 'L-1' })
      const polvo = flujo(s).find((f) => f.entidad === 'fraccionado')!
      const liq = flujo(s).find((f) => f.entidad === 'fabricacion')!
      type F = { id: string; entidad: string; producto_tipo: string | null; peso_presentacion?: number | null }
      const vf = s.consultar('v_flujo') as F[]
      const vh = s.consultar('v_historial') as F[]
      const fp = vf.find((f) => f.id === polvo.id)!
      expect(fp).toMatchObject({ entidad: 'fraccionado', producto_tipo: 'polvo', peso_presentacion: 1 })
      expect(vh.find((f) => f.id === polvo.id)).toMatchObject({ producto_tipo: 'polvo' })
      expect(vf.find((f) => f.id === liq.id)).toMatchObject({ entidad: 'fabricacion', producto_tipo: 'liquido', peso_presentacion: null })
      expect(vh.find((f) => f.id === liq.id)).toMatchObject({ producto_tipo: 'liquido' })
      for (const f of vf) expect(f).toHaveProperty('peso_presentacion')
      for (const f of vf.filter((x) => x.entidad === 'envasado')) expect(typeof f.peso_presentacion).toBe('number')
      for (const f of vh) expect(f).toHaveProperty('producto_tipo')
    })
  })

  describe('varias operarias por orden', () => {
    type Sim = ReturnType<typeof crearSimulador>
    type Part = { id: string; entidad: string; entidad_id: string; empleado_id: string; hasta: string | null; cantidad: number | null; unidad: string | null; cantidad_corregida: number | null }
    type Op = { empleado_id: string; nombre: string }
    type TareaFila = { id: string; estado: string; operarias: Op[]; etiqueta: string | null; vencimiento: string | null }
    const nuevo = () => crearSimulador({ inicio: INICIO, semilla: 21, calentar: 0, autonomo: false })
    const partes = (s: Sim) => s.consultar('participaciones') as Part[]
    const tarea = (s: Sim, id: string) => (s.consultar('v_tareas') as TareaFila[]).find((t) => t.id === id)!
    const chico = (s: Sim, extra: Record<string, unknown> = {}) => {
      s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
      const fab = flujo(s)[0].id
      s.accion('fabricacion', fab, 'iniciar', 'do1')
      s.avanzar(10) // 100 L a 20 L/min = 5 min
      s.registrarControl({ ...CONTROL_OK, fabricacionId: fab })
      s.insertar('envasados', { fabricacion_id: fab, presentacion_id: 'dr4', cantidad: 20, ...extra })
      const env = flujo(s).find((f) => f.entidad === 'envasado')!.id
      return { fab, env }
    }

    it('iniciar abre la participación de quien inicia; sumarse suma a otra y repetir da YA_PARTICIPA', () => {
      const s = nuevo()
      const { env } = chico(s)
      expect(s.accion('envasado', env, 'iniciar', 'do1')).toMatchObject({ ok: true })
      expect(tarea(s, env).operarias.map((o) => o.empleado_id)).toEqual(['do1'])
      expect(s.accion('envasado', env, 'sumarse', 'do2')).toMatchObject({ ok: true })
      expect(tarea(s, env).operarias.map((o) => o.empleado_id)).toEqual(['do1', 'do2'])
      expect(tarea(s, env).operarias[1].nombre).toBe('Carla Pereira')
      expect(s.accion('envasado', env, 'sumarse', 'do2')).toMatchObject({ ok: false, codigo: 'YA_PARTICIPA' })
    })

    it('sumarse solo en órdenes en curso y con operaria', () => {
      const s = nuevo()
      const { env } = chico(s)
      expect(s.accion('envasado', env, 'sumarse', 'do2')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
      s.accion('envasado', env, 'iniciar', 'do1')
      expect(s.accion('envasado', env, 'sumarse')).toMatchObject({ ok: false, codigo: 'NO_AUTORIZADO' })
    })

    it('salir exige cantidad declarada y rechaza a quien no está; la última la deja sin terminar (033)', () => {
      const s = nuevo()
      const { env } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      s.accion('envasado', env, 'sumarse', 'do2')
      expect(s.accion('envasado', env, 'salir', 'do3')).toMatchObject({ ok: false, codigo: 'NO_PARTICIPA' })
      expect(s.accion('envasado', env, 'salir', 'do2')).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(s.accion('envasado', env, 'salir', 'do2', [{ empleado_id: 'do2', cantidad: 0, unidad: 'u' }])).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(tarea(s, env).operarias).toHaveLength(2) // nada quedó a medias
      expect(s.accion('envasado', env, 'salir', 'do2', [{ empleado_id: 'do2', cantidad: 30, unidad: 'u' }])).toMatchObject({ ok: true })
      expect(tarea(s, env).operarias.map((o) => o.empleado_id)).toEqual(['do1'])
      expect(partes(s).find((p) => p.empleado_id === 'do2')).toMatchObject({ hasta: expect.any(String), cantidad: 30, unidad: 'u' })
      // la última sale: queda pausado, sin nadie, y no se reanuda solo
      expect(s.accion('envasado', env, 'salir', 'do1', [{ empleado_id: 'do1', cantidad: 5, unidad: 'u' }])).toMatchObject({ ok: true })
      expect(tarea(s, env)).toMatchObject({ estado: 'pausado', operarias: [] })
      expect(s.accion('envasado', env, 'reanudar')).toMatchObject({ ok: false, codigo: 'OPERARIA_REQUERIDA' })
      s.avanzar(60)
      expect(tarea(s, env).estado).toBe('pausado')
      expect(s.accion('envasado', env, 'reanudar', 'do2')).toMatchObject({ ok: true })
      expect(tarea(s, env)).toMatchObject({ estado: 'activo', operarias: [expect.objectContaining({ empleado_id: 'do2' })] })
    })

    it('finalizar un envasado desde la tablet pide la cantidad de cada operaria y cierra todas las participaciones', () => {
      const s = nuevo()
      const { env, fab } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      s.accion('envasado', env, 'sumarse', 'do2')
      expect(s.accion('envasado', env, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 60, unidad: 'u' }])).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      const r = s.accion('envasado', env, 'finalizar', 'do1', [
        { empleado_id: 'do1', cantidad: 60, unidad: 'u' },
        { empleado_id: 'do2', cantidad: 40, unidad: 'u' },
      ])
      expect(r).toMatchObject({ ok: true, fabricacion_cerrada: true })
      expect(partes(s).filter((p) => p.entidad_id === env).map((p) => [p.empleado_id, p.cantidad, p.hasta !== null])).toEqual([
        ['do1', 60, true],
        ['do2', 40, true],
      ])
      expect(flujo(s).find((f) => f.id === fab)?.estado).toBe('finalizada')
    })

    it('desde el panel (sin operaria) finalizar no exige cantidades', () => {
      const s = nuevo()
      const { env } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      expect(s.accion('envasado', env, 'finalizar')).toMatchObject({ ok: true })
      expect(partes(s).find((p) => p.entidad_id === env)).toMatchObject({ empleado_id: 'do1', cantidad: null })
    })

    it('desde la tablet solo pausa/reanuda quien está en la orden', () => {
      const s = nuevo()
      const { env } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      expect(s.accion('envasado', env, 'pausar', 'do2')).toMatchObject({ ok: false, codigo: 'NO_PARTICIPA' })
      expect(s.accion('envasado', env, 'pausar', 'do1', [{ empleado_id: 'do1', cantidad: 4, unidad: 'u' }])).toMatchObject({ ok: true })
    })

    it('pausar un envasado pide la cantidad de cada una; su tramo se cierra y sigue en la orden (072)', () => {
      const s = nuevo()
      const { env } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      s.accion('envasado', env, 'sumarse', 'do2')
      expect(s.accion('envasado', env, 'pausar')).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(s.accion('envasado', env, 'pausar', null, [{ empleado_id: 'do1', cantidad: 5, unidad: 'u' }])).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(
        s.accion('envasado', env, 'pausar', null, [
          { empleado_id: 'do1', cantidad: 5, unidad: 'u' },
          { empleado_id: 'do2', cantidad: 3, unidad: 'u' },
        ]),
      ).toMatchObject({ ok: true })
      const ps = partes(s).filter((p) => p.entidad_id === env)
      expect(ps.filter((p) => p.hasta !== null).map((p) => [p.empleado_id, p.cantidad])).toEqual([['do1', 5], ['do2', 3]])
      expect(ps.filter((p) => p.hasta === null).map((p) => p.empleado_id).sort()).toEqual(['do1', 'do2'])
      expect(s.accion('envasado', env, 'reanudar')).toMatchObject({ ok: true })
    })

    it('OPERARIA_OCUPADA solo si está en otro envasado activo (los pausados no bloquean)', () => {
      const s = nuevo()
      const { env, fab } = chico(s, { cantidad: 10 })
      s.insertar('envasados', { fabricacion_id: fab, presentacion_id: 'dr4', cantidad: 10 })
      const otro = flujo(s).filter((f) => f.entidad === 'envasado').find((f) => f.id !== env)!.id
      s.accion('envasado', env, 'iniciar', 'do1')
      expect(s.accion('envasado', otro, 'iniciar', 'do1')).toMatchObject({ ok: false, codigo: 'OPERARIA_OCUPADA' })
      s.accion('envasado', env, 'pausar', 'do1', [{ empleado_id: 'do1', cantidad: 4, unidad: 'u' }])
      expect(s.accion('envasado', otro, 'iniciar', 'do1')).toMatchObject({ ok: true })
      // reanudar el pausado: do1 está activa en el otro
      expect(s.accion('envasado', env, 'reanudar', 'do1')).toMatchObject({ ok: false, codigo: 'OPERARIA_OCUPADA' })
    })

    it('corregir_cantidad solo sobre tramos cerrados; guarda quién y cuándo y deja el evento', () => {
      const s = nuevo()
      const { env } = chico(s)
      s.accion('envasado', env, 'iniciar', 'do1')
      s.accion('envasado', env, 'sumarse', 'do2')
      const abierta = partes(s).find((p) => p.empleado_id === 'do2')!
      expect(s.corregirCantidad(abierta.id, 50)).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
      s.accion('envasado', env, 'salir', 'do2', [{ empleado_id: 'do2', cantidad: 30, unidad: 'u' }])
      expect(s.corregirCantidad(abierta.id, 0)).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(s.corregirCantidad('nada', 5)).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
      expect(s.corregirCantidad(abierta.id, 45, 'kg')).toMatchObject({ ok: true })
      expect(partes(s).find((p) => p.id === abierta.id)).toMatchObject({ cantidad: 30, cantidad_corregida: 45, unidad: 'kg', corregida_por: expect.any(String) })
      expect(s.consultar('eventos').some((e) => e.accion === 'corregir' && e.entidad_id === env)).toBe(true)
    })

    it('set_vencimiento: guarda la fecha en la fabricación y rechaza lo cerrado, lo inexistente y a quien no está', () => {
      const s = nuevo()
      s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp2', litros: 300, lote: 'L-9' })
      const id = flujo(s)[0].id
      expect(s.setVencimiento(id, null)).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.setVencimiento('nada', '2028-01-01')).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
      expect(s.setVencimiento(id, '2028-01-01')).toMatchObject({ ok: true })
      expect(tarea(s, id).vencimiento).toBe('2028-01-01')
      s.accion('fabricacion', id, 'iniciar', 'do1')
      expect(s.setVencimiento(id, '2028-02-02', 'do2')).toMatchObject({ ok: false, codigo: 'NO_PARTICIPA' })
      expect(s.setVencimiento(id, '2028-02-02', 'do1')).toMatchObject({ ok: true })
      expect(s.consultar('eventos').filter((e) => e.accion === 'editar')).toHaveLength(2)
      s.accion('fabricacion', id, 'cancelar')
      expect(s.setVencimiento(id, '2029-01-01')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    })

    it('las etiquetas son un catálogo inventado y llegan a la tarea', () => {
      const s = nuevo()
      const etiquetas = s.consultar('etiquetas') as { id: string; nombre: string; activo: boolean }[]
      expect(etiquetas.map((e) => e.nombre)).toEqual(['Etiqueta Demo A', 'Etiqueta Demo B'])
      const { env } = chico(s, { etiqueta_id: etiquetas[1].id })
      expect(tarea(s, env).etiqueta).toBe('Etiqueta Demo B')
    })

    it('el historial trae las participaciones con su cantidad y minutos', () => {
      const s = nuevo()
      const { env } = chico(s, { cantidad: 100 }) // 500 L: tarda unos 14 min
      s.accion('envasado', env, 'iniciar', 'do1')
      s.avanzar(4)
      s.accion('envasado', env, 'sumarse', 'do2')
      s.avanzar(2)
      s.accion('envasado', env, 'salir', 'do2', [{ empleado_id: 'do2', cantidad: 12, unidad: 'u' }])
      type H = { id: string; participaciones: { empleado_id: string; cantidad: number | null; minutos: number; hasta: string | null }[] }
      const h = (s.consultar('v_historial') as H[]).find((x) => x.id === env)!
      expect(h.participaciones.map((p) => [p.empleado_id, p.cantidad, p.hasta !== null])).toEqual([
        ['do1', null, false],
        ['do2', 12, true],
      ])
      expect(h.participaciones[1].minutos).toBe(2)
    })

    it('solas, las simuladas se suman a órdenes en curso y salen declarando una cantidad (misma semilla, mismo resultado)', () => {
      const correr = () => {
        const s = crearSimulador({ inicio: INICIO, semilla: 5 })
        let dos = false
        for (let i = 0; i < 40; i++) {
          s.avanzar(30)
          if ((s.consultar('v_tareas') as TareaFila[]).some((t) => t.operarias.length >= 2)) dos = true
        }
        return { dos, partes: partes(s) }
      }
      const a = correr()
      expect(a.dos).toBe(true)
      expect(a.partes.some((p) => p.hasta !== null && p.cantidad !== null && p.cantidad > 0)).toBe(true)
      expect(correr().partes).toEqual(a.partes)
    })
  })

  describe('control para liberación', () => {
    type Ctl = { intento: number; resultado: string; ph: number | null; densidad: number | null; origen: string; firmado_nombre: string }
    type Ev = { accion: string; entidad_id: string; datos: { intento?: number; motivo?: string } }
    type Sim = ReturnType<typeof crearSimulador>
    const enControl = (producto = 'dp1') => {
      const s = crearSimulador({ inicio: INICIO, semilla: 11, calentar: 0, autonomo: false })
      s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: producto, litros: 100, lote: 'L-1' })
      const id = flujo(s)[0].id
      s.accion('fabricacion', id, 'iniciar', 'do1')
      expect(s.accion('fabricacion', id, 'finalizar', 'do1')).toMatchObject({ ok: true })
      return { s, id }
    }
    const fila = (s: Sim, id: string) => flujo(s).find((f) => f.id === id) as FilaFlujo & { control_intento: number; control_rechazo: string | null }

    it('finalizar la fabricación la deja en control (tarea visible, intento 1, sin fin)', () => {
      const { s, id } = enControl()
      expect(fila(s, id)).toMatchObject({ estado: 'en_control', control_intento: 1, control_rechazo: null, fin: null })
      const tareas = s.consultar('v_tareas') as { id: string; estado: string; control_intento: number }[]
      expect(tareas.find((t) => t.id === id)).toMatchObject({ estado: 'en_control', control_intento: 1 })
    })

    it('valida como la RPC: firmante, estado y datos', () => {
      const { s, id } = enControl()
      const d = { ...CONTROL_OK, fabricacionId: id }
      expect(s.registrarControl({ ...d, firmante: 'otra' })).toMatchObject({ ok: false, codigo: 'OPERARIA_INACTIVA' })
      expect(s.registrarControl({ ...d, fabricacionId: 'x' })).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
      expect(s.registrarControl({ ...d, ph: 15 })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.registrarControl({ ...d, densidad: 0 })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.registrarControl({ ...d, resultado: 'quizás' })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.registrarControl({ ...d, perfumeOk: false, perfumeComentario: '  ' })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.registrarControl({ ...d, viscosidad: 0 })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      // rechazar con todo OK exige una observación
      expect(s.registrarControl({ ...d, resultado: 'rechazado', observaciones: '  ' })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.consultar('controles')).toHaveLength(0)
      // en la tablet firma la operaria de la sesión (025)
      expect(s.registrarControl({ ...d, firmante: 'do1' })).toEqual({ ok: true, intento: 1 })
      const c = (s.consultar('controles') as { firmado_nombre: string; origen: string }[])[0]
      expect(c).toMatchObject({ firmado_nombre: 'Lucía Méndez', origen: 'tablet' })
      expect((s.consultar('eventos') as Ev[]).find((e) => e.accion === 'aprobar')).toMatchObject({ empleado_id: 'do1' })
      expect(s.registrarControl(d)).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    })

    it('rechazar con todo OK alcanza con una observación como motivo', () => {
      const { s, id } = enControl()
      expect(s.registrarControl({ ...CONTROL_OK, fabricacionId: id, resultado: 'rechazado' })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.registrarControl({ ...CONTROL_OK, fabricacionId: id, resultado: 'rechazado', observaciones: 'grumoso' })).toEqual({ ok: true, intento: 1 })
      expect((s.consultar('eventos') as Ev[]).find((e) => e.accion === 'rechazar')?.datos.motivo).toBe('grumoso')
    })

    it('polvo: pH y densidad se guardan como null aunque lleguen', () => {
      const { s, id } = enControl('dp13')
      expect(s.registrarControl({ ...CONTROL_OK, fabricacionId: id, ph: null, densidad: null })).toEqual({ ok: true, intento: 1 })
      expect(s.consultar('controles')[0]).toMatchObject({ ph: null, densidad: null })
    })

    it('aprobado → para envasar; queda firmado (tablet) y el evento lleva intento y motivo', () => {
      const { s, id } = enControl()
      s.registrarControl({ ...CONTROL_OK, fabricacionId: id, firmante: 'do1', observaciones: ' todo bien ' })
      expect(fila(s, id).estado).toBe('para_envasar')
      expect(s.consultar('controles')).toEqual([
        expect.objectContaining({ fabricacion_id: id, intento: 1, resultado: 'aprobado', origen: 'tablet', firmado_nombre: 'Lucía Méndez', observaciones: 'todo bien' }),
      ])
      const ev = (s.consultar('eventos') as Ev[]).filter((e) => e.accion === 'aprobar')
      expect(ev).toEqual([expect.objectContaining({ entidad_id: id, datos: expect.objectContaining({ intento: 1, motivo: 'todo bien' }) })])
    })

    it('rechazado → vuelve a fabricar con el motivo; al terminar otra vez el intento es 2', () => {
      const { s, id } = enControl()
      const r = s.registrarControl({
        ...CONTROL_OK, fabricacionId: id, resultado: 'rechazado', perfumeOk: false, perfumeComentario: 'flojo', visualOk: false, visualComentario: 'turbio', observaciones: 'ajustar',
      })
      expect(r).toEqual({ ok: true, intento: 1 })
      const motivo = 'perfume No OK (flojo); visual No OK (turbio); ajustar'
      expect(fila(s, id)).toMatchObject({ estado: 'fabricando', fin: null, control_intento: 2, control_rechazo: motivo })
      expect((s.consultar('eventos') as Ev[]).find((e) => e.accion === 'rechazar')?.datos.motivo).toBe(motivo)
      s.accion('fabricacion', id, 'finalizar', 'do1')
      expect(fila(s, id)).toMatchObject({ estado: 'en_control', control_intento: 2, control_rechazo: null })
      expect(s.registrarControl({ ...CONTROL_OK, fabricacionId: id })).toEqual({ ok: true, intento: 2 })
      const h = (s.consultar('v_historial') as { id: string; controles: Ctl[] }[]).find((x) => x.id === id)!
      expect(h.controles.map((c) => [c.intento, c.resultado])).toEqual([[1, 'rechazado'], [2, 'aprobado']])
    })

    it('cualquier semilla arranca con al menos una fabricación en control', () => {
      for (let semilla = 1; semilla <= 40; semilla++) {
        const s = crearSimulador({ inicio: INICIO, semilla })
        expect(flujo(s).some((f) => f.estado === 'en_control'), `semilla ${semilla}`).toBe(true)
      }
    })

    it('autónoma: la encargada demo controla sola, aprueba la mayoría y rechaza con motivo (determinista)', () => {
      const correr = () => {
        const s = crearSimulador({ inicio: INICIO, semilla: 21 })
        s.avanzar(24 * 60)
        return s
      }
      const s = correr()
      const cs = s.consultar('controles') as Ctl[]
      expect(cs.length).toBeGreaterThan(10)
      expect(cs.filter((c) => c.resultado === 'aprobado').length / cs.length).toBeGreaterThan(0.6)
      expect(cs.some((c) => c.resultado === 'rechazado')).toBe(true)
      expect(cs.every((c) => c.origen === 'panel' && c.firmado_nombre === 'Encargada Demo')).toBe(true)
      const rechazos = (s.consultar('eventos') as Ev[]).filter((e) => e.accion === 'rechazar')
      expect(rechazos.every((e) => !!e.datos.motivo)).toBe(true)
      expect(correr().consultar('controles')).toEqual(cs)
    })
  })

  describe('envasado y fraccionado desde el PDF', () => {
    const nuevo = () => crearSimulador({ inicio: INICIO, semilla: 5, calentar: 0, autonomo: false })
    const CONS = [
      { codigo: '900201', descripcion: 'Botella Prueba x 1.500 cc (40g)', cantidad: 600 },
      { codigo: '900202', descripcion: 'Tapas Prueba Rosca 28 (Caja)', cantidad: 600 },
    ]
    const env = (extra: Record<string, unknown> = {}) => ({
      fabricacion_id: null, granel_id: 'dp15', presentacion_id: 'dr7', cantidad: 600, lote: '99001', codigo: '900301',
      descripcion: 'Limpiador Prueba x 1.5 L', litros_granel: 900, etiqueta_id: null, ...extra,
    })
    type Fila = Record<string, unknown>
    const fila = (s: ReturnType<typeof crearSimulador>, vista: string, id: string) => (s.consultar(vista) as Fila[]).find((f) => f.id === id)
    const granel = (s: ReturnType<typeof crearSimulador>, tanque = 'dt1', litros = 900) => {
      const r = s.crearGranelStock({ tanque_id: tanque, producto_id: 'dp15', litros, lote: ' S-1 ' })
      if (!r.ok) throw new Error(r.codigo)
      return r.id
    }
    const creado = (r: { ok: boolean; id?: string }) => {
      expect(r).toMatchObject({ ok: true })
      return (r as { id: string }).id
    }

    it('arranca con un granel de stock «Limpiador Prueba» (F9) para envasar que el piloto no toca', () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 5 })
      const t16 = tanques(s).find((t) => t.codigo === 'T-16')!
      expect(t16).toMatchObject({ estado: 'para_envasar', litros: 900, producto: 'Limpiador Prueba (Granel)' })
      const prod = (s.consultar('productos') as { id: string; codigo: string | null }[]).find((p) => p.id === 'dp15')
      expect(prod?.codigo).toBe('F9')
      expect((s.consultar('presentaciones') as { nombre: string }[]).map((p) => p.nombre)).toEqual(expect.arrayContaining(['1.5L', '5L', '10L']))
      const fabs = s.consultar('fabricaciones') as { id: string; producto_id: string; estado: string; origen: string }[]
      expect(fabs.filter((f) => f.producto_id === 'dp15')).toEqual([expect.objectContaining({ estado: 'para_envasar', origen: 'stock' })])
      s.avanzar(24 * 60)
      expect(envs(s).filter((e) => e.fabricacion_id === t16.fabricacion_id)).toEqual([])
      expect(tanques(s).find((t) => t.codigo === 'T-16')?.estado).toBe('para_envasar')
    })

    const envs = (s: ReturnType<typeof crearSimulador>) => s.consultar('envasados') as { id: string; fabricacion_id: string | null }[]

    it('crear_granel_stock: deja el tanque para envasar y valida tanque, producto, litros y ocupación', () => {
      const s = nuevo()
      const id = granel(s, 'dt1', 900)
      expect(tanques(s).find((t) => t.tanque_id === 'dt1')).toMatchObject({ estado: 'para_envasar', fabricacion_id: id, litros: 900 })
      expect(s.consultar('fabricaciones')).toEqual([expect.objectContaining({ id, lote: 'S-1', origen: 'stock', estado: 'para_envasar' })])
      expect(s.consultar('v_flujo').find((f) => f.id === id)).toMatchObject({ entidad: 'fabricacion', origen: 'stock' })
      expect(s.crearGranelStock({ tanque_id: 'dt1', producto_id: 'dp15', litros: 10, lote: null })).toMatchObject({ ok: false, codigo: 'TANQUE_OCUPADO' })
      expect(s.crearGranelStock({ tanque_id: 'dt2', producto_id: 'dp15', litros: 2001, lote: null })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.crearGranelStock({ tanque_id: 'dt2', producto_id: 'nada', litros: 100, lote: null })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.crearGranelStock({ tanque_id: 'nada', producto_id: 'dp15', litros: 100, lote: null })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.crearGranelStock({ tanque_id: 'dt2', producto_id: 'dp15', litros: 0, lote: null })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      // un tanque de stock cuenta como abierto: ocupa el lote de fabricaciones
      expect(s.consultar('v_historial').find((f) => f.id === id)).toMatchObject({ origen: 'stock', lote_doc: null })
    })

    it('un envasado sin tanque espera fabricación: está en el flujo con los litros del documento, no es tarea y no se inicia', () => {
      const s = nuevo()
      const id = creado(s.crearEnvasadoDocumento(env(), CONS))
      expect(fila(s, 'v_flujo', id)).toMatchObject({
        entidad: 'envasado', estado: 'cola', fabricacion_id: null, tanque_codigo: null, producto: 'Limpiador Prueba (Granel)', granel_id: 'dp15',
        litros: 900, lote: null, lote_doc: '99001', descripcion: 'Limpiador Prueba x 1.5 L', presentacion: '1.5L', cantidad: 600, listo: false,
      })
      expect(fila(s, 'v_tareas', id)).toBeUndefined()
      expect(s.accion('envasado', id, 'iniciar', 'do1')).toMatchObject({ ok: false, codigo: 'SIN_TANQUE' })
      expect(s.accion('envasado', id, 'iniciar')).toMatchObject({ ok: false, codigo: 'SIN_TANQUE' })
      expect(s.accion('envasado', id, 'sumarse', 'do1')).toMatchObject({ ok: false, codigo: 'SIN_TANQUE' })
      expect(s.consultar('consumibles')).toHaveLength(2)
      expect(fila(s, 'v_historial', id)).toMatchObject({ tanque_codigo: null, producto: 'Limpiador Prueba (Granel)', lote_doc: '99001', origen: null })
      expect(s.consultar('envasados')).toEqual([expect.objectContaining({ id, lote: '99001', codigo: '900301', granel_id: 'dp15', litros_granel: 900, fabricacion_id: null })])
      // sin tanque no hay litros comprometidos: cancelar sí se puede
      expect(s.accion('envasado', id, 'cancelar')).toMatchObject({ ok: true })
      // ya cancelado, manda la transición (no SIN_TANQUE)
      expect(s.accion('envasado', id, 'iniciar', 'do1')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    })

    it('crear con tanque valida la fabricación y el granel; datos inválidos se rechazan', () => {
      const s = nuevo()
      const fab = granel(s, 'dt1')
      s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp2', litros: 100, lote: 'L-1' })
      const otra = (s.consultar('fabricaciones') as { id: string; producto_id: string }[]).find((f) => f.producto_id === 'dp2')!.id
      expect(s.crearEnvasadoDocumento(env({ fabricacion_id: otra }), CONS)).toMatchObject({ ok: false, codigo: 'GRANEL_DISTINTO' })
      expect(s.crearEnvasadoDocumento(env({ fabricacion_id: 'nada' }), CONS)).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
      for (const malo of [
        env({ granel_id: null }), env({ granel_id: 'nada' }), env({ presentacion_id: null }), env({ cantidad: 1.5 }), env({ cantidad: 0 }), env({ litros_granel: 0 }),
      ]) {
        expect(s.crearEnvasadoDocumento(malo, CONS), JSON.stringify(malo)).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      }
      expect(s.crearEnvasadoDocumento(env(), [{ codigo: 'X', descripcion: '', cantidad: 1 }])).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.crearEnvasadoDocumento(env(), [{ codigo: 'X', descripcion: 'x', cantidad: 0 }])).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(envs(s)).toEqual([])
      const id = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab }), null))
      expect(fila(s, 'v_tareas', id)).toMatchObject({ tanque_codigo: 'T-01', lote_doc: '99001', consumibles_total: 0, consumibles_con_lote: 0, listo: true })
      s.insertar('fabricaciones', { tanque_id: 'dt3', producto_id: 'dp15', litros: 100, lote: 'L-3' })
      const cancelada = (s.consultar('fabricaciones') as { id: string; tanque_id: string }[]).find((f) => f.tanque_id === 'dt3')!.id
      s.accion('fabricacion', cancelada, 'cancelar')
      expect(s.crearEnvasadoDocumento(env({ fabricacion_id: cancelada }), CONS)).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    })

    it('cargar_consumible: solo con la tarea activa o pausada, vacío guarda null y queda en la tarea y el historial', () => {
      const s = nuevo()
      const fab = granel(s)
      const id = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab }), CONS))
      const [c1, c2] = (s.consultar('consumibles') as { id: string; orden: number; lote: string | null }[]).sort((a, b) => a.orden - b.orden)
      expect(s.cargarConsumible(c1.id, 'A-1', 'do1')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
      s.accion('envasado', id, 'iniciar', 'do1')
      expect(s.cargarConsumible('nada', 'x', 'do1')).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
      expect(s.cargarConsumible(c1.id, 'x', 'nadie')).toMatchObject({ ok: false, codigo: 'OPERARIA_INACTIVA' })
      expect(s.cargarConsumible(c1.id, 'x', 'do2')).toMatchObject({ ok: false, codigo: 'NO_PARTICIPA' })
      expect(s.cargarConsumible(c1.id, '  BOT-77 ', 'do1')).toEqual({ ok: true })
      expect(fila(s, 'v_tareas', id)).toMatchObject({ consumibles_total: 2, consumibles_con_lote: 1 })
      expect((s.consultar('consumibles') as { id: string; lote: string | null; cargado_por: string | null }[]).find((c) => c.id === c1.id)).toMatchObject({
        lote: 'BOT-77', cargado_por: 'do1', cargado_at: expect.any(String),
      })
      // desde el panel (sin operaria) carga cualquiera; el lote vacío lo deja sin lote
      expect(s.cargarConsumible(c2.id, 'TAP-1')).toEqual({ ok: true })
      expect(s.cargarConsumible(c2.id, '  ')).toEqual({ ok: true })
      expect(fila(s, 'v_tareas', id)).toMatchObject({ consumibles_con_lote: 1 })
      expect((fila(s, 'v_historial', id)?.consumibles as unknown[])).toEqual([
        { codigo: '900201', descripcion: 'Botella Prueba x 1.500 cc (40g)', cantidad: 600, lote: 'BOT-77', cargado_nombre: 'Lucía Méndez', cargado_at: expect.any(String) },
        expect.objectContaining({ codigo: '900202', lote: null }),
      ])
      s.accion('envasado', id, 'pausar', 'do1')
      expect(s.cargarConsumible(c2.id, 'TAP-2', 'do1')).toEqual({ ok: true })
      s.accion('envasado', id, 'reanudar', 'do1')
      s.accion('envasado', id, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 900, unidad: 'u' }])
      expect(s.cargarConsumible(c2.id, 'TAP-3', 'do1')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    })

    it('envasar todo el granel desde el documento cierra la fabricación; con otro envasado pendiente, no', () => {
      const s = nuevo()
      const fab = granel(s)
      const a = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab, cantidad: 300, litros_granel: 450 }), CONS))
      const b = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab, cantidad: 300, litros_granel: 450 }), CONS))
      s.accion('envasado', a, 'iniciar', 'do1')
      expect(s.accion('envasado', a, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 450, unidad: 'u' }])).toEqual({ ok: true, fabricacion_cerrada: false })
      expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.litros_restantes).toBe(450)
      s.accion('envasado', b, 'iniciar', 'do1')
      expect(s.accion('envasado', b, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 450, unidad: 'u' }])).toEqual({ ok: true, fabricacion_cerrada: true })
      expect(tanques(s).find((t) => t.tanque_id === 'dt1')?.estado).toBe('libre')
    })

    it('iniciar un envasado cuyo tanque aún no está para envasar da TANQUE_NO_LISTO', () => {
      const s = nuevo()
      s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp15', litros: 900, lote: 'L-5' })
      const fab = (s.consultar('fabricaciones') as { id: string }[])[0].id
      const id = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab }), CONS))
      expect(s.accion('envasado', id, 'iniciar', 'do1')).toMatchObject({ ok: false, codigo: 'TANQUE_NO_LISTO' })
    })

    it('editar un envasado valida como el trigger: tanque solo en cola y del mismo granel, cantidad no si está cerrado', () => {
      const s = nuevo()
      const fab = granel(s, 'dt1')
      s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp2', litros: 100, lote: 'L-2' })
      const otra = (s.consultar('fabricaciones') as { id: string; producto_id: string }[]).find((f) => f.producto_id === 'dp2')!.id
      const id = creado(s.crearEnvasadoDocumento(env(), CONS))
      expect(s.editarEnvasado(id, { fabricacion_id: null })).toEqual({ ok: true })
      expect(s.editarEnvasado(id, { fabricacion_id: otra })).toMatchObject({ ok: false, codigo: 'GRANEL_DISTINTO' })
      expect(s.editarEnvasado(id, { fabricacion_id: 'nada' })).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
      expect(s.editarEnvasado(id, { cantidad: 500, presentacion_id: 'dr4' })).toEqual({ ok: true })
      expect(fila(s, 'v_flujo', id)).toMatchObject({ cantidad: 500, presentacion: '5L' })
      expect(s.editarEnvasado(id, { fabricacion_id: fab })).toEqual({ ok: true })
      expect(fila(s, 'v_flujo', id)).toMatchObject({ fabricacion_id: fab, tanque_codigo: 'T-01', listo: true })
      expect(fila(s, 'v_tareas', id)).toBeDefined()
      s.accion('envasado', id, 'iniciar', 'do1')
      expect(s.editarEnvasado(id, { fabricacion_id: null })).toMatchObject({ ok: false, codigo: 'TANQUE_EN_USO' })
      expect(s.editarEnvasado(id, { cantidad: 10 })).toEqual({ ok: true }) // en curso se puede corregir la cantidad
      s.accion('envasado', id, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 10, unidad: 'u' }])
      expect(s.editarEnvasado(id, { cantidad: 11 })).toMatchObject({ ok: false, codigo: 'NO_EDITABLE' })
      expect(s.editarEnvasado(id, { presentacion_id: 'dr5' })).toMatchObject({ ok: false, codigo: 'NO_EDITABLE' })
    })

    it('soltar el tanque de un envasado en cola da SIN_TANQUE', () => {
      const s = nuevo()
      const fab = granel(s, 'dt1')
      const id = creado(s.crearEnvasadoDocumento(env({ fabricacion_id: fab }), CONS))
      expect(s.editarEnvasado(id, { fabricacion_id: null })).toMatchObject({ ok: false, codigo: 'SIN_TANQUE' })
    })

    it('fraccionado desde el documento: producto y presentación opcionales, código, consumibles y sin lote inventado', () => {
      const s = nuevo()
      const id = creado(s.crearFraccionadoDocumento({ producto_id: null, presentacion_id: null, cantidad: 40, lote: '', codigo: 'P1', descripcion: 'Polvo Prueba x 1 kg', etiqueta_id: null }, CONS))
      expect(fila(s, 'v_flujo', id)).toMatchObject({ entidad: 'fraccionado', presentacion: null, litros: null, lote: null, lote_doc: null, descripcion: 'Polvo Prueba x 1 kg' })
      expect(fila(s, 'v_tareas', id)).toMatchObject({ consumibles_total: 2, consumibles_con_lote: 0, presentacion: null })
      expect(s.consultar('fraccionados')).toEqual([expect.objectContaining({ id, codigo: 'P1' })])
      expect(s.accion('fraccionado', id, 'iniciar', 'do1')).toMatchObject({ ok: true })
      const c = (s.consultar('consumibles') as { id: string; entidad: string }[]).find((x) => x.entidad === 'fraccionado')!
      expect(s.cargarConsumible(c.id, 'F-1', 'do1')).toEqual({ ok: true })
      expect(s.accion('fraccionado', id, 'finalizar', 'do1', [{ empleado_id: 'do1', cantidad: 40, unidad: 'u' }])).toMatchObject({ ok: true })
      expect(fila(s, 'v_historial', id)).toMatchObject({ lote_doc: null, presentacion: null, litros: null })
      expect(s.crearFraccionadoDocumento({ cantidad: 2.5 })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      expect(s.crearFraccionadoDocumento({ cantidad: 5, producto_id: 'nada' })).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
      const con = creado(s.crearFraccionadoDocumento({ producto_id: 'dp22', presentacion_id: 'dr6', cantidad: 5, lote: '7' }, []))
      expect(fila(s, 'v_flujo', con)).toMatchObject({ lote: '7', presentacion: '1kg', producto: 'Percarbonato' })
    })
  })

  describe('pausa general', () => {
    type Sim = ReturnType<typeof crearSimulador>
    type Part = { entidad: string; entidad_id: string; empleado_id: string; hasta: string | null; cantidad: number | null; unidad: string | null }
    type Ev = { entidad: string; entidad_id: string; accion: string; empleado_id: string | null; datos: Record<string, unknown> }
    const estado = (s: Sim, id: string) => flujo(s).find((f) => f.id === id)?.estado
    const partes = (s: Sim) => s.consultar('participaciones') as Part[]
    const abiertas = (s: Sim, id: string) => partes(s).filter((p) => p.entidad_id === id && p.hasta === null).map((p) => p.empleado_id)
    const no = (codigo: string, detalle: string | null = null) => ({ ok: false, codigo, detalle })
    // envasado E (do2 + do3) de la fabricación L-1, fabricación L-2 (do1) y un fraccionado (do4), todos en curso
    const planta = () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 21, calentar: 0, autonomo: false })
      s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
      const listo = flujo(s)[0].id
      s.accion('fabricacion', listo, 'iniciar', 'do1')
      s.avanzar(10)
      s.registrarControl({ ...CONTROL_OK, fabricacionId: listo })
      s.insertar('envasados', { fabricacion_id: listo, presentacion_id: 'dr4', cantidad: 20 })
      const env = flujo(s).find((f) => f.entidad === 'envasado')!.id
      s.accion('envasado', env, 'iniciar', 'do2')
      s.accion('envasado', env, 'sumarse', 'do3')
      s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp2', litros: 1000, lote: 'L-2' })
      const fab = flujo(s).find((f) => f.lote === 'L-2')!.id
      s.accion('fabricacion', fab, 'iniciar', 'do1')
      s.insertar('fraccionados', { producto_id: 'dp22', presentacion_id: 'dr6', cantidad: 500 })
      const frac = flujo(s).find((f) => f.entidad === 'fraccionado')!.id
      s.accion('fraccionado', frac, 'iniciar', 'do4')
      return { s, listo, env, fab, frac }
    }
    const cantidades = (env: string, frac: string) => [
      { entidad: 'envasado', entidad_id: env, empleado_id: 'do2', cantidad: 30, unidad: 'u' },
      { entidad: 'envasado', entidad_id: env, empleado_id: 'do3', cantidad: 20, unidad: 'u' },
      { entidad: 'fraccionado', entidad_id: frac, empleado_id: 'do4', cantidad: 12, unidad: 'u' },
    ]

    it('pausa las órdenes en marcha, cierra las participaciones con su cantidad y guarda la pausa', () => {
      const { s, env, fab, frac } = planta()
      const r = s.pausaGeneral(cantidades(env, frac))
      expect(r).toEqual({ ok: true, pausa_id: expect.any(String), ordenes: 3 })
      const id = (r as { pausa_id: string }).pausa_id
      expect([estado(s, env), estado(s, fab), estado(s, frac)]).toEqual(['pausado', 'pausada', 'pausado'])
      expect(abiertas(s, env)).toEqual([])
      expect(partes(s).filter((p) => p.entidad_id === env).map((p) => [p.empleado_id, p.cantidad, p.unidad])).toEqual([
        ['do2', 30, 'u'],
        ['do3', 20, 'u'],
      ])
      expect(partes(s).find((p) => p.entidad_id === fab)).toMatchObject({ empleado_id: 'do1', cantidad: null, hasta: expect.any(String) })
      expect(s.consultar('pausas_generales')).toEqual([
        expect.objectContaining({ id, inicio: new Date(s.ahora()).toISOString(), fin: null, iniciada_por: expect.any(String), terminada_por: null }),
      ])
      expect(s.consultar('pausa_general_ordenes')).toEqual(
        expect.arrayContaining([
          { pausa_id: id, entidad: 'envasado', entidad_id: env, estaba: 'en_curso', operarias: ['do2', 'do3'] },
          { pausa_id: id, entidad: 'fabricacion', entidad_id: fab, estaba: 'en_curso', operarias: ['do1'] },
          { pausa_id: id, entidad: 'fraccionado', entidad_id: frac, estaba: 'en_curso', operarias: ['do4'] },
        ]),
      )
      const evs = (s.consultar('eventos') as Ev[]).filter((e) => e.datos.pausa_general === id)
      expect(evs.filter((e) => e.accion === 'pausar')).toHaveLength(3)
      expect(evs.find((e) => e.accion === 'salir' && e.empleado_id === 'do4')?.datos).toEqual({ pausa_general: id, cantidad: 12, unidad: 'u' })
      expect(evs.find((e) => e.accion === 'salir' && e.empleado_id === 'do1')?.datos).toEqual({ pausa_general: id })
    })

    it('una orden ya pausada entra como «pausada»; falta una cantidad → CANTIDAD_REQUERIDA sin aplicar nada', () => {
      const { s, env, fab, frac } = planta()
      s.accion('fabricacion', fab, 'pausar')
      const falta = s.pausaGeneral(cantidades(env, frac).filter((c) => c.empleado_id !== 'do3'))
      expect(falta).toEqual(no('CANTIDAD_REQUERIDA', 'Andrea Silva en Suavizante Clasico (Granel) 5L'))
      const negativa = s.pausaGeneral(cantidades(env, frac).map((c) => (c.empleado_id === 'do4' ? { ...c, cantidad: -1 } : c)))
      expect(negativa).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      expect(s.consultar('pausas_generales')).toEqual([])
      expect(estado(s, env)).toBe('activo')
      expect(abiertas(s, env)).toEqual(['do2', 'do3'])
      const ok = s.pausaGeneral(cantidades(env, frac)) as { pausa_id: string }
      expect(s.consultar('pausa_general_ordenes')).toContainEqual({ pausa_id: ok.pausa_id, entidad: 'fabricacion', entidad_id: fab, estaba: 'pausada', operarias: ['do1'] })
    })

    it('fraccionado en p_sin_cantidad: sale sin cantidad y el evento lo dice (069)', () => {
      const { s, env, frac } = planta()
      const sinFrac = cantidades(env, frac).filter((c) => c.entidad !== 'fraccionado')
      expect(s.pausaGeneral(sinFrac)).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
      const r = s.pausaGeneral(sinFrac, [frac]) as { ok: true; pausa_id: string }
      expect(r.ok).toBe(true)
      expect(estado(s, frac)).toBe('pausado')
      expect(partes(s).find((p) => p.entidad_id === frac)).toMatchObject({ empleado_id: 'do4', cantidad: null, hasta: expect.any(String) })
      const ev = (s.consultar('eventos') as Ev[]).find((e) => e.datos.pausa_general === r.pausa_id && e.accion === 'salir' && e.empleado_id === 'do4')
      expect(ev?.datos).toEqual({ pausa_general: r.pausa_id, sin_cantidad: true })
    })

    it('un envasado en p_sin_cantidad igual pide su cantidad (069: solo fraccionados)', () => {
      const { s, env, frac } = planta()
      const r = s.pausaGeneral(cantidades(env, frac).filter((c) => c.entidad !== 'envasado'), [env])
      expect(r).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
    })

    it('cantidad 0 sin motivo: se acepta (077)', () => {
      const { s, env, frac } = planta()
      const r = s.pausaGeneral(cantidades(env, frac).map((c) => (c.empleado_id === 'do4' ? { ...c, cantidad: 0 } : c)))
      expect(r).toMatchObject({ ok: true })
      const ev = (s.consultar('eventos') as Ev[]).find((e) => e.accion === 'salir' && e.empleado_id === 'do4' && e.datos.pausa_general)
      expect(ev?.datos).toEqual({ pausa_general: (r as { pausa_id: string }).pausa_id, cantidad: 0, unidad: 'u' })
    })

    it('cantidad 0 con motivo: se acepta y el motivo queda en la participación y en el evento', () => {
      const { s, env, frac } = planta()
      const r = s.pausaGeneral(
        cantidades(env, frac).map((c) => (c.empleado_id === 'do4' ? { ...c, cantidad: 0, motivo: '  recién empezaba ' } : c)),
      ) as { ok: true; pausa_id: string }
      expect(r.ok).toBe(true)
      const ev = (s.consultar('eventos') as Ev[]).find((e) => e.datos.pausa_general === r.pausa_id && e.accion === 'salir' && e.empleado_id === 'do4')
      expect(ev?.datos).toEqual({ pausa_general: r.pausa_id, cantidad: 0, unidad: 'u', motivo: 'recién empezaba' })
      const parte = (s.consultar('participaciones') as { entidad_id: string; empleado_id: string; motivo?: string | null; cantidad: number | null }[]).find(
        (p) => p.entidad_id === frac && p.empleado_id === 'do4',
      )
      expect(parte).toMatchObject({ cantidad: 0, motivo: 'recién empezaba' })
    })

    it('segunda pausa → PAUSA_GENERAL_ACTIVA; sin órdenes → SIN_ORDENES', () => {
      const { s, env, frac } = planta()
      expect(s.pausaGeneral(cantidades(env, frac))).toMatchObject({ ok: true })
      expect(s.pausaGeneral([])).toEqual(no('PAUSA_GENERAL_ACTIVA'))
      const vacia = crearSimulador({ inicio: INICIO, semilla: 1, calentar: 0, autonomo: false })
      expect(vacia.pausaGeneral([])).toEqual(no('SIN_ORDENES'))
    })

    it('con la pausa abierta la planta queda bloqueada (accion, cargar_mp, cargar_consumible); el panel no', () => {
      const { s, env, fab, frac } = planta()
      s.crearFormula({ tanque_id: 'dt3', producto_id: 'dp3', litros: 200, lote: 'L-3' }, [{ codigo: 'A', descripcion: 'Agua', cantidad: 100 }])
      const conMp = flujo(s).find((f) => f.lote === 'L-3')!.id
      s.accion('fabricacion', conMp, 'iniciar', 'do5')
      const mp = (s.consultar('fabricacion_mp') as { id: string }[])[0].id
      s.pausaGeneral(cantidades(env, frac))
      const hora = new Intl.DateTimeFormat('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' }).format(s.ahora())
      expect(s.accion('fabricacion', fab, 'reanudar', 'do1')).toEqual({ ok: false, codigo: 'PAUSA_GENERAL', detalle: hora })
      expect(s.cargarMp(mp, 'X-1', true, 'do5')).toEqual(no('PAUSA_GENERAL', hora))
      expect(s.cargarConsumible('nada', 'B-1', 'do2')).toEqual(no('PAUSA_GENERAL', hora))
      expect(s.cargarMp(mp, 'X-1', true)).toEqual({ ok: true })
      // el panel no queda bloqueado, pero sin nadie en la orden tiene que elegir quién la retoma (033)
      expect(s.accion('fabricacion', fab, 'reanudar')).toMatchObject({ ok: false, codigo: 'FABRICANTE_REQUERIDA' })
    })

    it('el modo autónomo no actúa mientras hay pausa', () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 5 })
      type Orden = FilaFlujo & { operarias: { empleado_id: string }[] }
      // los etiquetados en marcha también piden su cantidad (vienen de v_etiquetados)
      const etiquetados = (s.consultar('v_etiquetados') as { id: string; estado: string; operarias: { empleado_id: string }[] }[])
        .map((e) => ({ ...e, entidad: 'etiquetado' }) as unknown as Orden)
      const enMarcha = [...(flujo(s) as Orden[]), ...etiquetados].filter((o) => ['fabricando', 'activo', 'pausada', 'pausado'].includes(o.estado))
      const lista = enMarcha
        .filter((o) => o.entidad !== 'fabricacion')
        .flatMap((o) => o.operarias.map((op) => ({ entidad: o.entidad, entidad_id: o.id, empleado_id: op.empleado_id, cantidad: 5, unidad: 'u' })))
      expect(s.pausaGeneral(lista)).toMatchObject({ ok: true })
      const antes = s.consultar('eventos').length
      const tareas = () => (s.consultar('v_tareas') as { id: string; estado: string }[]).map((f) => [f.id, f.estado])
      const estados = tareas()
      s.avanzar(120)
      expect(s.consultar('eventos')).toHaveLength(antes)
      expect(tareas()).toEqual(estados)
    })

    it('arranque reanuda las elegidas con sus operarias, deja las otras pausadas y cierra la pausa', () => {
      const { s, env, fab, frac } = planta()
      const { pausa_id: id } = s.pausaGeneral(cantidades(env, frac)) as { pausa_id: string }
      expect(
        s.arranqueGeneral([
          { entidad: 'fabricacion', entidad_id: fab, empleados: ['do1'] },
          { entidad: 'envasado', entidad_id: env, empleados: ['do5', 'do2', 'do5'] },
        ]),
      ).toEqual({ ok: true, reanudadas: 2 })
      expect([estado(s, env), estado(s, fab), estado(s, frac)]).toEqual(['activo', 'fabricando', 'pausado'])
      expect(abiertas(s, env)).toEqual(['do2', 'do5'])
      expect(abiertas(s, frac)).toEqual([])
      expect(s.consultar('pausas_generales')).toEqual([
        expect.objectContaining({ id, fin: new Date(s.ahora()).toISOString(), terminada_por: expect.any(String) }),
      ])
      const evs = (s.consultar('eventos') as Ev[]).filter((e) => e.datos.pausa_general === id && ['reanudar', 'sumarse'].includes(e.accion))
      expect(evs.map((e) => [e.entidad, e.accion, e.empleado_id])).toEqual([
        ['envasado', 'reanudar', null],
        ['envasado', 'sumarse', 'do2'],
        ['envasado', 'sumarse', 'do5'],
        ['fabricacion', 'reanudar', null],
        ['fabricacion', 'sumarse', 'do1'],
      ])
      // la planta vuelve a operar; ya no hay pausa para levantar
      expect(s.accion('envasado', env, 'sumarse', 'do6')).toMatchObject({ ok: true })
      expect(s.arranqueGeneral([])).toEqual(no('SIN_PAUSA_GENERAL'))
    })

    it('arranque con lista vacía levanta la pausa sin reanudar nada', () => {
      const { s, env, frac } = planta()
      s.pausaGeneral(cantidades(env, frac))
      expect(s.arranqueGeneral([])).toEqual({ ok: true, reanudadas: 0 })
      expect(estado(s, env)).toBe('pausado')
      expect(s.accion('envasado', env, 'reanudar', 'do2')).toMatchObject({ ok: true })
    })

    it('arranque valida todo o nada: SIN_OPERARIAS, OPERARIA_INACTIVA, NO_ENCONTRADO, OPERARIA_OCUPADA, TRANSICION_INVALIDA', () => {
      const { s, listo, env, fab, frac } = planta()
      s.insertar('envasados', { fabricacion_id: listo, presentacion_id: 'dr4', cantidad: 5 })
      const otro = flujo(s).filter((f) => f.entidad === 'envasado').find((f) => f.id !== env)!.id
      s.accion('envasado', otro, 'iniciar', 'do6')
      s.pausaGeneral([...cantidades(env, frac), { entidad: 'envasado', entidad_id: otro, empleado_id: 'do6', cantidad: 3, unidad: 'u' }])
      const nombreFab = `${flujo(s).find((f) => f.id === fab)!.producto} T-02`
      expect(s.arranqueGeneral([{ entidad: 'fabricacion', entidad_id: fab, empleados: [] }])).toEqual(no('SIN_OPERARIAS', nombreFab))
      expect(s.arranqueGeneral([{ entidad: 'fabricacion', entidad_id: fab, empleados: ['nadie'] }])).toEqual(no('OPERARIA_INACTIVA'))
      expect(s.arranqueGeneral([{ entidad: 'fabricacion', entidad_id: 'df999', empleados: ['do1'] }])).toEqual(no('NO_ENCONTRADO'))
      // la misma operaria en dos envasados de la lista
      expect(
        s.arranqueGeneral([
          { entidad: 'envasado', entidad_id: env, empleados: ['do2'] },
          { entidad: 'envasado', entidad_id: otro, empleados: ['do2'] },
        ]),
      ).toEqual(no('OPERARIA_OCUPADA', 'Suavizante Clasico (Granel) 5L'))
      // desde la 033 la encargada ya no reanuda a mano un envasado sin nadie: tiene que elegir quién
      expect(s.accion('envasado', otro, 'reanudar')).toMatchObject({ ok: false, codigo: 'OPERARIA_REQUERIDA' })
      // la encargada cancela una orden en la noche
      s.accion('fraccionado', frac, 'cancelar')
      expect(s.arranqueGeneral([{ entidad: 'fraccionado', entidad_id: frac, empleados: ['do4'] }])).toEqual(no('TRANSICION_INVALIDA', 'Percarbonato 1kg'))
      // nada quedó aplicado
      expect([estado(s, env), estado(s, fab)]).toEqual(['pausado', 'pausada'])
      expect(abiertas(s, env)).toEqual([])
      expect(s.consultar('pausas_generales')).toEqual([expect.objectContaining({ fin: null })])
    })
  })
})

describe('vida útil en la demo', () => {
  const nuevo = () => crearSimulador({ inicio: INICIO, semilla: 21, calentar: 0, autonomo: false })
  type S = ReturnType<typeof crearSimulador>
  const fila = (s: S, tabla: string, id: string) => (s.consultar(tabla) as { id: string; vencimiento: string | null }[]).find((x) => x.id === id)!
  // hoy en Montevideo + n años (la demo arranca en octubre: no hay 29/02 de por medio)
  const enAnios = (s: S, n: number) => {
    const d = new Date(s.ahora() - 3 * 3600_000).toISOString().slice(0, 10)
    return `${Number(d.slice(0, 4)) + n}${d.slice(4)}`
  }

  it('fabricación de un producto con plazo: la fecha se pone sola al iniciar, con su evento', () => {
    const s = nuevo()
    s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
    const id = flujo(s)[0].id
    expect(s.accion('fabricacion', id, 'iniciar', 'do1')).toMatchObject({ ok: true })
    expect(fila(s, 'fabricaciones', id).vencimiento).toBe(enAnios(s, 1))
    expect(s.consultar('eventos').find((e) => e.accion === 'editar' && e.entidad_id === id)?.datos).toMatchObject({ auto: true, meses: 12 })
  })

  it('sin plazo queda sin fecha (la demo no bloquea) y una fecha cargada no se pisa', () => {
    const s = nuevo()
    s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp3', litros: 100, lote: 'L-1' })
    s.insertar('fabricaciones', { tanque_id: 'dt2', producto_id: 'dp1', litros: 100, lote: 'L-2', vencimiento: '2030-01-01' })
    const [a, b] = flujo(s).map((f) => f.id)
    s.accion('fabricacion', a, 'iniciar', 'do1')
    s.accion('fabricacion', b, 'iniciar', 'do2')
    expect(fila(s, 'fabricaciones', a).vencimiento).toBeNull()
    expect(fila(s, 'fabricaciones', b).vencimiento).toBe('2030-01-01')
  })

  it('fraccionado con plazo: fecha calculada; v_tareas trae el plazo', () => {
    const s = nuevo()
    s.insertar('fraccionados', { producto_id: 'dp20', presentacion_id: 'dr6', cantidad: 50 })
    const x = (s.consultar('v_tareas') as { id: string; entidad: string; vida_util_meses: number | null }[]).find((t) => t.entidad === 'fraccionado')!
    expect(x.vida_util_meses).toBe(24)
    s.accion('fraccionado', x.id, 'iniciar', 'do1')
    expect(fila(s, 'fraccionados', x.id).vencimiento).toBe(enAnios(s, 2))
  })

  it('set_vencimiento_orden: guarda en fraccionado y en envasado sin fecha del tanque; NO_EDITABLE si el tanque tiene', () => {
    const s = nuevo()
    s.insertar('fraccionados', { producto_id: 'dp22', presentacion_id: 'dr6', cantidad: 50 })
    const x = (s.consultar('fraccionados') as { id: string }[])[0].id
    expect(s.setVencimientoOrden('fraccionado', x, '2028-03-03')).toMatchObject({ ok: true })
    expect(fila(s, 'fraccionados', x).vencimiento).toBe('2028-03-03')
    s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1', vencimiento: '2029-09-09' })
    const fab = flujo(s).find((f) => f.entidad === 'fabricacion')!.id
    s.insertar('envasados', { fabricacion_id: fab, presentacion_id: 'dr4', cantidad: 5 })
    const env = (s.consultar('envasados') as { id: string }[])[0].id
    expect(s.setVencimientoOrden('envasado', env, '2028-03-03')).toMatchObject({ ok: false, codigo: 'NO_EDITABLE' })
    expect(s.setVencimientoOrden('fraccionado', 'nada', '2028-03-03')).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })
    expect(s.setVencimientoOrden('fraccionado', x, null)).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
  })

  describe('roles de las personas', () => {
    type Op = { empleado_id: string; rol: string }
    const rol = (s: ReturnType<typeof crearSimulador>) => new Map((s.consultar('v_operarias') as Op[]).map((o) => [o.empleado_id, o.rol]))

    it('v_operarias trae rol: al menos 2 fabricantes, 3 operarias y 1 encargada', () => {
      const roles = [...rol(crearSimulador({ inicio: INICIO, semilla: 7 })).values()]
      expect(roles.filter((r) => r === 'fabricante').length).toBeGreaterThanOrEqual(2)
      expect(roles.filter((r) => r === 'operaria').length).toBeGreaterThanOrEqual(3)
      expect(roles.filter((r) => r === 'encargada').length).toBeGreaterThanOrEqual(1)
    })

    it('solo las fabricantes van a fabricaciones; las operarias, a envasado y fraccionado; la encargada, a ninguna', () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 11 })
      s.avanzar(60 * 24)
      const roles = rol(s)
      const partes = s.consultar('participaciones') as { entidad: string; empleado_id: string }[]
      expect(partes.length).toBeGreaterThan(0)
      for (const p of partes) expect(roles.get(p.empleado_id), `${p.entidad} ${p.empleado_id}`).toBe(p.entidad === 'fabricacion' ? 'fabricante' : 'operaria')
      const duenas = (s.consultar('v_flujo') as { entidad: string; operaria_1: string | null }[]).filter((f) => f.operaria_1)
      for (const f of duenas) expect(roles.get(f.operaria_1!)).toBe(f.entidad === 'fabricacion' ? 'fabricante' : 'operaria')
    })

    it('accion con quien registra: el historial dice quién registró (el primero)', () => {
      const s = crearSimulador({ inicio: INICIO, semilla: 4, calentar: 0, autonomo: false })
      s.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
      const fab = flujo(s)[0].id
      type H = { id: string; registro: string | null }
      expect((s.consultar('v_historial') as H[]).find((h) => h.id === fab)?.registro).toBeNull()
      expect(s.accion('fabricacion', fab, 'iniciar', 'do1', null, 'do14').ok).toBe(true)
      s.accion('fabricacion', fab, 'pausar', 'do1', null, 'do13')
      expect((s.consultar('v_historial') as H[]).find((h) => h.id === fab)?.registro).toBe('Jimena Vega')
    })
  })
})

describe('etiquetados en la demo', () => {
  type Etq = {
    id: string; estado: string; origen_entidad: string; origen_id: string; etiqueta: string; producto: string | null
    presentacion: string | null; lote: string | null; cantidad: number; hecho: number; corriendo: boolean; fin: string | null
    operarias: { empleado_id: string }[]; asignadas: unknown[]; participaciones: { empleado_id: string; cantidad: number | null; hasta: string | null }[]
  }
  const etqs = (s: ReturnType<typeof crearSimulador>) => s.consultar('v_etiquetados') as Etq[]
  // Granel de stock en un tanque (para envasar) y un envasado de 500 mL con etiqueta.
  function conEnvasado(etiqueta: string | null = 'det1', cantidad = 50) {
    const s = crearSimulador({ inicio: INICIO, semilla: 5, calentar: 0, autonomo: false })
    const r = s.crearGranelStock({ tanque_id: 'dt1', producto_id: 'dp15', litros: 500, lote: 'S-77' })
    if (!r.ok) throw new Error('granel')
    const env = s.insertar('envasados', { fabricacion_id: r.id, presentacion_id: 'dr1', cantidad, etiqueta_id: etiqueta })!
    return { s, env }
  }

  it('todo envasado genera su etiquetado en cola, con o sin etiqueta (062)', () => {
    const { s, env } = conEnvasado()
    expect(etqs(s)).toHaveLength(1)
    expect(etqs(s)[0]).toMatchObject({
      estado: 'cola', origen_entidad: 'envasado', origen_id: env, etiqueta: 'Etiqueta Demo A', producto: 'Limpiador Prueba (Granel)',
      presentacion: '500mL', lote: 'S-77', cantidad: 50, hecho: 0, corriendo: false, operarias: [], asignadas: [], participaciones: [],
    })
    // sin etiqueta también (062): se muestra producto · presentación
    expect(etqs(conEnvasado(null).s)).toEqual([
      expect.objectContaining({ estado: 'cola', cantidad: 50, etiqueta: 'Limpiador Prueba (Granel) · 500mL' }),
    ])
    // fraccionado con etiqueta: su lote y su descripción
    const f = s.crearFraccionadoDocumento({ producto_id: null, presentacion_id: null, cantidad: 30, lote: 'FX-1', codigo: null, descripcion: 'Polvo X', etiqueta_id: 'det2' }, [])
    expect(f.ok).toBe(true)
    expect(etqs(s).find((e) => e.origen_entidad === 'fraccionado')).toMatchObject({ etiqueta: 'Etiqueta Demo B', lote: 'FX-1', producto: 'Polvo X', presentacion: null, cantidad: 30 })
  })

  it('accion etiquetado: iniciar lo pasa a activo; la operaria puede estar a la vez en un envasado activo; salir y finalizar suman hecho', () => {
    const { s, env } = conEnvasado()
    const id = etqs(s)[0].id
    expect(s.accion('etiquetado', id, 'iniciar')).toMatchObject({ ok: false, codigo: 'OPERARIA_REQUERIDA' })
    expect(s.accion('envasado', env, 'iniciar', 'do5').ok).toBe(true)
    expect(s.accion('etiquetado', id, 'iniciar', 'do5')).toMatchObject({ ok: true })
    expect(etqs(s)[0]).toMatchObject({ estado: 'activo', corriendo: true, operarias: [{ empleado_id: 'do5' }] })
    expect(s.accion('etiquetado', id, 'sumarse', 'do6').ok).toBe(true)
    expect(s.accion('etiquetado', id, 'salir', 'do6', [{ empleado_id: 'do6', cantidad: 5, unidad: 'L' }])).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
    expect(s.accion('etiquetado', id, 'salir', 'do6', [{ empleado_id: 'do6', cantidad: 5, unidad: 'u' }]).ok).toBe(true)
    expect(etqs(s)[0].hecho).toBe(5)
    expect(s.accion('etiquetado', id, 'pausar', 'do5').ok).toBe(true)
    expect(etqs(s)[0].estado).toBe('pausado')
    expect(s.accion('etiquetado', id, 'reanudar', 'do5').ok).toBe(true)
    expect(s.accion('etiquetado', id, 'finalizar', 'do5', [{ empleado_id: 'do5', cantidad: 45, unidad: 'u' }]).ok).toBe(true)
    expect(etqs(s)[0]).toMatchObject({ estado: 'finalizado', hecho: 50, operarias: [] })
    expect(etqs(s)[0].fin).not.toBeNull()
    expect(etqs(s)[0].participaciones).toHaveLength(2)
    // el envasado sigue en lo suyo
    expect(flujo(s).find((f) => f.id === env)?.estado).toBe('activo')
    // terminado hace más de 2 días ya no está
    s.avanzar(2 * 24 * 60 + 1)
    expect(etqs(s)).toEqual([])
  })

  it('sigue a su orden: la cantidad cambia en cola y al cancelar el origen se cancela; en marcha no se toca', () => {
    const { s, env } = conEnvasado()
    expect(s.editarEnvasado(env, { cantidad: 80 })).toEqual({ ok: true })
    expect(etqs(s)[0].cantidad).toBe(80)
    expect(s.accion('envasado', env, 'cancelar').ok).toBe(true)
    expect(etqs(s)).toEqual([])
    const b = conEnvasado()
    const id = etqs(b.s)[0].id
    expect(b.s.accion('etiquetado', id, 'iniciar', 'do7').ok).toBe(true)
    b.s.accion('envasado', b.env, 'cancelar')
    expect(etqs(b.s)[0]).toMatchObject({ id, estado: 'activo' })
  })

  it('059: la presentación nueva pasa al etiquetado en cola; el panel cancela un etiquetado en marcha', () => {
    const { s, env } = conEnvasado()
    const antes = etqs(s)[0].presentacion
    expect(s.editarEnvasado(env, { presentacion_id: 'dr2' })).toEqual({ ok: true })
    expect(etqs(s)[0].presentacion).not.toBe(antes)
    const id = etqs(s)[0].id
    expect(s.accion('etiquetado', id, 'iniciar', 'do5').ok).toBe(true)
    expect(s.accion('etiquetado', id, 'cancelar')).toMatchObject({ ok: true })
    expect(etqs(s)).toEqual([])
    expect(s.accion('etiquetado', id, 'cancelar')).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
  })

  it('pausa general pausa el etiquetado (pide su cantidad en u) y el arranque lo reanuda', () => {
    const { s } = conEnvasado()
    const id = etqs(s)[0].id
    s.accion('etiquetado', id, 'iniciar', 'do8')
    expect(s.pausaGeneral([])).toMatchObject({ ok: false, codigo: 'CANTIDAD_REQUERIDA' })
    const r = s.pausaGeneral([{ entidad: 'etiquetado', entidad_id: id, empleado_id: 'do8', cantidad: 12, unidad: 'u' }])
    expect(r).toMatchObject({ ok: true, ordenes: 1 })
    expect(etqs(s)[0]).toMatchObject({ estado: 'pausado', hecho: 12, operarias: [] })
    expect(s.arranqueGeneral([{ entidad: 'etiquetado', entidad_id: id, empleados: ['do8'] }])).toMatchObject({ ok: true, reanudadas: 1 })
    expect(etqs(s)[0]).toMatchObject({ estado: 'activo', operarias: [{ empleado_id: 'do8' }] })
  })

  it('sola, la planta etiqueta: con el tiempo hay etiquetados abiertos y terminados (misma semilla, mismo resultado)', () => {
    const a = crearSimulador({ inicio: INICIO, semilla: 9 })
    const b = crearSimulador({ inicio: INICIO, semilla: 9 })
    a.avanzar(8 * 60)
    b.avanzar(8 * 60)
    const fin = etqs(a).find((e) => e.estado === 'finalizado')
    expect(fin).toBeDefined()
    expect(fin!.hecho).toBe(fin!.cantidad)
    expect(etqs(a).some((e) => e.estado !== 'finalizado')).toBe(true)
    expect(etqs(a)).toEqual(etqs(b))
  })

  it('v_historial (058): el etiquetado es una fila propia con el lote del origen y todas las filas traen sus pausas', () => {
    const { s, env } = conEnvasado()
    const id = etqs(s)[0].id
    s.accion('etiquetado', id, 'iniciar', 'do5')
    s.avanzar(5)
    s.accion('etiquetado', id, 'pausar', 'do5')
    s.avanzar(10)
    s.accion('etiquetado', id, 'reanudar', 'do5')
    s.avanzar(5)
    s.accion('etiquetado', id, 'finalizar', 'do5', [{ empleado_id: 'do5', cantidad: 50, unidad: 'u' }])
    type H = { entidad: string; id: string; lote: string | null; lote_doc: string | null; cantidad: number | null; litros: number | null; etiqueta: string | null; pausas: { desde: string; hasta: string | null }[]; participaciones: unknown[] }
    const vh = s.consultar('v_historial') as H[]
    const h = vh.find((x) => x.entidad === 'etiquetado' && x.id === id)!
    expect(h).toMatchObject({ lote: 'S-77', cantidad: 50, litros: null, etiqueta: 'Etiqueta Demo A' })
    expect(h.participaciones).toHaveLength(1)
    expect(h.pausas).toHaveLength(1)
    expect(Date.parse(h.pausas[0].hasta!) - Date.parse(h.pausas[0].desde)).toBe(10 * 60 * 1000)
    expect(vh.find((x) => x.id === env)?.pausas).toEqual([])
    expect(vh.every((x) => Array.isArray(x.pausas))).toBe(true)
  })
})
