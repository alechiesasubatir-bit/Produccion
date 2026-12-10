import { describe, expect, it } from 'vitest'
import bactipro from './__fixtures__/bactipro.json'
import envasado from './__fixtures__/envasado-limpiador.json'
import type { Fragmento } from './formulaPdf'
import { leerEnvasados } from './envasadoPdf'
import {
  anchoTexto,
  casillasEnFila,
  encajar,
  partirLineas,
  planComprobante,
  type Caja,
  type DatosComprobante,
  type Escritura,
  type OrdenComprobante,
  type Segmento,
} from './comprobante'

const frFormula = bactipro as Fragmento[]
const frEnvasado = envasado as Fragmento[]
const GENERADO = new Date('2026-10-22T13:05:00Z') // 10:05 en Montevideo

function orden(over: Partial<OrdenComprobante> = {}): OrdenComprobante {
  return {
    entidad: 'fabricacion',
    id: 'f1',
    bloque: 0,
    terminada: true,
    fin: '2026-10-22T12:00:00Z',
    producto: 'Bactipro',
    presentacion: null,
    cantidad: null,
    litros: 1000,
    lote: '17702',
    loteGranel: null,
    vencimiento: '2028-10-21',
    tanque: 'T-16',
    tanqueLimpio: { nombre: 'Laura Paz', at: '2026-10-21T11:30:00Z' },
    mp: [
      { codigo: '900101', lote: 'L-ESENCIA', sinLote: false, pesado: true },
      { codigo: '900102', lote: 'L-COLOR', sinLote: false, pesado: false },
      { codigo: '900104', lote: null, sinLote: true, pesado: true },
    ],
    participaciones: [
      { nombre: 'Laura Paz', cantidad: null, unidad: null },
      { nombre: 'Eva Rey', cantidad: 300, unidad: 'L' },
    ],
    control: {
      ph: 7.2, densidad: 1.02, viscosidad: 1200,
      perfumeOk: true, perfumeComentario: null, visualOk: false, visualComentario: 'algo turbio',
      observaciones: null, firmante: 'Marta Sol', fecha: '2026-10-22T13:05:00Z',
    },
    rechazos: [{ motivo: 'color fuera de rango', fecha: '2026-10-21T18:00:00Z' }],
    ...over,
  }
}

const formula = (o: Partial<OrdenComprobante> = {}): DatosComprobante => ({
  tipo: 'formula', lote: '17702', fecha: '2026-10-21', cargadoPor: 'Alejandro', cargadoAt: '2026-10-21T13:00:00Z', ordenes: [orden(o)],
})

const en = (es: Escritura[], texto: string) => es.find((e) => e.texto === texto)

