import { ModoPanelProvider } from '../modo'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filaH } from '../../test/fabricas'
import { Historial } from './Historial'

const m = vi.hoisted(() => ({ cargar: vi.fn(), descargar: vi.fn(), recorrido: vi.fn(), navegar: vi.fn(), sm: vi.fn((_ids: string[]) => Promise.resolve([] as unknown[])) }))

vi.mock('./datosHistorial', () => ({ cargarHistorial: m.cargar }))
vi.mock('../../lib/excel', () => ({ descargarExcel: m.descargar }))
vi.mock('../datosPallets', () => ({ palletsDe: () => Promise.resolve([]), abiertosDe: () => Promise.resolve([]), tramosDe: () => Promise.resolve([]) }))
vi.mock('../datosArticulos', () => ({ renglonesDeOrdenes: m.sm, renglonesDe: () => Promise.resolve([]) }))

/** La hoja exportada como texto: encabezado y filas, celdas vacías como ''. */
const hoja = (): string[][] =>
  (m.descargar.mock.calls[0][1] as ({ value: unknown } | null)[][]).map((r) => r.map((c) => (c ? String(c.value) : '')))
vi.mock('../datosTanque', () => ({ cargarRecorridoOrden: m.recorrido }))
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => m.navegar,
}))
vi.mock('../TablaMp', () => ({ TablaMp: (p: { fabricacionId: string }) => <p>{`mp de ${p.fabricacionId}`}</p> }))
vi.mock('./Comprobantes', () => ({
  Comprobantes: (p: { rango: { desde: string; hasta: string }; texto: string }) => <p>{`comprobantes ${p.rango.desde} ${p.rango.hasta} «${p.texto}»`}</p>,
}))
vi.mock('./VistaComprobante', () => ({
  VistaComprobante: (p: { refComprobante: object; nombre: string }) => <p>{`vista ${JSON.stringify(p.refComprobante)} ${p.nombre}`}</p>,
}))

const filas = [
  filaH({ producto: 'Lavandina', min_efectivos: 30, dia: '2026-10-15' }),
  filaH({ producto: 'Cloro', min_efectivos: 90, dia: '2026-10-15' }),
  filaH({ producto: 'Detergente', min_efectivos: 60, dia: '2026-10-20' }),
]

async function abrirFicha(fila: HTMLElement) {
  await act(async () => fireEvent.click(fila))
  return screen.getByRole('dialog')
}

async function montar() {
  render(
    <MemoryRouter>
      <Historial />
    </MemoryRouter>,
  )
  await act(async () => {})
}

vi.mock('./PalletsHistorial', () => ({
  PalletsHistorial: (p: { rango: { desde: string; hasta: string }; texto: string }) => <p>{`pallets ${p.rango.desde} ${p.rango.hasta} «${p.texto}»`}</p>,
}))

