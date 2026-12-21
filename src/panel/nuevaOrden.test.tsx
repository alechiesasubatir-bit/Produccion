import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DatosOrden } from './datosOrden'
import bactipro from '../domain/__fixtures__/bactipro.json'
import type { Fragmento } from '../domain/formulaPdf'
import { NuevaOrden } from './NuevaOrden'

const m = vi.hoisted(() => ({ crearOrden: vi.fn(), crearFormula: vi.fn(), extraer: vi.fn(), agregarMp: vi.fn((_p: unknown): Promise<{ ok: boolean; codigo?: string; texto?: string }> => Promise.resolve({ ok: true })) }))
vi.mock('../lib/acciones', async (original) => ({ ...(await original<typeof import('../lib/acciones')>()), agregarMp: m.agregarMp }))

const datos: DatosOrden = {
  tanques: [
    { tanque_id: 't1', codigo: 'T-01', capacidad_l: 2000, estado: 'libre', fabricacion_id: null, producto: null, litros_restantes: null },
    { tanque_id: 't2', codigo: 'T-02', capacidad_l: 2000, estado: 'fabricando', fabricacion_id: 'fab2', producto: 'Cloro', litros_restantes: 1000 },
    { tanque_id: 't3', codigo: 'T-03', capacidad_l: 2000, estado: 'para_envasar', fabricacion_id: 'fab3', producto: 'Lavandina', litros_restantes: 300 },
    { tanque_id: 't4', codigo: 'T-04', capacidad_l: 2000, estado: 'libre', fabricacion_id: null, producto: null, litros_restantes: null },
  ],
  productos: [
    { id: 'p1', nombre: 'Lavandina', color: '#0284c7', codigo: null, tipo: 'liquido' },
    { id: 'p2', nombre: 'Cloro-test', color: '#65a30d', codigo: null, tipo: 'polvo' },
  ],
  presentaciones: [{ id: 'pr1', nombre: '5L', litros_equiv: 5 }],
  etiquetas: [{ id: 'et1', nombre: 'Etiqueta test' }],
  operarias: [
    { empleado_id: 'E1', nombre: 'Laura Paz', rol: 'fabricante' },
    { empleado_id: 'E2', nombre: 'Rosa Díaz', rol: 'operaria' },
  ],
  asignados: { fab3: 200 },
  estandares: [
    { entidad: 'fabricacion', clave: 'Lavandina', velocidad: 7.5, muestras: 2, litros_hora_std: null },
    { entidad: 'fabricacion', clave: 'Cloro-test', velocidad: 7.5, muestras: 2, litros_hora_std: null },
  ],
  lotesAbiertos: [],
  fabricacionesAbiertas: [],
}

vi.mock('./datosOrden', () => ({
  cargarDatosOrden: () => Promise.resolve(datos),
  crearOrden: m.crearOrden,
  crearFabricacionFormula: m.crearFormula,
}))
vi.mock('./leerPdf', () => ({ extraerFragmentos: m.extraer }))
vi.mock('./datosDocumentos', () => ({ subirDocumento: () => Promise.resolve({ ok: true, documentoId: null }) }))

async function abrir(props: Partial<Parameters<typeof NuevaOrden>[0]> = {}) {
  const onCreada = vi.fn()
  const onCerrar = vi.fn()
  render(<NuevaOrden abierta onCerrar={onCerrar} onCreada={onCreada} {...props} />)
  await act(async () => {})
  return { onCreada, onCerrar }
}

const campo = (etiqueta: string) => screen.getByLabelText(etiqueta)
const cambiar = (etiqueta: string, valor: string) => fireEvent.change(campo(etiqueta), { target: { value: valor } })
// Fabricación a mano: la primera materia prima (038)
const cargarMp = (codigo = 'A1', descripcion = 'Agua', cantidad = '10', n = 1) => {
  cambiar(`Código de MP ${n}`, codigo)
  cambiar(`Descripción de MP ${n}`, descripcion)
  cambiar(`Cantidad de MP ${n}`, cantidad)
}

