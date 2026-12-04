import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filaH } from '../../test/fabricas'
import { Historial } from './Historial'

const m = vi.hoisted(() => ({ cargar: vi.fn(), descargar: vi.fn() }))

vi.mock('./datosHistorial', () => ({ cargarHistorial: m.cargar }))
vi.mock('../../domain/csv', async (original) => ({
  ...(await original<typeof import('../../domain/csv')>()),
  descargarCSV: m.descargar,
}))
vi.mock('../TablaMp', () => ({ TablaMp: (p: { fabricacionId: string }) => <p>{`mp de ${p.fabricacionId}`}</p> }))

const filas = [
  filaH({ producto: 'Lavandina', min_efectivos: 30, dia: '2026-10-15' }),
  filaH({ producto: 'Cloro', min_efectivos: 90, dia: '2026-10-15' }),
  filaH({ producto: 'Detergente', min_efectivos: 60, dia: '2026-10-20' }),
]

async function montar() {
  render(
    <MemoryRouter>
      <Historial />
    </MemoryRouter>,
  )
  await act(async () => {})
}

describe('Historial', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00-03:00'))
    m.cargar.mockReset().mockResolvedValue(filas)
    m.descargar.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('arranca con "Este mes"', async () => {
    await montar()
    expect(m.cargar).toHaveBeenCalledWith({ desde: '2026-10-01', hasta: '2026-10-31' })
    expect(screen.getAllByRole('row')).toHaveLength(4) // encabezado + 3
  })

  it('ordenar por Efectivo alterna aria-sort', async () => {
    await montar()
    const th = screen.getByRole('columnheader', { name: /Efectivo/ })
    fireEvent.click(within(th).getByRole('button'))
    expect(th).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Lavandina')
    fireEvent.click(within(th).getByRole('button'))
    expect(th).toHaveAttribute('aria-sort', 'descending')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Cloro')
  })

  it('la búsqueda filtra', async () => {
    await montar()
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'clor' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  it('exporta CSV con nombre y encabezados', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const [nombre, contenido] = m.descargar.mock.calls[0]
    expect(nombre).toBe('prodcontrol-historial-2026-10-01_2026-10-31.csv')
    expect(contenido).toMatch(/^﻿Día;Tipo;Producto;/)
  })

  it('la columna Operaria(s) muestra cada una con su cantidad y el CSV tiene una fila por participación', async () => {
    const p = (nombre: string, id: string, c: number) => ({
      empleado_id: id,
      nombre,
      desde: '2026-10-15T10:00:00Z',
      hasta: '2026-10-15T11:00:00Z',
      cantidad: c,
      unidad: 'L' as const,
      cantidad_corregida: null,
      minutos: 20,
    })
    m.cargar.mockResolvedValue([filaH({ dia: '2026-10-15', participaciones: [p('Marta', 'e1', 115), p('Ana', 'e2', 80)] })])
    await montar()
    expect(screen.getByText('Marta 115 L · Ana 80 L')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const lineas = (m.descargar.mock.calls[0][1] as string).split(/\r\n/)
    expect(lineas).toHaveLength(3)
    expect(lineas[0]).toMatch(/;Operaria;Desde;Hasta;Cantidad operaria;Unidad;Unidades \(estim\.\);Motivo cantidad 0;Minutos operaria;pH;Densidad;Viscosidad;Perfume;Visual;Liberó;Fecha liberación;Lote documento;Consumibles$/)
    expect(lineas[2]).toMatch(/;Ana;/)
    // Las columnas numéricas de la orden van vacías en la 2.ª fila: no se duplican al sumar.
    const [cab, f1, f2] = lineas.map((l) => l.split(';'))
    for (const col of ['Cantidad', 'Litros/kg', 'Unidad medida', 'Minutos efectivos', 'Minutos de pausa']) {
      expect(f2[cab.indexOf(col)]).toBe('')
    }
    expect(f1[cab.indexOf('Litros/kg')]).not.toBe('')
    expect(f1[cab.indexOf('Unidad medida')]).toBe('L')
  })

  it('muestra la columna Parámetros de liberación y exporta los datos del control aprobado, vacíos desde la 2.ª fila', async () => {
    const p = (nombre: string, id: string) => ({
      empleado_id: id,
      nombre,
      desde: '2026-10-15T10:00:00Z',
      hasta: '2026-10-15T11:00:00Z',
      cantidad: 10,
      unidad: 'L' as const,
      cantidad_corregida: null,
      minutos: 20,
    })
    const ctl = (intento: number, resultado: 'aprobado' | 'rechazado') => ({
      intento,
      resultado,
      con_parametros: true,
      viscosidad: 850,
      ph: 7.5,
      densidad: 1.03,
      perfume_ok: true,
      perfume_comentario: null,
      visual_ok: false,
      visual_comentario: 'turbio',
      observaciones: null,
      firmado_nombre: 'María',
      origen: 'panel' as const,
      created_at: '2026-10-15T12:00:00Z',
    })
    m.cargar.mockResolvedValue([
      filaH({ dia: '2026-10-15', participaciones: [p('Marta', 'e1'), p('Ana', 'e2')], controles: [ctl(1, 'rechazado'), ctl(2, 'aprobado')] }),
    ])
    await montar()
    expect(screen.getByText('Aprobado (María, 2.º intento)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const [cab, f1, f2] = (m.descargar.mock.calls[0][1] as string).split(/\r\n/).map((l) => l.split(';'))
    expect(f1[cab.indexOf('pH')]).toBe('7,5')
    expect(f1[cab.indexOf('Densidad')]).toBe('1,03')
    expect(f1[cab.indexOf('Viscosidad')]).toBe('850')
    expect(f1[cab.indexOf('Perfume')]).toBe('OK')
    expect(f1[cab.indexOf('Visual')]).toBe('No OK: turbio')
    expect(f1[cab.indexOf('Liberó')]).toBe('María')
    expect(f1[cab.indexOf('Fecha liberación')]).not.toBe('')
    for (const col of ['pH', 'Densidad', 'Viscosidad', 'Perfume', 'Visual', 'Liberó', 'Fecha liberación']) expect(f2[cab.indexOf(col)]).toBe('')
  })

  it('envasado sin tanque muestra «—» y el detalle lista lote del documento y consumibles con quién y cuándo', async () => {
    m.cargar.mockResolvedValue([
      filaH({
        entidad: 'envasado',
        estado: 'activo',
        tanque_codigo: null,
        lote_doc: 'DOC-77',
        consumibles: [
          { codigo: 'ENV-1', descripcion: 'Envase 1 L', cantidad: 100, lote: 'L-9', cargado_nombre: 'Ana', cargado_at: '2026-10-15T12:00:00Z' },
          { codigo: 'TAP-2', descripcion: 'Tapa', cantidad: 100, lote: null, cargado_nombre: null, cargado_at: null },
        ],
      }),
    ])
    await montar()
    const fila = screen.getAllByRole('row')[1]
    expect(within(fila).getAllByRole('cell')[6]).toHaveTextContent('—')
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }))
    const det = document.querySelector('.fila-detalle') as HTMLElement
    expect(within(det).getByText(/DOC-77/)).toBeInTheDocument()
    expect(within(det).getByText('ENV-1').closest('li')).toHaveTextContent(/L-9/)
    expect(within(det).getByText('ENV-1').closest('li')).toHaveTextContent(/Ana/)
    expect(within(det).getByText('TAP-2').closest('li')).toHaveTextContent('sin lote')
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar detalle' }))
    expect(document.querySelector('.fila-detalle')).toBeNull()
  })

  it('fabricación de stock muestra «Granel de stock» en el detalle', async () => {
    m.cargar.mockResolvedValue([filaH({ origen: 'stock' })])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }))
    expect(screen.getByText('Granel de stock')).toBeInTheDocument()
  })

  it('un envasado cargado a mano (sin documento ni consumibles) no ofrece «Ver detalle»', async () => {
    m.cargar.mockResolvedValue([filaH({ entidad: 'envasado', estado: 'finalizado', lote_doc: null, consumibles: [] })])
    await montar()
    expect(screen.queryByRole('button', { name: 'Ver detalle' })).toBeNull()
  })

  it('el CSV suma lote_doc y consumibles', async () => {
    m.cargar.mockResolvedValue([
      filaH({
        entidad: 'envasado',
        lote_doc: 'DOC-77',
        consumibles: [
          { codigo: 'ENV-1', descripcion: 'x', cantidad: 1, lote: 'L-9', cargado_nombre: null, cargado_at: null },
          { codigo: 'TAP-2', descripcion: 'y', cantidad: 1, lote: null, cargado_nombre: null, cargado_at: null },
        ],
      }),
    ])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const [cab, f1] = (m.descargar.mock.calls[0][1] as string).split('\r\n')
    expect(cab).toMatch(/;Lote documento;Consumibles$/)
    // el texto de consumibles lleva «;» y por eso sale entrecomillado
    expect(f1).toMatch(/;DOC-77;"ENV-1: L-9; TAP-2: —"$/)
  })

  it('el botón Ver MP de una fabricación despliega la tabla de MP debajo de la fila y se puede ocultar', async () => {
    await montar()
    const filaFab = screen.getAllByRole('row')[1]
    fireEvent.click(within(filaFab).getByRole('button', { name: 'Ver MP' }))
    expect(screen.getByText(`mp de ${filas[0].id}`)).toBeInTheDocument()
    fireEvent.click(within(filaFab).getByRole('button', { name: 'Ocultar MP' }))
    expect(screen.queryByText(`mp de ${filas[0].id}`)).not.toBeInTheDocument()
  })

  it('en la vista Mes, elegir un día muestra la tabla de ese día', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Mes' }))
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /^2026-10-15/ })))
    expect(m.cargar).toHaveBeenLastCalledWith({ desde: '2026-10-15', hasta: '2026-10-15' })
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('muestra quién registró por la operaria', async () => {
    m.cargar.mockResolvedValue([filaH({ producto: 'Lavandina', registro: 'Marta Sol', dia: '2026-10-15' }), filaH({ producto: 'Cloro', dia: '2026-10-15' })])
    await montar()
    expect(screen.getAllByText('registró: Marta Sol')).toHaveLength(1)
    expect(screen.queryByText(/registró: null/)).not.toBeInTheDocument()
  })

  describe('fraccionado: unidades estimadas', () => {
    const frac = (litros_equiv: number | null) =>
      filaH({
        entidad: 'fraccionado',
        estado: 'finalizado',
        dia: '2026-10-15',
        presentacion: '3u',
        cantidad: 10,
        litros: null,
        litros_equiv,
        participaciones: [
          { empleado_id: 'e1', nombre: 'Marta', desde: '2026-10-15T10:00:00Z', hasta: '2026-10-15T11:00:00Z', cantidad: 30, unidad: 'kg' as const, cantidad_corregida: null, minutos: 20 },
        ],
      })

    it('la tabla muestra «≈ 10 u» y el CSV trae «Unidades (estim.)» = 10', async () => {
      m.cargar.mockResolvedValue([frac(3)])
      await montar()
      expect(screen.getByText('Marta 30 kg ≈ 10 u')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      const [cab, f1] = (m.descargar.mock.calls[0][1] as string).split(/\r\n/).map((l) => l.split(';'))
      expect(f1[cab.indexOf('Unidades (estim.)')]).toBe('10')
    })

    it('sin peso: solo «30 kg» y la columna del CSV vacía', async () => {
      m.cargar.mockResolvedValue([frac(null)])
      await montar()
      expect(screen.getByText('Marta 30 kg')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      const [cab, f1] = (m.descargar.mock.calls[0][1] as string).split(/\r\n/).map((l) => l.split(';'))
      expect(f1[cab.indexOf('Unidades (estim.)')]).toBe('')
    })
  })
})
