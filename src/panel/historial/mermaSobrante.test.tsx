import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MermaSobrante } from './MermaSobrante'

const m = vi.hoisted(() => ({ pendientes: vi.fn(), declaraciones: vi.fn(), bajar: vi.fn(), declarar: vi.fn() }))
vi.mock('../datosMacrosoft', () => ({ pendientesMacrosoft: m.pendientes, declaracionesDelRango: m.declaraciones, bajarTxt: m.bajar }))
vi.mock('../../lib/acciones', () => ({ declararMacrosoft: m.declarar }))
vi.mock('../../lib/useRealtime', () => ({ useCambios: vi.fn() }))

const orden = { tipo: 'Envasado', lote: '18015', titulo: 'Pino Silvestre x 5 L' }
const r = (over: object) => ({
  id: 'S1', entidad: 'envasado', entidad_id: 'V1', tipo: 'merma', articulo_codigo: '212205', descripcion: 'Pino Silvestre x 5 L',
  unidades: 3, consumibles: null, cargado_at: '2026-12-10T13:00:00Z', cargado_por: null, cargado_empleado: null, declaracion_id: null, orden, ...over,
})
const pendientes = () => [
  r({}),
  r({ id: 'S2', articulo_codigo: '212210', descripcion: 'Pino Silvestre x 10 L', unidades: 1 }),
  r({ id: 'S3', tipo: 'sobrante', articulo_codigo: '212205', unidades: 4, orden: { tipo: 'Fraccionado', lote: 'LF1', titulo: 'Soda 900 g' } }),
]
const declaracion = {
  id: 'D1', tipo: 'sobrante', declarado_at: '2026-12-09T14:30:00Z', declarado_email: 'admin@x.test',
  archivo: 'STOCK_09-12-2026_INGRESO.txt', contenido: '212205, 4\r\n212210, 1', renglones: 2,
}
const rango = { desde: '2026-12-01', hasta: '2026-12-31' }

async function montar(filtro?: { tipo: '' | 'merma' | 'sobrante'; texto: string }, onVisibles?: (f: unknown[]) => void) {
  render(<MermaSobrante rango={rango} filtro={filtro} onVisibles={onVisibles} />)
  await act(async () => {})
}
const columna = (nombre: string) => screen.getByRole('region', { name: nombre })

