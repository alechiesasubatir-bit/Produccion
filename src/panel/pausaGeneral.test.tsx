import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilaFlujo } from '../domain/flujo'
import { BotonPausaGeneral, FranjaPausa } from './PausaGeneral'

const m = vi.hoisted(() => ({
  flujo: [] as unknown[],
  operarias: [] as { empleado_id: string; nombre: string }[],
  ordenesPausa: [] as unknown[],
  etiquetados: [] as unknown[],
  ultimasPausas: new Map<string, string>(),
  yaDeclarado: new Map<string, { previo: Record<string, number>; enPallets: Record<string, number> }>(),
  pausaGeneral: vi.fn(),
  arranqueGeneral: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('./datosFlujo', () => ({
  cargarFlujo: () => Promise.resolve(m.flujo),
  cargarOperarias: () => Promise.resolve(m.operarias),
}))
vi.mock('./datosPausaGeneral', () => ({
  cargarOrdenesPausa: () => Promise.resolve(m.ordenesPausa),
  cargarUltimasPausas: () => Promise.resolve(m.ultimasPausas),
  cargarYaDeclarado: () => Promise.resolve(m.yaDeclarado),
}))
vi.mock('./datosEtiquetados', () => ({ cargarEtiquetados: () => Promise.resolve(m.etiquetados) }))
vi.mock('../lib/acciones', () => ({ pausaGeneral: m.pausaGeneral, arranqueGeneral: m.arranqueGeneral }))

const fila = (over: Partial<FilaFlujo>): FilaFlujo => ({
  entidad: 'fabricacion',
  id: 'f1',
  estado: 'fabricando',
  producto: 'Shampoo',
  color: null,
  tanque_codigo: 'T1',
  presentacion: null,
  cantidad: null,
  litros: 500,
  lote: null,
  descripcion: null,
  operaria_1: null,
  operaria_2: null,
  listo: false,
  inicio: '2026-11-16T12:00:00Z',
  min_efectivos: null,
  corriendo: true,
  created_at: '2026-11-16T11:00:00Z',
  fin: null,
  fabricacion_id: null,
  litros_restantes: null,
  producto_tipo: 'liquido',
  operarias: [],
  etiqueta: null,
  control_intento: null,
  control_rechazo: null,
  lote_doc: null,
  granel_id: null,
  origen: 'formula',
  ...over,
} as FilaFlujo)

const op = (empleado_id: string, nombre: string) => ({ empleado_id, nombre, desde: '2026-11-16T12:00:00Z' })

const PAUSA = { id: 'p1', inicio: '2026-11-16T21:30:00Z' } // 18:30 en Montevideo

const montar = async (pausa: { id: string; inicio: string } | null) => {
  await act(async () => {
    render(<BotonPausaGeneral pausa={pausa} />)
  })
}

const abrir = async (nombre: RegExp | string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nombre }))
  })
}

