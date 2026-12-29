// Rotación del Monitor: en qué páginas se parte una columna que no entra en la TV.

/** Lugar de una tarjeta en su lista, en píxeles. */
export type Caja = { y: number; alto: number }
/** Una página muestra las tarjetas [desde, hasta) con la lista corrida `y` píxeles hacia arriba. */
export type Pagina = { y: number; desde: number; hasta: number }

const REDONDEO = 1

/**
 * Parte por el alto real, así ninguna tarjeta queda cortada. Las que comparten fila van juntas, y una más
 * alta que la ventana se recorre en tramos que se pisan un poco.
 */
export function paginasDe(cajas: Caja[], ventana: number): Pagina[] {
  const todo = [{ y: 0, desde: 0, hasta: cajas.length }]
  if (cajas.length === 0 || ventana <= 0) return todo

  const filas: { y: number; fin: number; desde: number; hasta: number }[] = []
  cajas.forEach((c, i) => {
    const ultima = filas.at(-1)
    if (ultima && Math.abs(c.y - ultima.y) <= REDONDEO) {
      ultima.fin = Math.max(ultima.fin, c.y + c.alto)
      ultima.hasta = i + 1
    } else filas.push({ y: c.y, fin: c.y + c.alto, desde: i, hasta: i + 1 })
  })

  const paginas: Pagina[] = []
  for (let i = 0; i < filas.length; ) {
    const { y, desde } = filas[i]
    let j = i
    while (j + 1 < filas.length && filas[j + 1].fin - y <= ventana + REDONDEO) j++
    const hasta = filas[j].hasta
    paginas.push({ y, desde, hasta })
    // sola y más alta que la ventana: sigue hasta que se vea su final
    const final = filas[j].fin - ventana
    for (let tramo = y; final - tramo > REDONDEO; ) {
      tramo = Math.min(tramo + ventana * 0.9, final)
      paginas.push({ y: tramo, desde, hasta })
    }
    i = j + 1
  }
  return paginas
}
