import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filaH } from '../../test/fabricas'
import { Kpis } from './Kpis'

const m = vi.hoisted(() => ({ descargar: vi.fn(), extra: [] as unknown[], polvo: [] as unknown[], etiq: [] as unknown[], pedidos: [] as { desde: string; hasta: string }[], falla: false }))

const env = (over = {}) =>
  filaH({ entidad: 'envasado', estado: 'finalizado', presentacion: '5L', litros_equiv: 5, cantidad: 100, litros: 500, ...over })

const tramo = (empleado_id: string, nombre: string, desde: string, cantidad: number, minutos: number) => ({
  empleado_id,
  nombre,
  desde,
  hasta: desde,
  cantidad,
  unidad: 'L' as const,
  cantidad_corregida: null,
  minutos,
})

vi.mock('../historial/datosHistorial', () => ({
  cargarHistorial: (r: { desde: string; hasta: string }) => {
    m.pedidos.push(r)
    if (m.falla && r.desde === '2026-09-01') return Promise.reject(new Error('sin conexión'))
    return Promise.resolve([
      ...((r.desde === '2026-05-01' || r.desde === '2026-09-01') && r.hasta >= '2026-09-10'
        ? [filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-09-10T12:00:00Z', 600, 60), tramo('B', 'Bea', '2026-09-10T12:00:00Z', 600, 60)] })]
        : []),
      ...((r.desde === '2026-05-01' || r.desde === '2026-09-01') && r.hasta >= '2026-10-10'
        ? [filaH({ entidad: 'fraccionado', participaciones: [tramo('A', 'Ana', '2026-10-10T12:00:00Z', 900, 60), tramo('B', 'Bea', '2026-10-10T12:00:00Z', 300, 60)] })]
        : []),
      ...(r.desde <= '2026-09-01' ? (m.extra as ReturnType<typeof filaH>[]) : []),
      ...(m.polvo as ReturnType<typeof filaH>[]),
      ...(m.etiq as ReturnType<typeof filaH>[]),
      env({ operaria_1: 'E1', operaria_1_nombre: 'Laura Paz', cantidad: 50 }),
      env({ operaria_1: 'E2', operaria_1_nombre: 'Rosa Díaz', cantidad: 200 }),
      filaH({ producto: 'Lavandina', litros: 1000, min_efectivos: 103 }),
    ])
  },
  cargarEstandares: () =>
    Promise.resolve([{ entidad: 'fabricacion', clave: 'Lavandina', velocidad: 12, muestras: 3, litros_hora_std: 900 }]),
}))
vi.mock('../../domain/csv', async (original) => ({
  ...(await original<typeof import('../../domain/csv')>()),
  descargarCSV: m.descargar,
}))

async function montar() {
  render(<Kpis />)
  await act(async () => {})
}

describe('KPIs', () => {
  beforeEach(() => {
    m.extra = []
    m.polvo = []
    m.etiq = []
    m.pedidos = []
    m.falla = false
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00-03:00'))
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('ranking con medalla para la que más envasó', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Ranking' }))
    const filas = screen.getAllByRole('row')
    expect(filas[1]).toHaveTextContent('🥇')
    expect(filas[1]).toHaveTextContent('Rosa Díaz')
  })

  it('tiempos vs. estándar marca en rojo un desvío alto', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Tiempos vs. estándar' }))
    const celda = within(screen.getByRole('row', { name: /Lavandina/ })).getByText('35 %')
    expect(celda).toHaveClass('desvio-alto')
  })

  it('Productividad: fabricación por tiempo efectivo por fabricación, en h:mm (064)', async () => {
    m.extra = [
      filaH({
        min_efectivos: 180,
        participaciones: [
          { empleado_id: 'A', nombre: 'Ana', desde: '2026-10-12T12:00:00Z', hasta: '2026-10-12T14:30:00Z', cantidad: null, unidad: null, cantidad_corregida: null, minutos: 150 },
        ],
      }),
    ]
    await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Productividad' })))
    const grupo = screen.getByRole('region', { name: 'Fabricación · Lavandina' })
    expect(grupo).toHaveTextContent('por fabricación')
    expect(within(grupo).getByRole('row', { name: /^Ana/ })).toHaveTextContent('2:30 h')
    expect(within(grupo).getByRole('row', { name: /^Equipo/ })).toHaveTextContent('3:00 h')
    // tarda menos que el equipo: verde
    expect(within(within(grupo).getByRole('row', { name: /^Ana/ })).getByText(/\+20 %/)).toHaveClass('prod-sube')
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const [, csv] = m.descargar.mock.calls.at(-1)!
    expect(csv).toContain('Fabricación · Lavandina;por fabricación;Ana;;;;;;150;180;20')
    m.extra = []
  })

  it('Productividad: 6 meses hasta el del rango, por operaria en la misma producción, con flecha y vs. equipo', async () => {
    await montar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Productividad' })))
    const grupo = screen.getByRole('region', { name: 'Fraccionado · Lavandina' })
    const cabeceras = within(grupo).getAllByRole('columnheader').map((c) => c.textContent)
    expect(cabeceras).toEqual(['Operaria', 'Tendencia', 'may 26', 'jun 26', 'jul 26', 'ago 26', 'sep 26', 'oct 26', 'vs. equipo'])
    const ana = within(grupo).getByRole('row', { name: /^Ana/ })
    expect(ana).toHaveTextContent('900')
    // +50 % contra septiembre y +50 % contra el equipo de octubre
    const subas = within(ana).getAllByText(/\+50 %/)
    expect(subas).toHaveLength(2)
    for (const e of subas) expect(e).toHaveClass('prod-sube')
    const bea = within(grupo).getByRole('row', { name: /^Bea/ })
    expect(within(bea).getAllByText(/-50 %/)[0]).toHaveClass('prod-baja')
    expect(within(grupo).getByRole('row', { name: /^Equipo/ })).toHaveTextContent('600')
    expect(within(ana).getByRole('img', { name: 'Tendencia de Ana: 600 → 900' })).toBeInTheDocument()

    // arriba: el resumen y cada operaria contra el equipo
    const resumen = screen.getByRole('group', { name: 'Resumen' })
    expect(resumen).toHaveTextContent('Horas medidas · oct 26')
    expect(resumen).toHaveTextContent('Más rápida que el equipo')
    expect(resumen).toHaveTextContent('Ana')
    const ranking = screen.getByRole('region', { name: 'Cada operaria contra el equipo · oct 26' })
    expect(within(ranking).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ana+50 %', 'Bea−50 %'])

    fireEvent.change(screen.getByLabelText('Buscar operaria o producto'), { target: { value: 'bea' } })
    expect(within(screen.getByRole('region', { name: 'Fraccionado · Lavandina' })).queryByRole('row', { name: /^Ana/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const [nombre, csv] = m.descargar.mock.calls.at(-1)!
    expect(nombre).toBe('prodcontrol-kpis-productividad-2026-10-01_2026-10-31.csv')
    expect(csv).toContain('Fraccionado · Lavandina;L/h;Ana;;;;;600;900;600;50')
  })

  describe('etiquetado', () => {
    beforeEach(() => {
      m.etiq = [
        filaH({
          entidad: 'etiquetado',
          estado: 'finalizado',
          litros: null,
          cantidad: 200,
          min_efectivos: 120,
          participaciones: [
            { empleado_id: 'A', nombre: 'Ana', desde: '2026-10-10T12:00:00Z', hasta: '2026-10-10T14:00:00Z', cantidad: 200, unidad: 'u', cantidad_corregida: null, minutos: 120 },
          ],
        }),
        filaH({
          entidad: 'etiquetado',
          estado: 'cancelado',
          litros: null,
          participaciones: [
            { empleado_id: 'B', nombre: 'Bea', desde: '2026-10-11T12:00:00Z', hasta: '2026-10-11T14:00:00Z', cantidad: 900, unidad: 'u', cantidad_corregida: null, minutos: 120 },
          ],
        }),
      ]
    })
    it('Operaciones: resumen del etiquetado y tabla por categoría con horas, unidades y u/h', async () => {
      await montar()
      const valor = (c: string) => within(screen.getByRole('row', { name: new RegExp(`^${c}`) })).getAllByRole('cell')[1].textContent
      expect(valor('Etiquetados terminados')).toBe('1')
      expect(valor('Unidades etiquetadas')).toBe('200')
      expect(valor('Horas de etiquetado')).toBe('2')
      expect(valor('Fraccionados terminados')).toBe('0')

      const tabla = screen.getByRole('table', { name: 'Tiempo por categoría' })
      const filas = within(tabla).getAllByRole('row').map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent))
      expect(filas).toEqual([
        ['Categoría', 'Horas', 'Unidades', 'u/h'],
        ['Etiquetado solo', '2', '200', '100'],
        ['Envasado + etiquetado', '0', '0', '—'],
        ['Fraccionado + etiquetado', '0', '0', '—'],
        ['Envasado solo', '0', '0', '—'],
        ['Fraccionado solo', '0', '0', '—'],
      ])
    })
    it('Productividad lista el grupo «Etiquetado» en u/h y se puede filtrar', async () => {
      await montar()
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Productividad' })))
      const grupo = screen.getByRole('region', { name: 'Etiquetado' })
      expect(grupo).toHaveTextContent('u/h')
      expect(within(grupo).getByRole('row', { name: /^Ana/ })).toHaveTextContent('100')
      expect(within(grupo).queryByRole('row', { name: /^Bea/ })).toBeNull()
      fireEvent.change(screen.getByLabelText('Producción'), { target: { value: 'etiquetado' } })
      expect(screen.getAllByRole('region').filter((r) => r.classList.contains('prod-grupo')).map((r) => r.getAttribute('aria-label'))).toEqual(['Etiquetado'])
    })
  })

  it('exporta la pestaña Productos', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Productos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(m.descargar.mock.calls[0][0]).toBe('prodcontrol-kpis-productos-2026-10-01_2026-10-31.csv')
  })
  describe('litros y kilos', () => {
    beforeEach(() => {
      m.polvo = [
        filaH({ producto: 'Cloro-test', producto_tipo: 'polvo', litros: 200, min_efectivos: 100 }),
        env({ producto: 'Cloro-test', producto_tipo: 'polvo', presentacion: '3u', litros_equiv: 0.6, cantidad: 10, litros: 6 }),
      ]
    })
    it('las tarjetas separan litros y kilos fabricados', async () => {
      await montar()
      const tarjetas = screen.getAllByRole('term').map((t) => t.textContent)
      expect(tarjetas).toContain('litros fabricados')
      expect(tarjetas).toContain('kilos fabricados')
    })
    it('el resumen lista litros y kilos por separado', async () => {
      await montar()
      fireEvent.click(screen.getByRole('button', { name: 'Operaciones' }))
      for (const c of ['Litros fabricados', 'Kilos fabricados', 'Unidades envasadas', 'Litros envasados', 'Kilos envasados', 'Kilos fraccionados'])
        expect(screen.getByRole('row', { name: new RegExp(`^${c}`) })).toBeInTheDocument()
      expect(within(screen.getByRole('row', { name: /^Kilos fabricados/ })).getAllByRole('cell')[1].textContent).toBe('200')
      expect(within(screen.getByRole('row', { name: /^Kilos envasados/ })).getAllByRole('cell')[1].textContent).toBe('6')
    })
    it('productos muestra la unidad de cada fila y el CSV la exporta', async () => {
      await montar()
      fireEvent.click(screen.getByRole('button', { name: 'Productos' }))
      expect(screen.getByRole('row', { name: /^Cloro-test/ })).toHaveTextContent('kg')
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      const csv = m.descargar.mock.calls.at(-1)![1] as string
      expect(csv.slice(0, csv.search(/[\r\n]/))).toContain('Unidad')
      expect(csv).toMatch(/Cloro-test;3u;1;10;6;kg;/)
    })
    it('tiempos vs. estándar rotula kg/h o L/h', async () => {
      await montar()
      fireEvent.click(screen.getByRole('button', { name: 'Tiempos vs. estándar' }))
      expect(screen.getByRole('row', { name: /^Cloro-test/ })).toHaveTextContent('120 kg/h')
      expect(screen.getByRole('row', { name: /^Lavandina/ })).toHaveTextContent('L/h')
    })
  })

  describe('Productividad · Comparar', () => {
    const abrir = async () => {
      await montar()
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Productividad' })))
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Comparar' })))
    }
    const fecha = (etiqueta: string, v: string) =>
      act(async () => void fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: v } }))
    const periodoA = async () => {
      await fecha('Período A · desde', '2026-09-01')
      await fecha('Período A · hasta', '2026-10-31')
    }

    it('Mes a mes sigue y Comparar se elige al lado', async () => {
      await montar()
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Productividad' })))
      expect(screen.getByRole('button', { name: 'Mes a mes' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('region', { name: 'Fraccionado · Lavandina' })).toBeInTheDocument()
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Comparar' })))
      expect(screen.getByRole('button', { name: 'Comparar' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByLabelText('Período A · desde')).toBeInTheDocument()
      expect(screen.queryByLabelText('Período B · desde')).toBeNull()
    })

    it('con un período: cantidad, horas, tasa y % vs. equipo; todas las operarias elegidas', async () => {
      await abrir()
      await periodoA()
      const grupo = screen.getByRole('region', { name: 'Fraccionado · Lavandina' })
      expect(within(grupo).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Operaria', 'Cantidad', 'Horas', 'Tasa', 'vs. equipo'])
      const ana = within(grupo).getByRole('row', { name: /^Ana/ })
      expect(within(ana).getAllByRole('cell').map((c) => c.textContent)).toEqual(['1.500', '2', '750', '▲ +25 %'])
      expect(within(grupo).getByRole('row', { name: /^Bea/ })).toHaveTextContent('-25 %')
      expect(screen.getByRole('checkbox', { name: 'Ana' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Bea' })).toBeChecked()
    })

    it('elegir operarias deja solo esas filas', async () => {
      await abrir()
      await periodoA()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Bea' }))
      const grupo = screen.getByRole('region', { name: 'Fraccionado · Lavandina' })
      expect(within(grupo).queryByRole('row', { name: /^Bea/ })).toBeNull()
      expect(within(grupo).getByRole('row', { name: /^Ana/ })).toBeInTheDocument()
    })

    it('con dos períodos: tasa A, tasa B y variación', async () => {
      await abrir()
      await fecha('Período A · desde', '2026-09-01')
      await fecha('Período A · hasta', '2026-09-30')
      await act(async () => fireEvent.click(screen.getByLabelText('Comparar con otro período')))
      await fecha('Período B · desde', '2026-10-01')
      await fecha('Período B · hasta', '2026-10-31')
      const grupo = screen.getByRole('region', { name: 'Fraccionado · Lavandina' })
      expect(within(grupo).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Operaria', 'Tasa A', 'Tasa B', 'Variación'])
      const ana = within(grupo).getByRole('row', { name: /^Ana/ })
      expect(within(ana).getAllByRole('cell').map((c) => c.textContent)).toEqual(['600', '900', '▲ +50 %'])
      expect(within(grupo).getByRole('row', { name: /^Bea/ })).toHaveTextContent('-50 %')
      // equipo: 600 → 600, sin cambio
      expect(within(within(grupo).getByRole('row', { name: /^Equipo/ })).getAllByRole('cell').map((c) => c.textContent)).toEqual(['600', '600', '= 0 %'])
      // se pidió la unión de A y B, con un día extra al final (una orden que termina al día siguiente)
      expect(m.pedidos.at(-1)).toEqual({ desde: '2026-09-01', hasta: '2026-11-01' })
    })

    it('pide un día más que el último hasta, pero el período manda por el desde del tramo', async () => {
      m.extra = [filaH({ entidad: 'fraccionado', participaciones: [tramo('C', 'Cata', '2026-10-01T12:00:00Z', 100, 60)] })]
      await abrir()
      await fecha('Período A · desde', '2026-09-01')
      await fecha('Período A · hasta', '2026-09-30')
      expect(m.pedidos.at(-1)).toEqual({ desde: '2026-09-01', hasta: '2026-10-01' })
      // el tramo del 1/10 llegó en la carga extra pero no es del período A
      expect(screen.queryByRole('checkbox', { name: 'Cata' })).toBeNull()
      expect(screen.getByRole('checkbox', { name: 'Ana' })).toBeInTheDocument()
    })

    it('deja sin operarias y avisa', async () => {
      await abrir()
      await periodoA()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Ana' }))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Bea' }))
      expect(screen.getByText('Elegí al menos una operaria.')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Fraccionado · Lavandina' })).toBeNull()
    })

    it('el CSV de dos períodos trae tasa A, tasa B y variación', async () => {
      await abrir()
      await fecha('Período A · desde', '2026-09-01')
      await fecha('Período A · hasta', '2026-09-30')
      await act(async () => fireEvent.click(screen.getByLabelText('Comparar con otro período')))
      await fecha('Período B · desde', '2026-10-01')
      await fecha('Período B · hasta', '2026-10-31')
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      const [nombre, csv] = m.descargar.mock.calls.at(-1)!
      expect(nombre).toBe('prodcontrol-kpis-productividad-comparar-2026-09-01_2026-09-30_vs_2026-10-01_2026-10-31.csv')
      expect(csv).toContain('Producción;Unidad;Operaria;Tasa A;Tasa B;Variación %;Poca muestra')
      expect(csv).toContain('Fraccionado · Lavandina;L/h;Ana;600;900;50;no')
    })

    it('un error de carga se avisa y no deja cargando', async () => {
      m.falla = true
      await abrir()
      await fecha('Período A · desde', '2026-09-01')
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.queryByText('Cargando…')).toBeNull()
      m.descargar.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      expect(m.descargar).not.toHaveBeenCalled()
    })

    it('desde posterior a hasta avisa y no carga', async () => {
      await abrir()
      const antes = m.pedidos.length
      await fecha('Período A · hasta', '2026-10-05')
      await fecha('Período A · desde', '2026-10-05')
      // el input limita con max; se fuerza igual desde afuera
      fireEvent.change(screen.getByLabelText('Período A · hasta'), { target: { value: '2026-10-01' } })
      expect(screen.getByRole('alert')).toHaveTextContent('La fecha desde es posterior a hasta.')
      const pedidos = m.pedidos.length
      expect(pedidos).toBeGreaterThan(antes)
      expect(m.pedidos.at(-1)).not.toEqual({ desde: '2026-10-05', hasta: '2026-10-01' })
    })

    it('marca poca muestra y muestra — si falta un período', async () => {
      m.extra = [filaH({ entidad: 'fraccionado', participaciones: [tramo('C', 'Cata', '2026-09-12T12:00:00Z', 100, 30)] })]
      await abrir()
      await fecha('Período A · desde', '2026-09-01')
      await fecha('Período A · hasta', '2026-09-30')
      await act(async () => fireEvent.click(screen.getByLabelText('Comparar con otro período')))
      await fecha('Período B · desde', '2026-10-01')
      await fecha('Período B · hasta', '2026-10-31')
      const cata = within(screen.getByRole('region', { name: 'Fraccionado · Lavandina' })).getByRole('row', { name: /^Cata/ })
      expect(cata).toHaveTextContent('poca muestra')
      expect(cata).toHaveTextContent('—')
    })

    it('Exportar CSV exporta la vista de Comparar', async () => {
      await abrir()
      await periodoA()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
      const [nombre, csv] = m.descargar.mock.calls.at(-1)!
      expect(nombre).toBe('prodcontrol-kpis-productividad-comparar-2026-09-01_2026-10-31.csv')
      expect(csv).toContain('Operaria')
      expect(csv).toContain('Fraccionado · Lavandina;L/h;Ana;1500;2;750;25')
    })
  })
})
