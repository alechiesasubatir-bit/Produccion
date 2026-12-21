import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MOTIVOS_RAPIDOS, PedirMotivo } from './PedirMotivo'

afterEach(cleanup)

test('sin motivo no se confirma; un botón rápido lo completa', () => {
  const onConfirmar = vi.fn()
  render(<PedirMotivo titulo="¿Por qué se pausa?" onConfirmar={onConfirmar} onCancelar={() => {}} />)
  const confirmar = screen.getByRole('button', { name: 'Confirmar' })
  expect(confirmar).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Falta MP' }))
  expect(screen.getByRole('button', { name: 'Falta MP' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(confirmar)
  expect(onConfirmar).toHaveBeenCalledWith('Falta MP')
})

test('los rápidos son los acordados', () => {
  expect(MOTIVOS_RAPIDOS).toEqual(['Fin de turno', 'Falta MP', 'Problema de equipo', 'Otra tarea'])
})

test('«Otro» pide escribirlo y manda el texto sin espacios de más', () => {
  const onConfirmar = vi.fn()
  render(<PedirMotivo titulo="¿Por qué la dejás?" onConfirmar={onConfirmar} onCancelar={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Otro' }))
  const campo = screen.getByRole('textbox', { name: 'Motivo' })
  fireEvent.change(campo, { target: { value: '   ' } })
  expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
  fireEvent.change(campo, { target: { value: '  Se cortó la luz ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  expect(onConfirmar).toHaveBeenCalledWith('Se cortó la luz')
})

test('Cancelar no confirma', () => {
  const onConfirmar = vi.fn()
  const onCancelar = vi.fn()
  render(<PedirMotivo titulo="x" onConfirmar={onConfirmar} onCancelar={onCancelar} />)
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(onCancelar).toHaveBeenCalled()
  expect(onConfirmar).not.toHaveBeenCalled()
})
