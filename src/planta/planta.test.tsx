import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Tarea } from '../domain/tareas'
import { filaOperaria } from '../test/fabricas'
import { QuienTrabaja } from './QuienTrabaja'

const op = (empleado_id: string, nombre: string) => filaOperaria(empleado_id, nombre, { rol: 'fabricante' })

const corriendo = { operarias: [], operaria_1: 'E1', operaria_2: null, corriendo: true, estado: 'fabricando' } as unknown as Tarea

describe('QuienTrabaja', () => {
  const operarias = [op('E2', 'Rosa Díaz'), op('E1', 'Laura Paz')]

  it('muestra las operarias en orden alfabético', () => {
    render(<QuienTrabaja operarias={operarias} tareas={[]} onElegir={() => {}} />)
    const nombres = screen.getAllByRole('button').map((b) => b.textContent)
    expect(nombres[0]).toContain('Laura Paz')
    expect(nombres[1]).toContain('Rosa Díaz')
  })

  it('al tocar una operaria la elige', () => {
    const onElegir = vi.fn()
    render(<QuienTrabaja operarias={operarias} tareas={[]} onElegir={onElegir} />)
    fireEvent.click(screen.getByRole('button', { name: /Rosa Díaz/ }))
    expect(onElegir).toHaveBeenCalledWith(operarias[0])
  })

  it('marca a quien está trabajando', () => {
    render(<QuienTrabaja operarias={operarias} tareas={[corriendo]} onElegir={() => {}} />)
    expect(screen.getByRole('button', { name: /Laura Paz/ }).querySelector('.punto-trabajando')).not.toBeNull()
  })

  it('lista solo a las fabricantes', () => {
    const mezcla = [op('E1', 'Laura Paz'), filaOperaria('E2', 'Rosa Díaz'), filaOperaria('E3', 'Ana Gil', { rol: 'encargada' })]
    render(<QuienTrabaja operarias={mezcla} tareas={[]} onElegir={() => {}} />)
    const nombres = screen.getAllByRole('button').map((b) => b.textContent)
    expect(nombres).toHaveLength(1)
    expect(nombres[0]).toContain('Laura Paz')
  })

  it('sin ninguna fabricante explica cómo marcarla', () => {
    render(<QuienTrabaja operarias={[filaOperaria('E2', 'Rosa Díaz')]} tareas={[]} onElegir={() => {}} />)
    expect(
      screen.getByText('Nadie está marcado como fabricante. Pedile a un administrador que lo marque en Configuración → Operarias.'),
    ).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})
