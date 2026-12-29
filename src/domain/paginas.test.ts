import { describe, expect, it } from 'vitest'
import { paginasDe } from './paginas'

const pila = (altos: number[], sep = 10) => {
  let y = 0
  return altos.map((alto) => {
    const caja = { y, alto }
    y += alto + sep
    return caja
  })
}

describe('paginasDe (rotación del Monitor)', () => {
  it('si todo entra hay una sola página', () => {
    expect(paginasDe(pila([100, 100, 100]), 320)).toEqual([{ y: 0, desde: 0, hasta: 3 }])
  })
  it('sin tarjetas o sin medida todavía, una sola página con todo', () => {
    expect(paginasDe([], 300)).toEqual([{ y: 0, desde: 0, hasta: 0 }])
    expect(paginasDe(pila([100, 100]), 0)).toEqual([{ y: 0, desde: 0, hasta: 2 }])
  })
  it('corta por el alto real: ninguna tarjeta queda a medias', () => {
    expect(paginasDe(pila([100, 100, 150, 100]), 300)).toEqual([
      { y: 0, desde: 0, hasta: 2 },
      { y: 220, desde: 2, hasta: 4 },
    ])
  })
  it('las tarjetas de una misma fila (de a dos) no se separan', () => {
    const cajas = [{ y: 0, alto: 100 }, { y: 0, alto: 140 }, { y: 150, alto: 100 }, { y: 150, alto: 100 }]
    expect(paginasDe(cajas, 200)).toEqual([
      { y: 0, desde: 0, hasta: 2 },
      { y: 150, desde: 2, hasta: 4 },
    ])
  })
  it('una tarjeta más alta que la columna se recorre en tramos hasta el final', () => {
    const p = paginasDe(pila([100, 500, 100]), 300)
    expect(p).toEqual([
      { y: 0, desde: 0, hasta: 1 },
      { y: 110, desde: 1, hasta: 2 },
      { y: 310, desde: 1, hasta: 2 },
      { y: 620, desde: 2, hasta: 3 },
    ])
  })
  it('medio píxel de redondeo no agrega una página', () => {
    expect(paginasDe(pila([100, 100]), 209.5)).toHaveLength(1)
  })
})
