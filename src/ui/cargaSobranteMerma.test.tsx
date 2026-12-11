import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Articulo } from '../domain/sobranteMerma'
import { CargaSobranteMerma } from './CargaSobranteMerma'

const art = (codigo: string, descripcion: string, contenido: number | null): Articulo => ({
  codigo,
  descripcion,
  producto_base: 'pino',
  presentacion: null,
  contenido,
  activo: true,
})
const articulos = [
  art('212510', 'Pino Silvestre x 10 L', 10),
  art('212505', 'Pino Silvestre x 5 L', 5),
  art('212507', 'Pino Silvestre x 1.5 L', 1.5),
]

function montar(p: Partial<Parameters<typeof CargaSobranteMerma>[0]> = {}) {
  const onGuardar = vi.fn().mockResolvedValue({ ok: true })
  render(
    <CargaSobranteMerma
      tipo="sobrante"
      titulo="Pino · lote 18015"
      articulos={articulos}
      codigoOrden="212505"
      conConsumibles={new Set(['212505', '212507'])}
      onGuardar={onGuardar}
      onCancelar={() => {}}
      {...p}
    />,
  )
  return onGuardar
}

const unidades = (desc: string) => screen.getByLabelText(`Unidades de ${desc}`)
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

describe('CargaSobranteMerma', () => {
  it('sugiere la presentación de la orden y las más chicas', () => {
    montar()
    expect(unidades('Pino Silvestre x 5 L')).toBeTruthy()
    expect(unidades('Pino Silvestre x 1.5 L')).toBeTruthy()
    expect(screen.queryByLabelText('Unidades de Pino Silvestre x 10 L')).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it('sin código o con uno desconocido, el buscador abierto', () => {
    montar({ codigoOrden: null })
    expect(screen.getByRole('searchbox')).toBeTruthy()
  })

  it('código desconocido: buscador abierto', () => {
    montar({ codigoOrden: 'NO' })
    expect(screen.getByRole('searchbox')).toBeTruthy()
  })

  it('agregar otro artículo desde el buscador', () => {
    montar({ codigoOrden: null })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pino 10' } })
    fireEvent.click(screen.getByRole('button', { name: /212510/ }))
    expect(unidades('Pino Silvestre x 10 L')).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar otro artículo' }))
    expect(screen.getByRole('searchbox')).toBeTruthy()
  })

  it('guarda solo los renglones con unidades > 0', async () => {
    const onGuardar = montar()
    fireEvent.change(unidades('Pino Silvestre x 5 L'), { target: { value: '12' } })
    fireEvent.change(unidades('Pino Silvestre x 1.5 L'), { target: { value: '0' } })
    await act(async () => guardar())
    expect(onGuardar).toHaveBeenCalledWith([{ articulo: '212505', unidades: 12 }])
  })

  it.each(['1,5', '-2', 'abc'])('«%s» avisa y no guarda', async (v) => {
    const onGuardar = montar()
    fireEvent.change(unidades('Pino Silvestre x 5 L'), { target: { value: v } })
    await act(async () => guardar())
    expect(screen.getByRole('alert').textContent).toBe('Escribí unidades enteras.')
    expect(onGuardar).not.toHaveBeenCalled()
  })

  it('todo vacío avisa', async () => {
    const onGuardar = montar()
    await act(async () => guardar())
    expect(screen.getByRole('alert').textContent).toBe('Escribí las unidades de al menos un artículo.')
    expect(onGuardar).not.toHaveBeenCalled()
  })

  it('un solo envío con la promesa pendiente', async () => {
    let resolver: (v: { ok: true }) => void = () => {}
    const onGuardar = vi.fn(() => new Promise<{ ok: true }>((r) => (resolver = r)))
    montar({ onGuardar })
    fireEvent.change(unidades('Pino Silvestre x 5 L'), { target: { value: '3' } })
    guardar()
    guardar()
    expect(onGuardar).toHaveBeenCalledTimes(1)
    await act(async () => resolver({ ok: true }))
  })

  it('sin consumibles: botón para cargarlos solo con onCargarConsumibles', () => {
    const onCargar = vi.fn()
    const { unmount } = render(
      <CargaSobranteMerma tipo="merma" titulo="t" articulos={articulos} codigoOrden="212505" conConsumibles={new Set(['212505'])}
        onCargarConsumibles={onCargar} onGuardar={vi.fn()} onCancelar={() => {}} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Sin consumibles · Cargar' }))
    expect(onCargar).toHaveBeenCalledWith(articulos[2])
    unmount()
    montar({ conConsumibles: new Set(['212505']) })
    expect(screen.getByText('Sin consumibles')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sin consumibles · Cargar' })).toBeNull()
  })

  it('muestra el error del servidor', async () => {
    montar({ onGuardar: vi.fn().mockResolvedValue({ ok: false, codigo: 'NO_AUTORIZADO', texto: 'No tenés permiso.' }) })
    fireEvent.change(unidades('Pino Silvestre x 5 L'), { target: { value: '3' } })
    await act(async () => guardar())
    expect(screen.getByRole('alert').textContent).toBe('No tenés permiso.')
  })
})

describe('CargaSobranteMerma: cuánto hay que cubrir (045)', () => {
  it('merma: dice cuánto falta en litros y unidades de la orden, y va descontando lo cargado', () => {
    montar({ tipo: 'merma', diferencia: { tipo: 'merma', litros: 15, unidad: 'L' } })
    expect(screen.getByText('Faltan 15 L (3 u de 5 L)')).toBeInTheDocument()
    expect(screen.getByText('Quedan 15 L')).toBeInTheDocument()
    fireEvent.change(unidades('Pino Silvestre x 5 L'), { target: { value: '2' } })
    expect(screen.getByText('Quedan 5 L')).toBeInTheDocument()
    fireEvent.change(unidades('Pino Silvestre x 1.5 L'), { target: { value: '4' } })
    expect(screen.getByText('Cubierto')).toBeInTheDocument()
  })

  it('sobrante en kilos con decimales; sin unidades exactas de la orden no las muestra', () => {
    montar({ diferencia: { tipo: 'sobrante', litros: 7.5, unidad: 'kg' }, codigoOrden: '212510' })
    expect(screen.getByText('Sobran 7,5 kg')).toBeInTheDocument()
  })

  it('sin diferencia no muestra cantidades', () => {
    montar()
    expect(screen.queryByText(/^(Quedan|Cubierto|Sobran \d|Faltan \d)/)).toBeNull()
  })
})

