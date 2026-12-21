import { describe, expect, it } from 'vitest'
import { filaH } from '../test/fabricas'
import type { Participacion } from './participaciones'
import { mesesHasta, nombreMes, productividadComparada, productividadMensual, rangoDeMeses, resumenProductividad } from './productividad'

const tramo = (empleado_id: string, nombre: string, desde: string, cantidad: number | null, minutos: number, over: Partial<Participacion> = {}): Participacion => ({
  empleado_id,
  nombre,
  desde,
  hasta: desde,
  cantidad,
  unidad: 'L',
  cantidad_corregida: null,
  minutos,
  ...over,
})

const MESES = ['2026-09', '2026-10', '2026-11']

describe('mesesHasta / nombreMes', () => {
  it('cuenta hacia atrás cruzando el año', () => {
    expect(mesesHasta('2026-02-28', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
    expect(nombreMes('2026-11')).toBe('nov 26')
    expect(rangoDeMeses(['2025-12', '2026-01', '2026-02'])).toEqual({ desde: '2025-12-01', hasta: '2026-02-28' })
  })
})

describe('productividadMensual', () => {
  it('tasa por hora de cada operaria y del equipo en cada mes, con la variación mes a mes y contra el equipo', () => {
    const filas = [
      filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-10-05T12:00:00Z', 600, 60), tramo('B', 'Bea', '2026-10-05T12:00:00Z', 300, 60)] }),
      filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-11-05T12:00:00Z', 900, 60), tramo('B', 'Bea', '2026-11-06T12:00:00Z', 300, 60)] }),
    ]
    const [g] = productividadMensual(filas, MESES)
    expect(g).toMatchObject({ titulo: 'Fraccionado · Lavandina', unidad: 'L/h' })
    expect(g.equipo.map((c) => c?.porHora ?? null)).toEqual([null, 450, 600])
    const [ana, bea] = g.filas
    expect(ana.nombre).toBe('Ana')
    expect(ana.meses.map((c) => c?.porHora ?? null)).toEqual([null, 600, 900])
    expect(ana.variaciones).toEqual([null, null, 50])
    expect(ana.vsEquipoPct).toBe(50)
    expect(bea.variaciones).toEqual([null, null, 0])
    expect(bea.vsEquipoPct).toBe(-50)
  })

  it('separa por producto y por presentación; el envasado va en unidades por hora', () => {
    const env = (presentacion: string, litros_equiv: number, cantidad: number) =>
      filaH({ entidad: 'envasado', estado: 'finalizado', presentacion, litros_equiv, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', cantidad, 30)] })
    const grupos = productividadMensual([env('5L', 5, 500), env('1L', 1, 200), filaH({ entidad: 'fraccionado', producto: 'Suavizante', participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', 100, 60)] })], MESES)
    expect(grupos.map((g) => [g.titulo, g.unidad, g.equipo[2]?.porHora])).toEqual(
      expect.arrayContaining([
        ['Envasado · Lavandina 5L', 'u/h', 200],
        ['Envasado · Lavandina 1L', 'u/h', 400],
        ['Fraccionado · Suavizante', 'L/h', 100],
      ]),
    )
  })

  it('declarado en unidades (032) va directo a u/h, también en fraccionado y sin presentación conocida', () => {
    const f = (entidad: 'envasado' | 'fraccionado') =>
      filaH({ entidad, estado: 'finalizado', litros_equiv: null, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', 500, 60, { unidad: 'u' })] })
    for (const e of ['envasado', 'fraccionado'] as const) {
      const g = productividadMensual([f(e)], MESES)[0]
      expect(g).toMatchObject({ unidad: 'u/h' })
      expect(g.equipo[2]?.porHora).toBe(500)
    }
  })

  it('polvo envasado en kg también va en u/h; sin unidad en el tramo se usa la del producto', () => {
    const env = (producto_tipo: 'polvo' | 'liquido', unidad: 'kg' | 'L' | null) =>
      filaH({
        entidad: 'envasado', estado: 'finalizado', producto_tipo, presentacion: '3u', litros_equiv: 3,
        participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', 300, 60, { unidad: unidad as never })],
      })
    const g = (f: ReturnType<typeof env>) => productividadMensual([f], MESES)[0]
    expect(g(env('polvo', 'kg'))).toMatchObject({ unidad: 'u/h' })
    expect(g(env('polvo', 'kg')).equipo[2]?.porHora).toBe(100)
    expect(g(env('polvo', null))).toMatchObject({ unidad: 'u/h' })
    expect(g(env('liquido', 'kg'))).toMatchObject({ unidad: 'kg/h' })
    const fab = filaH({ entidad: 'fraccionado', producto_tipo: 'polvo', participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', 300, 60, { unidad: null as never })] })
    expect(productividadMensual([fab], MESES)[0]).toMatchObject({ unidad: 'kg/h' })
  })

  it('usa la cantidad corregida y deja afuera tramos abiertos, sin cantidad, en cero, muy cortos, cancelados, de stock o fuera de los meses', () => {
    const filas = [
      filaH({
        entidad: 'fraccionado',
        participaciones: [
          tramo('A', 'Ana', '2026-11-01T12:00:00Z', 100, 60, { cantidad_corregida: 120 }),
          tramo('A', 'Ana', '2026-11-01T12:00:00Z', 999, 60, { hasta: null }),
          tramo('A', 'Ana', '2026-11-01T12:00:00Z', null, 60),
          tramo('A', 'Ana', '2026-11-01T12:00:00Z', 0, 60, { motivo: 'Pausa General' }),
          tramo('A', 'Ana', '2026-11-01T12:00:00Z', 999, 2),
          tramo('A', 'Ana', '2026-06-01T12:00:00Z', 999, 60),
        ],
      }),
      filaH({ entidad: 'fraccionado', estado: 'cancelada', participaciones: [tramo('A', 'Ana', '2026-11-01T12:00:00Z', 999, 60)] }),
      filaH({ origen: 'stock', participaciones: [tramo('A', 'Ana', '2026-11-01T12:00:00Z', 999, 60)] }),
    ]
    const [g] = productividadMensual(filas, MESES)
    expect(g.filas[0].meses[2]).toEqual({ cantidad: 120, minutos: 60, tramos: 1, porHora: 120 })
  })

  it('el mes es el de Montevideo: un tramo del 1.º a la 1 h UTC es del mes anterior', () => {
    const [g] = productividadMensual([filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-11-01T01:00:00Z', 60, 60)] })], MESES)
    expect(g.filas[0].meses.map((c) => c?.porHora ?? null)).toEqual([null, 60, null])
  })

  it('sin tramos con cantidad no hay grupos (órdenes viejas sin participaciones)', () => {
    expect(productividadMensual([filaH()], MESES)).toEqual([])
  })
})

describe('productividad del etiquetado', () => {
  it('un solo grupo «Etiquetado» en u/h, sin importar el producto; sin unidad en el tramo cuenta como u', () => {
    const filas = [
      filaH({ entidad: 'etiquetado', estado: 'finalizado', producto: 'Lavandina', participaciones: [tramo('A', 'Ana', '2026-10-05T12:00:00Z', 200, 60, { unidad: 'u' })] }),
      filaH({ entidad: 'etiquetado', estado: 'finalizado', producto: 'Cloro', participaciones: [tramo('A', 'Ana', '2026-10-06T12:00:00Z', 100, 60, { unidad: null })] }),
      filaH({ entidad: 'etiquetado', estado: 'cancelado', participaciones: [tramo('B', 'Bea', '2026-10-06T12:00:00Z', 900, 60, { unidad: 'u' })] }),
    ]
    const grupos = productividadMensual(filas, MESES)
    expect(grupos).toHaveLength(1)
    const [g] = grupos
    expect([g.clave, g.entidad, g.titulo, g.unidad]).toEqual(['etiquetado|u/h', 'etiquetado', 'Etiquetado', 'u/h'])
    expect(g.filas.map((f) => f.nombre)).toEqual(['Ana'])
    expect(g.equipo[1]).toMatchObject({ cantidad: 300, minutos: 120, tramos: 2, porHora: 150 })
  })
  it('también se compara entre períodos', () => {
    const filas = [filaH({ entidad: 'etiquetado', estado: 'finalizado', participaciones: [tramo('A', 'Ana', '2026-11-05T12:00:00Z', 300, 60, { unidad: 'u' })] })]
    const [g] = productividadComparada(filas, { desde: '2026-11-01', hasta: '2026-11-30' }, null, null)
    expect([g.titulo, g.unidad, g.equipoA?.porHora]).toEqual(['Etiquetado', 'u/h', 300])
  })
})

describe('resumenProductividad', () => {
  it('horas, cuántas mejoraron y el ranking contra el equipo promediado por horas', () => {
    const filas = [
      filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-10-05T12:00:00Z', 600, 60), tramo('B', 'Bea', '2026-10-05T12:00:00Z', 600, 60)] }),
      filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-11-05T12:00:00Z', 900, 60), tramo('B', 'Bea', '2026-11-06T12:00:00Z', 300, 60)] }),
      // Suavizante: Ana más lenta que el equipo, pero con menos horas; Bea con 30 min no cuenta para el ranking
      filaH({ entidad: 'fraccionado', producto: 'Suavizante', participaciones: [tramo('A', 'Ana', '2026-11-05T12:00:00Z', 50, 60), tramo('C', 'Cora', '2026-11-05T12:00:00Z', 150, 60), tramo('B', 'Bea', '2026-11-05T12:00:00Z', 200, 30)] }),
    ]
    const r = resumenProductividad(productividadMensual(filas, MESES), MESES)
    expect(r).toMatchObject({ horas: 4.5, horasAntes: 2, producciones: 2, operarias: 3, mejoraron: 1, empeoraron: 1 })
    // Suavizante: el equipo hace 400 L en 2,5 h = 160 L/h. Ana: +50 % en Lavandina y −69 % en Suavizante,
    // 1 h cada una → −9 %
    expect(r.ranking.map((x) => [x.nombre, x.pct, x.producciones])).toEqual([
      ['Cora', -6, 1],
      ['Ana', -9, 2],
      ['Bea', -50, 1],
    ])
  })
})

describe('productividadComparada', () => {
  const A = { desde: '2026-11-01', hasta: '2026-11-15' }
  const B = { desde: '2026-11-16', hasta: '2026-11-30' }
  const t = (id: string, n: string, dia: string, cant: number, min: number) => tramo(id, n, `${dia}T15:00:00Z`, cant, min)

  it('un período: tasas, % contra el equipo y orden por tasa desc', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 300, 60), t('B', 'Bea', '2026-11-05', 900, 60), t('C', 'Cami', '2026-12-05', 900, 60)] })]
    const [g] = productividadComparada(filas, A, null, null)
    expect(g).toMatchObject({ titulo: 'Fraccionado · Lavandina', unidad: 'L/h' })
    expect(g.equipoA?.porHora).toBe(600)
    expect(g.equipoB).toBeNull()
    expect(g.filas.map((f) => [f.nombre, f.a?.porHora, f.vsEquipoPct, f.variacionPct, f.b])).toEqual([
      ['Bea', 900, 50, null, null],
      ['Ana', 300, -50, null, null],
    ])
  })

  it('dos períodos: variación de B contra A y poca muestra', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 600, 60), t('A', 'Ana', '2026-11-20', 900, 30)] })]
    const [g] = productividadComparada(filas, A, B, null)
    const [ana] = g.filas
    expect(ana.a?.porHora).toBe(600)
    expect(ana.b?.porHora).toBe(1800)
    expect(ana.variacionPct).toBe(200)
    expect(ana.pocaMuestra).toBe(true)
  })

  it('operaria solo en B: a y variación null', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 600, 60), t('B', 'Bea', '2026-11-20', 600, 120)] })]
    const [g] = productividadComparada(filas, A, B, null)
    const bea = g.filas.find((f) => f.empleadoId === 'B')!
    expect(bea.a).toBeNull()
    expect(bea.variacionPct).toBeNull()
    expect(bea.vsEquipoPct).toBeNull()
    expect(bea.b?.porHora).toBe(300)
    expect(bea.pocaMuestra).toBe(false)
  })

  it('períodos superpuestos cuentan el tramo en ambos', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-10', 600, 60)] })]
    const [g] = productividadComparada(filas, A, { desde: '2026-11-10', hasta: '2026-11-20' }, null)
    expect(g.filas[0].a?.porHora).toBe(600)
    expect(g.filas[0].b?.porHora).toBe(600)
    expect(g.filas[0].variacionPct).toBe(0)
  })

  it('el filtro oculta grupos sin las elegidas pero el equipo cuenta a todas', () => {
    const filas = [
      filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 300, 60), t('B', 'Bea', '2026-11-05', 900, 60)] }),
      filaH({ entidad: 'fraccionado', producto: 'Suavizante', participaciones: [t('B', 'Bea', '2026-11-05', 100, 60)] }),
    ]
    const grupos = productividadComparada(filas, A, null, ['A'])
    expect(grupos).toHaveLength(1)
    expect(grupos[0].filas.map((f) => f.empleadoId)).toEqual(['A'])
    expect(grupos[0].equipoA?.porHora).toBe(600)
    expect(grupos[0].filas[0].vsEquipoPct).toBe(-50)
  })

  it('deja afuera tramos de menos de 5 minutos', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 600, 4)] })]
    expect(productividadComparada(filas, A, null, null)).toEqual([])
  })

  it('un tramo de exactamente 5 minutos cuenta', () => {
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [t('A', 'Ana', '2026-11-05', 50, 5)] })]
    const [g] = productividadComparada(filas, A, null, null)
    expect(g.filas[0].a?.porHora).toBe(600)
    expect(g.filas[0].pocaMuestra).toBe(true)
  })

  it('usa el día de Montevideo en los bordes', () => {
    // 2026-11-16T01:00Z = 15/11 22:00 en Montevideo: cae en A
    const filas = [filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-11-16T01:00:00Z', 600, 60)] })]
    const [g] = productividadComparada(filas, A, B, null)
    expect(g.filas[0].a).not.toBeNull()
    expect(g.filas[0].b).toBeNull()
  })
})

