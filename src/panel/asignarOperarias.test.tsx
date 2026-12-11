import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AsignarOperarias } from './AsignarOperarias'

const operarias = [
  { empleado_id: 'e2', nombre: 'Laura Paz', ocupadaEn: null, asignadaEn: null },
  { empleado_id: 'e5', nombre: 'Inés Gil', ocupadaEn: 'Envasado T-03', asignadaEn: null },
  { empleado_id: 'e6', nombre: 'Ana Rey', ocupadaEn: null, asignadaEn: null },
]

describe('AsignarOperarias', () => {
  it('lista a las operarias; las ocupadas quedan deshabilitadas y dicen dónde están', () => {
    render(<AsignarOperarias titulo="Asignar operarias" operarias={operarias} multiple onConfirmar={() => {}} onCancelar={() => {}} />)
    const d = screen.getByRole('dialog', { name: 'Asignar operarias' })
    expect(within(d).getByRole('checkbox', { name: /Laura Paz/ })).toBeEnabled()
    expect(within(d).getByRole('checkbox', { name: /Inés Gil/ })).toBeDisabled()
    expect(within(d).getByText('en Envasado T-03')).toBeInTheDocument()
  })

  it('confirmar queda deshabilitado sin elección y manda los ids en el orden elegido', () => {
    const onConfirmar = vi.fn()
    render(<AsignarOperarias titulo="Asignar operarias" operarias={operarias} multiple onConfirmar={onConfirmar} onCancelar={() => {}} />)
    const confirmar = screen.getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /Ana Rey/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Laura Paz/ }))
    fireEvent.click(confirmar)
    expect(onConfirmar).toHaveBeenCalledWith(['e6', 'e2'])
  })

  it('de a una: elegir otra reemplaza a la anterior', () => {
    const onConfirmar = vi.fn()
    render(<AsignarOperarias titulo="Sumar operaria" operarias={operarias} multiple={false} onConfirmar={onConfirmar} onCancelar={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: /Laura Paz/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Ana Rey/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onConfirmar).toHaveBeenCalledWith(['e6'])
  })

  it('sin operarias libres avisa; Cancelar cierra', () => {
    const onCancelar = vi.fn()
    render(<AsignarOperarias titulo="Sumar operaria" operarias={[]} multiple={false} onConfirmar={() => {}} onCancelar={onCancelar} />)
    expect(screen.getByText('No hay operarias para elegir.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancelar).toHaveBeenCalled()
  })

  describe('con permitirOcupadas (asignar en espera)', () => {
    const rosa = { empleado_id: 'e7', nombre: 'Rosa', ocupadaEn: 'Envasado T-03', asignadaEn: null }

    it('la ocupada se puede tildar y el pie dice que quedará en espera', () => {
      render(<AsignarOperarias titulo="Asignar operarias" operarias={[...operarias, rosa]} multiple permitirOcupadas onConfirmar={() => {}} onCancelar={() => {}} />)
      const casilla = screen.getByRole('checkbox', { name: /Rosa/ })
      expect(casilla).toBeEnabled()
      expect(screen.queryByText(/Quedará en espera/)).not.toBeInTheDocument()
      fireEvent.click(casilla)
      expect(screen.getByText('Quedará en espera de Rosa.')).toBeInTheDocument()
    })

    it('avisa antes de confirmar si la elegida estaba en espera de otra orden', () => {
      const enEspera = { ...rosa, asignadaEn: 'Envasado Lavandina 5 L' }
      render(<AsignarOperarias titulo="Asignar operarias" operarias={[enEspera]} multiple permitirOcupadas onConfirmar={() => {}} onCancelar={() => {}} />)
      fireEvent.click(screen.getByRole('checkbox', { name: /Rosa/ }))
      expect(screen.getByText('Rosa estaba en espera de Envasado Lavandina 5 L: pasa a esta.')).toBeInTheDocument()
    })

    it('soloEstas lista solo a esas y las ocupadas siguen en gris', () => {
      render(
        <AsignarOperarias titulo="Iniciar" operarias={[...operarias, rosa]} multiple soloEstas={['e6', 'e7']} inicial={['e6']} onConfirmar={() => {}} onCancelar={() => {}} />,
      )
      expect(screen.queryByRole('checkbox', { name: /Laura Paz/ })).not.toBeInTheDocument()
      expect(screen.getByRole('checkbox', { name: /Ana Rey/ })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: /Rosa/ })).toBeDisabled()
      expect(screen.getByText('en Envasado T-03')).toBeInTheDocument()
    })
  })
})
