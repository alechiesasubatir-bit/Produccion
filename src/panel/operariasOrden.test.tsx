import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ParticipacionFila } from './datosTanque'
import { ModoPanelProvider } from './modo'
import { OperariasOrden } from './OperariasOrden'

const m = vi.hoisted(() => ({
  filas: [] as unknown[],
  legacy: [] as string[],
  mp: new Map<string, number>(),
  corregir: vi.fn(),
  cambios: { canales: [] as string[], avisar: () => {} },
}))

vi.mock('../lib/supabase', () => ({ db: {}, fetchAll: vi.fn() }))
vi.mock('../lib/useRealtime', () => ({
  useCambios: (canales: string[], alCambiar: () => void) => {
    m.cambios.canales = canales
    m.cambios.avisar = alCambiar
  },
}))
vi.mock('../lib/acciones', () => ({ corregirCantidad: m.corregir }))
vi.mock('./datosTanque', () => ({
  cargarParticipaciones: () => Promise.resolve(m.filas),
  cargarOperariasLegacy: () => Promise.resolve(m.legacy),
  cargarMpPorOperaria: () => Promise.resolve(m.mp),
  cargarCantidadOrden: () => Promise.resolve(null),
}))

const part = (over: Partial<ParticipacionFila>): ParticipacionFila => ({
  id: 'p1',
  empleado_id: 'E1',
  nombre: 'Laura Paz',
  desde: '2026-10-21T13:15:00Z',
  hasta: '2026-10-21T14:00:00Z',
  cantidad: 100,
  unidad: 'u',
  cantidad_corregida: null,
  corregida_at: null,
  corregida_por_nombre: null,
  ...over,
})

const montar = async (props: Partial<Parameters<typeof OperariasOrden>[0]> = {}) => {
  await act(async () => {
    render(<OperariasOrden entidad="envasado" id="e1" {...props} />)
  })
}

