import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { agruparFlujo, type FilaFlujo } from '../../domain/flujo'
import { resumenDia } from '../../domain/flujoDia'
import { estacionesDe, type Estacion } from '../../domain/linea'
import { CajonTerminadas } from './CajonTerminadas'

afterEach(cleanup)

const hecha = {
  entidad: 'fabricacion',
  id: 'h1',
  estado: 'finalizada',
  corriendo: false,
  litros: 100,
  cantidad: null,
  origen: null,
  fabricacion_id: null,
  operarias: [],
  fin: '2026-11-30T15:00:00Z',
  min_efectivos: null,
  created_at: '2026-11-30T10:00:00Z',
} as unknown as FilaFlujo
const estacion = (filas: FilaFlujo[]) => estacionesDe(agruparFlujo(filas), resumenDia(filas)).find((e) => e.id === 'terminadas') as Estacion
const tarjeta = (f: FilaFlujo) => <article key={f.id} aria-label={f.id} />
const armar = (filas: FilaFlujo[], abierta: boolean, onAlternar = () => {}) =>
  render(<CajonTerminadas estacion={estacion(filas)} tarjeta={tarjeta} abierta={abierta} onAlternar={onAlternar} />)

test('la lengüeta se anuncia con la cantidad y los totales, y alterna el cajón', () => {
  const onAlternar = vi.fn()
  armar([], false, onAlternar)
  const boton = screen.getByRole('button', { name: 'Terminadas hoy: 0 órdenes, 0 L · 0 u' })
  expect(boton).toHaveAttribute('aria-expanded', 'false')
  expect(boton).toHaveAttribute('aria-controls', 'terminadas-hoy')
  fireEvent.click(boton)
  expect(onAlternar).toHaveBeenCalledTimes(1)
})

test('cerrado no dibuja tarjetas; abierto muestra las terminadas o el aviso de vacío', () => {
  const v = armar([hecha], false)
  expect(within(screen.getByRole('region', { name: 'Terminadas hoy', hidden: true })).queryAllByRole('article', { hidden: true })).toHaveLength(0)
  v.unmount()
  const w = armar([hecha], true)
  expect(within(screen.getByRole('region', { name: 'Terminadas hoy' })).getAllByRole('article')).toHaveLength(1)
  w.unmount()
  armar([], true)
  expect(screen.getByText('Todavía no terminó nada hoy.')).toBeInTheDocument()
})

test('al abrir el foco va al cajón y al cerrarlo vuelve a la lengüeta', () => {
  const props = (abierta: boolean) => ({ estacion: estacion([]), tarjeta, abierta, onAlternar: () => {} })
  const { rerender } = render(<CajonTerminadas {...props(false)} />)
  const boton = screen.getByRole('button', { name: /^Terminadas hoy/ })
  boton.focus()
  rerender(<CajonTerminadas {...props(true)} />)
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Terminadas hoy' }))
  rerender(<CajonTerminadas {...props(false)} />)
  expect(document.activeElement).toBe(boton)
})