describe('Historial · Pallets', () => {
  it('Comprobante y Pallets van en un grupo aparte de Tabla / Mes / Semana; Pallets muestra los del rango', async () => {
    m.cargar.mockResolvedValue([])
    await montar()
    const grupos = screen.getAllByRole('group')
    expect(within(grupos[0]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tabla', 'Mes', 'Semana'])
    expect(within(grupos[1]).getAllByRole('button').map((b) => b.textContent).slice(0, 2)).toEqual(['Comprobante de Producción', 'Pallets'])
    fireEvent.click(screen.getByRole('button', { name: 'Pallets' }))
    fireEvent.change(screen.getByLabelText(/Buscar/), { target: { value: '18015' } })
    expect(screen.getByText(/^pallets \d{4}-\d{2}-\d{2} \d{4}-\d{2}-\d{2} «18015»$/)).toBeInTheDocument()
  })
})

// La pestaña de verdad se prueba en mermaSobrante.test.tsx: acá muestra el filtro que recibe y entrega un renglón visible.
const renglonVisible = {
  id: 'S1', entidad: 'envasado', entidad_id: 'V1', tipo: 'merma', articulo_codigo: '212205', descripcion: 'Pino Silvestre x 5 L', unidades: 3,
  consumibles: null, cargado_at: '2026-12-10T13:00:00Z', cargado_por: null, cargado_empleado: null,
  orden: { tipo: 'Envasado', lote: '18015', titulo: 'Pino Silvestre x 5 L' },
}
vi.mock('./MermaSobrante', async () => {
  const { useEffect } = await import('react')
  return {
    MermaSobrante: (p: { rango: { desde: string; hasta: string }; filtro: { tipo: string; texto: string }; onVisibles: (f: unknown[]) => void }) => {
      const { onVisibles } = p
      useEffect(() => onVisibles([renglonVisible]), [onVisibles])
      return <p>{`macrosoft ${p.rango.desde} ${p.rango.hasta} tipo=${p.filtro.tipo} texto=${p.filtro.texto}`}</p>
    },
  }
})

describe('Historial · Merma / Sobrante (050)', () => {
  it('el admin lo ve a la derecha de Pallets y lo abre con el rango', async () => {
    m.cargar.mockResolvedValue([])
    await montar()
    const grupos = screen.getAllByRole('group')
    expect(within(grupos[1]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Comprobante de Producción', 'Pallets', 'Merma / Sobrante'])
    fireEvent.click(screen.getByRole('button', { name: 'Merma / Sobrante' }))
    expect(screen.getByText(/^macrosoft \d{4}-\d{2}-\d{2} \d{4}-\d{2}-\d{2} tipo= texto=$/)).toBeInTheDocument()
  })

  it('Tipo pasa a Merma / Sobrante, Buscar llega a la pestaña, Estado no se ve y el Excel baja lo pendiente visible', async () => {
    m.cargar.mockResolvedValue([])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Merma / Sobrante' }))
    expect(screen.queryByLabelText('Estado')).not.toBeInTheDocument()
    const tipo = screen.getByLabelText('Tipo')
    expect(within(tipo).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todos', 'Merma', 'Sobrante'])
    fireEvent.change(tipo, { target: { value: 'sobrante' } })
    fireEvent.change(screen.getByLabelText(/Buscar/), { target: { value: 'pino' } })
    expect(screen.getByText(/ tipo=sobrante texto=pino$/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const [nombre, hoja] = m.descargar.mock.calls.at(-1)!
    expect(nombre).toMatch(/^merma-sobrante-pendiente-\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(hoja).toHaveLength(2)
    expect(hoja[1].map((c: { value: unknown }) => c?.value)).toEqual(['10/12/2026', 'Merma', 'Envasado', '18015', 'Pino Silvestre x 5 L', '212205', 'Pino Silvestre x 5 L', 3])
  })

  it('en Comprobante de Producción y Pallets no se ven Tipo, Estado ni Exportar Excel; Buscar sí', async () => {
    m.cargar.mockResolvedValue([])
    await montar()
    for (const pestana of ['Comprobante de Producción', 'Pallets']) {
      fireEvent.click(screen.getByRole('button', { name: pestana }))
      expect(screen.queryByLabelText('Tipo')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Estado')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Exportar Excel' })).not.toBeInTheDocument()
      expect(screen.getByLabelText(/Buscar/)).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Tabla' }))
    expect(screen.getByLabelText('Tipo')).toBeInTheDocument()
    expect(screen.getByLabelText('Estado')).toBeInTheDocument()
  })

  it('la encargada no lo ve', async () => {
    m.cargar.mockResolvedValue([])
    render(
      <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: () => {} }}>
        <MemoryRouter>
          <Historial />
        </MemoryRouter>
      </ModoPanelProvider>,
    )
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Merma / Sobrante' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pallets' })).toBeInTheDocument()
  })
})

describe('Historial · motivos de una fabricación (064)', () => {
  const fabM = filaH({
    entidad: 'fabricacion', id: 'FM', lote: '18030', producto: 'Pino', litros: 500, producto_tipo: 'liquido', estado: 'finalizada',
    participaciones: [
      { empleado_id: 'E1', nombre: 'Laura Paz', desde: '2026-10-22T12:00:00Z', hasta: '2026-10-22T13:00:00Z', cantidad: null, unidad: null, cantidad_corregida: null, motivo: 'Otra tarea', minutos: 60 },
      { empleado_id: 'E2', nombre: 'Rosa Díaz', desde: '2026-10-22T13:00:00Z', hasta: '2026-10-22T14:00:00Z', cantidad: null, unidad: null, cantidad_corregida: null, motivo: null, minutos: 50 },
    ],
    pausas: [{ desde: '2026-10-22T13:20:00Z', hasta: '2026-10-22T13:30:00Z', motivo: 'Falta MP' }],
  })

  it('la exportación trae el motivo de cada pausa y de quien la dejó', async () => {
    m.cargar.mockResolvedValue([fabM])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const [cab, ...resto] = hoja()
    expect(resto[0][cab.indexOf('Pausas')]).toMatch(/^22\/10,? 10:20 → 22\/10,? 10:30 \(Falta MP\)$/)
    expect(resto[0][cab.indexOf('Motivo')]).toBe('Otra tarea')
  })

  it('la ficha dice quién la dejó y por qué, y el motivo de las pausas', async () => {
    m.recorrido.mockResolvedValue([])
    m.cargar.mockResolvedValue([fabM])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByText('Laura Paz la dejó: Otra tarea')).toBeInTheDocument()
    expect(within(ficha).getByText(/Pausa 10:20 → 10:30: Falta MP/)).toBeInTheDocument()
  })
})

describe('Historial · Comprobante de Producción (034)', () => {
  it('la pestaña muestra los comprobantes del rango y del buscador', async () => {
    m.cargar.mockResolvedValue([])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Comprobante de Producción' }))
    fireEvent.change(screen.getByLabelText(/Buscar/), { target: { value: '99001' } })
    expect(screen.getByText(/^comprobantes \d{4}-\d{2}-\d{2} \d{4}-\d{2}-\d{2} «99001»$/)).toBeInTheDocument()
  })

  it('la ficha de la orden abre su comprobante', async () => {
    m.recorrido.mockResolvedValue([])
    m.cargar.mockResolvedValue([filaH({ entidad: 'envasado', id: 'e7', lote_doc: '99001', producto: 'Limpiador' })])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    fireEvent.click(within(ficha).getByRole('button', { name: 'Comprobante' }))
    expect(screen.getByText('vista {"entidad":"envasado","id":"e7"} Comprobante-Envasado-99001.pdf')).toBeInTheDocument()
  })
})

describe('Historial', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00-03:00'))
    m.cargar.mockReset().mockResolvedValue(filas)
    m.descargar.mockReset()
    m.recorrido.mockReset().mockResolvedValue([])
    m.navegar.mockReset()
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

  it('sobrante y merma: en la línea del lote y en el Excel por orden (042)', async () => {
    const v1 = filaH({ entidad: 'envasado', id: 'V1', producto: 'Pino', presentacion: '5 L', lote: '18015', dia: '2026-10-15' })
    const v2 = filaH({ entidad: 'envasado', id: 'V2', producto: 'Pino', presentacion: '1,5 L', lote: '18015', dia: '2026-10-15' })
    m.cargar.mockResolvedValue([v1, v2])
    const r = (entidad_id: string, tipo: string, unidades: number) => ({ id: `${entidad_id}${tipo}${unidades}`, entidad: 'envasado', entidad_id, tipo, unidades,
      articulo_codigo: 'A', descripcion: 'A', consumibles: [], cargado_at: '2026-10-15T12:00:00Z', cargado_por: null, cargado_empleado: null })
    m.sm.mockResolvedValue([r('V1', 'sobrante', 12), r('V2', 'sobrante', 3), r('V2', 'merma', 4)])
    await montar()
    expect(m.sm).toHaveBeenCalledWith(['V1', 'V2'])
    expect(screen.getByText('Sobrante 15 u · Merma 4 u')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const [cab, ...resto] = hoja()
    const de = (presentacion: string) => resto.find((f) => f[cab.indexOf('Presentación')] === presentacion)!
    expect([de('5 L')[cab.indexOf('Sobrante (u)')], de('5 L')[cab.indexOf('Merma (u)')]]).toEqual(['12', ''])
    expect([de('1,5 L')[cab.indexOf('Sobrante (u)')], de('1,5 L')[cab.indexOf('Merma (u)')]]).toEqual(['3', '4'])
  })

  it('la búsqueda filtra', async () => {
    await montar()
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'clor' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  it('exporta Excel con nombre y encabezados (una fila por orden, como antes)', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    expect(m.descargar.mock.calls[0][0]).toBe('prodcontrol-historial-2026-10-01_2026-10-31.xlsx')
    expect(hoja()[0].slice(0, 3)).toEqual(['Día', 'Tipo', 'Producto'])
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
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const lineas = hoja()
    expect(lineas).toHaveLength(3)
    expect(lineas[0].join(';')).toMatch(/;Operaria;Desde;Hasta;Cantidad operaria;Unidad;Unidades \(estim\.\);Motivo;Minutos operaria;pH;Densidad;Viscosidad;Perfume;Visual;Liberó;Fecha liberación;Lote documento;Consumibles;Etiqueta;Pausas;Sobrante \(u\);Merma \(u\)$/)
    expect(lineas[2]).toContain('Ana')
    // Las columnas numéricas de la orden van vacías en la 2.ª fila: no se duplican al sumar.
    const [cab, f1, f2] = lineas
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
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const [cab, f1, f2] = hoja()
    expect(f1[cab.indexOf('pH')]).toBe('7.5')
    expect(f1[cab.indexOf('Densidad')]).toBe('1.03')
    expect(f1[cab.indexOf('Viscosidad')]).toBe('850')
    expect(f1[cab.indexOf('Perfume')]).toBe('OK')
    expect(f1[cab.indexOf('Visual')]).toBe('No OK: turbio')
    expect(f1[cab.indexOf('Liberó')]).toBe('María')
    expect(f1[cab.indexOf('Fecha liberación')]).not.toBe('')
    for (const col of ['pH', 'Densidad', 'Viscosidad', 'Perfume', 'Visual', 'Liberó', 'Fecha liberación']) expect(f2[cab.indexOf(col)]).toBe('')
  })

  it('envasado sin tanque muestra «—»; su ficha lista lote del documento y los consumibles sin lote', async () => {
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
    expect(within(fila).getAllByRole('cell')[5]).toHaveTextContent('—')
    const ficha = await abrirFicha(fila)
    expect(within(ficha).getByText('DOC-77')).toBeInTheDocument()
    expect(within(ficha).getByText('ENV-1').closest('tr')).toHaveTextContent(/Envase 1 L.*100/)
    // los consumibles no llevan lote: ni la columna ni quién lo cargó
    expect(within(ficha).getByText('ENV-1').closest('tr')).not.toHaveTextContent(/L-9|Ana/)
    expect(within(ficha).queryByRole('columnheader', { name: 'Lote' })).toBeNull()
    expect(m.recorrido).toHaveBeenCalledWith('envasado', expect.any(String))
    // un envasado no tiene MP ni parámetros de liberación
    expect(within(ficha).queryByRole('heading', { name: 'Materias primas' })).toBeNull()
    expect(within(ficha).queryByRole('heading', { name: 'Parámetros de liberación' })).toBeNull()
  })

  it('fabricación de stock dice «Granel de stock» en la ficha', async () => {
    m.cargar.mockResolvedValue([filaH({ origen: 'stock' })])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByText('Granel de stock')).toBeInTheDocument()
  })

  it('la ficha de una fabricación trae cifras, operarias, liberación, MP y recorrido', async () => {
    m.recorrido.mockResolvedValue([
      { at: '2026-10-21T10:00:00Z', accion: 'iniciar', quien: 'Laura Paz', entidad: 'fabricacion' },
      { at: '2026-10-21T10:20:00Z', accion: 'pausar', quien: 'Laura Paz', entidad: 'fabricacion' },
      { at: '2026-10-21T10:30:00Z', accion: 'reanudar', quien: 'Laura Paz', entidad: 'fabricacion' },
    ])
    const f = filaH({
      producto: 'Detergente Clásico',
      litros: 1200,
      min_efectivos: 50,
      min_pausa: 10,
      lote: 'L-12',
      participaciones: [
        { empleado_id: 'e1', nombre: 'Laura Paz', desde: '2026-10-21T10:00:00Z', hasta: '2026-10-21T11:00:00Z', cantidad: 1200, unidad: 'L', cantidad_corregida: null, minutos: 50 },
      ],
      controles: [
        {
          intento: 1, resultado: 'aprobado', con_parametros: true, ph: 7.5, densidad: null, viscosidad: 850, perfume_ok: true,
          perfume_comentario: null, visual_ok: false, visual_comentario: 'turbio', observaciones: 'ok igual',
          firmado_nombre: 'María', origen: 'panel', created_at: '2026-10-21T11:05:00Z',
        },
      ],
    })
    m.cargar.mockResolvedValue([f])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByRole('heading', { name: 'Detergente Clásico' })).toBeInTheDocument()
    expect(within(ficha).getByText('Fabricado').nextElementSibling).toHaveTextContent('1.200L')
    // 1200 L en 50 min efectivos
    expect(within(ficha).getByText('Rendimiento').nextElementSibling).toHaveTextContent('1.440L/h')
    const operarias = within(ficha).getByRole('region', { name: 'Quién trabajó y cuándo' })
    expect(within(operarias).getByText('Laura Paz')).toBeInTheDocument()
    expect(within(operarias).getByText('Una pausa')).toBeInTheDocument()
    const lib = within(ficha).getByRole('region', { name: 'Parámetros de liberación' })
    expect(within(lib).getByText('Viscosidad').nextElementSibling).toHaveTextContent('850')
    expect(within(lib).getByText('No OK: turbio')).toBeInTheDocument()
    expect(within(lib).queryByText('Densidad')).toBeNull()
    expect(within(ficha).getByText(`mp de ${f.id}`)).toBeInTheDocument()
    expect(within(ficha).getByText('Laura Paz pausó')).toBeInTheDocument()
  })

  it('Anterior / Siguiente recorren las filas visibles y Escape cierra', async () => {
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByText('1 de 3')).toBeInTheDocument()
    expect(within(ficha).getByRole('button', { name: 'Anterior' })).toBeDisabled()
    await act(async () => fireEvent.click(within(ficha).getByRole('button', { name: 'Siguiente' })))
    expect(screen.getByRole('dialog')).toHaveTextContent('2 de 3')
    await act(async () => fireEvent.keyDown(window, { key: 'ArrowDown' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('3 de 3')
    await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('una fabricación abierta ofrece «Ver en Planta»; una terminada no', async () => {
    m.cargar.mockResolvedValue([filaH({ estado: 'fabricando', tanque_codigo: 'T-07' }), filaH({ estado: 'finalizada' })])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    fireEvent.click(within(ficha).getByRole('button', { name: 'Ver en Planta' }))
    expect(m.navegar).toHaveBeenCalledWith('/panel/tanques?tanque=T-07')
    await act(async () => fireEvent.click(within(ficha).getByRole('button', { name: 'Siguiente' })))
    await waitFor(() => expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Ver en Planta' })).toBeNull())
  })

  it('Enter sobre una fila abre su ficha', async () => {
    await montar()
    await act(async () => fireEvent.keyDown(screen.getAllByRole('row')[1], { key: 'Enter' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('el Excel suma lote_doc y consumibles', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    const [cab, f1] = hoja()
    expect(cab.slice(-6, -4)).toEqual(['Lote documento', 'Consumibles'])
    expect(f1.slice(-6, -4)).toEqual(['DOC-77', 'ENV-1 ×1; TAP-2 ×1'])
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
      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
      const [cab, f1] = hoja()
      expect(f1[cab.indexOf('Unidades (estim.)')]).toBe('10')
    })

    it('sin peso: solo «30 kg» y la columna del CSV vacía', async () => {
      m.cargar.mockResolvedValue([frac(null)])
      await montar()
      expect(screen.getByText('Marta 30 kg')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
      const [cab, f1] = hoja()
      expect(f1[cab.indexOf('Unidades (estim.)')]).toBe('')
    })
  })
})

describe('Historial por lote', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00-03:00'))
    m.descargar.mockReset()
    m.recorrido.mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  const fab = filaH({ entidad: 'fabricacion', id: 'F1', lote: '18015', producto: 'Pino', color: '#16a34a', litros: 500, producto_tipo: 'liquido', dia: '2026-10-20' })
  const env1 = filaH({ entidad: 'envasado', id: 'V1', lote: '18015', producto: 'Pino', color: '#16a34a', presentacion: '5 L', cantidad: 80, litros: null, estado: 'finalizado', tanque_codigo: null, dia: '2026-10-21', operaria_1_nombre: 'Rosa Díaz' })
  const env2 = filaH({ entidad: 'envasado', id: 'V2', lote: '18015', producto: 'Pino', color: '#16a34a', presentacion: '1 L', cantidad: 40, litros: null, estado: 'finalizado', tanque_codigo: null, dia: '2026-10-22' })
  const cloro = filaH({ entidad: 'fabricacion', id: 'F2', lote: '18016', producto: 'Cloro', color: '#0284c7', dia: '2026-10-19' })

  it('una línea por lote, con el lote donde iba el tipo y el color del producto', async () => {
    m.cargar.mockResolvedValue([fab, env1, env2, cloro])
    await montar()
    const cabeceras = screen.getAllByRole('columnheader').map((c) => c.textContent)
    expect(cabeceras.slice(0, 3)).toEqual(['Día', 'Lote', 'Producto'])
    expect(cabeceras).not.toContain('Tipo')
    expect(cabeceras.filter((c) => c === 'Lote')).toHaveLength(1)
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(2)
    const celdas = within(filas[0]).getAllByRole('cell')
    expect(celdas[1]).toHaveTextContent('18015')
    expect(celdas[3]).toHaveTextContent('5 L · 1 L')
    expect(celdas[4]).toHaveTextContent('500 L · 120 u')
    expect(filas[0].style.getPropertyValue('--producto')).toBe('#16a34a')
    expect(filas[1].style.getPropertyValue('--producto')).toBe('#0284c7')
  })

  it('al tocar el lote se ve todo; se entra a cada parte y se vuelve al lote', async () => {
    m.cargar.mockResolvedValue([fab, env1, env2])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByRole('heading', { name: 'Pino' })).toBeInTheDocument()
    expect(within(ficha).getByText('Lote 18015')).toBeInTheDocument()
    const partes = within(ficha).getByRole('region', { name: 'Partes del lote' })
    const botones = within(partes).getAllByRole('button', { name: /^Ver / })
    expect(botones.map((b) => b.textContent)).toEqual([
      expect.stringContaining('Fabricación'),
      expect.stringContaining('Envasado 5 L'),
      expect.stringContaining('Envasado 1 L'),
    ])
    await act(async () => fireEvent.click(botones[1]))
    const detalle = screen.getByRole('dialog')
    expect(await within(detalle).findByText(/Envasado del/)).toBeInTheDocument()
    await waitFor(() => expect(m.recorrido).toHaveBeenCalledWith('envasado', 'V1'))
    await act(async () => fireEvent.click(within(detalle).getByRole('button', { name: 'Volver al lote' })))
    expect(await within(screen.getByRole('dialog')).findByRole('region', { name: 'Partes del lote' })).toBeInTheDocument()
  })

  it('un lote de una sola orden abre su ficha directo', async () => {
    m.cargar.mockResolvedValue([cloro])
    await montar()
    const ficha = await abrirFicha(screen.getAllByRole('row')[1])
    expect(within(ficha).getByText(/Fabricación del/)).toBeInTheDocument()
    expect(within(ficha).queryByRole('button', { name: 'Volver al lote' })).toBeNull()
  })

  it('el filtro Tipo deja el lote entero', async () => {
    m.cargar.mockResolvedValue([fab, env1, cloro])
    await montar()
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'envasado' } })
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(1)
    expect(filas[0]).toHaveTextContent('500 L · 80 u')
  })

  describe('etiquetado (058)', () => {
    const etiq = filaH({
      entidad: 'etiquetado', id: 'T1', lote: '18015', producto: 'Pino', color: '#16a34a', presentacion: '5 L', cantidad: 80, litros: null,
      estado: 'finalizado', tanque_codigo: 'T-01', etiqueta: 'Pino 5 L', dia: '2026-10-22', operaria_1_nombre: 'Inés Gil',
      participaciones: [{ empleado_id: 'E5', nombre: 'Inés Gil', desde: '2026-10-22T13:00:00Z', hasta: '2026-10-22T14:00:00Z', cantidad: 80, unidad: 'u', cantidad_corregida: null, motivo: null, minutos: 60 }],
      pausas: [{ desde: '2026-10-22T13:20:00Z', hasta: '2026-10-22T13:30:00Z' }],
    })

    it('el filtro Tipo ofrece «Etiquetado» y deja solo los lotes con etiquetado', async () => {
      m.cargar.mockResolvedValue([fab, env1, etiq, cloro])
      await montar()
      const tipo = screen.getByLabelText('Tipo')
      expect(within(tipo).getByRole('option', { name: 'Etiquetado' })).toHaveValue('etiquetado')
      fireEvent.change(tipo, { target: { value: 'etiquetado' } })
      const filas = screen.getAllByRole('row').slice(1)
      expect(filas).toHaveLength(1)
      expect(filas[0]).toHaveTextContent('18015')
    })

    it('el etiquetado es parte del lote con tipo «Etiquetado» y no suma unidades envasadas', async () => {
      m.cargar.mockResolvedValue([fab, env1, etiq])
      await montar()
      const fila = screen.getAllByRole('row')[1]
      expect(within(fila).getAllByRole('cell')[4]).toHaveTextContent('500 L · 80 u · 80 u etiquetadas')
      const ficha = await abrirFicha(fila)
      const partes = within(ficha).getByRole('region', { name: 'Partes del lote' })
      const boton = within(partes).getByRole('button', { name: /^Ver Etiquetado/ })
      await act(async () => fireEvent.click(boton))
      const detalle = screen.getByRole('dialog')
      expect(await within(detalle).findByText(/Etiquetado del/)).toBeInTheDocument()
      expect(within(detalle).getByText('Etiquetadas')).toBeInTheDocument()
      expect(within(detalle).queryByRole('button', { name: 'Comprobante' })).toBeNull()
      await waitFor(() => expect(m.recorrido).toHaveBeenCalledWith('etiquetado', 'T1'))
    })

    it('un etiquetado solo se ve como «Etiquetado» y la exportación trae su fila', async () => {
      m.cargar.mockResolvedValue([filaH({ ...etiq, lote: null })])
      await montar()
      expect(screen.getAllByRole('row')[1]).toHaveAttribute('aria-label', expect.stringMatching(/^Abrir la ficha: Etiquetado de Pino/))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
      const [cab, ...resto] = hoja()
      expect(resto).toHaveLength(1)
      expect(resto[0][cab.indexOf('Tipo')]).toBe('Etiquetado')
      expect(resto[0][cab.indexOf('Cantidad')]).toBe('80')
      expect(resto[0][cab.indexOf('Etiqueta')]).toBe('Pino 5 L')
      expect(resto[0][cab.indexOf('Operaria')]).toBe('Inés Gil')
      expect(resto[0][cab.indexOf('Pausas')]).toMatch(/^22\/10,? 10:20 → 22\/10,? 10:30$/)
    })

    it('la Etiqueta va solo en la primera fila de la orden, como las demás columnas de la orden', async () => {
      const otra = { ...etiq.participaciones[0], empleado_id: 'E2', nombre: 'Rosa Díaz', cantidad: 20 }
      m.cargar.mockResolvedValue([filaH({ ...etiq, lote: null, participaciones: [...etiq.participaciones, otra] })])
      await montar()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
      const [cab, ...resto] = hoja()
      expect(resto).toHaveLength(2)
      expect(resto[0][cab.indexOf('Etiqueta')]).toBe('Pino 5 L')
      expect(resto[1][cab.indexOf('Etiqueta')] ?? '').toBe('')
      expect(resto[1][cab.indexOf('Operaria')]).toBe('Rosa Díaz')
    })
  })
})