describe('planComprobante · fórmula', () => {
  it('cada dato cae en su rótulo o renglón', () => {
    const { escrituras } = planComprobante(frFormula, formula(), GENERADO)
    // lote de la MP en la columna «Lote» (x 346), en el renglón de 900101 (y 721)
    expect(en(escrituras, 'L-ESENCIA')).toMatchObject({ pagina: 1, x: 346, y: 721 })
    // pesado: «Sí» solo en las pesadas, en la columna «Pesado» (x 471)
    expect(escrituras.filter((e) => e.texto === 'Sí' && e.x === 471).map((e) => e.y).sort()).toEqual([662, 721])
    // MP sin lote
    expect(en(escrituras, 'Sin lote')).toMatchObject({ x: 346, y: 662 })
    // granel: lote de la fabricación en su renglón (F8, y 642)
    expect(en(escrituras, '17702')).toMatchObject({ x: 346, y: 642 })
    // vencimiento debajo de «VENCIMIENTO» (380, 773)
    expect(en(escrituras, '21/10/2028')).toMatchObject({ x: 380, y: 761 })
    // a la derecha de sus rótulos, en la misma línea
    const derecha = (texto: string, x: number, y: number) => {
      const e = en(escrituras, texto)!
      expect(e.y).toBe(y)
      expect(e.x).toBeGreaterThan(x)
    }
    derecha('T-16', 45, 618)
    derecha('Sí · Laura Paz · 21/10 08:30', 272, 618)
    derecha('Laura Paz · Eva Rey', 352, 509)
    derecha('7,2', 60, 453)
    derecha('1,02', 354, 453)
    derecha('OK', 60, 428)
    derecha('No OK', 354, 428)
    derecha('Marta Sol', 54, 387)
    derecha('22/10/2026 10:05', 261, 387)
    // la firma de «Elaborado» queda en blanco
    expect(escrituras.some((e) => e.y === 509 && e.x < 300)).toBe(false)
    expect(escrituras.every((e) => e.tamano === 9)).toBe(true)
  })

  it('observaciones: viscosidad, comentarios, rechazos y lo declarado al dejarla', () => {
    const { observaciones } = planComprobante(frFormula, formula(), GENERADO)
    const texto = observaciones.join('\n')
    expect(texto).toContain('Viscosidad: 1200')
    expect(texto).toContain('Visual: algo turbio')
    expect(texto).toContain('Rechazo 21/10 15:00: color fuera de rango')
    expect(texto).toContain('Eva Rey dejó la fabricación: 300 L')
  })

  it('pie con quién cargó y cuándo se generó', () => {
    expect(planComprobante(frFormula, formula(), GENERADO).pie).toBe('Cargado por Alejandro el 21/10/2026 · Comprobante generado el 22/10/2026 10:05')
  })
})

describe('planComprobante · envasado (un comprobante por PDF)', () => {
  const env = (bloque: number, producto: string, terminada: boolean, over: Partial<OrdenComprobante> = {}): OrdenComprobante =>
    orden({
      entidad: 'envasado', id: `e${bloque}`, bloque, producto, terminada, fin: terminada ? '2026-11-12T18:30:00Z' : null,
      lote: '99001', loteGranel: 'G-555', tanque: 'T-03', mp: [], control: null, rechazos: [],
      participaciones: terminada ? [{ nombre: 'Ana', cantidad: 300, unidad: 'u' }, { nombre: 'Bea', cantidad: 298, unidad: 'u' }] : [],
      ...over,
    })
  const datos: DatosComprobante = {
    tipo: 'envasado', lote: '99001', fecha: '2026-11-09', cargadoPor: 'Alejandro', cargadoAt: '2026-11-09T13:00:00Z',
    ordenes: [env(0, 'Limpiador Prueba x 1.5 L', true), env(1, 'Limpiador Prueba x 5 L', true), env(2, 'Limpiador Prueba x 10 L', false)],
  }

  it('con 3 bloques y 2 terminados: completa los terminados y marca el pendiente', () => {
    const p = planComprobante(frEnvasado, datos, GENERADO)
    // lote del granel en el renglón F9 de cada bloque (y 721, 622, 543)
    expect(p.escrituras.filter((e) => e.texto === 'G-555' && e.x === 346).map((e) => e.y).sort()).toEqual([543, 622, 721])
    const texto = p.observaciones.join('\n')
    expect(texto).toContain('Limpiador Prueba x 1.5 L: 598 u — Ana 300 u · Bea 298 u — terminado 12/11 15:30')
    expect(texto).toContain('Limpiador Prueba x 10 L: pendiente')
    expect(p.estado).toEqual({ terminadas: 2, total: 3 })
  })

  it('un rótulo que el PDF no tiene manda el dato a Observaciones', () => {
    const conControl = { ...datos, ordenes: [env(0, 'Limpiador Prueba x 1.5 L', true, { control: orden().control })] }
    const p = planComprobante(frEnvasado, conControl, GENERADO)
    expect(p.observaciones.join('\n')).toContain('pH 7,2 · Densidad 1,02 · Perfume OK · Visual No OK · Controló Marta Sol el 22/10/2026 10:05')
    expect(p.escrituras.some((e) => e.texto === '7,2')).toBe(false)
  })
})

