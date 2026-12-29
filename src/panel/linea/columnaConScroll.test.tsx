import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ColumnaConScroll } from './ColumnaConScroll'

// jsdom no mide: la ventana mide `alto` y cada tarjeta 100, corridas por scrollTop.
let alto = 0
const caja = (top: number, h: number) => ({ top, bottom: top + h, height: h, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} })
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => alto)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.querySelectorAll('article').length * 100
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const lista = this.closest('.linea-tarjetas')
    if (!lista || this === lista) return caja(0, alto)
    return caja([...lista.children].indexOf(this) * 100 - (this.closest('.linea-scroll')?.scrollTop ?? 0), 100)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const armar = (n: number) =>
  render(
    <ColumnaConScroll titulo="Cola">
      <div className="linea-tarjetas">
        {Array.from({ length: n }, (_, i) => (
          <article key={i} />
        ))}
      </div>
    </ColumnaConScroll>,
  )

test('si todo entra no hay aviso', () => {
  alto = 300
  armar(3)
  expect(screen.queryByRole('button')).toBeNull()
})

test('dice cuántas quedan abajo, baja al tocarlo y se esconde al llegar al final', () => {
  alto = 300
  const { container } = armar(8)
  const aviso = screen.getByRole('button', { name: 'Cola: 5 más abajo' })
  const ventana = container.querySelector('.linea-scroll') as HTMLElement
  const bajar = vi.fn()
  ventana.scrollBy = bajar as unknown as typeof ventana.scrollBy
  fireEvent.click(aviso)
  expect(bajar).toHaveBeenCalledWith(expect.objectContaining({ top: 240 }))
  ventana.scrollTop = 200
  fireEvent.scroll(ventana)
  expect(aviso).toHaveTextContent('3 más')
  ventana.scrollTop = 500
  fireEvent.scroll(ventana)
  expect(aviso).toHaveClass('al-final')
})