describe('NuevaOrden · cola sin tanque (029)', () => {
  it('la fabricación puede quedar sin tanque: no pide capacidad y se crea con ese valor', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null })
    await abrir()
    cambiar('Tanque', 'sin-tanque')
    cambiar('Producto', 'p1')
    cambiar('Litros', '9000')
    cargarMp()
    expect(screen.queryByText(/Máximo/)).toBeNull()
    expect(screen.getByText(/La tablet no la muestra hasta que le asignes un tanque/)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(m.crearOrden).toHaveBeenCalledWith('fabricacion', expect.objectContaining({ tanque_id: 'sin-tanque', litros: 9000 }))
  })

  it('el envasado se puede ligar a una fabricación en cola sin tanque', async () => {
    datos.fabricacionesAbiertas = [{ id: 'fabC', producto_id: 'p1', tanque_id: null, lote: 'L-9', litros: 800, estado: 'cola', sinAsignar: 800 }]
    await abrir({ tipoInicial: 'envasado' })
    const grupo = within(campo('Fabricación a envasar')).getByRole('group', { name: 'En cola o en proceso' })
    expect(within(grupo).getByRole('option', { name: /Sin tanque · Lavandina · Lote L-9 · quedan 800 L sin asignar/ })).toBeInTheDocument()
    cambiar('Fabricación a envasar', 'fabC')
    cambiar('Presentación', 'pr1')
    cambiar('Cantidad', '200')
    // 200 × 5 L = 1000 L > 800 L: avisa pero deja crear
    expect(screen.getByText(/Quedan 800 L sin asignar en la fabricación y esta orden usa 1000 L/)).toBeInTheDocument()
    datos.fabricacionesAbiertas = []
  })
})

describe('NuevaOrden · fabricación', () => {
  it('no deja pasar la capacidad del tanque', async () => {
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '2500')
    cargarMp()
    expect(screen.getByText('Máximo 2000 L.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Crear orden' })).toBeDisabled()
  })

  it('ofrece todos los tanques: los ocupados, marcados, porque la orden espera en cola (061)', async () => {
    await abrir()
    const opciones = within(campo('Tanque')).getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toContain('T-01 · 2000 L')
    expect(opciones).toContain('T-02 · 2000 L (ocupado)')
    expect(opciones).toContain('T-03 · 2000 L (ocupado)')
    cambiar('Tanque', 't2')
    expect(screen.queryByText('Ese tanque no está libre.')).not.toBeInTheDocument()
    expect(screen.getByText(/T-02 está ocupado: la orden queda en cola/)).toBeInTheDocument()
  })

  it('tanque ocupado por otra orden: mensaje humano', async () => {
    m.crearOrden.mockResolvedValue({
      error: { code: '23505', message: 'duplicate key value violates unique constraint "fabricaciones_tanque_abierta_uk"' },
    })
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '1200')
    cargarMp()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Ese tanque ya tiene una orden abierta.')
  })

  it('crea la orden con los datos del formulario', async () => {
    m.crearOrden.mockResolvedValue({ error: null })
    const { onCreada } = await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '1200')
    cargarMp()
    cambiar('Lote', 'L-1')
    cambiar('Vencimiento', '2028-01-31')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(m.crearOrden).toHaveBeenLastCalledWith('fabricacion', {
      tanque_id: 't1',
      producto_id: 'p1',
      litros: 1200,
      lote: 'L-1',
      operaria_id: null,
      vencimiento: '2028-01-31',
      prioritaria: false,
    })
    expect(onCreada).toHaveBeenCalled()
  })

  it('«Prioridad alta» viaja con la fabricación (030)', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null })
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '500')
    cargarMp()
    fireEvent.click(screen.getByRole('checkbox', { name: /Prioridad alta/ }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(m.crearOrden).toHaveBeenCalledWith('fabricacion', expect.objectContaining({ prioritaria: true }))
  })
})

