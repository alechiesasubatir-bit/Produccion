import { describe, expect, it } from 'vitest'
import type { FilaHistorial } from '../domain/historial'
import { porProducto, rankingOperarias, terminada, tiemposVsEstandar } from '../domain/kpis'
import { mesesHasta, productividadMensual, resumenProductividad } from '../domain/productividad'
import { generarHistorico } from './historico'
import { crearSimulador } from './simulador'

const HASTA = Date.parse('2026-11-25T09:00:00-03:00')
const filas = (semilla = 7) => generarHistorico({ hasta: HASTA, semilla, meses: 6 }) as unknown as FilaHistorial[]

describe('histórico de la demo (meses anteriores para KPIs y Productividad)', () => {
  it('cubre los 6 meses hasta ayer, solo días hábiles, todo terminado', () => {
    const f = filas()
    const dias = [...new Set(f.map((x) => x.dia!))].sort()
    expect(dias[0] >= '2026-06-01').toBe(true)
    expect(dias[0] <= '2026-06-03').toBe(true)
    expect(dias[dias.length - 1]).toBe('2026-11-24')
    for (const d of dias) expect([0, 6]).not.toContain(new Date(`${d}T12:00:00Z`).getUTCDay())
    expect(f.every((x) => terminada(x))).toBe(true)
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length)
  })

  it('la misma semilla da el mismo histórico', () => {
    expect(filas(3)).toEqual(filas(3))
    expect(filas(3)).not.toEqual(filas(4))
  })

  it('Productividad compara 6 meses con datos, y hay operarias que mejoran y que empeoran', () => {
    const meses = mesesHasta('2026-11-25', 6)
    const grupos = productividadMensual(filas(), meses)
    expect(grupos.length).toBeGreaterThan(3)
    expect(grupos[0].equipo.every((c) => c !== null)).toBe(true)
    const r = resumenProductividad(grupos, meses)
    expect(r.horasAntes).toBeGreaterThan(0)
    expect(r.mejoraron).toBeGreaterThan(0)
    expect(r.empeoraron).toBeGreaterThan(0)
    expect(r.ranking.length).toBeGreaterThan(5)
  })

  it('alimenta Ranking, Productos y Tiempos vs. estándar', () => {
    const f = filas()
    expect(rankingOperarias(f).length).toBeGreaterThan(5)
    expect(porProducto(f).length).toBeGreaterThan(3)
    const sim = crearSimulador({ inicio: HASTA, semilla: 1, calentar: 0, autonomo: false })
    const tiempos = tiemposVsEstandar(f, sim.consultar('v_tiempos_estandar') as never)
    expect(tiempos.length).toBeGreaterThan(3)
    expect(tiempos.every((t) => t.estandar !== null && t.desvioPct !== null)).toBe(true)
  })

  it('trae producto_tipo (null sin producto) y kilos de polvo en fraccionados', () => {
    const f = filas() as unknown as { entidad: string; producto_tipo: string | null; litros_equiv: number | null }[]
    expect(f.every((x) => 'producto_tipo' in x && x.producto_tipo !== null)).toBe(true)
    const frac = f.filter((x) => x.entidad === 'fraccionado')
    expect(frac.length).toBeGreaterThan(0)
    expect(frac.every((x) => x.producto_tipo === 'polvo' && x.litros_equiv === 1)).toBe(true)
    expect(f.some((x) => x.entidad === 'envasado' && x.producto_tipo === 'liquido')).toBe(true)
  })

  it('los tramos de envasado de polvo se registran en kg y los demás en L', () => {
    const env = filas().filter((x) => x.entidad === 'envasado')
    expect(env.length).toBeGreaterThan(0)
    for (const x of env) for (const p of x.participaciones ?? []) expect(p.unidad).toBe(x.producto_tipo === 'polvo' ? 'kg' : 'L')
  })

  it('el simulador lo suma a v_historial solo si se pide', () => {
    const sin = crearSimulador({ inicio: HASTA, semilla: 1, calentar: 0, autonomo: false })
    const con = crearSimulador({ inicio: HASTA, semilla: 1, calentar: 0, autonomo: false, mesesHistorico: 6 })
    const antes = (s: typeof sin) => s.consultar('v_historial').filter((x) => String(x.dia) < '2026-11-25')
    expect(antes(sin)).toEqual([])
    expect(antes(con).length).toBeGreaterThan(500)
  })

  it('las fabricaciones del histórico son de fabricantes y lo demás de operarias', () => {
    const roles = new Map((crearSimulador({ inicio: HASTA, semilla: 1 }).consultar('v_operarias') as { empleado_id: string; rol: string }[]).map((o) => [o.empleado_id, o.rol]))
    for (const x of filas()) {
      for (const p of x.participaciones) expect(roles.get(p.empleado_id)).toBe(x.entidad === 'fabricacion' ? 'fabricante' : 'operaria')
    }
  })
})
