import { describe, expect, it } from 'vitest'
import { filaH } from '../test/fabricas'
import { agruparPorLote, filtrarLotes, ordenarLotes } from './loteHistorial'

const fab = filaH({ entidad: 'fabricacion', id: 'F1', lote: '18015', producto: 'Pino', litros: 500, producto_tipo: 'liquido', estado: 'finalizada',
  inicio: '2026-10-20T10:00:00Z', fin: '2026-10-20T12:00:00Z', min_efectivos: 100, min_pausa: 5, dia: '2026-10-20', operaria_1_nombre: 'Laura Paz', tanque_codigo: 'T-04' })
const env1 = filaH({ entidad: 'envasado', id: 'V1', lote: '18015', producto: 'Pino', presentacion: '5 L', cantidad: 80, litros: null, estado: 'finalizado',
  inicio: '2026-10-21T10:00:00Z', fin: '2026-10-21T11:00:00Z', min_efectivos: 50, min_pausa: 0, dia: '2026-10-21', operaria_1_nombre: 'Rosa Díaz', tanque_codigo: null })
const env2 = filaH({ entidad: 'envasado', id: 'V2', lote: '18015', producto: 'Pino', presentacion: '1 L', cantidad: 40, litros: null, estado: 'activo',
  inicio: '2026-10-22T10:00:00Z', fin: null, min_efectivos: 20, min_pausa: 10, dia: '2026-10-22', operaria_1_nombre: 'Inés Gil', tanque_codigo: null })
const otro = filaH({ entidad: 'fabricacion', id: 'F2', lote: '18016', producto: 'Cloro', dia: '2026-10-19' })
const sinLote = filaH({ entidad: 'fraccionado', id: 'X1', lote: null, producto: 'Soda', cantidad: 10, litros: null })

