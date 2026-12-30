import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { lotesFlujo, type FilaFlujo } from '../domain/flujo'
import { tituloTarea } from '../domain/tareas'
import { ModoPanelProvider } from './modo'
import { TarjetaLote } from './TarjetaLote'

const m = vi.hoisted(() => ({ ejecutar: vi.fn(), falta: [] as (() => void)[] }))
vi.mock('./GestionOperarias', () => ({
  useGestionOperarias: (p: { onFaltaCargar: () => void }) => {
    m.falta.push(p.onFaltaCargar)
    return { ejecutar: m.ejecutar, aviso: null, abierto: false, dialogos: null }
  },
}))
vi.mock('./DetalleFlujo', () => ({
  DetalleFlujo: (p: { fila: FilaFlujo; onCerrar: () => void }) => (
    <div role="dialog" aria-label={`Detalle de ${tituloTarea(p.fila)}`}>
      <button type="button" onClick={p.onCerrar}>
        Cerrar detalle
      </button>
    </div>
  ),
}))

let n = 0
const env = (over: Partial<FilaFlujo>) => {
  n += 1
  return {
    entidad: 'envasado',
    id: `e${n}`,
    estado: 'cola',
    producto: 'Limpiador Pino',
    color: '#16a34a',
    producto_tipo: 'liquido',
    operarias: [],
    fabricacion_id: 'F1',
    lote: '135',
    lote_doc: null,
    descripcion: 'Limpiador Pino x 10 L',
    cantidad: 135,
    presentacion: '10 L',
    peso_presentacion: 10,
    tanque_codigo: 'T-01',
    created_at: `2026-12-08T10:${String(n).padStart(2, '0')}:00Z`,
    corriendo: false,
    min_efectivos: null,
    inicio: null,
    ...over,
  } as FilaFlujo
}

const armar = (miembros: FilaFlujo[], extra: Partial<Parameters<typeof TarjetaLote>[0]> = {}, encargada = false) => {
  const lote = [...lotesFlujo(miembros).values()][0]
  const onAccion = vi.fn()
  render(
    <MemoryRouter>
      <ModoPanelProvider valor={encargada ? { modo: 'encargada', encargada: { empleado_id: 'E4', nombre: 'Marta' }, olvidar: vi.fn() } : { modo: 'admin' }}>
        <TarjetaLote lote={lote} nombres={new Map([['O1', 'Rosa'], ['O2', 'Inés']])} habilitado cargadoEn={0} onAccion={onAccion} {...extra} />
      </ModoPanelProvider>
    </MemoryRouter>,
  )
  return { lote, onAccion }
}
const abrir = async () => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Ver detalle de Lote 135/ })))
  return screen.getByRole('dialog', { name: /^Detalle del Lote 135/ })
}

