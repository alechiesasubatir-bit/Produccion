import { describe, expect, it } from 'vitest'
import { agruparFlujo, agruparFlujoPorLote, COLUMNAS, columnaFlujo, esperandoFabricacion, kpisFlujo, lotesFlujo, type FilaFlujo } from './flujo'

let n = 0
export function fila(over: Partial<FilaFlujo> = {}): FilaFlujo {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `f${n}`,
    estado: 'cola',
    producto: 'Lavandina',
    color: '#0284c7',
    producto_tipo: null,
    operarias: [],
    etiqueta: null,
    control_intento: null,
    control_rechazo: null,
    lote_doc: null,
    granel_id: null,
    origen: null, peso_presentacion: null, orden_cola: null, prioritaria: false, tanque_ocupado: false, vencimiento: null, asignadas: [],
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
    fin: null,
    fabricacion_id: null,
    litros_restantes: null,
    ...over,
  }
}

describe('columnaFlujo', () => {
  it('ubica cada estado en su columna', () => {
    expect(columnaFlujo(fila({ entidad: 'envasado', estado: 'cola' }))).toBe('para_envasar')
    expect(columnaFlujo(fila({ estado: 'pausada' }))).toBe('fabricando')
    expect(columnaFlujo(fila({ estado: 'en_control' }))).toBe('fabricando')
    expect(columnaFlujo(fila({ entidad: 'fraccionado', estado: 'activo' }))).toBe('fraccionado')
    expect(columnaFlujo(fila({ entidad: 'envasado', estado: 'finalizado' }))).toBe('terminadas')
    expect(columnaFlujo(fila({ estado: 'para_envasar' }))).toBe('para_envasar')
    expect(columnaFlujo(fila({ entidad: 'envasado', estado: 'pausado' }))).toBe('envasando')
  })

  it('columnas en el orden del proceso', () => {
    expect(COLUMNAS.map((c) => c.titulo)).toEqual([
      'Cola',
      'Fabricando',
      'Para envasar',
      'Envasando',
      'Fraccionado',
      'Terminadas hoy',
    ])
  })
})

describe('agruparFlujo', () => {
  it('la cola sigue el orden guardado (orden_cola), no la antigüedad', () => {
    const vieja = fila({ orden_cola: 3 })
    const nueva = fila({ orden_cola: 1 })
    const media = fila({ orden_cola: 2 })
    expect(agruparFlujo([vieja, nueva, media]).cola.map((f) => f.id)).toEqual([nueva.id, media.id, vieja.id])
  })

  it('en la cola, una sin posición va al final y empatadas por antigüedad', () => {
    const sin = fila({ orden_cola: null })
    const a = fila({ orden_cola: 1 })
    const b = fila({ orden_cola: 1 })
    expect(agruparFlujo([sin, b, a]).cola.map((f) => f.id)).toEqual([a.id, b.id, sin.id])
  })

  it('en terminadas la más reciente va primero', () => {
    const vieja = fila({ estado: 'finalizada', fin: '2026-10-21T09:00:00Z' })
    const nueva = fila({ estado: 'finalizada', fin: '2026-10-21T11:00:00Z' })
    expect(agruparFlujo([vieja, nueva]).terminadas.map((f) => f.id)).toEqual([nueva.id, vieja.id])
  })
})

describe('kpisFlujo', () => {
  it('cuenta por columna y suma litros fabricados hoy', () => {
    const k = kpisFlujo([
      fila({ estado: 'finalizada', litros: 1000, fin: '2026-10-21T09:00:00Z' }),
      fila({ estado: 'finalizada', litros: 500, fin: '2026-10-21T10:00:00Z' }),
      fila({ estado: 'fabricando', corriendo: true }),
      fila({ estado: 'pausada' }),
      fila({ estado: 'cola' }),
      fila({ entidad: 'envasado', estado: 'activo', corriendo: true, fabricacion_id: 'f0' }),
    ])
    expect(k).toEqual({ cola: 1, fabricando: 2, envasando: 1, litrosHoy: 1500, kilosHoy: 0 })
  })
  it('el granel de stock no suma litros fabricados hoy', () => {
    const k = kpisFlujo([
      fila({ estado: 'finalizada', litros: 1000, fin: '2026-10-21T09:00:00Z' }),
      fila({ estado: 'finalizada', litros: 700, origen: 'stock', fin: '2026-10-21T10:00:00Z' }),
    ])
    expect(k.litrosHoy).toBe(1000)
  })
})

describe('kpisFlujo · kilos', () => {
  it('un polvo terminado suma kilos, no litros', () => {
    const k = kpisFlujo([
      fila({ estado: 'finalizada', litros: 1000, producto_tipo: 'liquido', fin: '2026-10-21T09:00:00Z' }),
      fila({ estado: 'finalizada', litros: 300, producto_tipo: 'polvo', fin: '2026-10-21T10:00:00Z' }),
    ])
    expect(k.litrosHoy).toBe(1000)
    expect(k.kilosHoy).toBe(300)
  })
})

describe('esperando fabricación', () => {
  const espera = () => fila({ entidad: 'envasado', estado: 'cola', fabricacion_id: null, tanque_codigo: null, listo: false })
  it('esperandoFabricacion: solo envasados sin fabricación', () => {
    expect(esperandoFabricacion(espera())).toBe(true)
    expect(esperandoFabricacion(fila({ entidad: 'envasado', fabricacion_id: 'f1' }))).toBe(false)
    expect(esperandoFabricacion(fila({ entidad: 'fabricacion', fabricacion_id: null }))).toBe(false)
    expect(esperandoFabricacion(fila({ entidad: 'fraccionado', fabricacion_id: null }))).toBe(false)
  })
  it('agruparFlujo no los pone en ninguna columna', () => {
    const g = agruparFlujo([espera(), fila({ estado: 'cola' })])
    expect(Object.values(g).flat()).toHaveLength(1)
  })
  it('kpisFlujo no los cuenta', () => {
    expect(kpisFlujo([espera(), espera()])).toEqual({ cola: 0, fabricando: 0, envasando: 0, litrosHoy: 0, kilosHoy: 0 })
  })
})