describe('planComprobante · sin PDF', () => {
  it('sin original: no hay escrituras; sí observaciones y pie de carga a mano', () => {
    const d: DatosComprobante = { ...formula(), tipo: 'sin_pdf', cargadoPor: null, cargadoAt: null }
    const p = planComprobante(null, d, GENERADO)
    expect(p.escrituras).toEqual([])
    expect(p.observaciones.join('\n')).toContain('Viscosidad: 1200')
    expect(p.pie).toBe('Cargado a mano · Comprobante generado el 22/10/2026 10:05')
  })
})

describe('observaciones largas', () => {
  it('se parten en líneas de hasta 95 caracteres y, si no entran en su espacio, la última termina en «…»', () => {
    const rechazos = Array.from({ length: 30 }, (_, i) => ({ motivo: `motivo largo número ${i} con bastante texto para ocupar la línea`, fecha: '2026-10-21T18:00:00Z' }))
    const { observaciones } = planComprobante(frFormula, formula({ rechazos }), GENERADO)
    expect(observaciones.every((l) => l.length <= 95)).toBe(true)
    // entre «Observaciones» (y 595) y «Elaborado» (y 530) entran pocas líneas
    expect(observaciones.length).toBeLessThanOrEqual(5)
    expect(observaciones.at(-1)!.endsWith('…')).toBe(true)
  })

  it('partirLineas respeta las palabras', () => {
    expect(partirLineas('uno dos tres cuatro', 9)).toEqual(['uno dos', 'tres', 'cuatro'])
  })
})

describe('revisión final', () => {
  // dos fórmulas en el mismo PDF: la hoja repetida en la página 2 con otro lote
  const dosPaginas: Fragmento[] = [...frFormula, ...frFormula.map((f) => ({ ...f, pagina: 2, str: f.str === '17702' ? '17703' : f.str }))]

  it('#1 dos fabricaciones en un PDF: cada una se escribe en su página, sin pisarse', () => {
    const d: DatosComprobante = {
      ...formula(),
      ordenes: [
        orden(),
        orden({
          id: 'f2', bloque: 1, lote: '17703', tanque: 'T-02', participaciones: [{ nombre: 'Ana Ruiz', cantidad: null, unidad: null }],
          control: { ...orden().control!, ph: 6.5, firmante: 'Rosa Díaz' },
        }),
      ],
    }
    const { escrituras } = planComprobante(dosPaginas, d, GENERADO)
    expect(en(escrituras, '7,2')).toMatchObject({ pagina: 1 })
    expect(en(escrituras, '6,5')).toMatchObject({ pagina: 2 })
    expect(en(escrituras, 'T-02')).toMatchObject({ pagina: 2 })
    expect(en(escrituras, 'Ana Ruiz')).toMatchObject({ pagina: 2 })
    expect(en(escrituras, 'Laura Paz · Eva Rey')).toMatchObject({ pagina: 1 })
    expect(escrituras.filter((e) => e.texto === '7,2' || e.texto === '6,5')).toHaveLength(2)
  })

  it('#2 sin columna «Pesado» ni renglón para la MP: el dato va a Observaciones', () => {
    const sinPesado = frFormula.filter((f) => f.str !== 'Pesado')
    const p = planComprobante(sinPesado, formula({ mp: [...orden().mp, { codigo: '999999', lote: 'L-EXTRA', sinLote: false, pesado: true }] }), GENERADO)
    const texto = [...p.observaciones, ...p.anexo].join(' | ')
    expect(texto).toContain('MP 900101: pesado')
    expect(texto).toContain('MP 999999: lote L-EXTRA, pesado')
  })

  it('#3 un original sin «Observaciones»: lo que no tiene lugar va a la hoja anexa', () => {
    const sinObs = frFormula.filter((f) => f.str !== 'Observaciones')
    const p = planComprobante(sinObs, formula(), GENERADO)
    expect(p.anexo.join(' | ')).toContain('Viscosidad: 1200')
  })

  it('#4 lo que no entra en Observaciones no se pierde: sigue en la hoja anexa', () => {
    const rechazos = Array.from({ length: 30 }, (_, i) => ({ motivo: `motivo ${i}`, fecha: '2026-10-21T18:00:00Z' }))
    const p = planComprobante(frFormula, formula({ rechazos }), GENERADO)
    expect(p.observaciones.at(-1)).toMatch(/…$/)
    expect(p.anexo.join(' | ')).toContain('motivo 29')
  })
})

