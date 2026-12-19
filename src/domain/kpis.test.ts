import { describe, expect, it } from 'vitest'
import { filaH } from '../test/fabricas'
import { porProducto, rankingOperarias, resumenOperaciones, tiemposVsEstandar } from './kpis'

const env = (over = {}) =>
  filaH({ entidad: 'envasado', estado: 'finalizado', presentacion: '5L', litros_equiv: 5, cantidad: 100, litros: 500, ...over })

describe('rankingOperarias', () => {
  it('cuenta a las dos operarias de un envasado y ordena por unidades', () => {
    const r = rankingOperarias([
      env({ operaria_1: 'E1', operaria_1_nombre: 'Laura', operaria_2: 'E2', operaria_2_nombre: 'Rosa', cantidad: 100, min_efectivos: 50 }),
      env({ operaria_1: 'E2', operaria_1_nombre: 'Rosa', cantidad: 60, min_efectivos: 30 }),
    ])
    expect(r.map((x) => [x.nombre, x.tareas, x.unidades])).toEqual([
      ['Rosa', 2, 160],
      ['Laura', 1, 100],
    ])
    expect(r[0].unidadesPorMin).toBe(2)
  })
  it('ignora lo no terminado', () => {
    expect(rankingOperarias([env({ estado: 'activo' })])).toEqual([])
  })
})

describe('porProducto', () => {
  it('agrupa por producto y presentación', () => {
    const r = porProducto([env({ cantidad: 100, min_efectivos: 50 }), env({ cantidad: 50, litros: 250, min_efectivos: 50 })])
    expect(r).toEqual([{ producto: 'Lavandina', presentacion: '5L', unidad: 'L', tareas: 2, unidades: 150, cantidad: 750, unidadesPorMin: 1.5 }])
  })
})

describe('resumenOperaciones', () => {
  it('suma solo lo terminado', () => {
    const r = resumenOperaciones([
      filaH({ litros: 1000, min_efectivos: 60, min_pausa: 10 }),
      env({ cantidad: 100, min_efectivos: 50, min_pausa: 5 }),
      filaH({ estado: 'fabricando', litros: 999 }),
    ])
    expect(r).toEqual({
      fabricaciones: 1,
      envasados: 1,
      fraccionados: 0,
      litrosFabricados: 1000,
      kilosFabricados: 0,
      unidadesEnvasadas: 100,
      litrosEnvasados: 500,
      kilosEnvasados: 0,
      kilosFraccionados: 0,
      litrosFraccionados: 0,
      minutosEfectivos: 110,
      minutosPausa: 15,
      etiquetados: 0,
      unidadesEtiquetadas: 0,
      minutosEtiquetado: 0,
    })
  })
})

describe('tiemposVsEstandar', () => {
  it('compara contra litros/hora estándar del producto y marca el desvío', () => {
    // real: 1000 L en 100 min = 10 L/min; estándar 900 L/h = 15 L/min → 33 % más lento
    const r = tiemposVsEstandar(
      [filaH({ litros: 1000, min_efectivos: 100 })],
      [{ entidad: 'fabricacion', clave: 'Lavandina', velocidad: 12, muestras: 4, litros_hora_std: 900 }],
    )
    expect(r).toEqual([{ producto: 'Lavandina', unidad: 'L', real: 600, estandar: 900, desvioPct: 33 }])
  })
  it('sin estándar configurado usa la velocidad histórica', () => {
    const r = tiemposVsEstandar(
      [filaH({ litros: 1200, min_efectivos: 100 })],
      [{ entidad: 'fabricacion', clave: 'Lavandina', velocidad: 12, muestras: 4, litros_hora_std: null }],
    )
    expect(r[0]).toMatchObject({ real: 720, estandar: 720, desvioPct: 0 })
  })
})