describe('NuevaOrden · cargar envasado de la fabricación recién creada', () => {
  const nueva = { id: 'nueva', producto_id: 'p1', tanque_id: null, lote: 'L-9', litros: 600, estado: 'cola', sinAsignar: 600 }

  it('a mano: no cierra, confirma y «Cargar envasado» abre Envasado en PDF con «Cargar a mano» y la fabricación elegida', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null, id: 'nueva' })
    const { onCreada } = await abrir()
    cambiar('Tanque', 'sin-tanque')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(onCreada).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Fabricación creada · Lavandina · 600 L')
    datos.fabricacionesAbiertas = [nueva]
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cargar envasado para esta fabricación' })))
    expect(screen.getByRole('button', { name: 'Envasado' })).toHaveAttribute('aria-pressed', 'true')
    expect(campo('PDF de envasado')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar a mano' }))
    expect(campo('Fabricación a envasar')).toHaveValue('nueva')
    datos.fabricacionesAbiertas = []
  })

  it('a mano: «Listo» cierra y recarga el tablero', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null, id: 'nueva' })
    const { onCreada } = await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(onCreada).toHaveBeenCalledTimes(1)
  })

  it('desde el PDF de fórmula: la tarjeta creada ofrece cargar su envasado y la ventana no se cierra sola', async () => {
    m.extraer.mockResolvedValue(bactipro as Fragmento[])
    m.crearFormula.mockReset().mockResolvedValue({ ok: true, id: 'nueva' })
    const { onCreada } = await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Subir PDF de fórmula' }))
    const archivo = new File(['%PDF'], 'B.pdf', { type: 'application/pdf' })
    await act(async () => fireEvent.change(campo('PDF de la fórmula'), { target: { files: [archivo] } }))
    const t = screen.getByRole('region', { name: /Lote 17702/ })
    fireEvent.change(within(t).getByLabelText('Tanque'), { target: { value: 't1' } })
    fireEvent.change(within(t).getByLabelText('Producto'), { target: { value: 'p1' } })
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    expect(onCreada).not.toHaveBeenCalled()
    datos.fabricacionesAbiertas = [nueva]
    await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Cargar envasado para esta fabricación' })))
    expect(screen.getByRole('button', { name: 'Envasado' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar a mano' }))
    expect(campo('Fabricación a envasar')).toHaveValue('nueva')
    datos.fabricacionesAbiertas = []
  })
})

describe('NuevaOrden · PDF de fórmula', () => {
  it('la tarjeta ofrece también los tanques ocupados (marcados) y dos tarjetas pueden ir al mismo (061)', async () => {
    const fr = bactipro as Fragmento[]
    m.extraer.mockResolvedValue([...fr, ...fr.map((f) => ({ ...f, pagina: 2, str: f.str === '17702' ? '17703' : f.str }))])
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Subir PDF de fórmula' }))
    const archivo = new File(['%PDF'], 'B.pdf', { type: 'application/pdf' })
    await act(async () => fireEvent.change(campo('PDF de la fórmula'), { target: { files: [archivo] } }))
    const a = screen.getByRole('region', { name: /Lote 17702/ })
    const b = screen.getByRole('region', { name: /Lote 17703/ })
    fireEvent.change(within(a).getByLabelText('Tanque'), { target: { value: 't2' } })
    const opciones = within(b).getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toContain('T-02 · 2000 L (ocupado)')
    expect(opciones).toContain('T-01 · 2000 L')
  })

  it('en Fabricación alterna entre el formulario y la subida del PDF', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Subir PDF de fórmula' }))
    expect(campo('PDF de la fórmula')).toBeInTheDocument()
    expect(screen.queryByLabelText('Litros')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar a mano' }))
    expect(campo('Litros')).toBeInTheDocument()
  })

  it('si creó alguna y cierra con otra pendiente, avisa onCreada (para recargar el tablero)', async () => {
    const fr = bactipro as Fragmento[]
    m.extraer.mockResolvedValue([...fr, ...fr.map((f) => ({ ...f, pagina: 2, str: f.str === '17702' ? '17703' : f.str }))])
    m.crearFormula.mockResolvedValueOnce({ ok: true, id: 'a' }).mockResolvedValueOnce({ ok: false, codigo: 'TANQUE_OCUPADO', texto: 'x' })
    const { onCreada, onCerrar } = await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Subir PDF de fórmula' }))
    const archivo = new File(['%PDF'], 'B.pdf', { type: 'application/pdf' })
    await act(async () => fireEvent.change(campo('PDF de la fórmula'), { target: { files: [archivo] } }))
    for (const [lote, tanque] of [['17702', 't1'], ['17703', 't4']]) {
      const t = screen.getByRole('region', { name: new RegExp(`Lote ${lote}`) })
      fireEvent.change(within(t).getByLabelText('Tanque'), { target: { value: tanque } })
      fireEvent.change(within(t).getByLabelText('Producto'), { target: { value: 'p1' } })
      fireEvent.change(within(t).getByLabelText('Vencimiento'), { target: { value: '2028-10-21' } })
      await act(async () => fireEvent.click(within(t).getByRole('button', { name: 'Crear' })))
    }
    expect(onCreada).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCreada).toHaveBeenCalledTimes(1)
    expect(onCerrar).not.toHaveBeenCalled()
  })

  it('sin crear nada, cerrar es solo cerrar', async () => {
    const { onCreada, onCerrar } = await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Subir PDF de fórmula' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onCerrar).toHaveBeenCalledTimes(1)
    expect(onCreada).not.toHaveBeenCalled()
  })

  it('ya no existe el escaneo con IA; Envasado y Fraccionado son solo manuales', async () => {
    await abrir()
    expect(screen.queryByRole('button', { name: /escane/i })).not.toBeInTheDocument()
    for (const tipo of ['Envasado', 'Fraccionado']) {
      fireEvent.click(screen.getByRole('button', { name: tipo }))
      expect(screen.queryByRole('button', { name: /escane/i })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Subir PDF de fórmula' })).not.toBeInTheDocument()
    }
  })
})

describe('NuevaOrden · proyección', () => {
  it('muestra el tiempo estimado con la velocidad histórica', async () => {
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp()
    expect(screen.getByText('~80 min (histórico 7,5 L/min)')).toBeInTheDocument()
  })
  it('un polvo se proyecta en kg/min', async () => {
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p2')
    cambiar('Litros', '600')
    cargarMp()
    expect(screen.getByText('~80 min (histórico 7,5 kg/min)')).toBeInTheDocument()
  })
})

describe('NuevaOrden · envasado', () => {
  it('avisa si usa más de lo que queda sin asignar (descuenta envasados en cola) pero deja crear', async () => {
    await abrir({ tipoInicial: 'envasado' })
    expect(within(campo('Fabricación a envasar')).getByRole('option', { name: /T-03/ })).toHaveTextContent('quedan 100 L sin asignar')
    cambiar('Fabricación a envasar', 'fab3')
    cambiar('Presentación', 'pr1')
    cambiar('Cantidad', '40')
    expect(screen.getByRole('status')).toHaveTextContent('Quedan 100 L sin asignar en la fabricación y esta orden usa 200 L. Se pasa del granel: no se va a poder iniciar.')
    expect(screen.getByRole('button', { name: 'Crear orden' })).toBeEnabled()
  })
})

describe('NuevaOrden · abierta desde un tanque listo', () => {
  it('Cargar envasado la abre en Envasado con ese tanque ya elegido', async () => {
    await abrir({ tipoInicial: 'envasado', fabricacionInicial: 'fab3' })
    expect(screen.getByRole('button', { name: 'Envasado' })).toHaveAttribute('aria-pressed', 'true')
    expect(campo('Fabricación a envasar')).toHaveValue('fab3')
  })
})

describe('NuevaOrden · etiquetado Sí/No', () => {
  for (const [tipo, extra] of [['envasado', 'Fabricación a envasar'], ['fraccionado', 'Tipo']] as const) {
    it(`${tipo}: No por defecto, Sí pide etiqueta activa`, async () => {
      await abrir({ tipoInicial: tipo })
      const grupo = screen.getByRole('group', { name: 'Etiquetado' })
      expect(within(grupo).getByRole('radio', { name: 'No' })).toBeChecked()
      expect(screen.queryByLabelText('Etiqueta')).not.toBeInTheDocument()
      fireEvent.click(within(grupo).getByRole('radio', { name: 'Sí' }))
      const opciones = within(campo('Etiqueta')).getAllByRole('option').map((o) => o.textContent)
      expect(opciones).toEqual(['Elegí una etiqueta', 'Etiqueta test'])
      expect(screen.getByText('Elegí una etiqueta.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Crear orden' })).toBeDisabled()
      expect(extra).toBeTruthy()
    })
  }

  it('envasado con etiqueta inserta etiqueta_id y no etiquetar', async () => {
    m.crearOrden.mockResolvedValue({ error: null })
    await abrir({ tipoInicial: 'envasado' })
    cambiar('Fabricación a envasar', 'fab3')
    cambiar('Presentación', 'pr1')
    cambiar('Cantidad', '10')
    fireEvent.click(screen.getByRole('radio', { name: 'Sí' }))
    cambiar('Etiqueta', 'et1')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    const [, datosIns] = m.crearOrden.mock.lastCall as [string, Record<string, unknown>]
    expect(datosIns.etiqueta_id).toBe('et1')
    expect(datosIns).not.toHaveProperty('etiquetar')
    expect(datosIns).not.toHaveProperty('etiquetado')
  })

  for (const tipo of ['envasado', 'fraccionado'] as const) {
    it(`${tipo}: con Sí se ve el texto de ayuda; con No no`, async () => {
      await abrir({ tipoInicial: tipo })
      const ayuda = 'Se crea la orden de etiquetado con esta presentación y cantidad.'
      expect(screen.queryByText(ayuda)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('radio', { name: 'Sí' }))
      expect(screen.getByText(ayuda)).toBeInTheDocument()
    })
  }

  it('sin etiquetado manda etiqueta_id null', async () => {
    m.crearOrden.mockResolvedValue({ error: null })
    await abrir({ tipoInicial: 'fraccionado' })
    cambiar('Tipo', 'Sachet')
    cambiar('Cantidad', '5')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    const [, datosIns] = m.crearOrden.mock.lastCall as [string, Record<string, unknown>]
    expect(datosIns.etiqueta_id).toBeNull()
  })

  it('ETIQUETA_INACTIVA del servidor se muestra', async () => {
    m.crearOrden.mockResolvedValue({ error: { code: 'PC001', message: 'ETIQUETA_INACTIVA' } })
    await abrir({ tipoInicial: 'fraccionado' })
    cambiar('Tipo', 'Sachet')
    cambiar('Cantidad', '5')
    fireEvent.click(screen.getByRole('radio', { name: 'Sí' }))
    cambiar('Etiqueta', 'et1')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(screen.getByRole('alert')).toHaveTextContent('Esa etiqueta está desactivada.')
  })
})