describe('revisión final · pie', () => {
  it('#11 si el original no se pudo leer, el pie sigue diciendo quién lo cargó', () => {
    const d: DatosComprobante = { ...formula(), tipo: 'sin_pdf' }
    expect(planComprobante(null, d, GENERADO).pie).toBe('Cargado por Alejandro el 21/10/2026 · Comprobante generado el 22/10/2026 10:05')
  })
})

describe('revisión final · índices', () => {
  it('#5 cada lote cae en el bloque del producto que leyó el alta (misma lectura que leerEnvasados)', () => {
    // sin la cantidad del primer producto, el alta lee otros bloques: el comprobante tiene que seguir esa misma lectura
    const roto = frEnvasado.filter((f) => !(f.str === '600.000' && Math.round(f.y) === 642))
    const r = leerEnvasados(roto)
    if (!r.ok) throw new Error('el fixture tendría que seguir leyéndose')
    const leidos = r.documentos.flatMap((d) => d.bloques)
    const ordenes = leidos.map((_, b) =>
      orden({ entidad: 'envasado', id: `e${b}`, bloque: b, producto: `P${b}`, loteGranel: `G-${b}`, mp: [], control: null, rechazos: [], participaciones: [] }),
    )
    const p = planComprobante(roto, { tipo: 'envasado', lote: '99001', fecha: '2026-11-09', cargadoPor: null, cargadoAt: null, ordenes }, GENERADO)
    const productos = roto.filter((f) => /^\d+\.\d+$/.test(f.str)).map((f) => ({ y: f.y, codigo: roto.find((c) => Math.abs(c.y - f.y) < 2 && Math.abs(c.x - 51) < 5)!.str }))
    expect(p.escrituras.filter((x) => /^G-\d$/.test(x.texto)).length).toBeGreaterThan(0)
    for (const e of p.escrituras.filter((x) => /^G-\d$/.test(x.texto))) {
      const k = Number(e.texto.slice(2))
      // el producto que cierra el bloque de ese renglón de granel es el que leyó el alta para la orden k
      const cierre = productos.filter((x) => x.y < e.y).sort((a, b) => b.y - a.y)[0]
      expect(cierre.codigo).toBe(leidos[k].producto.codigo)
    }
  })
})

