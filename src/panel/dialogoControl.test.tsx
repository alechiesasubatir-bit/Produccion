import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DialogoControl } from './DialogoControl'
import { ModoPanelProvider } from './modo'

const m = vi.hoisted(() => ({ registrarControl: vi.fn(), enviarParametros: vi.fn(), miFirma: vi.fn(), enviados: vi.fn(), fab: vi.fn() }))
vi.mock('../lib/supabase', () => ({ db: {}, supabase: {} }))
vi.mock('../lib/acciones', () => ({ registrarControl: m.registrarControl, enviarParametros: m.enviarParametros }))
vi.mock('./datosFirmas', () => ({ miFirma: m.miFirma, parametrosEnviadosDe: m.enviados }))
vi.mock('./datosTanque', () => ({ cargarFabricacion: m.fab }))

const enviado = {
  fabricacion_id: 'F1', con_parametros: true, ph: 7.5, densidad: 1.02, viscosidad: null, perfume_ok: true, perfume_comentario: null,
  visual_ok: true, visual_comentario: null, observaciones: 'todo bien', cargado_empleado: 'E1', cargado_at: '2026-12-08T10:00:00Z',
}
const montar = (encargada = false) =>
  render(
    <ModoPanelProvider valor={encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() } : { modo: 'admin' }}>
      <DialogoControl fabricacionId="F1" intento={1} producto="Lavandina" onCerrar={vi.fn()} />
    </ModoPanelProvider>,
  )

describe('DialogoControl (liberación con firma, 037)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.enviados.mockResolvedValue(enviado)
    m.fab.mockResolvedValue({ lote: 'L1', vencimiento: '2028-12-31' })
    m.registrarControl.mockResolvedValue({ ok: true, intento: 1 })
    m.enviarParametros.mockResolvedValue({ ok: true })
  })

  it('precarga lo que envió la fabricante y, con firma, aprueba', async () => {
    m.miFirma.mockResolvedValue({ id: 'S1', nombre: 'Ana Admin' })
    await act(async () => montar())
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    expect(within(d).getByLabelText('pH')).toHaveValue('7,5')
    expect(within(d).getByText(/Firmás como Ana Admin/)).toBeInTheDocument()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, aprobar' })))
    expect(m.registrarControl).toHaveBeenCalledWith(expect.objectContaining({ fabricacionId: 'F1', resultado: 'aprobado', ph: 7.5 }))
    expect(m.registrarControl.mock.calls[0][0]).not.toHaveProperty('registra')
  })

  it('la encargada firma con quien eligió en «¿Quién sos?»', async () => {
    m.miFirma.mockResolvedValue({ id: 'S2', nombre: 'Marta Sol' })
    await act(async () => montar(true))
    expect(m.miFirma).toHaveBeenCalledWith({ empleado: 'E4' })
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, aprobar' })))
    expect(m.registrarControl).toHaveBeenCalledWith(expect.objectContaining({ registra: 'E4' }))
  })

  it('sin firma cargada: ve los parámetros, sin Aprobar ni Rechazar, y los envía a firma (040)', async () => {
    m.miFirma.mockResolvedValue(null)
    await act(async () => montar())
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    expect(within(d).getByLabelText('pH')).toHaveValue('7,5')
    expect(within(d).queryByRole('button', { name: 'Aprobar' })).toBeNull()
    expect(within(d).queryByRole('button', { name: 'Rechazar' })).toBeNull()
    expect(within(d).getByText('No tenés firma de liberación: enviá los parámetros y avisamos a quienes firman.')).toBeInTheDocument()
    await act(async () => fireEvent.change(within(d).getByLabelText('pH'), { target: { value: '6,8' } }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Enviar a liberación' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, enviar' })))
    expect(m.enviarParametros).toHaveBeenCalledWith(expect.objectContaining({ fabricacionId: 'F1', ph: 6.8, densidad: 1.02 }))
    expect(m.enviarParametros.mock.calls[0][0]).not.toHaveProperty('empleadoId')
    expect(m.registrarControl).not.toHaveBeenCalled()
  })

  it('la encargada sin firma envía a su nombre', async () => {
    m.miFirma.mockResolvedValue(null)
    await act(async () => montar(true))
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Enviar a liberación' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, enviar' })))
    expect(m.enviarParametros).toHaveBeenCalledWith(expect.objectContaining({ empleadoId: 'E4' }))
  })

  it('ya con vencimiento no lo pide ni lo manda', async () => {
    m.miFirma.mockResolvedValue({ id: 'S1', nombre: 'Ana Admin' })
    await act(async () => montar())
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    expect(within(d).queryByLabelText('Fecha de vencimiento')).toBeNull()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, aprobar' })))
    expect(m.registrarControl.mock.calls[0][0]).not.toHaveProperty('vencimiento')
  })

  it('sin vencimiento no aprueba hasta cargar la fecha, y la manda con la aprobación (051)', async () => {
    m.fab.mockResolvedValue({ lote: 'L1', vencimiento: null })
    m.miFirma.mockResolvedValue({ id: 'S1', nombre: 'Ana Admin' })
    await act(async () => montar())
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    expect(within(d).getByText('Cargá la fecha de vencimiento para aprobar.')).toBeInTheDocument()
    expect(within(d).queryByRole('button', { name: 'Sí, aprobar' })).toBeNull()
    await act(async () => fireEvent.change(within(d).getByLabelText('Fecha de vencimiento'), { target: { value: '2028-06-30' } }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Aprobar' })))
    expect(within(d).getByText('Vence el 30/06/2028.')).toBeInTheDocument()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, aprobar' })))
    expect(m.registrarControl).toHaveBeenCalledWith(expect.objectContaining({ resultado: 'aprobado', vencimiento: '2028-06-30' }))
  })

  it('sin vencimiento se puede rechazar igual', async () => {
    m.fab.mockResolvedValue({ lote: 'L1', vencimiento: null })
    m.miFirma.mockResolvedValue({ id: 'S1', nombre: 'Ana Admin' })
    await act(async () => montar())
    const d = screen.getByRole('dialog', { name: 'Parámetros de liberación' })
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Rechazar' })))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sí, rechazar' })))
    expect(m.registrarControl).toHaveBeenCalledWith(expect.objectContaining({ resultado: 'rechazado' }))
    expect(m.registrarControl.mock.calls[0][0]).not.toHaveProperty('vencimiento')
  })

  it('sin firma no pide la fecha (solo envía los parámetros)', async () => {
    m.fab.mockResolvedValue({ lote: 'L1', vencimiento: null })
    m.miFirma.mockResolvedValue(null)
    await act(async () => montar())
    expect(screen.queryByLabelText('Fecha de vencimiento')).toBeNull()
  })
})
