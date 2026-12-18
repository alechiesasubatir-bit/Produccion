import { describe, expect, it } from 'vitest'
import { claveOrigen, pendiente, porOrigen, progreso, resumenEtiquetas, type Etiquetado } from './etiquetado'

const e = (o: Partial<Etiquetado> & { id: string }): Etiquetado => ({
  estado: 'cola',
  origen_entidad: 'envasado',
  origen_id: 'o1',
  etiqueta: 'Etiqueta',
  producto: null,
  color: null,
  presentacion: null,
  lote: null,
  cantidad: 100,
  hecho: 0,
  inicio: null,
  fin: null,
  created_at: '2026-12-18T10:00:00Z',
  min_efectivos: null,
  corriendo: false,
  operarias: [],
  asignadas: [],
  participaciones: [],
  ...o,
})

describe('claveOrigen / porOrigen', () => {
  it('arma la clave entidad:id', () => {
    expect(claveOrigen({ origen_entidad: 'envasado', origen_id: 'x' })).toBe('envasado:x')
  })
  it('agrupa por origen', () => {
    const m = porOrigen([e({ id: 'a' }), e({ id: 'b', origen_id: 'o2' }), e({ id: 'c' })])
    expect(m.get('envasado:o1')?.map((x) => x.id)).toEqual(['a', 'c'])
    expect(m.get('envasado:o2')?.map((x) => x.id)).toEqual(['b'])
  })
})

describe('pendiente', () => {
  it('cola, activo y pausado son pendientes; finalizado no', () => {
    const estados = ['cola', 'activo', 'pausado', 'finalizado'] as const
    expect(estados.map((estado) => pendiente(e({ id: 'a', estado })))).toEqual([true, true, true, false])
  })
})

describe('progreso', () => {
  it('suma hecho y total sin canceladas', () => {
    const lista = [
      e({ id: 'a', hecho: 30, cantidad: 100 }),
      e({ id: 'b', hecho: 50, cantidad: 100, estado: 'finalizado' }),
      { ...e({ id: 'c', hecho: 9, cantidad: 999 }), estado: 'cancelado' },
    ] as unknown as Etiquetado[]
    expect(progreso(lista)).toEqual({ hecho: 80, total: 200 })
  })
})

describe('resumenEtiquetas', () => {
  it('ordena cada bloque y excluye terminadas de otro día', () => {
    const lista = [
      e({ id: 'p2', created_at: '2026-12-18T12:00:00Z' }),
      e({ id: 'p1', created_at: '2026-12-17T12:00:00Z' }),
      e({ id: 'pau', estado: 'pausado' }),
      e({ id: 'run', estado: 'activo', corriendo: true }),
      e({ id: 'hoy', estado: 'finalizado', fin: '2026-12-18T15:00:00Z' }),
      e({ id: 'ayer', estado: 'finalizado', fin: '2026-12-17T15:00:00Z' }),
      // 01:00 UTC del 19 = 22:00 del 18 en Montevideo
      e({ id: 'tarde', estado: 'finalizado', fin: '2026-12-19T01:00:00Z' }),
    ]
    const r = resumenEtiquetas(lista, '2026-12-18')
    expect(r.enCurso.map((x) => x.id)).toEqual(['run', 'pau'])
    expect(r.pendientes.map((x) => x.id)).toEqual(['p1', 'p2'])
    expect(r.terminadasHoy.map((x) => x.id).sort()).toEqual(['hoy', 'tarde'])
  })
})