// ---------- casillas en blanco del formulario ----------
// Las casillas del formulario «Movimientos de Produccion» real, medidas sobre el PDF (relativas a sus rótulos y renglones).
function caja(pagina: number, x0: number, x1: number, y0: number, y1: number): Segmento[] {
  return [
    { pagina, x1: x0, y1: y0, x2: x1, y2: y0 },
    { pagina, x1: x0, y1: y1, x2: x1, y2: y1 },
    { pagina, x1: x0, y1: y0, x2: x0, y2: y1 },
    { pagina, x1: x1, y1: y0, x2: x1, y2: y1 },
  ]
}
function casillasDelFormulario(fr: Fragmento[]): Segmento[] {
  const segs: Segmento[] = []
  const r = (re: RegExp) => fr.filter((f) => re.test(f.str.trim()))
  // marco de la página y del bloque (verticales largas que no son casillas)
  segs.push({ pagina: 1, x1: 45.4, y1: 380, x2: 45.4, y2: 800 }, { pagina: 1, x1: 552.8, y1: 380, x2: 552.8, y2: 800 })
  // renglones de la tabla: 9 cuadritos de lote (331,6 + 14,2·k) y la casilla de pesado
  for (const f of fr.filter((x) => x.str.trim() === 'F' && Math.abs(x.x - 524.4) < 1)) {
    const xs = Array.from({ length: 10 }, (_, k) => 331.6 + k * 14.2)
    segs.push({ pagina: f.pagina, x1: 331.6, y1: f.y - 4, x2: 459.4, y2: f.y - 4 }, { pagina: f.pagina, x1: 331.6, y1: f.y + 10, x2: 459.4, y2: f.y + 10 })
    for (const x of xs) segs.push({ pagina: f.pagina, x1: x, y1: f.y - 4, x2: x, y2: f.y + 10 })
    segs.push(...caja(f.pagina, 467.6, 504.2, f.y - 4, f.y + 10))
  }
  const junto = (re: RegExp, x0: number, x1: number) => r(re).forEach((f) => segs.push(...caja(f.pagina, x0, x1, f.y - 7.7, f.y + 14.7)))
  junto(/^Tanque destinado$/, 124.6, 203.8)
  junto(/^Verificacion de Tanque Limpio$/, 413.8, 493)
  junto(/^pH$/, 119, 203.8)
  junto(/^Perfume$/, 119, 203.8)
  junto(/^Densidad$/, 419.4, 504.2)
  junto(/^Visual$/, 419.4, 504.2)
  // vencimiento: casilla partida en día | mes | año (la última división es una marca corta)
  for (const v of r(/^VENCIMIENTO$/)) {
    segs.push(...caja(v.pagina, 456.4, 544, v.y + 0.5, v.y + 17.3))
    segs.push({ pagina: v.pagina, x1: 484.6, y1: v.y + 0.3, x2: 484.6, y2: v.y + 17.3 }, { pagina: v.pagina, x1: 513, y1: v.y + 0.3, x2: 513, y2: v.y + 8.9 })
    segs.push({ pagina: v.pagina, x1: 450.6, y1: v.y + 0.3, x2: 549.8, y2: v.y + 0.3 })
  }
  return segs
}

const dentro = (e: Escritura, c: Caja) => {
  expect(e.x).toBeGreaterThanOrEqual(c.x0)
  expect(e.x + anchoTexto(e.texto, e.tamano)).toBeLessThanOrEqual(c.x1)
  expect(e.y).toBeGreaterThanOrEqual(c.y0)
  expect(e.y + e.tamano * 0.72).toBeLessThanOrEqual(c.y1)
}

