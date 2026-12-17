import { describe, expect, it } from 'vitest'
import { textoEvento, textoEventoOperaria, type EventoRecorrido } from './recorrido'

const ev = (over: Partial<EventoRecorrido>): EventoRecorrido => ({
  at: '2026-10-21T13:15:00Z',
  accion: 'iniciar',
  quien: 'Ana',
  entidad: 'fabricacion',
  ...over,
})

describe('textoEventoOperaria', () => {
  it('sumarse', () => expect(textoEventoOperaria(ev({ accion: 'sumarse' }))).toBe('Ana se sumó'))
  it('salir con y sin cantidad', () => {
    expect(textoEventoOperaria(ev({ accion: 'salir', quien: 'Marta', datos: { cantidad: 120, unidad: 'L' } }))).toBe('Marta salió (120 L)')
    expect(textoEventoOperaria(ev({ accion: 'salir', quien: 'Marta', datos: {} }))).toBe('Marta salió')
  })
  it('corregir', () => {
    const e = ev({ accion: 'corregir', usuario: 'Juana', sujeto: 'Marta', datos: { antes: 120, despues: 115, unidad: 'L' } })
    expect(textoEventoOperaria(e)).toBe('Juana corrigió a Marta: 120 → 115 L')
  })
  it('vencimiento desde la tablet o el panel, sin corrimiento de fecha', () => {
    const datos = { vencimiento: { antes: null, despues: '2027-05-12' } }
    expect(textoEventoOperaria(ev({ accion: 'editar', datos }))).toBe('Ana cambió el vencimiento a 12/05/2027')
    expect(textoEventoOperaria(ev({ accion: 'editar', quien: 'Encargada', datos }))).toBe('La encargada cambió el vencimiento a 12/05/2027')
    expect(textoEventoOperaria(ev({ accion: 'editar', quien: 'Encargada', usuario: 'Juana', datos }))).toBe('Juana cambió el vencimiento a 12/05/2027')
  })
  it('vencimiento automático por vida útil al iniciar', () => {
    const datos = (meses: number) => ({ vencimiento: { antes: null, despues: '2027-12-02' }, auto: true, meses })
    expect(textoEventoOperaria(ev({ accion: 'editar', datos: datos(12) }))).toBe('Vencimiento automático: 02/12/2027 (12 meses)')
    expect(textoEventoOperaria(ev({ accion: 'editar', datos: datos(1) }))).toBe('Vencimiento automático: 02/12/2027 (1 mes)')
  })
  it('aprobar y rechazar el control desde el panel (sin operaria: firma el usuario)', () => {
    const panel = { quien: 'Encargada' }
    expect(textoEventoOperaria(ev({ ...panel, accion: 'aprobar', usuario: 'María' }))).toBe('María aprobó los parámetros de liberación')
    expect(textoEventoOperaria(ev({ ...panel, accion: 'aprobar' }))).toBe('La encargada aprobó los parámetros de liberación')
    const datos = { motivo: 'perfume No OK (muy suave)' }
    expect(textoEventoOperaria(ev({ ...panel, accion: 'rechazar', usuario: 'María', datos }))).toBe('María rechazó los parámetros de liberación: perfume No OK (muy suave)')
    expect(textoEventoOperaria(ev({ ...panel, accion: 'rechazar', usuario: 'María', datos: { motivo: '' } }))).toBe('María rechazó los parámetros de liberación')
  })
  it('control desde la tablet: lo firma la operaria aunque el evento tenga el usuario de la tablet', () => {
    expect(textoEventoOperaria(ev({ accion: 'aprobar', quien: 'Laura Paz', usuario: 'tablet@planta' }))).toBe('Laura Paz aprobó los parámetros de liberación')
    expect(textoEventoOperaria(ev({ accion: 'rechazar', quien: 'Laura Paz', usuario: 'tablet@planta', datos: { motivo: 'pH alto' } }))).toBe(
      'Laura Paz rechazó los parámetros de liberación: pH alto',
    )
  })
  it('eventos de la pausa general', () => {
    const datos = { pausa_general: 'p1' }
    expect(textoEventoOperaria(ev({ accion: 'pausar', datos }))).toBe('Pausa general')
    expect(textoEventoOperaria(ev({ accion: 'reanudar', datos }))).toBe('Arranque')
    expect(textoEventoOperaria(ev({ accion: 'salir', quien: 'Marta', datos: { ...datos, cantidad: 120, unidad: 'L' } }))).toBe('Marta salió por la pausa general (120 L)')
    expect(textoEventoOperaria(ev({ accion: 'salir', quien: 'Marta', datos }))).toBe('Marta salió por la pausa general')
    expect(textoEventoOperaria(ev({ accion: 'sumarse', quien: 'Ana', datos }))).toBe('Ana se sumó en el arranque')
  })
  it('otros eventos quedan para el armado común', () => {
    expect(textoEventoOperaria(ev({ accion: 'editar', datos: {} }))).toBeNull()
    expect(textoEventoOperaria(ev({ accion: 'pausar' }))).toBeNull()
  })
})

