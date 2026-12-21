import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import bactipro from '../domain/__fixtures__/bactipro.json'
import type { Fragmento } from '../domain/formulaPdf'
import type { DatosOrden } from './datosOrden'
import { buscarGranel, SubirFormula } from './SubirFormula'

const m = vi.hoisted(() => ({ extraer: vi.fn(), crear: vi.fn(), nuevoProd: vi.fn(), subir: vi.fn() }))

vi.mock('./leerPdf', () => ({ extraerFragmentos: m.extraer }))
vi.mock('./datosOrden', () => ({ crearFabricacionFormula: m.crear, crearProducto: m.nuevoProd }))
vi.mock('./datosDocumentos', () => ({ subirDocumento: m.subir }))

const fragmentos = bactipro as Fragmento[]
// Dos fórmulas: la misma hoja repetida en la página 2 con otro lote.
const dosFormulas: Fragmento[] = [
  ...fragmentos,
  ...fragmentos.map((f) => ({
    ...f,
    pagina: 2,
    str: f.str === '17702' ? '17703' : f.str,
  })),
]

const base: DatosOrden = {
  tanques: [
    {
      tanque_id: 't1',
      codigo: 'T-01',
      capacidad_l: 2000,
      estado: 'libre',
      fabricacion_id: null,
      producto: null,
      litros_restantes: null,
    },
    {
      tanque_id: 't2',
      codigo: 'T-02',
      capacidad_l: 2000,
      estado: 'libre',
      fabricacion_id: null,
      producto: null,
      litros_restantes: null,
    },
    {
      tanque_id: 't3',
      codigo: 'T-03',
      capacidad_l: 2000,
      estado: 'fabricando',
      fabricacion_id: 'f3',
      producto: 'Cloro',
      litros_restantes: 900,
    },
  ],
  productos: [
    { id: 'p1', nombre: 'Bactipro', color: '#0284c7', codigo: null },
    { id: 'p2', nombre: 'Lavandina', color: '#16a34a', codigo: null },
  ],
  presentaciones: [],
  etiquetas: [],
  operarias: [{ empleado_id: 'E1', nombre: 'Laura Paz', rol: 'fabricante' }],
  asignados: {},
  estandares: [],
  lotesAbiertos: [],
  fabricacionesAbiertas: [],
}

async function subir(datos: DatosOrden = base, fr: Fragmento[] = fragmentos) {
  m.extraer.mockResolvedValue(fr)
  const onCreadas = vi.fn()
  const onAlgunaCreada = vi.fn()
  render(<SubirFormula datos={datos} onCreadas={onCreadas} onAlgunaCreada={onAlgunaCreada} />)
  const archivo = new File(['%PDF'], 'BACTIPRO.pdf', {
    type: 'application/pdf',
  })
  await act(async () =>
    fireEvent.change(screen.getByLabelText('PDF de la fórmula'), {
      target: { files: [archivo] },
    }),
  )
  return { onCreadas, onAlgunaCreada }
}

const tarjeta = (lote: string) => screen.getByRole('region', { name: new RegExp(`Lote ${lote}`) })
const cambiar = (t: HTMLElement, etiqueta: string, valor: string) =>
  fireEvent.change(within(t).getByLabelText(etiqueta), {
    target: { value: valor },
  })
const completar = (t: HTMLElement, tanque: string) => {
  cambiar(t, 'Tanque', tanque)
  cambiar(t, 'Vencimiento', '2028-10-21')
}

beforeEach(() => {
  m.crear.mockReset()
  m.subir.mockReset().mockResolvedValue({ ok: true, documentoId: 'doc1' })
})

describe('SubirFormula · PDF original (034)', () => {
  it('sube el PDF una sola vez y cada fabricación lleva el documento y su lugar en él', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'f' })
    await subir(base, dosFormulas)
    for (const [lote, tq] of [['17703', 't2'], ['17702', 't1']] as const) {
      const t = tarjeta(lote)
      completar(t, tq)
      cambiar(t, 'Producto', 'p1')
      await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    }
    expect(m.subir).toHaveBeenCalledTimes(1)
    expect(m.subir).toHaveBeenCalledWith(expect.any(Blob), 'formula', { lote: '17702', fecha: '2026-10-21' })
    expect(m.crear.mock.calls[0][0]).toMatchObject({ lote: '17703', documento_id: 'doc1', documento_bloque: 1 })
    expect(m.crear.mock.calls[1][0]).toMatchObject({ lote: '17702', documento_id: 'doc1', documento_bloque: 0 })
  })

  it('si no se pudo guardar el PDF no crea la fabricación y lo dice en la tarjeta', async () => {
    m.subir.mockResolvedValue({ ok: false, codigo: 'DESCONOCIDO', texto: 'No se pudo guardar el PDF original: probá de nuevo.' })
    await subir()
    const t = tarjeta('17702')
    completar(t, 't1')
    cambiar(t, 'Producto', 'p1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear).not.toHaveBeenCalled()
    expect(within(t).getByRole('alert')).toHaveTextContent('No se pudo guardar el PDF original')
  })
})

