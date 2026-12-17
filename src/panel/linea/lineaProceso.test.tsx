import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { agruparFlujo, type FilaFlujo } from '../../domain/flujo'
import { resumenDia } from '../../domain/flujoDia'
import { estacionesDe } from '../../domain/linea'
import { LineaProceso } from './LineaProceso'

afterEach(cleanup)

const animate = vi.fn()
beforeEach(() => {
  animate.mockClear()
  HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate']
})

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

test('cuatro estaciones y columnas en orden: Terminadas hoy no va en la línea', () => {
  armar([])
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    expect.stringContaining('1 · Cola'),
    expect.stringContaining('2 · Tanques'),
    expect.stringContaining('3 · Envasado'),
    expect.stringContaining('4 · Fraccionado'),
  ])
  for (const nombre of ['Cola', 'Tanques', 'Envasado', 'Fraccionado']) {
    expect(screen.getByRole('region', { name: nombre })).toBeInTheDocument()
  }
  expect(screen.queryByRole('region', { name: 'Terminadas hoy', hidden: true })).toBeNull()
  expect(screen.queryByText(/Terminadas hoy/)).toBeNull()
})

test('la fabricación lista va a Envasado; en Tanques queda lo que se fabrica', () => {
  armar([fila({ estado: 'fabricando' }), fila({ estado: 'para_envasar' })])
  expect(within(screen.getByRole('region', { name: 'Tanques' })).getAllByRole('article')).toHaveLength(1)
  expect(within(screen.getByRole('region', { name: 'Envasado' })).getAllByRole('article')).toHaveLength(1)
})

test('con límite muestra las primeras y cuántas más', () => {
  armar(Array.from({ length: 9 }, () => fila()), { limite: 6 })
  expect(within(screen.getByRole('region', { name: 'Cola' })).getAllByRole('article')).toHaveLength(6)
  expect(screen.getByText('+3 más')).toBeInTheDocument()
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
  expect(css).toMatch(/\.estacion\.en-marcha \.estacion-n \{[^}]*animation: respirar-anillo/)
  // mantiene el anillo de 2px y respira solo el halo
  expect(css).toMatch(/@keyframes respirar-anillo \{[^@]*0 0 0 2px var\(--etapa-tinta\)/)
  const reducido = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
  expect(reducido).toMatch(/\.estacion-n/)
})

test('el «+N más» queda fuera de la lista de tarjetas (en la TV la lista se recorta, el aviso no)', () => {
  armar(Array.from({ length: 9 }, () => fila()), { limite: 6 })
  const mas = screen.getByText('+3 más')
  expect(mas.closest('.linea-tarjetas')).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Cola' })).getAllByRole('article')[0].closest('.linea-tarjetas')).not.toBeNull()
})

test('CSS: Monitor recorta solo la lista, la línea deja lugar a la lengüeta y la franja de pausa tiene su fila', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const monitor = readFileSync(resolve(__dirname, '../estilos/monitor.css'), 'utf8')
  const linea = readFileSync(resolve(__dirname, '../estilos/linea.css'), 'utf8')
  expect(monitor).toMatch(/\.monitor \.linea-tarjetas \{[^}]*min-height: 0;[^}]*overflow: hidden/)
  expect(monitor).toMatch(/\.monitor:has\(> \.franja-pausa\) \{[^}]*grid-template-rows: auto auto minmax\(0, 1fr\)/)
  expect(linea).toMatch(/\.linea:has\(~ \.terminadas\) \{[^}]*margin-right: 30px/)
})

test('cada columna tiene su título como encabezado para el lector de pantalla', () => {
  armar([])
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Cola', 'Tanques', 'Envasado', 'Fraccionado'])
})

test('los números no saltan al cargar, sí cuando cambia la cantidad ya cargada', () => {
  const props = (filas: FilaFlujo[], cargado: boolean) => ({
    estaciones: estacionesDe(agruparFlujo(filas), resumenDia(filas)),
    tarjeta,
    cargado,
  })
  const { rerender } = render(<LineaProceso {...props([], false)} />)
  const tres = [fila(), fila(), fila()]
  rerender(<LineaProceso {...props(tres, true)} />)
  expect(animate).not.toHaveBeenCalled()
  rerender(<LineaProceso {...props([...tres, fila()], true)} />)
  expect(animate).toHaveBeenCalled()
})

test('CSS: lengüeta de Terminadas con su color, Monitor en cuatro columnas sin fila de estaciones y Tanques con el mismo gap', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const monitor = readFileSync(resolve(__dirname, '../estilos/monitor.css'), 'utf8')
  const linea = readFileSync(resolve(__dirname, '../estilos/linea.css'), 'utf8')
  expect(linea).toMatch(/\.terminadas \{[^}]*--etapa-tinta: var\(--etapa-terminada-tinta\)[^}]*position: fixed/)
  expect(monitor).toMatch(/\.monitor \.linea \{[^}]*--linea-grilla: minmax\(0, 1fr\) minmax\(0, 1\.5fr\) minmax\(0, 1\.5fr\) minmax\(0, 1fr\);[^}]*grid-template-rows: minmax\(0, 1fr\)/)
  expect(monitor).toMatch(/\.monitor \.col-tanques \.linea-tarjetas \{[^}]*gap: 0\.8vh/)
})