describe('asignar tanque (029)', () => {
  const ev = (datos: object, usuario: string | null = 'Ale') => ({ at: '2026-12-04T10:00:00Z', accion: 'editar', quien: 'Encargada', entidad: 'fabricacion', usuario, datos })
  it('asignó, cambió y sacó', () => {
    expect(textoEventoOperaria(ev({ tanque: { antes: null, despues: 'T-04' } }))).toBe('Ale asignó el tanque T-04')
    expect(textoEventoOperaria(ev({ tanque: { antes: 'T-04', despues: 'T-07' } }))).toBe('Ale cambió el tanque de T-04 a T-07')
    expect(textoEventoOperaria(ev({ tanque: { antes: 'T-07', despues: null } }, null))).toBe('El administrador sacó el tanque T-07')
  })
})

describe('sobrante / merma (042, 050)', () => {
  const ev = (datos: object, over: object = {}) => ({ at: '2026-12-11T10:00:00Z', accion: 'editar', quien: 'Encargada', entidad: 'envasado', usuario: 'Ale', datos, ...over })
  it('cargar: la operaria desde la tablet o el panel', () => {
    expect(textoEvento(ev({ sobrante_merma: { tipo: 'merma', renglones: 2 } }, { quien: 'Laura Paz' }))).toBe('Laura Paz cargó merma (2 artículos)')
    expect(textoEvento(ev({ sobrante_merma: { tipo: 'sobrante', renglones: 1 } }))).toBe('Ale cargó sobrante (1 artículo)')
    expect(textoEvento(ev({ sobrante_merma: { tipo: 'sobrante', renglones: 1 } }, { usuario: null }))).toBe('La encargada cargó sobrante (1 artículo)')
  })
  it('corregir y borrar un renglón', () => {
    expect(textoEvento(ev({ sobrante_merma: { id: 'S1', tipo: 'merma', articulo: '212205', antes: 3, despues: 2 } }))).toBe(
      'Ale corrigió la merma de 212205: 3 u → 2 u',
    )
    expect(textoEvento(ev({ sobrante_merma: { id: 'S1', tipo: 'sobrante', articulo: '212205', antes: 4, despues: null } }, { usuario: null }))).toBe(
      'El administrador borró el sobrante de 212205 (4 u)',
    )
  })
  it('declarar a Macrosoft', () => {
    expect(textoEvento(ev({ declarado_macrosoft: { tipo: 'merma', id: 'D1', renglones: 2 } }))).toBe('Ale declaró la merma a Macrosoft (2 renglones)')
    expect(textoEvento(ev({ declarado_macrosoft: { tipo: 'sobrante', id: 'D1', renglones: 1 } }))).toBe('Ale declaró el sobrante a Macrosoft (1 renglón)')
  })
})