describe('SubirFormula', () => {
  it('muestra una tarjeta por fórmula con sus MP', async () => {
    await subir()
    const t = tarjeta('17702')
    expect(within(t).getByRole('heading')).toHaveTextContent('Lote 17702 · Bactipro · 1000 L')
    const filas = within(within(t).getByRole('table')).getAllByRole('row')
    expect(filas).toHaveLength(5) // encabezado + 4 MP
    expect(within(t).getByText('900101')).toBeInTheDocument()
    expect(within(t).getByText('21/10/2026')).toBeInTheDocument()
  })

  it('precarga el producto por nombre', async () => {
    await subir()
    expect(within(tarjeta('17702')).getByLabelText('Producto')).toHaveValue('p1')
  })

  it('precarga el producto por código aunque el nombre no coincida', async () => {
    await subir({
      ...base,
      productos: [{ id: 'p9', nombre: 'Bacti Pro 2', color: '#000', codigo: 'F8' }],
    })
    expect(within(tarjeta('17702')).getByLabelText('Producto')).toHaveValue('p9')
  })

  it('coincidencia aproximada por nombre: la precarga pero avisa y no le asigna el código del PDF', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x' })
    await subir({
      ...base,
      productos: [{ id: 'p5', nombre: 'Bactipro Plus', color: '#000', codigo: null }],
    })
    const t = tarjeta('17702')
    expect(within(t).getByLabelText('Producto')).toHaveValue('p5')
    expect(within(t).getByRole('status')).toHaveTextContent('Coincidencia aproximada: revisá el producto')
    completar(t, 't1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear.mock.calls[0][0]).toMatchObject({ producto_id: 'p5', codigo_producto: '' })
  })

  it('coincidencia aproximada confirmada con «Es este producto»: le asigna el código', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x' })
    await subir({
      ...base,
      productos: [{ id: 'p5', nombre: 'Bactipro Plus', color: '#000', codigo: null }],
    })
    const t = tarjeta('17702')
    fireEvent.click(within(t).getByRole('button', { name: 'Es este producto' }))
    expect(within(t).queryByText(/Coincidencia aproximada/)).toBeNull()
    completar(t, 't1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear.mock.calls[0][0]).toMatchObject({ producto_id: 'p5', codigo_producto: 'F8' })
  })

  it('coincidencia aproximada y la encargada elige otro producto: ese sí lleva el código', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x' })
    await subir({
      ...base,
      productos: [
        { id: 'p5', nombre: 'Bactipro Plus', color: '#000', codigo: null },
        { id: 'p6', nombre: 'Bacti Pro', color: '#000', codigo: null },
      ],
    })
    const t = tarjeta('17702')
    cambiar(t, 'Producto', 'p6')
    expect(within(t).queryByText(/Coincidencia aproximada/)).toBeNull()
    completar(t, 't1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear.mock.calls[0][0]).toMatchObject({ producto_id: 'p6', codigo_producto: 'F8' })
  })

  it('producto elegido a mano cuando no hubo coincidencia: lleva el código', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'x' })
    await subir({ ...base, productos: [{ id: 'p2', nombre: 'Lavandina', color: '#16a34a', codigo: null }] })
    const t = tarjeta('17702')
    cambiar(t, 'Producto', 'p2')
    completar(t, 't1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear.mock.calls[0][0]).toMatchObject({ producto_id: 'p2', codigo_producto: 'F8' })
  })

  it('si no encuentra el producto, avisa y deja elegirlo', async () => {
    await subir({
      ...base,
      productos: [{ id: 'p2', nombre: 'Lavandina', color: '#16a34a', codigo: null }],
    })
    const t = tarjeta('17702')
    expect(within(t).getByRole('status')).toHaveTextContent('No encontré «Bactipro» en productos')
    expect(within(t).getByLabelText('Producto')).toHaveValue('')
  })

  it('si no encuentra el producto, lo crea desde la tarjeta con el código F y lo elige', async () => {
    m.nuevoProd.mockResolvedValue({ ok: true, producto: { id: 'pn', nombre: 'Bactipro (Granel)', color: '#000', codigo: 'F8' } })
    await subir({ ...base, productos: [{ id: 'p2', nombre: 'Lavandina', color: '#16a34a', codigo: null }] })
    const t = tarjeta('17702')
    fireEvent.click(within(t).getByRole('button', { name: 'Crear producto nuevo' }))
    expect(within(t).getByLabelText('Nombre del producto nuevo')).toHaveValue('Bactipro (Granel)')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear producto' })))
    expect(m.nuevoProd).toHaveBeenCalledWith({ nombre: 'Bactipro (Granel)', tipo: 'liquido', codigo: 'F8' })
    expect(within(t).getByLabelText('Producto')).toHaveValue('pn')
    expect(within(t).queryByRole('button', { name: 'Crear producto nuevo' })).toBeNull()
  })

  it('si varios productos empatan, los nombra en vez de decir que no lo encontró', async () => {
    await subir({
      ...base,
      productos: [
        { id: 'p3', nombre: 'Bactipro Lima', color: '#16a34a', codigo: null },
        { id: 'p4', nombre: 'Bactipro Rosa', color: '#16a34a', codigo: null },
      ],
    })
    const t = tarjeta('17702')
    expect(within(t).getByRole('status')).toHaveTextContent(
      'Hay varios productos parecidos a «Bactipro» (Bactipro Lima y Bactipro Rosa): elegí el correcto',
    )
    expect(within(t).getByLabelText('Producto')).toHaveValue('')
  })

  it('ofrece también los tanques ocupados, marcados: la orden espera en cola (061)', async () => {
    await subir()
    const t = tarjeta('17702')
    const opciones = within(within(t).getByLabelText('Tanque'))
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(opciones).toContain('T-01 · 2000 L')
    expect(opciones.some((o) => o?.startsWith('T-03') && o.endsWith('(ocupado)'))).toBe(true)
    cambiar(t, 'Tanque', 't3')
    expect(within(t).getByText(/T-03 está ocupado: queda en cola/)).toBeInTheDocument()
  })

  it('Crear queda deshabilitado hasta elegir tanque; el vencimiento es opcional pero, si va, válido', async () => {
    await subir()
    const t = tarjeta('17702')
    const crear = within(t).getByRole('button', { name: 'Crear' })
    expect(crear).toBeDisabled()
    // no queda deshabilitado en silencio: dice qué falta
    expect(within(t).getByText('Completá tanque')).toBeInTheDocument()
    cambiar(t, 'Tanque', 't1')
    // sin vencimiento se puede crear: la operaria lo carga en la tablet al iniciar
    expect(crear).toBeEnabled()
    cambiar(t, 'Vencimiento', '2026-10-01')
    expect(within(t).getByText('El vencimiento tiene que ser posterior a la fecha de la fórmula')).toBeInTheDocument()
    expect(crear).toBeDisabled()
    expect(within(t).queryByText(/^Completá/)).toBeNull()
    cambiar(t, 'Vencimiento', '2028-10-21')
    expect(crear).toBeEnabled()
    expect(within(t).queryByText(/^Completá/)).toBeNull()
  })

  it('crea la fabricación con sus 4 MP y la marca como creada', async () => {
    m.crear.mockResolvedValue({ ok: true, id: 'nueva' })
    const { onCreadas } = await subir()
    const t = tarjeta('17702')
    completar(t, 't1')
    cambiar(t, 'Fabricante (opcional)', 'E1')
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(m.crear).toHaveBeenCalledTimes(1)
    const [fab, mp] = m.crear.mock.calls[0]
    expect(fab).toEqual({
      tanque_id: 't1',
      producto_id: 'p1',
      litros: 1000,
      lote: '17702',
      operaria_id: 'E1',
      vencimiento: '2028-10-21',
      fecha_formula: '2026-10-21',
      codigo_producto: 'F8',
      prioritaria: false,
      documento_id: 'doc1',
      documento_bloque: 0,
    })
    expect(mp).toHaveLength(4)
    expect(within(t).getByText('Creada')).toBeInTheDocument()
    expect(within(t).queryByRole('button', { name: 'Crear' })).not.toBeInTheDocument()
    expect(onCreadas).toHaveBeenCalled()
  })

  it('avisa si el lote ya tiene una fabricación abierta y no deja crear', async () => {
    await subir({ ...base, lotesAbiertos: ['17702'] })
    const t = tarjeta('17702')
    completar(t, 't1')
    expect(within(t).getByText('Ya existe una fabricación con el lote 17702')).toBeInTheDocument()
    expect(within(t).getByRole('button', { name: 'Crear' })).toBeDisabled()
  })

  it('un tanque elegido en una tarjeta se puede elegir también en otra: esperan en cola (061)', async () => {
    await subir(base, dosFormulas)
    cambiar(tarjeta('17702'), 'Tanque', 't1')
    const opciones = within(within(tarjeta('17703')).getByLabelText('Tanque'))
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(opciones.some((o) => o?.includes('T-01'))).toBe(true)
    expect(opciones.some((o) => o?.includes('T-02'))).toBe(true)
  })

  it('Crear todas: la que falla muestra su error y queda para reintentar', async () => {
    m.crear.mockResolvedValueOnce({ ok: true, id: 'a' }).mockResolvedValueOnce({
      ok: false,
      codigo: 'LOTE_DUPLICADO',
      texto: 'Ya existe una fabricación con ese lote.',
    })
    const { onCreadas, onAlgunaCreada } = await subir(base, dosFormulas)
    completar(tarjeta('17702'), 't1')
    completar(tarjeta('17703'), 't2')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear todas' })))
    expect(m.crear).toHaveBeenCalledTimes(2)
    expect(within(tarjeta('17702')).getByText('Creada')).toBeInTheDocument()
    const segunda = tarjeta('17703')
    expect(within(segunda).getByRole('alert')).toHaveTextContent('Ya existe una fabricación con ese lote.')
    expect(within(segunda).getByRole('button', { name: 'Crear' })).toBeEnabled()
    expect(onCreadas).not.toHaveBeenCalled()
    expect(onAlgunaCreada).toHaveBeenCalledTimes(1)
  })

  it('si el PDF no tiene el formato, muestra el error', async () => {
    await subir(base, [])
    expect(screen.getByRole('alert')).toHaveTextContent('Este PDF no tiene el formato de Movimientos de Produccion. Cargá la orden a mano.')
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('si el PDF no trae lote ni fecha, los pide', async () => {
    const sinLote = fragmentos.filter((f) => f.str !== '17702' && !/^\d{2}\/\d{2}\/\d{4}$/.test(f.str))
    m.crear.mockResolvedValue({ ok: true, id: 'x' })
    await subir(base, sinLote)
    const t = tarjeta('')
    completar(t, 't1')
    const crear = within(t).getByRole('button', { name: 'Crear' })
    expect(crear).toBeDisabled()
    cambiar(t, 'Lote', '17702')
    cambiar(t, 'Fecha de la fórmula', '2026-10-21')
    expect(crear).toBeEnabled()
    await act(async () => fireEvent.click(crear))
    expect(m.crear.mock.calls[0][0]).toMatchObject({
      lote: '17702',
      fecha_formula: '2026-10-21',
    })
  })
})

describe('buscarGranel', () => {
  const productos = [
    { id: 'a', nombre: 'Limpiador Prueba (Granel)', color: '#000', codigo: null },
    { id: 'b', nombre: 'Quita Prueba Granel', color: '#000', codigo: null },
    { id: 'c', nombre: 'Polvo Prueba', color: '#000', codigo: 'F9' },
  ]
  it.each([
    ['Limpiador Prueba', 'a'],
    ['Limpiador Prueba (Granel)', 'a'],
    ['Quita Prueba', 'b'],
  ])('«%s» coincide exacto ignorando «Granel»', (nombre, id) => {
    expect(buscarGranel(productos, 'F1', nombre)).toMatchObject({ producto: { id }, segura: true, aproximada: false })
  })
  it('el código manda sobre el nombre', () => {
    expect(buscarGranel(productos, 'F9', 'Otro')).toMatchObject({ producto: { id: 'c' }, segura: true })
  })
  it('un nombre parcial sigue siendo aproximado', () => {
    expect(buscarGranel(productos, 'F1', 'Limpiador')).toMatchObject({ producto: { id: 'a' }, segura: false, aproximada: true })
  })
})
