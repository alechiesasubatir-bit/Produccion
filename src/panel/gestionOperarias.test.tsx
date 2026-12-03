import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OperariaEnOrden } from '../domain/participaciones'
import { useGestionOperarias } from './GestionOperarias'

const m = vi.hoisted(() => ({ accionPorOperaria: vi.fn(), cargarCandidatas: vi.fn() }))

vi.mock('../lib/supabase', () => ({ db: {}, supabase: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPorOperaria: m.accionPorOperaria }))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))

const ana: OperariaEnOrden = { empleado_id: 'e1', nombre: 'Ana Rey', desde: '2026-10-21T10:00:00Z' }
const rosa: OperariaEnOrden = { empleado_id: 'e2', nombre: 'Rosa Díaz', desde: '2026-10-21T10:00:00Z' }

function Prueba({ activas }: { activas: () => Promise<OperariaEnOrden[]> }) {
  const g = useGestionOperarias({
    orden: { entidad: 'envasado', id: 'v1', estado: 'activo', producto_tipo: null },
    activas,
    onCambio: () => {},
  })
  return (
    <>
      <button type="button" onClick={() => void g.ejecutar('sacar')}>
        Sacar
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