describe('agruparPorLote', () => {
  it('junta la fabricación y sus envasados en un lote con el resumen', () => {
    const [l] = agruparPorLote([env2, fab, env1])
    expect(l.lote).toBe('18015')
    expect(l.miembros.map((m) => m.id)).toEqual(['F1', 'V1', 'V2'])
    expect(l.presentaciones).toEqual(['5 L', '1 L'])
    expect(l.cantidadTexto).toBe('500 L · 120 u')
    expect(l.tanque).toBe('T-04')
    expect(l.operarias).toBe('Laura Paz, Rosa Díaz, Inés Gil')
    expect(l.inicio).toBe('2026-10-20T10:00:00Z')
    expect(l.fin).toBeNull() // un envasado sigue abierto
    expect(l.minEfectivos).toBe(170)
    expect(l.minPausa).toBe(15)
    expect(l.estado).toBe('activo') // el más atrasado
    expect(l.dia).toBe('2026-10-20')
    expect(l.color).toBe(fab.color)
  })

  it('lotes distintos y órdenes sin lote quedan en líneas separadas', () => {
    const lotes = agruparPorLote([fab, env1, otro, sinLote])
    expect(lotes.map((l) => l.miembros.map((m) => m.id))).toEqual([['F1', 'V1'], ['F2'], ['X1']])
  })

  it('el mismo número de lote en otro producto no se mezcla', () => {
    const ajeno = filaH({ entidad: 'fraccionado', id: 'X2', lote: '18015', producto: 'Soda' })
    expect(agruparPorLote([fab, ajeno])).toHaveLength(2)
  })

  it('etiquetado: cuenta lo declarado en u, no suma sus minutos a los del lote y el chip dice «Etiquetando»', () => {
    const tramo = (cantidad: number, unidad: 'u' | 'kg' | null, cantidad_corregida: number | null = null) => ({
      empleado_id: 'E9', nombre: 'Ana Gil', desde: '2026-10-21T12:00:00Z', hasta: '2026-10-21T13:00:00Z', cantidad, unidad, cantidad_corregida, minutos: 60,
    })
    const etq = filaH({ entidad: 'etiquetado', id: 'T1', lote: '18015', producto: 'Pino', presentacion: '5 L', cantidad: 80, litros: null,
      estado: 'activo', inicio: '2026-10-21T12:00:00Z', fin: null, min_efectivos: 30, min_pausa: 4, dia: '2026-10-21',
      participaciones: [tramo(50, null), tramo(10, 'u', 12), tramo(5, 'kg')] })
    const [l] = agruparPorLote([fab, env1, etq])
    expect(l.cantidadTexto).toBe('500 L · 80 u · 62 u etiquetadas')
    // el etiquetado corre en paralelo al envasado: sumarlo contaría dos veces el tiempo del lote
    expect(l.minEfectivos).toBe(150)
    expect(l.minPausa).toBe(5)
    expect(l.estado).toBe('activo')
    expect(l.estadoChip).toBe('etiquetando')
    expect(agruparPorLote([fab, env2])[0].estadoChip).toBe('activo')
    // solo el etiquetado (su orden quedó fuera del rango): sus minutos
    expect(agruparPorLote([etq])[0].minEfectivos).toBe(30)
  })

  it('chip con varias partes en marcha: envasado o fraccionado activo manda sobre el etiquetado, en cualquier orden', () => {
    // el etiquetado empezó antes que el envasado (o después): el chip no depende de quién va primero
    const etqAntes = filaH({ entidad: 'etiquetado', id: 'T1', lote: '18015', producto: 'Pino', presentacion: '5 L', estado: 'activo',
      inicio: '2026-10-22T09:00:00Z', fin: null })
    const etqDespues = filaH({ ...etqAntes, id: 'T2', inicio: '2026-10-22T11:00:00Z' })
    for (const etq of [etqAntes, etqDespues]) {
      expect(agruparPorLote([fab, env2, etq])[0].estadoChip).toBe('activo')
      expect(agruparPorLote([etq, env2, fab])[0].estadoChip).toBe('activo')
    }
    const frac = filaH({ entidad: 'fraccionado', id: 'X3', lote: '18017', producto: 'Soda', estado: 'activo', inicio: '2026-10-22T10:00:00Z', fin: null })
    const etqFrac = filaH({ entidad: 'etiquetado', id: 'T3', lote: '18017', producto: 'Soda', estado: 'activo', inicio: '2026-10-22T08:00:00Z', fin: null })
    expect(agruparPorLote([etqFrac, frac])[0].estadoChip).toBe('activo')
    expect(agruparPorLote([frac, etqFrac])[0].estadoChip).toBe('activo')
    // sin envasado en marcha (terminado o en pausa): «Etiquetando»
    const envPausado = filaH({ ...env2, estado: 'pausado' })
    expect(agruparPorLote([fab, env1, etqAntes])[0].estadoChip).toBe('etiquetando')
    expect(agruparPorLote([etqAntes, envPausado])[0].estado).toBe('activo')
    expect(agruparPorLote([etqAntes, envPausado])[0].estadoChip).toBe('etiquetando')
    expect(agruparPorLote([envPausado, etqAntes])[0].estadoChip).toBe('etiquetando')
  })

  it('las canceladas no cuentan para el estado si hay otras', () => {
    const cancelado = filaH({ ...env1, id: 'V3', estado: 'cancelado' })
    expect(agruparPorLote([fab, cancelado])[0].estado).toBe('finalizada')
    expect(agruparPorLote([cancelado])[0].estado).toBe('cancelado')
  })
})

describe('filtrarLotes y ordenarLotes', () => {
  const lotes = agruparPorLote([fab, env1, env2, otro])
  it('el filtro de tipo deja el lote entero si alguna parte es de ese tipo', () => {
    const r = filtrarLotes(lotes, { entidad: 'envasado' })
    expect(r).toHaveLength(1)
    expect(r[0].miembros).toHaveLength(3)
  })
  it('buscar encuentra por cualquier parte del lote', () => {
    expect(filtrarLotes(lotes, { texto: 'ines' }).map((l) => l.lote)).toEqual(['18015'])
  })
  it('ordena por lote y por efectivo', () => {
    expect(ordenarLotes(lotes, 'lote', false).map((l) => l.lote)).toEqual(['18016', '18015'])
    expect(ordenarLotes(lotes, 'minEfectivos', true).map((l) => l.lote)).toEqual(['18016', '18015'])
  })
})