describe('OperariasOrden', () => {
  beforeEach(() => {
    m.filas = []
    m.legacy = []
    m.mp = new Map()
    m.corregir.mockReset().mockResolvedValue({ ok: true })
  })

  it('se actualiza sola cuando cambian las participaciones', async () => {
    m.filas = [part({ hasta: null, cantidad: null })]
    await montar()
    expect(m.cambios.canales).toEqual(expect.arrayContaining(['participaciones', 'fabricacion_mp']))
    expect(screen.queryByText('Juana')).toBeNull()

    m.filas = [part({ hasta: null, cantidad: null }), part({ id: 'p2', empleado_id: 'E2', nombre: 'Juana', hasta: null, cantidad: null })]
    await act(async () => {
      m.cambios.avisar()
    })
    expect(screen.getByText('Juana')).toBeTruthy()
  })

  it('tabla con horas de Montevideo y «sigue» para las abiertas', async () => {
    m.filas = [part({}), part({ id: 'p2', empleado_id: 'E2', nombre: 'Juana', hasta: null, cantidad: null })]
    await montar()
    for (const c of ['Operaria', 'Desde', 'Hasta', 'Declaró', 'Corregido']) expect(screen.getByText(c)).toBeTruthy()
    expect(screen.getAllByText('10:15')).toHaveLength(2)
    expect(screen.getByText('sigue')).toBeTruthy()
  })

  it('Corregir abre el campo, guarda y recarga', async () => {
    m.filas = [part({ cantidad: 120 })]
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }))
    const guardar = screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement
    expect(guardar.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Cantidad de Laura Paz'), { target: { value: '115,5' } })
    expect(guardar.disabled).toBe(false)
    await act(async () => fireEvent.click(guardar))
    expect(m.corregir).toHaveBeenCalledWith({ participacionId: 'p1', cantidad: 115.5, unidad: 'u' })
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  })

  it('muestra el original tachado y quién corrigió', async () => {
    m.filas = [part({ cantidad: 120, cantidad_corregida: 115, corregida_por_nombre: 'Juana', corregida_at: '2026-10-21T14:02:00Z' })]
    await montar()
    expect(screen.getByText('120 u').tagName).toBe('S')
    expect(screen.getByText('115 u · corregido por Juana 11:02')).toBeTruthy()
  })

  it('cerrada sin cantidad: «Falta declarar» y «Cargar»', async () => {
    m.filas = [part({ cantidad: null, unidad: null })]
    await montar()
    expect(screen.getByText('Falta declarar')).toBeTruthy()
    expect(screen.getByText(/Faltan declarar: 1/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar' }))
    fireEvent.change(screen.getByLabelText('Cantidad de Laura Paz'), { target: { value: '30' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' })))
    expect(m.corregir).toHaveBeenCalledWith({ participacionId: 'p1', cantidad: 30, unidad: 'u' })
  })

  it('total igual al esperado sin ámbar; distinto, con ámbar', async () => {
    m.filas = [part({ cantidad: 100 })]
    const { unmount } = render(<OperariasOrden entidad="envasado" id="e1" cantidad={100} />)
    await act(async () => {})
    const total = screen.getByText(/Total declarado: 100 u/).closest('p')!
    expect(total.textContent).toContain('Esperado: 100 u')
    expect(total.className).not.toContain('aviso')
    unmount()
    m.filas = [part({ cantidad: 90 })]
    render(<OperariasOrden entidad="envasado" id="e1" cantidad={100} />)
    await act(async () => {})
    expect(screen.getByText(/Total declarado: 90 u/).closest('p')!.className).toContain('aviso')
  })

  it('lo declarado antes en kg (previo a la 032) no marca desvío contra el esperado en u', async () => {
    m.filas = [part({ cantidad: 90, unidad: 'kg' })]
    render(<OperariasOrden entidad="envasado" id="e1" cantidad={100} />)
    await act(async () => {})
    expect(screen.getByText(/Total declarado: 90 kg/).closest('p')!.className).not.toContain('aviso')
  })

  it('fabricación: la que la dejó a medias muestra lo que declaró, en L', async () => {
    m.filas = [part({ cantidad: 120, unidad: 'L' })]
    await montar({ entidad: 'fabricacion', id: 'f1' })
    expect(screen.getByText('Declaró al salir')).toBeTruthy()
    expect(within(screen.getByRole('row', { name: /Laura Paz/ })).getByText('120 L')).toBeTruthy()
    expect(screen.queryByText(/Total declarado/)).toBeNull()
  })

  it('fabricación sin nada declarado: sin columna «Declaró al salir» y con el motivo de quien la dejó (064)', async () => {
    m.filas = [part({ cantidad: null, motivo: 'Otra tarea' })]
    await montar({ entidad: 'fabricacion', id: 'f1' })
    expect(screen.queryByText('Declaró al salir')).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Motivo' })).toBeTruthy()
    expect(within(screen.getByRole('row', { name: /Laura Paz/ })).getByText('Otra tarea')).toBeTruthy()
  })

  it('fabricación: columna «MP cargadas»', async () => {
    m.filas = [part({ cantidad: null })]
    m.mp = new Map([['E1', 4]])
    await montar({ entidad: 'fabricacion', id: 'f1' })
    expect(screen.getByText('MP cargadas')).toBeTruthy()
    expect(screen.queryByText('Declaró')).toBeNull()
    expect(within(screen.getByRole('row', { name: /Laura Paz/ })).getByText('4')).toBeTruthy()
    expect(screen.queryByText('Falta declarar')).toBeNull()
  })

  it('orden vieja sin participaciones: nombres de la orden, sin faltantes ni totales', async () => {
    m.legacy = ['Laura Paz', 'Juana']
    await montar()
    expect(screen.getByText('Laura Paz · Juana')).toBeTruthy()
    expect(screen.queryByText(/Falta declarar|Total declarado/)).toBeNull()
  })

  it('en modo encargada la lista es de solo lectura: sin Corregir ni Cargar', async () => {
    m.filas = [part({})]
    await act(async () => {
      render(
        <ModoPanelProvider valor={{ modo: 'encargada', encargada: { empleado_id: 'E9', nombre: 'Marta Sol' }, olvidar: () => {} }}>
          <OperariasOrden entidad="envasado" id="e1" />
        </ModoPanelProvider>,
      )
    })
    expect(screen.getByText('Laura Paz')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Corregir|Cargar/ })).not.toBeInTheDocument()
  })

  describe('fraccionado: unidades estimadas', () => {
    it('muestra «30 kg ≈ 10 u» en la fila y en el total', async () => {
      m.filas = [part({ cantidad: 30, unidad: 'kg' })]
      await montar({ entidad: 'fraccionado', pesoPresentacion: 3 })
      expect(screen.getAllByText(/30 kg ≈ 10 u/).length).toBe(2)
      expect(screen.getByText('Total declarado: 30 kg ≈ 10 u')).toBeTruthy()
    })

    it('sin peso: solo «30 kg»', async () => {
      m.filas = [part({ cantidad: 30, unidad: 'kg' })]
      await montar({ entidad: 'fraccionado', pesoPresentacion: null })
      expect(screen.getByText('30 kg')).toBeTruthy()
      expect(screen.queryByText(/≈/)).toBeNull()
    })

    it('envasado no cambia aunque llegue un peso', async () => {
      m.filas = [part({ cantidad: 30, unidad: 'kg' })]
      await montar({ entidad: 'envasado', pesoPresentacion: 3 })
      expect(screen.queryByText(/≈/)).toBeNull()
    })
  })
})
