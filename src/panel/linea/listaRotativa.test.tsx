import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ListaRotativa, SEGUNDOS_POR_PAGINA } from './ListaRotativa'

// jsdom no mide: cada elemento de la lista mide 100 y la ventana, `ventana`.
let ventana = 0
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => ventana)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => 100)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return [...(this.parentElement?.children ?? [])].indexOf(this) * 100
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const armar = (n: number) => (
  <ListaRotativa titulo="Cola">
    {Array.from({ length: n }, (_, i) => (
      <article key={i}>{`t${i + 1}`}</article>
    ))}
  </ListaRotativa>
)
const aLaVista = () => screen.getAllByRole('article').filter((a) => !a.closest('.fuera')).map((a) => a.textContent)
const pasar = () => act(() => void vi.advanceTimersByTime(SEGUNDOS_POR_PAGINA * 1000))

test('si todo entra muestra la cantidad y no rota', () => {
  ventana = 300
  render(armar(3))
  expect(screen.getByRole('heading', { name: 'Cola' })).toBeInTheDocument()
  expect(screen.getByText('3')).toBeInTheDocument()
  pasar()
  expect(aLaVista()).toEqual(['t1', 't2', 't3'])
})

test('si no entra pasa de página sola, dice cuáles se ven y vuelve a empezar', () => {
  ventana = 200
  render(armar(5))
  expect(aLaVista()).toEqual(['t1', 't2'])
  expect(screen.getByText('1–2 de 5')).toBeInTheDocument()
  pasar()
  expect(aLaVista()).toEqual(['t3', 't4'])
  pasar()
  expect(aLaVista()).toEqual(['t5'])
  expect(screen.getByText('5 de 5')).toBeInTheDocument()
  pasar()
  expect(aLaVista()).toEqual(['t1', 't2'])
})

test('si se van tarjetas y la página ya no existe, muestra la última que hay', () => {
  ventana = 200
  const v = render(armar(5))
  pasar()
  pasar()
  v.rerender(armar(3))
  expect(aLaVista()).toEqual(['t3'])
  v.rerender(armar(2))
  expect(aLaVista()).toEqual(['t1', 't2'])
})
