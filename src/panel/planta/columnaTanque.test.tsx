import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { FilaFlujo } from '../../domain/flujo'
import type { EstadoTanqueFila } from '../../pages/ParedTanques'
import { ColumnaTanque } from './ColumnaTanque'

afterEach(cleanup)

const animate = vi.fn()
beforeEach(() => {
  animate.mockClear()
  HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate']
})

const tanque = (over: Partial<EstadoTanqueFila> = {}): EstadoTanqueFila => ({
  tanque_id: 't3',
  codigo: 'T-03',
  capacidad_l: 2000,
  orden: 3,
  estado: 'libre',
  fabricacion_id: null,
  producto_id: null,
  producto: null,
  color: null,
  litros: null,
  litros_restantes: null,
  envasado_id: null,
  operaria_id: null,
  inicio: null,
  producto_tipo: null,
  ...over,
})

const orden = { entidad: 'envasado', id: 'e1', estado: 'activo', min_efectivos: 42, corriendo: true } as FilaFlujo

function armar(t: EstadoTanqueFila, o: FilaFlujo | null = null, operarias: string[] = []) {
  const onElegir = vi.fn()
  const onUsar = vi.fn()
  render(
    <ColumnaTanque tanque={t} orden={o} operarias={operarias} ancho={60} cargadoEn={Date.now()} elegido={false} onElegir={onElegir} onUsar={onUsar} />,
  )
  return { onElegir, onUsar }
}

test('libre: dice Libre y ofrece Usar', () => {
  const { onUsar } = armar(tanque({ codigo: 'T-07' }))
  expect(screen.getByText('Libre')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Usar T-07' }))
  expect(onUsar).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('timer')).toBeNull()
})

test('ocupado: litros con lo que queda, operarias, etapas; clic elige el tanque', () => {
  const { onElegir } = armar(
    tanque({ estado: 'envasando', producto: 'Detergente Clásico', fabricacion_id: 'f1', envasado_id: 'e1', litros: 1400, litros_restantes: 600 }),
    orden,
    ['Ana', 'Lucía'],
  )
  // lo que queda va en su propia línea: es un dato de trabajo, no puede quedar recortado
  expect(screen.getByText('1.400 L')).toBeInTheDocument()
  expect(screen.getByText('quedan 600 L')).toBeInTheDocument()
  expect(screen.getByText('Ana · Lucía')).toHaveAttribute('title', 'Ana · Lucía')
  expect(screen.getByRole('img', { name: /^Etapa 2 de 3/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Usar/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Tanque T-03/ }))
  expect(onElegir).toHaveBeenCalledTimes(1)
})

test('ocupado sin la orden todavía: producto y litros, sin etapas ni cronómetro', () => {
  const { container } = render(
    <ColumnaTanque
      tanque={tanque({ estado: 'fabricando', producto: 'Lavandina', fabricacion_id: 'f9', litros: 800 })}
      orden={null}
      operarias={[]}
      ancho={60}
      cargadoEn={Date.now()}
      elegido={false}
      onElegir={() => {}}
      onUsar={() => {}}
    />,
  )
  expect(screen.getByText('Lavandina')).toBeInTheDocument()
  expect(screen.getByText('800 L')).toBeInTheDocument()
  expect(container.querySelector('.etapas')).toBeNull()
  expect(container.querySelector('.cronometro')).toBeNull()
})

test('un producto largo se recorta pero lleva el nombre completo en title', () => {
  const largo = 'Limpia y Desodoriza Graseras Concentrado Industrial (Granel)'
  armar(tanque({ estado: 'fabricando', producto: largo, fabricacion_id: 'f1', litros: 500 }))
  expect(screen.getByText(largo)).toHaveAttribute('title', largo)
})

// el caño corto que sube de la cañería (8 px) no puede tapar la base del tanque
test('la zona del dibujo deja lugar para el caño de la cañería', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const css = readFileSync(resolve(__dirname, '../estilos/planta.css'), 'utf8')
  const dibujo = /\.col-tanque-dibujo \{([^}]*)\}/.exec(css)![1]
  expect(dibujo).toMatch(/padding-bottom: 8px/)
})

test('el nombre del tanque dice su estado para el lector de pantalla', () => {
  armar(tanque({ estado: 'envasando', producto: 'Detergente Clásico', fabricacion_id: 'f1', envasado_id: 'e1', litros: 1400 }), orden)
  expect(screen.getByRole('button', { name: 'Tanque T-03: Detergente Clásico, envasando' })).toBeInTheDocument()
  cleanup()
  armar(tanque({ codigo: 'T-07' }))
  expect(screen.getByRole('button', { name: 'Tanque T-07: libre' })).toBeInTheDocument()
})

test('al cambiar de estado salta la ficha de datos, no la cañería', () => {
  const props = { orden: null, operarias: [], ancho: 60, cargadoEn: 0, elegido: false, onElegir: () => {}, onUsar: () => {} }
  const { rerender } = render(<ColumnaTanque tanque={tanque({ tanque_id: 'salto-1' })} {...props} />)
  rerender(<ColumnaTanque tanque={tanque({ tanque_id: 'salto-1', estado: 'fabricando', producto: 'Lavandina' })} {...props} />)
  expect(animate).toHaveBeenCalledTimes(1)
  expect((animate.mock.instances[0] as unknown as HTMLElement).classList.contains('col-tanque-datos')).toBe(true)
})

test('con la franja de pausa, el detalle empieza debajo de ella', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const css = readFileSync(resolve(__dirname, '../estilos/planta.css'), 'utf8')
  expect(css).toMatch(/:has\(\.franja-pausa\) \.tanques > \.detalle-tanque \{[^}]*top:/)
})

test('un polvo muestra kg, no L, en lo fabricado y lo que queda', () => {
  armar(tanque({ estado: 'para_envasar', producto: 'Cloro', litros: 300, litros_restantes: 120, producto_tipo: 'polvo' }))
  expect(screen.getByText('300 kg')).toBeInTheDocument()
  expect(screen.getByText('quedan 120 kg')).toBeInTheDocument()
})

test('solo para mirar (tablet): sin onElegir ni onUsar no hay nada para tocar, pero se ven los datos', () => {
  render(
    <ColumnaTanque
      tanque={tanque({ estado: 'envasando', producto: 'Detergente Clásico', fabricacion_id: 'f1', envasado_id: 'e1', litros: 1400, litros_restantes: 600 })}
      orden={orden}
      operarias={['Ana']}
      ancho={60}
      cargadoEn={Date.now()}
      elegido={false}
    />,
  )
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('group', { name: /Tanque T-03: Detergente Clásico/ })).toBeInTheDocument()
  expect(screen.getByText('quedan 600 L')).toBeInTheDocument()
  expect(screen.getByText('Ana')).toBeInTheDocument()
})
