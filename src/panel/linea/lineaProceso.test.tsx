import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { agruparFlujo, type FilaFlujo } from '../../domain/flujo'
import { resumenDia } from '../../domain/flujoDia'
import { estacionesDe } from '../../domain/linea'
import { LineaProceso } from './LineaProceso'

afterEach(cleanup)

let n = 0
const fila = (over: Partial<FilaFlujo> = {}) => {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `o${n}`,
    estado: 'cola',
    corriendo: false,
    litros: 100,
    cantidad: null,
    origen: null,
    fabricacion_id: null,
    operarias: [],
    fin: null,
    min_efectivos: null,
    created_at: `2026-11-30T10:${String(n % 60).padStart(2, '0')}:00Z`,
    ...over,
  } as FilaFlujo
}
const tarjeta = (f: FilaFlujo) => <article key={f.id} aria-label={f.id} />
const armar = (filas: FilaFlujo[], extra: Partial<Parameters<typeof LineaProceso>[0]> = {}) =>
  render(<LineaProceso estaciones={estacionesDe(agruparFlujo(filas), resumenDia(filas))} tarjeta={tarjeta} {...extra} />)

test('cinco estaciones y columnas en orden', () => {
  armar([])
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    expect.stringContaining('1 · Cola'),
    expect.stringContaining('2 · Tanques'),
    expect.stringContaining('3 · Envasado'),
    expect.stringContaining('4 · Fraccionado'),
    expect.stringContaining('5 · Terminadas hoy'),
  ])
  for (const nombre of ['Cola', 'Tanques', 'Envasado', 'Fraccionado', 'Terminadas hoy']) {
    expect(screen.getByRole('region', { name: nombre })).toBeInTheDocument()
  }
})

test('tanques muestra sus subgrupos', () => {
  armar([fila({ estado: 'fabricando' }), fila({ estado: 'para_envasar' })])
  const t = screen.getByRole('region', { name: 'Tanques' })
  expect(within(t).getByRole('region', { name: 'Fabricando' })).toHaveTextContent('Fabricando · 1')
  expect(within(t).getByRole('region', { name: 'Listas para envasar' })).toHaveTextContent('Listas para envasar · 1')
})

test('con límite muestra las primeras y cuántas más', () => {
  armar(Array.from({ length: 9 }, () => fila()), { limite: 6 })
  expect(within(screen.getByRole('region', { name: 'Cola' })).getAllByRole('article')).toHaveLength(6)
  expect(screen.getByText('+3 más')).toBeInTheDocument()
})

test('en Tanques el límite es por subgrupo, cada uno con su «+N más»', () => {
  armar([...Array.from({ length: 8 }, () => fila({ estado: 'fabricando' })), ...Array.from({ length: 3 }, () => fila({ estado: 'para_envasar' }))], {
    limite: 6,
  })
  const fab = screen.getByRole('region', { name: 'Fabricando' })
  const listas = screen.getByRole('region', { name: 'Listas para envasar' })
  expect(within(fab).getAllByRole('article')).toHaveLength(6)
  expect(within(fab).getByText('+2 más')).toBeInTheDocument()
  expect(within(listas).getAllByRole('article')).toHaveLength(3)
  expect(within(listas).queryByText(/más$/)).toBeNull()
})

test('Terminadas dice si se abre o se cierra, con texto', () => {
  armar([], { terminadas: { abierta: false, onAlternar: () => {} } })
  expect(screen.getByRole('button', { name: /Terminadas hoy/ })).toHaveTextContent('ver lista')
})

test('sin terminadas, la estación 5 no es botón', () => {
  armar([])
  expect(screen.queryByRole('button', { name: /Terminadas hoy/ })).toBeNull()
  expect(screen.getByText('0 L · 0 u')).toBeInTheDocument()
})

test('con terminadas, el botón alterna y muestra las terminadas', () => {
  const onAlternar = vi.fn()
  const hecha = fila({ estado: 'finalizada', fin: '2026-11-30T15:00:00Z' })
  const { unmount } = armar([hecha], { terminadas: { abierta: false, onAlternar } })
  const boton = screen.getByRole('button', { name: /Terminadas hoy/ })
  expect(boton).toHaveAttribute('aria-expanded', 'false')
  expect(boton).toHaveAttribute('aria-controls', 'terminadas-hoy')
  expect(within(screen.getByRole('region', { name: 'Terminadas hoy', hidden: true })).queryAllByRole('article', { hidden: true })).toHaveLength(0)
  fireEvent.click(boton)
  expect(onAlternar).toHaveBeenCalledTimes(1)
  unmount()
  const v = armar([hecha], { terminadas: { abierta: true, onAlternar } })
  expect(within(screen.getByRole('region', { name: 'Terminadas hoy' })).getAllByRole('article')).toHaveLength(1)
  v.unmount()
  armar([], { terminadas: { abierta: true, onAlternar } })
  expect(screen.getByText('Todavía no terminó nada hoy.')).toBeInTheDocument()
})

test('estación en marcha lleva el anillo', () => {
  armar([fila({ estado: 'fabricando', corriendo: true })])
  const [cola, tanques] = screen.getAllByRole('listitem')
  expect(tanques).toHaveClass('en-marcha')
  expect(cola).not.toHaveClass('en-marcha')
})

test('el anillo respira y con movimiento reducido queda quieto', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const css = readFileSync(resolve(__dirname, '../../ui/movimiento.css'), 'utf8')
  expect(css).toMatch(/\.estacion\.en-marcha \.estacion-n \{[^}]*animation: respirar/)
  const reducido = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
  expect(reducido).toMatch(/\.estacion-n/)
})

test('el «+N más» queda fuera de la lista de tarjetas (en la TV la lista se recorta, el aviso no)', () => {
  armar(Array.from({ length: 9 }, () => fila()), { limite: 6 })
  const mas = screen.getByText('+3 más')
  expect(mas.closest('.linea-tarjetas')).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Cola' })).getAllByRole('article')[0].closest('.linea-tarjetas')).not.toBeNull()
})

test('CSS: Monitor recorta solo la lista, Terminadas abierta se ensancha y la franja de pausa tiene su fila', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const monitor = readFileSync(resolve(__dirname, '../estilos/monitor.css'), 'utf8')
  const linea = readFileSync(resolve(__dirname, '../estilos/linea.css'), 'utf8')
  expect(monitor).toMatch(/\.monitor \.linea-tarjetas \{[^}]*min-height: 0;[^}]*overflow: hidden/)
  expect(monitor).toMatch(/\.monitor:has\(> \.franja-pausa\) \{[^}]*grid-template-rows: auto auto minmax\(0, 1fr\)/)
  expect(linea).toMatch(/\.linea:has\(\.col-terminadas\.abierta\) \{[^}]*--linea-grilla/)
})