describe('planComprobante · casillas en blanco del original', () => {
  const segs = casillasDelFormulario(frFormula)
  const plan = () => planComprobante(frFormula, formula(), GENERADO, segs).escrituras
  const filas = (es: Escritura[], y: number) => es.filter((e) => Math.abs(e.y - y) < 8 && e.x >= 331 && e.x < 460).sort((a, b) => a.x - b.x)

  it('el lote va una letra por cuadrito, centrada, dentro de su renglón', () => {
    const es = plan()
    // 900101 (y 721): L-ESENCIA, 9 letras en 9 cuadritos
    const l = filas(es, 721.3)
    expect(l.map((e) => e.texto).join('')).toBe('L-ESENCIA')
    l.forEach((e, k) => dentro(e, { x0: 331.6 + k * 14.2, x1: 345.8 + k * 14.2, y0: 717.3, y1: 731.3 }))
    // granel F8 (y 642): el lote de la fabricación
    expect(filas(es, 642.1).map((e) => e.texto).join('')).toBe('17702')
    // «Sin lote»: el espacio queda como cuadrito vacío
    const sin = filas(es, 661.9)
    expect(sin.map((e) => e.texto).join('')).toBe('Sinlote')
    expect(sin[3].x).toBeGreaterThan(331.6 + 4 * 14.2)
  })

  it('un lote más largo que los cuadritos: las últimas letras juntas en el último', () => {
    const es = planComprobante(frFormula, formula({ mp: [{ codigo: '900101', lote: 'LT250911-A', sinLote: false, pesado: false }] }), GENERADO, segs).escrituras
    const l = filas(es, 721.3)
    expect(l.map((e) => e.texto)).toEqual(['L', 'T', '2', '5', '0', '9', '1', '1', '-A'])
    dentro(l[8], { x0: 445.2, x1: 459.4, y0: 717.3, y1: 731.3 })
  })

  it('«Sí» centrado en la casilla de pesado', () => {
    const si = plan().filter((e) => e.texto === 'Sí')
    expect(si).toHaveLength(2)
    for (const e of si) {
      const y0 = e.y > 700 ? 717.3 : 657.9
      dentro(e, { x0: 467.6, x1: 504.2, y0, y1: y0 + 14 })
      expect(Math.abs(e.x + anchoTexto('Sí', e.tamano) / 2 - (467.6 + 504.2) / 2)).toBeLessThan(0.2)
    }
  })

  it('vencimiento en día | mes | año', () => {
    const es = plan()
    const v = ['21', '10', '2028'].map((t) => es.find((e) => e.texto === t && e.y > 770)!)
    dentro(v[0], { x0: 456.4, x1: 484.6, y0: 773.9, y1: 790.7 })
    dentro(v[1], { x0: 484.6, x1: 513, y0: 773.9, y1: 790.7 })
    dentro(v[2], { x0: 513, x1: 544, y0: 773.9, y1: 790.7 })
  })

  it('tanque, tanque limpio y control: cada uno dentro de su casilla, achicado o en dos renglones si hace falta', () => {
    const es = plan()
    const y = (rotulo: string) => frFormula.find((f) => f.str === rotulo)!.y
    const en = (x0: number, x1: number, rotulo: string) => es.filter((e) => e.x >= x0 && e.x < x1 && e.y > y(rotulo) - 8 && e.y < y(rotulo) + 15)
    const tanque = en(124.6, 203.8, 'Tanque destinado')
    expect(tanque.map((e) => e.texto)).toEqual(['T-16'])
    const limpio = en(413.8, 493, 'Verificacion de Tanque Limpio')
    expect(limpio.map((e) => e.texto)).toEqual(['Sí · Laura Paz', '21/10 08:30'])
    for (const e of limpio) dentro(e, { x0: 413.8, x1: 493, y0: y('Verificacion de Tanque Limpio') - 7.7, y1: y('Verificacion de Tanque Limpio') + 14.7 })
    expect(en(119, 203.8, 'pH').map((e) => e.texto)).toEqual(['7,2'])
    expect(en(419.4, 504.2, 'Densidad').map((e) => e.texto)).toEqual(['1,02'])
    expect(en(119, 203.8, 'Perfume').map((e) => e.texto)).toEqual(['OK'])
    expect(en(419.4, 504.2, 'Visual').map((e) => e.texto)).toEqual(['No OK'])
  })

  it('con imagen de la firma (037): va sobre la raya de «Firma:» del control y el nombre chico debajo', () => {
    const firma = { bytes: new Uint8Array([1, 2, 3]), tipo: 'png' as const }
    const p = planComprobante(frFormula, formula({ control: { ...orden().control!, firma } }), GENERADO, segs)
    const rayas = frFormula.filter((f) => f.str.trim().startsWith('Firma:')).sort((a, b) => a.y - b.y)
    const control = rayas[0] // la de «Controlado» está más abajo que la de «Elaborado»
    expect(p.firmas).toHaveLength(1)
    const f = p.firmas![0]
    expect(f.ordenId).toBe('f1')
    expect(Math.abs(f.y - control.y)).toBeLessThan(6)
    expect(f.x).toBeGreaterThan(control.x)
    expect(p.escrituras.some((e) => e.texto === 'Marta Sol' && e.tamano <= 6 && e.y < control.y)).toBe(true)
  })

  it('si la raya de «Firma:» no está en el texto (dibujada aparte), no estira la imagen: el nombre a Observaciones', () => {
    const firma = { bytes: new Uint8Array([1]), tipo: 'png' as const }
    const sinRaya = frFormula.map((f) => (f.str.trim().startsWith('Firma:') ? { ...f, str: 'Firma:' } : f))
    const p = planComprobante(sinRaya, formula({ control: { ...orden().control!, firma } }), GENERADO, segs)
    expect(p.firmas ?? []).toHaveLength(0)
    expect(p.observaciones.join(' ')).toContain('Controló: Marta Sol')
  })

  it('sin imagen: el nombre sobre la raya, como antes', () => {
    expect(planComprobante(frFormula, formula(), GENERADO, segs).firmas ?? []).toHaveLength(0)
  })

  it('un tanque con nombre largo se achica para entrar en una línea', () => {
    const es = planComprobante(frFormula, formula({ tanque: 'T-01 - Agua Lavandina' }), GENERADO, segs).escrituras
    const e = es.find((x) => x.texto === 'T-01 - Agua Lavandina')!
    expect(e.tamano).toBeLessThan(9)
    dentro(e, { x0: 124.6, x1: 203.8, y0: 610.2, y1: 632.6 })
  })

  it('sobre la raya de «Nombre:» sin pasarse del final de la raya', () => {
    const largo = 'Laura Paz · Eva Rey · Ana Ruiz · Rosa Díaz · Marta Sol'
    const es = planComprobante(frFormula, formula({ participaciones: largo.split(' · ').map((nombre) => ({ nombre, cantidad: null, unidad: null })) }), GENERADO, segs).escrituras
    const e = es.find((x) => x.texto.startsWith('Laura Paz'))!
    const raya = frFormula.find((f) => f.str.startsWith('Nombre:'))!
    expect(e.x).toBeGreaterThan(raya.x + anchoTexto('Nombre:', 10))
    expect(e.x + anchoTexto(e.texto, e.tamano)).toBeLessThanOrEqual(raya.x + anchoTexto(raya.str, 10) + 0.01)
  })

  it('en un envasado, el lote del granel en los cuadritos de cada bloque', () => {
    const env = (bloque: number) => orden({ entidad: 'envasado', id: `e${bloque}`, bloque, loteGranel: 'G-555', mp: [], control: null, rechazos: [], participaciones: [] })
    const d: DatosComprobante = { tipo: 'envasado', lote: '99001', fecha: '2026-11-09', cargadoPor: null, cargadoAt: null, ordenes: [env(0), env(1), env(2)] }
    const es = planComprobante(frEnvasado, d, GENERADO, casillasDelFormulario(frEnvasado)).escrituras
    const letras = es.filter((e) => e.x >= 331 && e.x < 460 && e.texto.length === 1)
    expect(letras.map((e) => e.texto).join('')).toBe('G-555G-555G-555')
  })
})

