import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BotonPallet } from './BotonPallet'

describe('BotonPallet (039)', () => {
  it('bidones o cajas según el producto, con su texto', () => {
    const { container, rerender } = render(<BotonPallet tipo="bidones" titulo="Lavandina 5 L" onClick={() => {}} />)
    expect(container.querySelector('[data-carga="bidones"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: /Pallet cerrado/ })).toHaveTextContent('Lavandina 5 L')
    rerender(<BotonPallet tipo="cajas" titulo="Soda 900 g" onClick={() => {}} />)
    expect(container.querySelector('[data-carga="cajas"]')).not.toBeNull()
  })
  it('chico y sin onClick es un indicador con las unidades (no un botón)', () => {
    render(<BotonPallet tipo="cajas" chico unidades={240} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('240 u')).toBeInTheDocument()
  })
  it('la variante abierta tiene su nombre y no parece un aviso (078)', () => {
    const { container } = render(<BotonPallet tipo="cajas" variante="abierto" onClick={() => {}} />)
    expect(screen.getByRole('button', { name: /Pallet abierto/ })).toBeInTheDocument()
    expect(container.querySelector('.bp-globo')).toBeNull()
  })
  it('toca y avisa', () => {
    const onClick = vi.fn()
    render(<BotonPallet tipo="bidones" onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: /Pallet cerrado/ }))
    expect(onClick).toHaveBeenCalled()
  })
})

describe('BotonPallet estático (revisión 039)', () => {
  it('para declarar: sin globo ni salto, con su nombre', () => {
    const { container } = render(<BotonPallet tipo="cajas" chico estatico etiqueta="Declarar pallet de Soda" onClick={() => {}} />)
    expect(container.querySelector('.bp-globo')).toBeNull()
    expect(container.querySelector('.bp-estatico')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Declarar pallet de Soda' })).toBeInTheDocument()
  })
})

describe('BotonPallet indicador accesible (detalles 039)', () => {
  it('el lector de pantalla oye «Pallets pendientes: 240 u»', () => {
    const { container } = render(<BotonPallet tipo="cajas" chico unidades={240} />)
    expect(container.firstChild).toHaveTextContent('Pallets pendientes: 240 u')
  })
})