describe('TarjetaLote', () => {
  beforeEach(() => m.ejecutar.mockReset())

  it('«Etiquetado hecho / total» suma los etiquetados del lote; sin etiquetados no hay línea', () => {
    const e = (id: string, hecho: number, cantidad: number, estado = 'activo') => ({ id, estado, hecho, cantidad }) as never
    armar([env({}), env({})], { etiquetados: [e('a', 10, 50), e('b', 5, 20), e('c', 99, 99, 'cancelado')] })
    expect(screen.getByText('Etiquetado 15 / 70')).toBeInTheDocument()
  })

  it('«Falta cargar algo» desde el lote abre la orden, donde están los pallets (078)', async () => {
    m.falta = []
    armar([env({ estado: 'activo' }), env({})])
    await abrir()
    act(() => m.falta.at(-1)!())
    expect(screen.getByRole('dialog', { name: /^Detalle de Limpiador Pino/ })).toBeInTheDocument()
  })

  it('sin etiquetados no muestra la línea', () => {
    armar([env({}), env({})])
    expect(screen.queryByText(/^Etiquetado /)).toBeNull()
  })

  it('título del lote y una línea por presentación con su estado', () => {
    armar([
      env({ estado: 'activo', operarias: [{ empleado_id: 'O1', nombre: 'Rosa' }] as never }),
      env({ descripcion: 'Limpiador Pino x 5 L', cantidad: 40, operarias: [] }),
      env({ descripcion: 'Limpiador Pino x 1 L', cantidad: 20, estado: 'finalizado', operarias: [{ empleado_id: 'O1', nombre: 'Rosa' }, { empleado_id: 'O2', nombre: 'Inés' }] as never }),
    ])
    const tarjeta = screen.getByRole('article', { name: 'Lote 135 · Limpiador Pino' })
    expect(within(tarjeta).getByText('Limpiador Pino x 10 L · 135')).toBeInTheDocument()
    expect(within(tarjeta).getByText('Limpiador Pino x 5 L · 40')).toBeInTheDocument()
    expect(within(tarjeta).getByText('Envasando')).toBeInTheDocument()
    expect(within(tarjeta).getByText('En cola')).toBeInTheDocument()
    expect(within(tarjeta).getByText('Terminada')).toBeInTheDocument()
    // las que están trabajando (Inés solo estuvo en el terminado)
    expect(within(tarjeta).getByText('Rosa')).toHaveClass('tf-operarias')
  })

  it('el detalle del lote muestra el vencimiento de cada envasado', async () => {
    armar([env({ vencimiento: '2028-12-11' }), env({ vencimiento: null })])
    const d = await abrir()
    expect(within(d).getByText('Vence 11/12/2028')).toBeInTheDocument()
    expect(within(d).getByText('Sin vencimiento')).toBeInTheDocument()
  })

  it('con exceso de granel lleva el chip y el detalle ofrece borrar', async () => {
    armar([env({}), env({})], {
      exceso: { entidad: 'fabricacion', id: 'F1', texto: 'Los envasados del lote 135 suman 1700 L y el granel es 1000 L.' },
      onBorrarExcedidos: vi.fn(),
    })
    expect(screen.getByText('No coincide con el granel')).toBeInTheDocument()
    const d = await abrir()
    expect(within(d).getByRole('button', { name: 'Borrar envasados sin iniciar' })).toBeInTheDocument()
  })

  it('el detalle lista cada presentación con su botón principal', async () => {
    const { lote, onAccion } = armar([env({}), env({ estado: 'activo', operarias: [{ empleado_id: 'O1', nombre: 'Rosa' }] as never })])
    const d = await abrir()
    const filas = within(d).getAllByRole('listitem')
    expect(within(filas[0]).getByRole('button', { name: 'Asignar operarias' })).toBeInTheDocument()
    await act(async () => fireEvent.click(within(filas[0]).getByRole('button', { name: 'Asignar operarias' })))
    expect(m.ejecutar).toHaveBeenCalledWith('asignar')
    // pausar con operarias declara lo hecho (072): va por el diálogo de operarias
    await act(async () => fireEvent.click(within(filas[1]).getByRole('button', { name: 'Pausar' })))
    expect(m.ejecutar).toHaveBeenCalledWith('pausar')
    expect(onAccion).not.toHaveBeenCalledWith(lote.miembros[1], 'pausar')
  })

  it('en cola con asignadas y ninguna libre, el botón principal espera a que se liberen', async () => {
    armar([env({ asignadas: [{ empleado_id: 'O1', nombre: 'Rosa', ocupada_en: 'Envasado T-03' }] }), env({})])
    const d = await abrir()
    const b = within(within(d).getAllByRole('listitem')[0]).getByRole('button', { name: 'Iniciar' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', 'Esperando a que se liberen')
  })

  it('cada miembro en cola con asignadas muestra su chip «Espera a…»', () => {
    armar([env({ asignadas: [{ empleado_id: 'O1', nombre: 'Rosa', ocupada_en: 'Envasado T-03' }] }), env({})])
    const chip = screen.getByText('Espera a: Rosa (en Envasado T-03)')
    expect(chip).toHaveClass('chip-espera')
    expect(chip).not.toHaveClass('lista')
    expect(screen.getAllByText(/^Espera a/)).toHaveLength(1)
  })

  it('un miembro ya iniciado con asignadas también muestra su chip «Espera a…»', () => {
    armar([env({ estado: 'activo', asignadas: [{ empleado_id: 'O1', nombre: 'Rosa', ocupada_en: 'Envasado T-03' }] }), env({})])
    expect(screen.getByText('Espera a: Rosa (en Envasado T-03)')).toHaveClass('chip-espera')
  })

  it('la encargada pausa por una operaria (diálogo de operarias), no por el panel', async () => {
    const { onAccion } = armar([env({}), env({ estado: 'activo', operarias: [{ empleado_id: 'O1', nombre: 'Rosa' }] as never })], {}, true)
    const d = await abrir()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Pausar' })))
    expect(m.ejecutar).toHaveBeenCalledWith('pausar')
    expect(onAccion).not.toHaveBeenCalled()
  })

  it('tocar el nombre abre el detalle de ese envasado; al cerrarlo vuelve al del lote', async () => {
    armar([env({}), env({ descripcion: 'Limpiador Pino x 5 L', cantidad: 40 })])
    const d = await abrir()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Limpiador Pino x 5 L · 40' })))
    expect(screen.queryByRole('dialog', { name: /^Detalle del Lote/ })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Detalle de Limpiador Pino x 5 L · 40' })).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cerrar detalle' })))
    expect(screen.getByRole('dialog', { name: /^Detalle del Lote 135/ })).toBeInTheDocument()
  })

  it('solo lectura (Monitor): sin botón para abrir', () => {
    armar([env({}), env({})], { soloLectura: true })
    expect(screen.queryByRole('button', { name: /^Ver detalle/ })).not.toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Lote 135 · Limpiador Pino' })).toBeInTheDocument()
  })

  it('abrirAlMontar abre el detalle del lote', () => {
    armar([env({}), env({})], { abrirAlMontar: true })
    expect(screen.getByRole('dialog', { name: /^Detalle del Lote 135/ })).toBeInTheDocument()
  })
})