describe('casillas y encaje', () => {
  it('casillasEnFila: solo casillas cerradas; una línea suelta no forma casilla', () => {
    const segs = [...caja(1, 100, 150, 10, 30), { pagina: 1, x1: 200, y1: 5, x2: 200, y2: 40 }]
    expect(casillasEnFila(segs, 1, 20, 90, 300)).toEqual([{ x0: 100, x1: 150, y0: 10, y1: 30 }])
    expect(casillasEnFila(segs, 2, 20, 90, 300)).toEqual([])
  })

  it('encajar: achica hasta el mínimo y recorta con «…» lo que igual no entra', () => {
    const c = { x0: 0, x1: 40, y0: 0, y1: 12 }
    const [p] = encajar(c, 'un texto larguísimo que no entra de ninguna manera')
    expect(p.tamano).toBe(5.5)
    expect(p.texto.endsWith('…')).toBe(true)
    expect(p.x + anchoTexto(p.texto, p.tamano)).toBeLessThanOrEqual(40)
  })

  it('fechas cortas siempre con dos cifras: 04/12', () => {
    const d = formula({ tanqueLimpio: { nombre: 'Ana', at: '2026-12-04T19:58:00Z' }, rechazos: [{ motivo: 'x', fecha: '2026-03-05T12:00:00Z' }] })
    const p = planComprobante(frFormula, d, GENERADO)
    expect(p.escrituras.some((e) => e.texto === 'Sí · Ana · 04/12 16:58')).toBe(true)
    expect(p.observaciones.join(' | ')).toContain('Rechazo 05/03 09:00: x')
  })

  it('anchoTexto mide como Helvetica', () => {
    expect(anchoTexto('Tanque destinado', 10)).toBeCloseTo(80, 0) // pdf.js mide 80 en el original
    expect(anchoTexto('Sí', 9)).toBeCloseTo(anchoTexto('Si', 9))
  })
})