describe('productividadMensual · fabricación por tiempo efectivo (064)', () => {
  it('cada fabricante: sus minutos por fabricación; el equipo: el tiempo efectivo de cada fabricación', () => {
    const filas = [
      filaH({ id: 'F1', min_efectivos: 180, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', null, 120), tramo('B', 'Bea', '2026-11-02T14:00:00Z', null, 60)] }),
      filaH({ id: 'F2', estado: 'para_envasar', min_efectivos: 180, participaciones: [tramo('A', 'Ana', '2026-11-09T12:00:00Z', null, 180)] }),
      // en curso o cancelada: no cuentan
      filaH({ estado: 'fabricando', min_efectivos: 30, participaciones: [tramo('A', 'Ana', '2026-11-10T12:00:00Z', null, 30)] }),
      filaH({ estado: 'cancelada', min_efectivos: 30, participaciones: [tramo('B', 'Bea', '2026-11-10T12:00:00Z', null, 30)] }),
    ]
    const [g] = productividadMensual(filas, MESES)
    expect(g).toMatchObject({ entidad: 'fabricacion', titulo: 'Fabricación · Lavandina', unidad: 'por fabricación' })
    expect(g.equipo[2]).toMatchObject({ cantidad: 2, minutos: 360, porProduccion: 180 })
    const ana = g.filas.find((f) => f.nombre === 'Ana')!
    const bea = g.filas.find((f) => f.nombre === 'Bea')!
    expect(ana.meses[2]).toMatchObject({ cantidad: 2, minutos: 300, porProduccion: 150 })
    expect(bea.meses[2]).toMatchObject({ cantidad: 1, minutos: 60, porProduccion: 60 })
    // menos tiempo es mejor: Ana tarda 150 contra 180 del equipo → +20 %
    expect(ana.vsEquipoPct).toBe(20)
  })

  it('tardar menos que el mes anterior es una mejora', () => {
    const filas = [
      filaH({ min_efectivos: 120, participaciones: [tramo('A', 'Ana', '2026-10-02T12:00:00Z', null, 120)] }),
      filaH({ min_efectivos: 60, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', null, 60)] }),
    ]
    const [g] = productividadMensual(filas, MESES)
    expect(g.filas[0].variaciones).toEqual([null, null, 100])
  })

  it('los litros que se declaraban al dejarla ya no cuentan: se mide igual por tiempo', () => {
    const filas = [filaH({ min_efectivos: 90, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', 300, 90)] })]
    const [g] = productividadMensual(filas, MESES)
    expect(g.unidad).toBe('por fabricación')
    expect(g.filas[0].meses[2]).toMatchObject({ cantidad: 1, porProduccion: 90 })
  })

  it('sin tiempo efectivo de la orden, el equipo suma el de sus fabricantes', () => {
    const filas = [filaH({ min_efectivos: null, participaciones: [tramo('A', 'Ana', '2026-11-02T12:00:00Z', null, 50), tramo('B', 'Bea', '2026-11-02T13:00:00Z', null, 40)] })]
    const [g] = productividadMensual(filas, MESES)
    expect(g.equipo[2]).toMatchObject({ cantidad: 1, porProduccion: 90 })
  })
})