describe('NuevaOrden · fabricación a mano con materias primas (038)', () => {
  it('sin materias primas no deja crear y lo dice', async () => {
    m.crearOrden.mockReset()
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    expect(screen.getByText('Completá código, descripción y cantidad (mayor que 0) de cada materia prima.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Crear orden' })).toBeDisabled()
  })

  it('con dos filas crea la orden y carga cada materia prima', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null, id: 'nueva' })
    m.agregarMp.mockReset().mockResolvedValue({ ok: true })
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp('A1', 'Agua', '500')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar materia prima' }))
    cargarMp('B2', 'Esencia', '0,5', 2)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(m.agregarMp.mock.calls.map((c) => c[0])).toEqual([
      { fabricacionId: 'nueva', codigo: 'A1', descripcion: 'Agua', cantidad: 500 },
      { fabricacionId: 'nueva', codigo: 'B2', descripcion: 'Esencia', cantidad: 0.5 },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Fabricación creada')
  })

  it('si una materia prima no se guarda, la orden queda creada y avisa', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null, id: 'nueva' })
    m.agregarMp.mockReset().mockResolvedValue({ ok: false, codigo: 'DATOS_INVALIDOS', texto: 'x' })
    await abrir()
    cambiar('Tanque', 't1')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    expect(screen.getByRole('status')).toHaveTextContent('Fabricación creada')
    expect(screen.getByRole('alert')).toHaveTextContent('1 materia prima no se pudo guardar: cargala desde el detalle de la fabricación.')
  })
})

describe('NuevaOrden · guardado de las materias primas (revisión 038)', () => {
  it('las guarda de a una, en el orden de la lista, con el botón deshabilitado hasta terminar', async () => {
    m.crearOrden.mockReset().mockResolvedValue({ error: null, id: 'nueva' })
    let soltarPrimera: (v: { ok: boolean }) => void = () => {}
    m.agregarMp
      .mockReset()
      .mockImplementationOnce(() => new Promise((res) => (soltarPrimera = res)))
      .mockResolvedValue({ ok: true })
    await abrir()
    cambiar('Tanque', 'sin-tanque')
    cambiar('Producto', 'p1')
    cambiar('Litros', '600')
    cargarMp('A1', 'Agua', '500')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar materia prima' }))
    cargarMp('B2', 'Esencia', '1', 2)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Crear orden' })))
    // la primera todavía no respondió: la segunda no salió y no se puede volver a crear
    expect(m.agregarMp).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Crear orden' })).toBeDisabled()
    await act(async () => soltarPrimera({ ok: true }))
    expect(m.agregarMp.mock.calls.map((c) => (c[0] as { codigo: string }).codigo)).toEqual(['A1', 'B2'])
    expect(m.crearOrden).toHaveBeenCalledTimes(1)
  })
})

