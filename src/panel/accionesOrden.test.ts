import { describe, expect, it } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { accionPrincipal, porOperaria } from './accionesOrden'

describe('porOperaria (la misma regla que el detalle de una orden)', () => {
  const env = { entidad: 'envasado' as const }
  it('pausar con operarias pide sus cantidades (072); sin nadie, el panel pausa directo', () => {
    expect(porOperaria({ ...env, accion: 'pausar', activas: 1, esEncargada: true })).toBe(true)
    expect(porOperaria({ ...env, accion: 'pausar', activas: 1, esEncargada: false })).toBe(true)
    expect(porOperaria({ entidad: 'fraccionado', accion: 'pausar', activas: 2, esEncargada: false })).toBe(true)
    expect(porOperaria({ ...env, accion: 'pausar', activas: 0, esEncargada: false })).toBe(false)
  })
  it('reanudar sin nadie va por una operaria', () => {
    expect(porOperaria({ ...env, accion: 'reanudar', activas: 0, esEncargada: false })).toBe(true)
    expect(porOperaria({ ...env, accion: 'reanudar', activas: 2, esEncargada: false })).toBe(false)
  })
  it('finalizar con operarias pide sus cantidades', () => {
    expect(porOperaria({ ...env, accion: 'finalizar', activas: 1, esEncargada: false })).toBe(true)
    expect(porOperaria({ ...env, accion: 'finalizar', activas: 0, esEncargada: false })).toBe(false)
  })
  it('una fabricación nunca', () => {
    expect(porOperaria({ entidad: 'fabricacion', accion: 'pausar', activas: 1, esEncargada: true })).toBe(false)
  })
})

describe('accionPrincipal', () => {
  const f = (estado: string, entidad = 'envasado') => ({ entidad, estado }) as FilaFlujo
  it('por estado', () => {
    expect(accionPrincipal(f('cola'))).toBe('asignar')
    expect(accionPrincipal(f('activo'))).toBe('pausar')
    expect(accionPrincipal(f('pausado'))).toBe('reanudar')
    expect(accionPrincipal(f('finalizado'))).toBeNull()
    expect(accionPrincipal(f('cola', 'fabricacion'))).toBeNull()
  })
})