describe('Historial › Merma / Sobrante (050)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.pendientes.mockResolvedValue(pendientes())
    m.declaraciones.mockResolvedValue([declaracion])
  })

  it('dos columnas con los pendientes: fecha, orden, código, descripción y unidades', async () => {
    await montar()
    const merma = columna('Merma')
    expect(within(merma).getAllByRole('checkbox', { name: /^212/ })).toHaveLength(2)
    expect(within(merma).getAllByText(/^Envasado · lote 18015 · Pino Silvestre x 5 L$/)).toHaveLength(2)
    expect(within(merma).getByText('212210')).toBeInTheDocument()
    expect(within(merma).getByText('Pino Silvestre x 10 L')).toBeInTheDocument()
    expect(within(merma).getByText('1 u')).toBeInTheDocument()
    expect(within(merma).getAllByText('10/12')).toHaveLength(2)
    const sobrante = columna('Sobrante')
    expect(within(sobrante).getByText(/Fraccionado · lote LF1/)).toBeInTheDocument()
    expect(within(sobrante).getByText('4 u')).toBeInTheDocument()
    expect(m.declaraciones).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
  })

  it('el botón se habilita al tildar y cuenta; «Tildar todo» tilda solo su columna', async () => {
    await montar()
    const merma = columna('Merma')
    expect(within(merma).getByRole('button', { name: 'Descargar TXT de egreso' })).toBeDisabled()
    fireEvent.click(within(merma).getByRole('checkbox', { name: /^212205/ }))
    expect(within(merma).getByRole('button', { name: 'Descargar TXT de egreso (1)' })).toBeEnabled()
    fireEvent.click(within(merma).getByRole('checkbox', { name: 'Tildar todo' }))
    expect(within(merma).getByRole('button', { name: 'Descargar TXT de egreso (2)' })).toBeEnabled()
    expect(within(columna('Sobrante')).getByRole('button', { name: 'Descargar TXT de ingreso' })).toBeDisabled()
    fireEvent.click(within(merma).getByRole('checkbox', { name: 'Tildar todo' }))
    expect(within(merma).getByRole('button', { name: 'Descargar TXT de egreso' })).toBeDisabled()
  })

  it('descargar declara, baja el TXT y saca los renglones de la lista', async () => {
    await montar()
    m.declarar.mockResolvedValue({ ok: true, id: 'D2', archivo: 'STOCK_11-12-2026_EGRESO.txt', contenido: '212205,-3\r\n212210,-1' })
    m.pendientes.mockResolvedValue(pendientes().slice(2))
    const merma = columna('Merma')
    fireEvent.click(within(merma).getByRole('checkbox', { name: 'Tildar todo' }))
    await act(async () => fireEvent.click(within(merma).getByRole('button', { name: 'Descargar TXT de egreso (2)' })))
    expect(m.declarar).toHaveBeenCalledWith({ tipo: 'merma', ids: ['S1', 'S2'] })
    expect(m.bajar).toHaveBeenCalledWith('STOCK_11-12-2026_EGRESO.txt', '212205,-3\r\n212210,-1')
    expect(within(columna('Merma')).queryAllByRole('checkbox', { name: /^212/ })).toHaveLength(0)
    expect(m.declaraciones).toHaveBeenCalledTimes(2)
  })

  it('si la base rechaza, no baja nada, avisa y recarga', async () => {
    await montar()
    m.declarar.mockResolvedValue({ ok: false, codigo: 'NO_DISPONIBLE', texto: 'Algún renglón ya no está pendiente; se actualizó la lista.' })
    const sobrante = columna('Sobrante')
    fireEvent.click(within(sobrante).getByRole('checkbox', { name: /^212205/ }))
    await act(async () => fireEvent.click(within(sobrante).getByRole('button', { name: 'Descargar TXT de ingreso (1)' })))
    expect(m.declarar).toHaveBeenCalledWith({ tipo: 'sobrante', ids: ['S3'] })
    expect(m.bajar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Algún renglón ya no está pendiente')
    expect(m.pendientes).toHaveBeenCalledTimes(2)
  })

  it('«Declarados a Macrosoft»: datos de la declaración y «Descargar de nuevo» baja lo guardado sin declarar', async () => {
    await montar()
    const d = screen.getByRole('region', { name: 'Declarados a Macrosoft' })
    expect(within(d).getByText('9/12, 11:30')).toBeInTheDocument()
    expect(within(d).getByText('Sobrante')).toBeInTheDocument()
    expect(within(d).getByText('2 renglones')).toBeInTheDocument()
    expect(within(d).getByText('admin@x.test')).toBeInTheDocument()
    fireEvent.click(within(d).getByRole('button', { name: 'Descargar de nuevo STOCK_09-12-2026_INGRESO.txt' }))
    expect(m.bajar).toHaveBeenCalledWith('STOCK_09-12-2026_INGRESO.txt', '212205, 4\r\n212210, 1')
    expect(m.declarar).not.toHaveBeenCalled()
  })

  it('Tipo muestra solo su columna y sus declaraciones', async () => {
    await montar({ tipo: 'merma', texto: '' })
    expect(screen.getByRole('region', { name: 'Merma' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Sobrante' })).not.toBeInTheDocument()
    expect(screen.getByText('Ninguna declaración coincide con la búsqueda.')).toBeInTheDocument()
  })

  it('Buscar filtra lo pendiente y lo declarado, y avisa lo visible para el Excel', async () => {
    const onVisibles = vi.fn()
    await montar({ tipo: '', texto: '212210' }, onVisibles)
    expect(within(columna('Merma')).getAllByRole('checkbox', { name: /^212/ })).toHaveLength(1)
    expect(within(columna('Sobrante')).getByText('Nada coincide con la búsqueda.')).toBeInTheDocument()
    // la declaración lleva 212210 en su TXT
    expect(within(screen.getByRole('region', { name: 'Declarados a Macrosoft' })).getByText('2 renglones')).toBeInTheDocument()
    expect(onVisibles.mock.calls.at(-1)![0].map((r: { id: string }) => r.id)).toEqual(['S2'])
  })

  it('lo tildado que la búsqueda oculta no entra en el TXT', async () => {
    const { rerender } = render(<MermaSobrante rango={rango} />)
    await act(async () => {})
    fireEvent.click(within(columna('Merma')).getByRole('checkbox', { name: 'Tildar todo' }))
    rerender(<MermaSobrante rango={rango} filtro={{ tipo: '', texto: '212210' }} />)
    m.declarar.mockResolvedValue({ ok: true, id: 'D2', archivo: 'a.txt', contenido: '212210,-1' })
    await act(async () => fireEvent.click(within(columna('Merma')).getByRole('button', { name: 'Descargar TXT de egreso (1)' })))
    expect(m.declarar).toHaveBeenCalledWith({ tipo: 'merma', ids: ['S2'] })
  })

  it('sin pendientes ni declaraciones', async () => {
    m.pendientes.mockResolvedValue([])
    m.declaraciones.mockResolvedValue([])
    await montar()
    expect(screen.getByText('No hay merma ni sobrante para declarar.')).toBeInTheDocument()
    expect(screen.getByText('No hay declaraciones en este período.')).toBeInTheDocument()
  })
})