describe('BotonPausaGeneral', () => {
  beforeEach(() => {
    m.flujo = []
    m.operarias = []
    m.ordenesPausa = []
    m.etiquetados = []
    m.ultimasPausas = new Map()
    m.pausaGeneral.mockReset().mockResolvedValue({ ok: true, pausaId: 'p1' })
    m.arranqueGeneral.mockReset().mockResolvedValue({ ok: true })
  })

  it('sin pausa dice «Pausa General»', async () => {
    await montar(null)
    expect(screen.getByRole('button', { name: 'Pausa General' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arranque/ })).not.toBeInTheDocument()
  })

  it('con pausa dice «Arranque» y «en pausa desde HH:MM»', async () => {
    await montar(PAUSA)
    expect(screen.getByRole('button', { name: /Arranque/ })).toBeInTheDocument()
    expect(screen.getByText('en pausa desde 18:30')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pausa General' })).not.toBeInTheDocument()
  })

  it('si la pausa cambia con el diálogo de pausa abierto, se cierra (no se vuelve Arranque)', async () => {
    m.flujo = [fila({})]
    let r!: ReturnType<typeof render>
    await act(async () => {
      r = render(<BotonPausaGeneral pausa={null} />)
    })
    await abrir('Pausa General')
    expect(screen.getByRole('dialog', { name: 'Pausa General' })).toBeInTheDocument()
    await act(async () => {
      r.rerender(<BotonPausaGeneral pausa={PAUSA} />)
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // y no reaparece si la pausa vuelve a cambiar
    await act(async () => {
      r.rerender(<BotonPausaGeneral pausa={null} />)
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('si levantan la pausa con el diálogo de arranque abierto, se cierra (no se vuelve Pausa General)', async () => {
    let r!: ReturnType<typeof render>
    await act(async () => {
      r = render(<BotonPausaGeneral pausa={PAUSA} />)
    })
    await abrir(/Arranque/)
    expect(screen.getByRole('dialog', { name: 'Arranque' })).toBeInTheDocument()
    await act(async () => {
      r.rerender(<BotonPausaGeneral pausa={null} />)
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('tras una pausa exitosa avisa para recargar la pausa', async () => {
    m.flujo = [fila({})]
    const onCambio = vi.fn()
    await act(async () => {
      render(<BotonPausaGeneral pausa={null} onCambio={onCambio} />)
    })
    await abrir('Pausa General')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar pausa' }))
    })
    expect(onCambio).toHaveBeenCalledTimes(1)
  })

  describe('diálogo de pausa', () => {
    it('un etiquetado en marcha también pide lo que etiquetó cada operaria, en unidades', async () => {
      const etq = (over: Record<string, unknown>) => ({
        id: 'q1', estado: 'activo', origen_entidad: 'envasado', origen_id: 'v1', etiqueta: 'Frente 1 L', producto: 'Lavandina',
        color: null, presentacion: '1 L', lote: 'L-1', cantidad: 100, hecho: 0, inicio: null, fin: null,
        created_at: '2026-11-16T11:00:00Z', min_efectivos: null, corriendo: true, operarias: [], asignadas: [], participaciones: [], ...over,
      })
      m.etiquetados = [
        etq({ operarias: [op('e2', 'Bea')] }),
        etq({ id: 'q2', estado: 'cola', etiqueta: 'En cola', operarias: [] }),
        etq({ id: 'q3', estado: 'finalizado', etiqueta: 'Terminado', operarias: [] }),
      ]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      expect(within(dialogo).getByRole('heading', { name: 'Etiquetado' })).toBeInTheDocument()
      expect(within(dialogo).getByText('Lavandina')).toBeInTheDocument()
      expect(within(dialogo).getByText('Frente 1 L')).toBeInTheDocument()
      expect(within(dialogo).queryByText('En cola')).not.toBeInTheDocument()
      const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar pausa' })
      expect(confirmar).toBeDisabled()
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Bea'), { target: { value: '40' } })
      expect(confirmar).toBeEnabled()
      await act(async () => {
        fireEvent.click(confirmar)
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([{ entidad: 'etiquetado', id: 'q1', empleadoId: 'e2', cantidad: 40, unidad: 'u' }])
    })

    it('lista las órdenes agrupadas, exige las cantidades y llama pausaGeneral con lo tipeado', async () => {
      m.flujo = [
        fila({ entidad: 'fabricacion', id: 'f1', producto: 'Shampoo', operarias: [op('e1', 'Ana')] }),
        fila({
          entidad: 'envasado',
          id: 'v1',
          estado: 'activo',
          producto: 'Acondicionador',
          presentacion: 'Bidón 5 L',
          operarias: [op('e2', 'Bea'), op('e3', 'Caro')],
        }),
        fila({ entidad: 'fabricacion', id: 'f9', estado: 'finalizada', producto: 'Viejo' }),
      ]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      expect(within(dialogo).getByRole('heading', { name: 'Fabricación' })).toBeInTheDocument()
      expect(within(dialogo).getByRole('heading', { name: 'Envasado' })).toBeInTheDocument()
      expect(within(dialogo).getByText('Shampoo')).toBeInTheDocument()
      expect(within(dialogo).getByText('Acondicionador')).toBeInTheDocument()
      expect(within(dialogo).queryByText('Viejo')).not.toBeInTheDocument()

      const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar pausa' })
      expect(confirmar).toBeDisabled()
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Bea'), { target: { value: '120' } })
      expect(confirmar).toBeDisabled()
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Caro'), { target: { value: '80,5' } })
      expect(confirmar).toBeEnabled()

      await act(async () => {
        fireEvent.click(confirmar)
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([
        { entidad: 'envasado', id: 'v1', empleadoId: 'e2', cantidad: 120, unidad: 'u' },
        { entidad: 'envasado', id: 'v1', empleadoId: 'e3', cantidad: 80.5, unidad: 'u' },
      ])
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('sin nada cargado, Escape cierra sin preguntar', async () => {
      m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', operarias: [op('e2', 'Bea')] })]
      await montar(null)
      await abrir('Pausa General')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('con cantidades cargadas, Escape, click afuera, × o Cancelar preguntan antes de descartar', async () => {
      m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', operarias: [op('e2', 'Bea')] })]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Bea'), { target: { value: '120' } })

      const intentos = [
        () => fireEvent.keyDown(window, { key: 'Escape' }),
        () => fireEvent.click(dialogo.parentElement as HTMLElement),
        () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' })),
        () => fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' })),
      ]
      for (const intento of intentos) {
        intento()
        expect(within(dialogo).getByRole('alert')).toHaveTextContent('¿Descartar las cantidades cargadas?')
        fireEvent.click(within(dialogo).getByRole('button', { name: 'Seguir' }))
        expect(within(dialogo).getByLabelText('Cantidad de Bea')).toHaveValue('120')
      }

      fireEvent.keyDown(window, { key: 'Escape' })
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Descartar' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('envasado y fraccionado se declaran en unidades, aunque el producto sea polvo (032)', async () => {
      m.flujo = [
        fila({ entidad: 'fraccionado', id: 'r1', estado: 'activo', producto: 'Detergente polvo', producto_tipo: 'polvo', operarias: [op('e1', 'Ana')] }),
      ]
      await montar(null)
      await abrir('Pausa General')
      expect(screen.getByRole('heading', { name: 'Fraccionado' })).toBeInTheDocument()
      expect(screen.queryByLabelText('Unidad de Detergente polvo')).toBeNull()
      expect(screen.getByText('unidades')).toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('Cantidad de Ana'), { target: { value: '3' } })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar pausa' }))
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([
        { entidad: 'fraccionado', id: 'r1', empleadoId: 'e1', cantidad: 3, unidad: 'u' },
      ])
    })

    it('cantidad 0: explica que hay que poner el motivo y solo con motivo deja confirmar', async () => {
      m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Acondicionador', operarias: [op('e2', 'Bea')] })]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar pausa' })
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Bea'), { target: { value: 'abc' } })
      expect(within(dialogo).getByText('Poné un número: lo que hizo, o 0 si no hizo nada.')).toBeInTheDocument()
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Bea'), { target: { value: '0' } })
      expect(within(dialogo).getByText(/Con 0 hay que explicar por qué/)).toBeInTheDocument()
      expect(confirmar).toBeDisabled()
      fireEvent.change(within(dialogo).getByLabelText('Por qué Bea hizo 0'), { target: { value: ' recién empezaba ' } })
      expect(within(dialogo).queryByText(/Con 0 hay que explicar por qué/)).not.toBeInTheDocument()
      expect(confirmar).toBeEnabled()
      await act(async () => {
        fireEvent.click(confirmar)
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([
        { entidad: 'envasado', id: 'v1', empleadoId: 'e2', cantidad: 0, unidad: 'u', motivo: 'recién empezaba' },
      ])
    })

    it('un fraccionado tildado «Pausar sin declarar cantidad» no pide cantidades (069)', async () => {
      m.flujo = [
        fila({ entidad: 'fraccionado', id: 'r1', estado: 'activo', producto: 'Soda', operarias: [op('e1', 'Ana'), op('e2', 'Bea')] }),
        fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Lavandina', operarias: [op('e3', 'Caro')] }),
      ]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      // el envasado no tiene la opción: solo los fraccionados
      expect(within(dialogo).getAllByRole('checkbox', { name: 'Pausar sin declarar cantidad' })).toHaveLength(1)
      const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar pausa' })
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Caro'), { target: { value: '30' } })
      expect(confirmar).toBeDisabled()
      fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Pausar sin declarar cantidad' }))
      expect(within(dialogo).queryByLabelText('Cantidad de Ana')).not.toBeInTheDocument()
      expect(within(dialogo).getByText('Ana, Bea')).toBeInTheDocument()
      expect(confirmar).toBeEnabled()
      await act(async () => {
        fireEvent.click(confirmar)
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([{ entidad: 'envasado', id: 'v1', empleadoId: 'e3', cantidad: 30, unidad: 'u' }], ['r1'])
    })

    it('en una orden ya pausada no pide cantidad a quien ya declaró al pausar (073)', async () => {
      m.flujo = [
        fila({
          entidad: 'envasado',
          id: 'v1',
          estado: 'pausado',
          producto: 'Lavandina',
          // Bea entró en la pausa (072, ya declaró); Caro estaba desde antes (pausa vieja, sin declarar)
          operarias: [
            { empleado_id: 'e2', nombre: 'Bea', desde: '2026-11-16T18:00:00Z' },
            { empleado_id: 'e3', nombre: 'Caro', desde: '2026-11-16T12:00:00Z' },
          ],
        }),
        fila({ entidad: 'envasado', id: 'v2', estado: 'pausado', producto: 'Soda', operarias: [{ empleado_id: 'e4', nombre: 'Dora', desde: '2026-11-16T18:00:00Z' }] }),
      ]
      m.ultimasPausas = new Map([
        ['envasado:v1', '2026-11-16T18:00:00Z'],
        ['envasado:v2', '2026-11-16T18:00:00Z'],
      ])
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      expect(within(dialogo).queryByLabelText('Cantidad de Bea')).not.toBeInTheDocument()
      expect(within(dialogo).queryByLabelText('Cantidad de Dora')).not.toBeInTheDocument()
      expect(within(dialogo).getByText('Bea: ya declaró al pausar')).toBeInTheDocument()
      expect(within(dialogo).getByText('Dora: ya declaró al pausar')).toBeInTheDocument()
      const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar pausa' })
      expect(confirmar).toBeDisabled()
      fireEvent.change(within(dialogo).getByLabelText('Cantidad de Caro'), { target: { value: '12' } })
      expect(confirmar).toBeEnabled()
      await act(async () => {
        fireEvent.click(confirmar)
      })
      expect(m.pausaGeneral).toHaveBeenCalledWith([{ entidad: 'envasado', id: 'v1', empleadoId: 'e3', cantidad: 12, unidad: 'u' }])
    })

    it('destildar vuelve a pedir las cantidades del fraccionado (069)', async () => {
      m.flujo = [fila({ entidad: 'fraccionado', id: 'r1', estado: 'activo', producto: 'Soda', operarias: [op('e1', 'Ana')] })]
      await montar(null)
      await abrir('Pausa General')
      const dialogo = screen.getByRole('dialog', { name: 'Pausa General' })
      const tilde = within(dialogo).getByRole('checkbox', { name: 'Pausar sin declarar cantidad' })
      fireEvent.click(tilde)
      fireEvent.click(tilde)
      expect(within(dialogo).getByLabelText('Cantidad de Ana')).toBeInTheDocument()
      expect(within(dialogo).getByRole('button', { name: 'Confirmar pausa' })).toBeDisabled()
    })

    it('un fraccionado sin producto se nombra por su descripción', async () => {
      m.flujo = [
        fila({ entidad: 'fraccionado', id: 'r1', estado: 'activo', producto: null, descripcion: 'Pulidor pote', operarias: [op('e1', 'Ana')] }),
      ]
      await montar(null)
      await abrir('Pausa General')
      expect(screen.getByText('Pulidor pote')).toBeInTheDocument()
      expect(screen.queryByText('Sin producto')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Cantidad de Ana')).toBeInTheDocument()
    })

    it('muestra el error del servidor', async () => {
      m.flujo = [fila({})]
      m.pausaGeneral.mockResolvedValue({ ok: false, codigo: 'PAUSA_GENERAL_ACTIVA', texto: 'Ya hay una pausa general en curso.' })
      await montar(null)
      await abrir('Pausa General')
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar pausa' }))
      })
      expect(screen.getByRole('alert')).toHaveTextContent('Ya hay una pausa general en curso.')
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('sin órdenes muestra «No hay órdenes en marcha» y no deja confirmar', async () => {
      m.flujo = [fila({ estado: 'cola' })]
      await montar(null)
      await abrir('Pausa General')
      expect(screen.getByText('No hay órdenes en marcha')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Confirmar pausa' })).toBeDisabled()
    })
  })

  describe('diálogo de arranque', () => {
    beforeEach(() => {
      m.operarias = [
        { empleado_id: 'e1', nombre: 'Ana' },
        { empleado_id: 'e2', nombre: 'Bea' },
        { empleado_id: 'e3', nombre: 'Caro' },
      ]
      m.flujo = [
        fila({ entidad: 'fabricacion', id: 'f1', estado: 'pausada', producto: 'Shampoo' }),
        fila({ entidad: 'envasado', id: 'v1', estado: 'pausado', producto: 'Acondicionador' }),
        fila({ entidad: 'fabricacion', id: 'f2', estado: 'finalizada', producto: 'Jabón' }),
        fila({ entidad: 'fabricacion', id: 'f3', estado: 'fabricando', producto: 'Crema' }),
      ]
      m.ordenesPausa = [
        { pausa_id: 'p1', entidad: 'fabricacion', entidad_id: 'f1', estaba: 'en_curso', operarias: ['e1'] },
        { pausa_id: 'p1', entidad: 'envasado', entidad_id: 'v1', estaba: 'pausada', operarias: ['e2'] },
        { pausa_id: 'p1', entidad: 'fabricacion', entidad_id: 'f2', estaba: 'en_curso', operarias: ['e3'] },
        { pausa_id: 'p1', entidad: 'fabricacion', entidad_id: 'f3', estaba: 'en_curso', operarias: ['e3'] },
      ]
    })

    const orden = (producto: string) => screen.getByRole('group', { name: producto })

    it('prellena reanudar y operarias; las cerradas no tienen controles', async () => {
      await montar(PAUSA)
      await abrir(/Arranque/)
      expect(within(orden('Shampoo')).getByRole('checkbox', { name: 'Reanudar' })).toBeChecked()
      expect(within(orden('Shampoo')).getByRole('checkbox', { name: 'Ana' })).toBeChecked()
      expect(within(orden('Acondicionador')).getByRole('checkbox', { name: 'Reanudar' })).not.toBeChecked()
      expect(within(orden('Acondicionador')).getByRole('checkbox', { name: 'Bea' })).toBeChecked()

      expect(within(orden('Jabón')).getByText('cerrada en la noche')).toBeInTheDocument()
      expect(within(orden('Jabón')).queryByRole('checkbox')).not.toBeInTheDocument()
      expect(within(orden('Crema')).getByText('reanudada durante la noche')).toBeInTheDocument()
      expect(within(orden('Crema')).queryByRole('checkbox')).not.toBeInTheDocument()
    })

    it('con cambios, cerrar el arranque pregunta antes de descartar', async () => {
      await montar(PAUSA)
      await abrir(/Arranque/)
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await abrir(/Arranque/)
      fireEvent.click(within(orden('Acondicionador')).getByRole('checkbox', { name: 'Reanudar' }))
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.getByRole('alert')).toHaveTextContent('¿Descartar los cambios del arranque?')
      fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('destildar a todas las operarias de una orden marcada pide elegir una', async () => {
      await montar(PAUSA)
      await abrir(/Arranque/)
      fireEvent.click(within(orden('Shampoo')).getByRole('checkbox', { name: 'Ana' }))
      expect(within(orden('Shampoo')).getByText('Elegí al menos una operaria.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Confirmar arranque' })).toBeDisabled()
    })

    it('confirma solo con las marcadas, con las operarias sumadas', async () => {
      await montar(PAUSA)
      await abrir(/Arranque/)
      fireEvent.change(within(orden('Shampoo')).getByLabelText('Sumar operaria'), { target: { value: 'e3' } })
      expect(within(orden('Shampoo')).getByRole('checkbox', { name: 'Caro' })).toBeChecked()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar arranque' }))
      })
      expect(m.arranqueGeneral).toHaveBeenCalledWith([{ entidad: 'fabricacion', id: 'f1', empleados: ['e1', 'e3'] }])
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('una operaria de anoche que ya no está activa no se premarca ni se muestra', async () => {
      m.operarias = m.operarias.filter((o) => o.empleado_id !== 'e1')
      m.flujo = [...m.flujo, fila({ entidad: 'envasado', id: 'v9', estado: 'activo', operarias: [op('e1', 'Ana')] })]
      await montar(PAUSA)
      await abrir(/Arranque/)
      expect(within(orden('Shampoo')).queryByRole('checkbox', { name: 'Ana' })).not.toBeInTheDocument()
      expect(within(orden('Shampoo')).queryByText('Operaria')).not.toBeInTheDocument()
      expect(within(orden('Shampoo')).getByText('Elegí al menos una operaria.')).toBeInTheDocument()
    })

    it('un etiquetado congelado se ofrece y se reanuda; la misma operaria puede volver a un envasado y a un etiquetado', async () => {
      m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'pausado', producto: 'Acondicionador' })]
      m.ordenesPausa = [
        { pausa_id: 'p1', entidad: 'envasado', entidad_id: 'v1', estaba: 'en_curso', operarias: ['e2'] },
        { pausa_id: 'p1', entidad: 'etiquetado', entidad_id: 'q1', estaba: 'en_curso', operarias: ['e2'] },
      ]
      m.etiquetados = [
        {
          id: 'q1', estado: 'pausado', origen_entidad: 'envasado', origen_id: 'v1', etiqueta: 'Frente 1 L', producto: 'Lavandina',
          color: null, presentacion: '1 L', lote: 'L-1', cantidad: 100, hecho: 0, inicio: null, fin: null,
          created_at: '2026-11-16T11:00:00Z', min_efectivos: null, corriendo: false, operarias: [], asignadas: [], participaciones: [],
        },
      ]
      await montar(PAUSA)
      await abrir(/Arranque/)
      const dialogo = screen.getByRole('dialog', { name: 'Arranque' })
      expect(within(dialogo).getByRole('heading', { name: 'Etiquetado' })).toBeInTheDocument()
      expect(within(orden('Lavandina')).getByText('Frente 1 L')).toBeInTheDocument()
      expect(within(orden('Lavandina')).getByRole('checkbox', { name: 'Reanudar' })).toBeChecked()
      expect(within(orden('Lavandina')).getByRole('checkbox', { name: 'Bea' })).toBeChecked()
      expect(within(dialogo).queryByText(/ya está en otro/)).not.toBeInTheDocument()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar arranque' }))
      })
      expect(m.arranqueGeneral).toHaveBeenCalledWith([
        { entidad: 'envasado', id: 'v1', empleados: ['e2'] },
        { entidad: 'etiquetado', id: 'q1', empleados: ['e2'] },
      ])
    })

    it('tras el arranque exitoso avisa para recargar la pausa', async () => {
      const onCambio = vi.fn()
      await act(async () => {
        render(<BotonPausaGeneral pausa={PAUSA} onCambio={onCambio} />)
      })
      await abrir(/Arranque/)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar arranque' }))
      })
      expect(onCambio).toHaveBeenCalledTimes(1)
    })

    it('muestra el error del servidor', async () => {
      m.arranqueGeneral.mockResolvedValue({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Shampoo se cerró durante la noche.' })
      await montar(PAUSA)
      await abrir(/Arranque/)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar arranque' }))
      })
      expect(screen.getByRole('alert')).toHaveTextContent('Shampoo se cerró durante la noche.')
    })
  })
})

describe('FranjaPausa', () => {
  it('avisa desde qué hora está en pausa la planta', () => {
    render(<FranjaPausa pausa={PAUSA} />)
    expect(screen.getByRole('status')).toHaveTextContent('Planta en pausa general desde 18:30')
  })
})

describe('BotonPausaGeneral · tarjetas que llevan a la orden', () => {
  beforeEach(() => {
    m.flujo = []
    m.operarias = []
    m.ordenesPausa = []
    m.etiquetados = []
    m.ultimasPausas = new Map()
    m.pausaGeneral.mockReset().mockResolvedValue({ ok: true, pausaId: 'p1' })
  })

  it('cada tarjeta lleva el color de su producto y al tocarla cierra el diálogo y abre la orden', async () => {
    m.flujo = [fila({ id: 'f1', color: '#0284c7' }), fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Jabón', operarias: [op('e1', 'Ana')] })]
    const onIr = vi.fn()
    await act(async () => {
      render(<BotonPausaGeneral pausa={null} onIr={onIr} />)
    })
    await abrir('Pausa General')
    const tarjeta = screen.getByRole('button', { name: /Shampoo/ }).closest('li')!
    expect(tarjeta).toHaveClass('con-color')
    expect(tarjeta.style.getPropertyValue('--producto')).toBe('#0284c7')
    fireEvent.click(screen.getByRole('button', { name: /Jabón/ }))
    expect(onIr).toHaveBeenCalledWith('envasado', 'v1')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('con cantidades cargadas pregunta antes de irse', async () => {
    m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Jabón', operarias: [op('e1', 'Ana')] })]
    const onIr = vi.fn()
    await act(async () => {
      render(<BotonPausaGeneral pausa={null} onIr={onIr} />)
    })
    await abrir('Pausa General')
    fireEvent.change(screen.getByLabelText('Cantidad de Ana'), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: /Jabón/ }))
    expect(onIr).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onIr).toHaveBeenCalledWith('envasado', 'v1')
  })

  it('sin onIr las tarjetas no son botones', async () => {
    m.flujo = [fila({ id: 'f1' })]
    await montar(null)
    await abrir('Pausa General')
    expect(screen.queryByRole('button', { name: /Shampoo/ })).not.toBeInTheDocument()
    expect(screen.getByText('Shampoo')).toBeInTheDocument()
  })
})

describe('BotonPausaGeneral · ayudas para cargar solo lo suelto (075)', () => {
  beforeEach(() => {
    m.flujo = []
    m.etiquetados = []
    m.ultimasPausas = new Map()
    m.yaDeclarado = new Map()
    m.pausaGeneral.mockReset().mockResolvedValue({ ok: true, pausaId: 'p1' })
  })

  it('cada operaria muestra desde qué hora cuenta, lo ya declarado y lo que fue a pallets; avisa si se repite', async () => {
    m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Jabón', operarias: [{ empleado_id: 'e1', nombre: 'Ana', desde: '2026-11-16T14:40:00Z' }] })]
    m.yaDeclarado = new Map([['envasado:v1', { previo: { e1: 206 }, enPallets: { e1: 206 } }]])
    await montar(null)
    await abrir('Pausa General')
    expect(screen.getByText('desde las 11:40 · ya declaró 206 u · 206 u en pallets')).toBeInTheDocument()
    expect(screen.getByText(/cargá\s+solo lo suelto/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Cantidad de Ana'), { target: { value: '206' } })
    expect(screen.getByRole('status')).toHaveTextContent('Es lo mismo que ya declaró Ana. Poné solo lo suelto desde las 11:40.')
    fireEvent.change(screen.getByLabelText('Cantidad de Ana'), { target: { value: '14' } })
    expect(screen.queryByText(/Es lo mismo que ya declaró/)).not.toBeInTheDocument()
  })

  it('sin pallets ni declarado previo muestra solo la hora', async () => {
    m.flujo = [fila({ entidad: 'envasado', id: 'v1', estado: 'activo', producto: 'Jabón', operarias: [{ empleado_id: 'e1', nombre: 'Ana', desde: '2026-11-16T14:40:00Z' }] })]
    await montar(null)
    await abrir('Pausa General')
    expect(screen.getByText('desde las 11:40')).toBeInTheDocument()
  })
})