describe('lotes (envasados y fraccionados del mismo lote en una tarjeta)', () => {
  const env = (over: Partial<FilaFlujo>) =>
    fila({ entidad: 'envasado', fabricacion_id: 'F1', producto: 'Pino', lote: '135', descripcion: 'Pino x 10 L', cantidad: 10, ...over })
  const fra = (over: Partial<FilaFlujo>) => fila({ entidad: 'fraccionado', producto: 'Soda', lote: 'L7', ...over })

  it('3 envasados de la misma fabricación: un lote en Envasando, representado por el activo', () => {
    const a = env({ estado: 'cola' })
    const b = env({ estado: 'activo' })
    const c = env({ estado: 'cola' })
    const [lote] = [...lotesFlujo([a, b, c]).values()]
    expect(lote.miembros.map((m) => m.id)).toEqual([a.id, b.id, c.id])
    expect(lote.columna).toBe('envasando')
    expect(lote.representante.id).toBe(b.id)
    expect(lote.titulo).toBe('Lote 135 · Pino')
  })
  it('todos en cola → Para envasar; todos terminados → Terminadas', () => {
    expect([...lotesFlujo([env({ estado: 'cola' }), env({ estado: 'cola' })]).values()][0].columna).toBe('para_envasar')
    expect([...lotesFlujo([env({ estado: 'finalizado' }), env({ estado: 'finalizado' })]).values()][0].columna).toBe('terminadas')
  })
  it('un solo envasado no es lote', () => {
    expect(lotesFlujo([env({ fabricacion_id: 'F2' })]).size).toBe(0)
  })
  it('fraccionados: mismo lote y producto agrupan; otro producto o sin lote, no', () => {
    const [l] = [...lotesFlujo([fra({}), fra({ estado: 'activo' })]).values()]
    expect(l.columna).toBe('fraccionado')
    expect(lotesFlujo([fra({}), fra({ producto: 'Otra' })]).size).toBe(0)
    expect(lotesFlujo([fra({ lote: null }), fra({ lote: null })]).size).toBe(0)
  })
  it('envasados esperando fabricación no se agrupan', () => {
    expect(lotesFlujo([env({ fabricacion_id: null }), env({ fabricacion_id: null })]).size).toBe(0)
  })
  it('agruparFlujoPorLote: el lote aparece una vez, en su columna; loteDe indexa a todos los miembros', () => {
    const fab = fila({ id: 'F1', estado: 'para_envasar' })
    const a = env({ estado: 'cola' })
    const b = env({ estado: 'cola' })
    const r = agruparFlujoPorLote([fab, a, b])
    expect(r.grupos.para_envasar.map((f) => f.id)).toEqual([fab.id, a.id])
    expect(r.loteDe.get(b.id)).toBe(r.loteDe.get(a.id))
    // un miembro pasa a activo: el lote se mueve a Envasando sin duplicarse
    const r2 = agruparFlujoPorLote([fab, a, { ...b, estado: 'activo' }])
    expect(r2.grupos.para_envasar.map((f) => f.id)).toEqual([fab.id])
    expect(r2.grupos.envasando.map((f) => f.id)).toEqual([b.id])
  })
})

describe('etiquetado pendiente (la tarjeta sigue en su columna)', () => {
  it('envasado terminado con etiquetado pendiente sigue en Envasando; sin el set, a Terminadas', () => {
    const e = fila({ entidad: 'envasado', estado: 'finalizado', fabricacion_id: 'F9' })
    const g = agruparFlujo([e], new Set([`envasado:${e.id}`]))
    expect(g.envasando.map((f) => f.id)).toEqual([e.id])
    expect(g.terminadas).toEqual([])
    expect(agruparFlujo([e]).terminadas.map((f) => f.id)).toEqual([e.id])
    expect(agruparFlujo([e], new Set(['envasado:otro'])).terminadas.map((f) => f.id)).toEqual([e.id])
  })
  it('fraccionado terminado con etiquetado pendiente sigue en Fraccionado', () => {
    const f = fila({ entidad: 'fraccionado', estado: 'finalizado' })
    expect(agruparFlujo([f], new Set([`fraccionado:${f.id}`])).fraccionado.map((x) => x.id)).toEqual([f.id])
  })
  it('una fabricación terminada no se ve afectada por el set', () => {
    const fab = fila({ estado: 'finalizada' })
    expect(agruparFlujo([fab], new Set([`fabricacion:${fab.id}`])).terminadas.map((x) => x.id)).toEqual([fab.id])
  })
  it('agruparFlujoPorLote: un lote terminado con un miembro por etiquetar sigue en Envasando', () => {
    const a = fila({ entidad: 'envasado', estado: 'finalizado', fabricacion_id: 'F8' })
    const b = fila({ entidad: 'envasado', estado: 'finalizado', fabricacion_id: 'F8' })
    expect(agruparFlujoPorLote([a, b], new Set([`envasado:${b.id}`])).grupos.envasando).toHaveLength(1)
    expect(agruparFlujoPorLote([a, b]).grupos.terminadas).toHaveLength(1)
  })
})
