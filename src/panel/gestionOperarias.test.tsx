import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OperariaEnOrden } from '../domain/participaciones'
import { useState } from 'react'
import { useGestionOperarias } from './GestionOperarias'
import { PreguntaSobranteProvider } from './PreguntaSobrante'

const m = vi.hoisted(() => ({ accionPorOperaria: vi.fn(), cargarCandidatas: vi.fn() }))

vi.mock('../lib/supabase', () => ({ db: {}, supabase: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPorOperaria: m.accionPorOperaria }))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))
vi.mock('./SobranteAlFinalizar', () => ({
  SobranteAlFinalizar: (p: { entidad: string; id: string; titulo: string; registra?: string; onFin: () => void }) => (
    <button type="button" onClick={p.onFin}>{`Pregunta ${p.entidad} ${p.id} ${p.titulo} ${p.registra ?? '-'}`}</button>
  ),
}))

const ana: OperariaEnOrden = { empleado_id: 'e1', nombre: 'Ana Rey', desde: '2026-10-21T10:00:00Z' }
const rosa: OperariaEnOrden = { empleado_id: 'e2', nombre: 'Rosa Díaz', desde: '2026-10-21T10:00:00Z' }

function Prueba({ activas, entidad = 'envasado', onCambio = () => {} }: { activas: () => Promise<OperariaEnOrden[]>; entidad?: 'envasado' | 'fraccionado'; onCambio?: () => void }) {
  const g = useGestionOperarias({
    orden: { entidad, id: 'v1', estado: 'activo', producto_tipo: null, titulo: 'Pino · lote 18015' },
    activas,
    onCambio,
  })
  return (
    <>
      <button type="button" onClick={() => void g.ejecutar('sacar')}>
        Sacar
      </button>
      <button type="button" onClick={() => void g.ejecutar('finalizar')}>
        Finalizar
      </button>
      {g.aviso && <p role="alert">{g.aviso}</p>}
      {g.dialogos}
    </>
  )
}

describe('useGestionOperarias: sacar con la lectura de las activas caída', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset()
    m.cargarCandidatas.mockReset().mockResolvedValue([])
  })

  it('si leerActivas falla al confirmar a quién sacar, muestra el error y no manda nada', async () => {
    const activas = vi.fn().mockResolvedValueOnce([ana, rosa]).mockRejectedValueOnce(new Error('sin red'))
    render(<Prueba activas={activas} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sacar' })))
    const d = screen.getByRole('dialog', { name: 'Sacar operaria' })
    fireEvent.click(within(d).getByRole('radio', { name: /Rosa Díaz/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    expect(activas).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })
})

describe('useGestionOperarias: sobrante o merma al finalizar (042)', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset()
  })

  // Como en el panel: al finalizar, la orden pasa a Terminadas (o el tanque queda sin envasado) y el
  // detalle que hizo la acción se desmonta; la pregunta vive arriba, en el proveedor.
  function Panel() {
    const [visible, setVisible] = useState(true)
    return (
      <PreguntaSobranteProvider>
        {visible && <Prueba activas={async () => [ana]} onCambio={() => setVisible(false)} />}
      </PreguntaSobranteProvider>
    )
  }

  async function finalizar(ok: boolean) {
    m.accionPorOperaria.mockResolvedValue(ok ? { ok: true } : { ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'No se puede.' })
    render(<Panel />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    fireEvent.change(screen.getByLabelText('Ana Rey'), { target: { value: '200' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar' })))
  }

  it('finalizar ok abre la pregunta aunque el detalle se desmonte, y se cierra al terminar', async () => {
    await finalizar(true)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar' }))
    expect(screen.queryByRole('button', { name: 'Finalizar' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pregunta envasado v1 Pino · lote 18015 -' }))
    expect(screen.queryByRole('button', { name: /^Pregunta/ })).toBeNull()
  })

  it('finalizar rechazado no pregunta', async () => {
    await finalizar(false)
    expect(screen.queryByRole('button', { name: /^Pregunta/ })).toBeNull()
  })
})
