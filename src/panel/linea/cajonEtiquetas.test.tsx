import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { resumenEtiquetas, type Etiquetado } from '../../domain/etiquetado'
import { BotonEtiquetas, CajonEtiquetas } from './CajonEtiquetas'

afterEach(cleanup)

const et = (o: Partial<Etiquetado>): Etiquetado =>
  ({
    id: 'e', estado: 'cola', origen_entidad: 'envasado', origen_id: 'o', etiqueta: 'Frente', producto: 'Lavandina', color: null,
    presentacion: '1 L', lote: 'L-1', cantidad: 100, hecho: 0, inicio: null, fin: null, created_at: '2026-12-18T12:00:00Z',
    min_efectivos: null, corriendo: false, operarias: [], asignadas: [], participaciones: [], ...o,
  }) as Etiquetado

const lista = [
  et({ id: 'a', estado: 'activo', origen_id: 'oa', producto: 'Lavandina', hecho: 40, cantidad: 100, min_efectivos: 80, corriendo: true,
    operarias: [{ empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-12-18T12:00:00Z' }] }),
  et({ id: 'b', estado: 'cola', origen_id: 'ob', producto: 'Detergente', cantidad: 50 }),
  et({ id: 'c', estado: 'finalizado', origen_id: 'oc', producto: 'Suavizante', hecho: 120, cantidad: 120, min_efectivos: 60,
    fin: '2026-12-18T15:00:00Z',
    participaciones: [{ empleado_id: 'E2', nombre: 'Ana Gil', desde: '', hasta: '', cantidad: 120, unidad: 'u', cantidad_corregida: null, minutos: 60 }] }),
]
const resumen = resumenEtiquetas(lista, '2026-12-18')

test('el botón muestra el globo con los pendientes y no lo muestra en cero', () => {
  const { rerender } = render(<BotonEtiquetas pendientes={3} enCurso={false} abierto={false} onAlternar={() => {}} />)
  expect(screen.getByText('3')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Etiquetado/ })).toHaveAttribute('aria-expanded', 'false')
  rerender(<BotonEtiquetas pendientes={0} enCurso abierto onAlternar={() => {}} />)
  expect(screen.queryByText('0')).toBeNull()
})

test('el botón alterna el cajón', () => {
  const onAlternar = vi.fn()
  render(<BotonEtiquetas pendientes={1} enCurso={false} abierto={false} onAlternar={onAlternar} />)
  fireEvent.click(screen.getByRole('button', { name: /Etiquetado/ }))
  expect(onAlternar).toHaveBeenCalledTimes(1)
})

test('muestra los tres bloques con sus filas y columnas', () => {
  render(<CajonEtiquetas resumen={resumen} abierta onAbrir={() => {}} onCerrar={() => {}} />)
  const curso = screen.getByRole('region', { name: 'Etiquetado: En curso' })
  expect(within(curso).getByText('Lavandina')).toBeInTheDocument()
  expect(within(curso).getByText('Laura Paz')).toBeInTheDocument()
  expect(within(curso).getByText('1 h 20 min')).toBeInTheDocument()
  expect(within(curso).getByText('40 / 100')).toBeInTheDocument()
  const pend = screen.getByRole('region', { name: 'Etiquetado: Pendientes' })
  expect(within(pend).getByText('Detergente')).toBeInTheDocument()
  expect(within(pend).getByText(/50 u/)).toBeInTheDocument()
  const hoy = screen.getByRole('region', { name: 'Etiquetado: Terminadas hoy' })
  expect(within(hoy).getByText('Suavizante')).toBeInTheDocument()
  expect(within(hoy).getByText('Ana Gil')).toBeInTheDocument()
  expect(within(hoy).getByText('120 u/h')).toBeInTheDocument()
})

test('un bloque vacío dice que no hay nada', () => {
  render(<CajonEtiquetas resumen={resumenEtiquetas([], '2026-12-18')} abierta onAbrir={() => {}} onCerrar={() => {}} />)
  expect(screen.getAllByText(/^Nada/).length).toBe(3)
})

test('tocar una fila abre ese etiquetado', () => {
  const onAbrir = vi.fn()
  render(<CajonEtiquetas resumen={resumen} abierta onAbrir={onAbrir} onCerrar={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /Detergente/ }))
  expect(onAbrir).toHaveBeenCalledWith(expect.objectContaining({ id: 'b', origen_id: 'ob' }))
})

test('Escape y el clic afuera cierran; cerrado no escucha', () => {
  const onCerrar = vi.fn()
  const { rerender } = render(<CajonEtiquetas resumen={resumen} abierta={false} onAbrir={() => {}} onCerrar={onCerrar} />)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(onCerrar).not.toHaveBeenCalled()
  rerender(<CajonEtiquetas resumen={resumen} abierta onAbrir={() => {}} onCerrar={onCerrar} />)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(onCerrar).toHaveBeenCalledTimes(1)
  fireEvent.pointerDown(document.body)
  expect(onCerrar).toHaveBeenCalledTimes(2)
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Etiquetado: En curso' }))
  expect(onCerrar).toHaveBeenCalledTimes(2)
})

test('sin etiqueta propia (062) la fila no repite producto ni presentación', () => {
  const sinEtiqueta = et({ id: 'x', origen_id: 'ox', producto: 'Lavandina', presentacion: '5L', etiqueta: 'Lavandina · 5L' })
  render(<CajonEtiquetas resumen={resumenEtiquetas([sinEtiqueta], '2026-12-18')} abierta onAbrir={() => {}} onCerrar={() => {}} />)
  const fila = within(screen.getByRole('region', { name: 'Etiquetado: Pendientes' })).getByRole('button', { name: /Lavandina/ })
  expect(fila.textContent?.match(/5L/g)).toHaveLength(1)
  expect(fila.textContent?.match(/Lavandina/g)).toHaveLength(1)
})
