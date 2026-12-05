import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { BotonAvisos } from './BotonAvisos'

vi.mock('../lib/supabase', () => ({ db: { rpc: vi.fn() } }))

test('sin soporte no muestra la campana', async () => {
  const { container } = render(<BotonAvisos leer={async () => 'no-soportado'} />)
  await new Promise((r) => setTimeout(r, 0))
  expect(container.querySelector('.avisos-boton')).toBeNull()
})

test('apagado ofrece activar', async () => {
  render(<BotonAvisos leer={async () => 'apagado'} />)
  expect(await screen.findByRole('button', { name: /Activar avisos/ })).toBeInTheDocument()
})

test('activo se muestra presionado', async () => {
  render(<BotonAvisos leer={async () => 'activo'} />)
  expect(await screen.findByRole('button', { name: /Avisos activos/ })).toHaveAttribute('aria-pressed', 'true')
})

test('en iPhone sin instalar explica cómo agregarla a inicio', async () => {
  render(<BotonAvisos leer={async () => 'instalar-ios'} />)
  fireEvent.click(await screen.findByRole('button', { name: /Activar avisos/ }))
  expect(await screen.findByRole('dialog')).toHaveTextContent('Agregar a inicio')
})