describe('hoja Sobrante / Merma (042)', () => {
  const r = (over: object) => ({
    id: 'S', entidad: 'envasado' as const, entidad_id: 'v1', tipo: 'sobrante' as const, articulo_codigo: '212505',
    descripcion: 'Limpiador Desodorante Pino Silvestre x 5 L', unidades: 12,
    consumibles: [{ codigo: 'E-0050', descripcion: 'Bidón 5 L', por_unidad: 1, total: 12 }],
    cargado_at: '2026-10-22T12:00:00Z', cargado_por: null, cargado_empleado: null, ...over,
  })
  const env = (sobranteMerma: ReturnType<typeof r>[]): DatosComprobante => ({
    tipo: 'sin_pdf', lote: '18015', fecha: '2026-10-22', cargadoPor: null, cargadoAt: null,
    ordenes: [orden({ entidad: 'envasado', id: 'v1', producto: 'Pino Silvestre', presentacion: '5 L', cantidad: 200, litros: null, lote: '18015', control: null, rechazos: [], sobranteMerma })],
  })

  it('arma los bloques, los totales y las faltas', () => {
    const p = planComprobante(null, env([
      r({ id: 'A' }),
      r({ id: 'B', articulo_codigo: '212507', descripcion: 'Limpiador Desodorante Pino Silvestre x 1.5 L', unidades: 3, consumibles: null }),
      r({ id: 'C', tipo: 'merma', unidades: 2, consumibles: [{ codigo: 'E-0050', descripcion: 'Bidón 5 L', por_unidad: 1, total: 2 }] }),
    ]), GENERADO)
    const textos = p.hojaSM!.map((l) => l.columnas ? l.columnas.join(' | ') : l.texto)
    expect(textos).toEqual([
      'Lote 18015 · Pino Silvestre 5 L',
      'Sobrante',
      '212505 | Limpiador Desodorante Pino Silvestre x 5 L | 12',
      '212507 | Limpiador Desodorante Pino Silvestre x 1.5 L | 3',
      'Merma',
      '212505 | Limpiador Desodorante Pino Silvestre x 5 L | 2',
      'Consumibles',
      'Sobrante',
      'E-0050 | Bidón 5 L | 12',
      'Merma',
      'E-0050 | Bidón 5 L | 2',
      'Falta consumible: 212507 Limpiador Desodorante Pino Silvestre x 1.5 L',
    ])
    expect(p.observaciones).toContain('Ver hoja Sobrante / Merma')
  })

  it('sin renglones no hay hoja ni aviso', () => {
    const p = planComprobante(null, env([]), GENERADO)
    expect(p.hojaSM).toBeNull()
    expect(p.observaciones).not.toContain('Ver hoja Sobrante / Merma')
  })
})