describe('litros y kilos por separado', () => {
  const polvo = { producto: 'Cloro-test', producto_tipo: 'polvo' as const }
  it('fabricación: líquido en litros, polvo en kilos', () => {
    const r = resumenOperaciones([
      filaH({ litros: 1000, producto_tipo: 'liquido' }),
      filaH({ ...polvo, litros: 200 }),
      filaH({ litros: 300, producto_tipo: 'denso' }),
    ])
    expect(r.litrosFabricados).toBe(1300)
    expect(r.kilosFabricados).toBe(200)
  })
  it('envasado de polvo: unidades × kg de la presentación van a kilos envasados', () => {
    const r = resumenOperaciones([
      env({ ...polvo, presentacion: '3u', litros_equiv: 0.6, cantidad: 10, litros: 6 }),
      env({ producto_tipo: 'liquido', cantidad: 100, litros: 500 }),
    ])
    expect(r.unidadesEnvasadas).toBe(110)
    expect(r.kilosEnvasados).toBe(6)
    expect(r.litrosEnvasados).toBe(500)
  })
  it('fraccionado: kilos declarados', () => {
    const r = resumenOperaciones([
      filaH({
        entidad: 'fraccionado',
        estado: 'finalizado',
        participaciones: [
          { empleado_id: 'E1', nombre: 'Laura', desde: '2026-10-21T10:00:00Z', hasta: '2026-10-21T11:00:00Z', cantidad: 30, cantidad_corregida: 25, unidad: 'kg', minutos: 60 },
          { empleado_id: 'E2', nombre: 'Rosa', desde: '2026-10-21T10:00:00Z', hasta: '2026-10-21T11:00:00Z', cantidad: 40, cantidad_corregida: null, unidad: 'L', minutos: 60 },
        ] as never,
      }),
    ])
    expect(r.kilosFraccionados).toBe(25)
    expect(r.litrosFraccionados).toBe(40)
  })
  it('por producto nunca junta un polvo con un líquido', () => {
    const r = porProducto([
      env({ producto: 'X', presentacion: '1', producto_tipo: 'liquido', cantidad: 10, litros: 10 }),
      env({ producto: 'X', presentacion: '1', ...{ producto_tipo: 'polvo' as const }, cantidad: 5, litros: 5 }),
    ])
    expect(r.map((p) => [p.unidad, p.cantidad]).sort()).toEqual([
      ['L', 10],
      ['kg', 5],
    ].sort())
  })
  it('envasado sin litros registrados: unidades × kg de la presentación', () => {
    const r = resumenOperaciones([env({ producto_tipo: 'polvo', litros_equiv: 0.6, cantidad: 10, litros: null })])
    expect(r.kilosEnvasados).toBe(6)
  })
  it('tiempos vs estándar rotula la unidad del producto', () => {
    const r = tiemposVsEstandar([filaH({ ...polvo, litros: 100, min_efectivos: 50 })], [])
    expect(r[0]).toMatchObject({ producto: 'Cloro-test', unidad: 'kg', real: 120 })
  })
})

describe('fabricación terminada', () => {
  it('una fabricación en control ya cuenta sus litros', () => {
    const r = resumenOperaciones([filaH({ estado: 'en_control', litros: 500, min_efectivos: 30 })])
    expect(r.fabricaciones).toBe(1)
    expect(r.litrosFabricados).toBe(500)
  })
  it('una fabricación lista para envasar ya cuenta sus litros (no espera al envasado)', () => {
    const r = resumenOperaciones([filaH({ estado: 'para_envasar', litros: 800, min_efectivos: 40 })])
    expect(r.fabricaciones).toBe(1)
    expect(r.litrosFabricados).toBe(800)
  })
  it('el granel de stock no cuenta como fabricación ni suma litros', () => {
    const r = resumenOperaciones([filaH({ estado: 'para_envasar', origen: 'stock', litros: 800, min_efectivos: 40 })])
    expect(r.fabricaciones).toBe(0)
    expect(r.litrosFabricados).toBe(0)
  })
})

const tramo = (cantidad: number, unidad: 'u' | 'kg' | null, cantidad_corregida: number | null = null) => ({
  empleado_id: 'E1', nombre: 'Laura', desde: '2026-12-18T10:00:00Z', hasta: '2026-12-18T11:00:00Z', cantidad, unidad, cantidad_corregida, minutos: 60,
})

describe('etiquetado (058)', () => {
  it('se mide aparte: no cuenta como fraccionado ni suma tiempos, ranking ni productos', () => {
    const etiq = filaH({ entidad: 'etiquetado', estado: 'finalizado', litros: null, cantidad: 80, min_efectivos: 40, min_pausa: 5 })
    const r = resumenOperaciones([etiq])
    expect([r.fraccionados, r.envasados, r.fabricaciones, r.minutosEfectivos, r.minutosPausa]).toEqual([0, 0, 0, 0, 0])
    expect(rankingOperarias([etiq])).toEqual([])
    expect(porProducto([etiq])).toEqual([])
  })
  it('el resumen suma etiquetados terminados, unidades etiquetadas y minutos de etiquetado', () => {
    const r = resumenOperaciones([
      // se pidieron 80 y se declararon 70 + 8 (corregida) + 2 kg viejos que no son unidades
      filaH({ entidad: 'etiquetado', estado: 'finalizado', litros: null, cantidad: 80, min_efectivos: 40.4,
        participaciones: [tramo(70, 'u'), tramo(10, 'u', 8), tramo(2, 'kg')] }),
      filaH({ entidad: 'etiquetado', estado: 'finalizado', litros: null, cantidad: 120, min_efectivos: 60, participaciones: [tramo(120, null)] }),
      filaH({ entidad: 'etiquetado', estado: 'activo', litros: null, cantidad: null, min_efectivos: 30 }),
      filaH({ entidad: 'etiquetado', estado: 'cancelado', litros: null, cantidad: 50, min_efectivos: 10 }),
      filaH({ entidad: 'fraccionado', estado: 'finalizado', litros: null, min_efectivos: 20 }),
    ])
    expect(r.etiquetados).toBe(2)
    // lo declarado (cantidad efectiva en u), no lo pedido
    expect(r.unidadesEtiquetadas).toBe(198)
    expect(r.minutosEtiquetado).toBe(100)
    expect(r.fraccionados).toBe(1)
    expect(r.minutosEfectivos).toBe(20)
  })
})
