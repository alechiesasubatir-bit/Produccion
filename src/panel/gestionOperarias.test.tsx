import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OperariaEnOrden } from '../domain/participaciones'
import { useState } from 'react'
import { useGestionOperarias } from './GestionOperarias'

const m = vi.hoisted(() => ({ accionPorOperaria: vi.fn(), cargarCandidatas: vi.fn(), pallets: vi.fn(), abiertos: vi.fn(), tramos: vi.fn(), declarado: vi.fn() }))
beforeEach(() => {
  m.pallets.mockReset().mockResolvedValue([])
  m.abiertos.mockReset().mockResolvedValue([])
  m.tramos.mockReset().mockResolvedValue([])
  m.declarado.mockReset().mockResolvedValue({})
})

vi.mock('./datosPallets', () => ({ palletsDe: m.pallets, abiertosDe: m.abiertos, tramosDe: m.tramos }))
vi.mock('./datosTanque', () => ({ cargarDeclarado: m.declarado }))
vi.mock('../lib/supabase', () => ({ db: {}, supabase: {}, fetchAll: vi.fn() }))
vi.mock('../lib/acciones', () => ({ accionPorOperaria: m.accionPorOperaria }))
vi.mock('./datosFlujo', () => ({ cargarCandidatas: m.cargarCandidatas }))
vi.mock('./SobranteAlFinalizar', () => ({
  SobranteAlFinalizar: (p: {
    entidad: string
    id: string
    titulo: string
    registra?: string
    diferencia?: { tipo: string; litros: number }
    carga?: string | null
    onFaltaCargar?: () => void
    onFin: (guardado: boolean) => void
  }) => (
    <>
      <button type="button" onClick={() => p.onFin(true)}>
        {`Pregunta ${p.entidad} ${p.id} ${p.titulo} ${p.registra ?? '-'}${p.diferencia ? ` falta ${p.diferencia.litros} ${p.diferencia.tipo}` : ''}`}
      </button>
      {p.carga && <p>{p.carga}</p>}
      <button type="button" onClick={p.onFaltaCargar}>
        Falta de la diferencia
      </button>
      <button type="button" onClick={() => p.onFin(false)}>
        Cerrar pregunta
      </button>
    </>
  ),
}))

const ana: OperariaEnOrden = { empleado_id: 'e1', nombre: 'Ana Rey', desde: '2026-10-21T10:00:00Z' }
const rosa: OperariaEnOrden = { empleado_id: 'e2', nombre: 'Rosa Díaz', desde: '2026-10-21T10:00:00Z' }

function Prueba({ activas, entidad = 'envasado', onCambio = () => {}, onFalta }: { activas: () => Promise<OperariaEnOrden[]>; entidad?: 'envasado' | 'fraccionado'; onCambio?: () => void; onFalta?: () => void }) {
  const g = useGestionOperarias({
    orden: { entidad, id: 'v1', estado: 'activo', producto_tipo: null, titulo: 'Pino · lote 18015', cantidad: 400 },
    activas,
    onCambio,
    onFaltaCargar: onFalta,
  })
  return (
    <>
      <button type="button" onClick={() => void g.ejecutar('sacar')}>
        Sacar
      </button>
      <button type="button" onClick={() => void g.ejecutar('finalizar')}>
        Finalizar
      </button>
      <button type="button" onClick={() => void g.ejecutar('pausar')}>
        Pausar orden
      </button>
      <button type="button" onClick={() => void g.ejecutar('pausar', { desdePallet: true })}>
        Pausar tras pallet
      </button>
      <button type="button" onClick={() => void g.ejecutar('finalizar', { desdePallet: true })}>
        Finalizar tras pallet
      </button>
      {g.aviso && <p role="alert">{g.aviso}</p>}
      {g.dialogos}
    </>
  )
}
const tocar = async (nombre: string, en?: HTMLElement) =>
  act(async () => void fireEvent.click((en ? within(en) : screen).getByRole('button', { name: nombre })))

describe('useGestionOperarias: resumen sin cantidades (078)', () => {
  const cero = (id: string) => ({ empleadoId: id, cantidad: 0, unidad: 'u' })
  beforeEach(() => void m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true }))

  it.each(['envasado', 'fraccionado'] as const)('pausar un %s muestra lo cargado, sin campos, y manda 0 por cada una', async (entidad) => {
    m.pallets.mockResolvedValue([{ id: 'P1', empleado_id: 'e1', participacion_id: 'x', unidades: 103 }])
    m.abiertos.mockResolvedValue([{ id: 'AB1', entidad_id: 'v1', abierto_at: '', pallet_id: null, aportes: [{ id: 'a', empleado_id: 'e1', unidades: 40, creado_at: '' }] }])
    m.declarado.mockResolvedValue({ e1: 143 })
    m.tramos.mockResolvedValue([{ empleado_id: 'e1', nombre: 'Ana Rey', desde: new Date().toISOString(), hasta: null }])
    render(<Prueba entidad={entidad} activas={async () => [ana, rosa]} />)
    await tocar('Pausar orden')
    const d = screen.getByRole('dialog', { name: '¿Pausar la orden?' })
    expect(within(d).queryByRole('textbox')).toBeNull()
    const [a, b] = within(d).getAllByRole('listitem')
    // el tramo de Ana empezó recién (su último pallet), aunque la lista traiga una hora vieja
    expect(a.textContent).toBe('Ana Rey 103 u cerradas · 40 u en pallet abierto')
    expect(b).toHaveTextContent('Rosa Díaz sin cargar nada desde las 07:00')
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    await tocar('Pausar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith({ entidad, id: 'v1', accion: 'pausar', empleadoId: 'e1', cantidades: [cero('e1'), cero('e2')] })
  })

  it('finalizar avisa que el pallet abierto se cierra con su etiqueta', async () => {
    m.abiertos.mockResolvedValue([{ id: 'AB1', entidad_id: 'v1', abierto_at: '', pallet_id: null, aportes: [{ id: 'a', empleado_id: 'e1', unidades: 40, creado_at: '' }] }])
    render(<Prueba activas={async () => [ana]} />)
    await tocar('Finalizar')
    const d = screen.getByRole('dialog', { name: '¿Finalizar la orden?' })
    expect(within(d).getByText('El pallet abierto se cierra con su etiqueta.')).toBeInTheDocument()
    await tocar('Finalizar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar', cantidades: [cero('e1')] }))
  })

  it('«Falta cargar algo» no llama a la base y avisa', async () => {
    const onFalta = vi.fn()
    render(<Prueba activas={async () => [ana]} onFalta={onFalta} />)
    await tocar('Pausar orden')
    await tocar('Falta cargar algo')
    expect(onFalta).toHaveBeenCalledTimes(1)
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('después de un pallet: con una sola va directo; con dos muestra el resumen', async () => {
    const { unmount } = render(<Prueba activas={async () => [ana]} />)
    await tocar('Pausar tras pallet')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
    unmount()
    render(<Prueba activas={async () => [ana, rosa]} />)
    await tocar('Pausar tras pallet')
    expect(screen.getByRole('dialog', { name: '¿Pausar la orden?' })).toBeInTheDocument()
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
  })

  it('si no se puede leer lo cargado, lo dice y se puede pausar igual', async () => {
    m.pallets.mockRejectedValue(new Error('sin red'))
    render(<Prueba activas={async () => [ana]} />)
    await tocar('Pausar orden')
    const d = screen.getByRole('dialog', { name: '¿Pausar la orden?' })
    expect(within(d).getByRole('alert')).toHaveTextContent('No se pudo leer lo cargado')
    await tocar('Pausar', d)
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
  })

  it('avisa del pallet abierto aunque sea de una que ya salió (revisión)', async () => {
    m.abiertos.mockResolvedValue([{ id: 'AB1', entidad_id: 'v1', abierto_at: '', pallet_id: null, aportes: [{ id: 'a', empleado_id: 'otra', unidades: 40, creado_at: '' }] }])
    render(<Prueba activas={async () => [ana]} />)
    await tocar('Finalizar')
    expect(screen.getByText('El pallet abierto se cierra con su etiqueta.')).toBeInTheDocument()
  })

  it('al reintentar vuelve a mirar quiénes trabajan (revisión)', async () => {
    m.accionPorOperaria.mockResolvedValueOnce({ ok: false, codigo: 'CANTIDAD_REQUERIDA', texto: 'Falta una.' })
    const activas = vi.fn().mockResolvedValueOnce([ana]).mockResolvedValue([ana, rosa])
    render(<Prueba activas={activas} />)
    await tocar('Pausar tras pallet')
    await tocar('Reintentar')
    await tocar('Pausar', screen.getByRole('dialog', { name: '¿Pausar la orden?' }))
    expect(m.accionPorOperaria).toHaveBeenLastCalledWith(expect.objectContaining({ cantidades: [cero('e1'), cero('e2')] }))
  })

  it.each(['pausar', 'finalizar'] as const)('si falla %s con el pallet ya guardado, lo dice y reintenta solo la acción', async (accion) => {
    m.accionPorOperaria.mockResolvedValueOnce({ ok: false, codigo: 'RED', texto: 'Sin conexión.' })
    render(<Prueba activas={async () => [ana]} />)
    await tocar(accion === 'pausar' ? 'Pausar tras pallet' : 'Finalizar tras pallet')
    expect(screen.getByRole('alert')).toHaveTextContent(`El pallet quedó guardado. No se pudo ${accion}: Sin conexión.`)
    await tocar('Reintentar')
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(2)
    expect(m.accionPorOperaria.mock.calls[1]).toEqual(m.accionPorOperaria.mock.calls[0])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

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

describe('useGestionOperarias: sacar a quien no llegó a hacer nada (070)', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true })
    m.cargarCandidatas.mockReset().mockResolvedValue([])
  })

  it('muestra solo lo de ella y manda 0 al salir (077, 078)', async () => {
    render(<Prueba activas={async () => [ana, rosa]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sacar' })))
    const d = screen.getByRole('dialog', { name: 'Sacar operaria' })
    fireEvent.click(within(d).getByRole('radio', { name: /Rosa Díaz/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    const res = screen.getByRole('dialog', { name: '¿Sacar a Rosa Díaz?' })
    expect(within(res).getAllByRole('listitem')).toHaveLength(1)
    await tocar('Sacar', res)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'salir', empleadoId: rosa.empleado_id, cantidades: [expect.objectContaining({ cantidad: 0 })] }),
    )
  })
})

describe('useGestionOperarias: finalizar con 0 (074, 077)', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true })
    m.cargarCandidatas.mockReset().mockResolvedValue([])
  })

  it('la última que entró y no hizo nada cierra la orden ya completa con 0', async () => {
    render(<Prueba activas={async () => [rosa]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    await tocar('Finalizar', screen.getByRole('dialog', { name: '¿Finalizar la orden?' }))
    expect(m.accionPorOperaria).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'finalizar', empleadoId: rosa.empleado_id, cantidades: [expect.objectContaining({ cantidad: 0 })] }),
    )
  })
})

describe('useGestionOperarias: al finalizar ya no pregunta «¿Sobró o faltó?»', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset()
  })

  // Como en el panel: al finalizar, la orden pasa a Terminadas (o el tanque queda sin envasado) y el
  // detalle que hizo la acción se desmonta; la pregunta vive arriba, en el proveedor.
  function Panel() {
    const [visible, setVisible] = useState(true)
    return (
      <>{visible && <Prueba activas={async () => [ana]} onCambio={() => setVisible(false)} />}</>
    )
  }

  async function finalizar(ok: boolean) {
    m.accionPorOperaria.mockResolvedValue(ok ? { ok: true } : { ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'No se puede.' })
    render(<Panel />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    await tocar('Finalizar', screen.getByRole('dialog', { name: '¿Finalizar la orden?' }))
  }

  it('finalizar ok cierra sin preguntar: la diferencia ya la pide la base (045)', async () => {
    await finalizar(true)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar' }))
    expect(screen.queryByRole('button', { name: 'Finalizar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Pregunta/ })).toBeNull()
  })

  it('finalizar rechazado no pregunta', async () => {
    await finalizar(false)
    expect(screen.queryByRole('button', { name: /^Pregunta/ })).toBeNull()
  })
})

describe('useGestionOperarias: lo declarado no coincide con el PDF (045)', () => {
  const diferencia = {
    ok: false,
    codigo: 'DIFERENCIA_SIN_DECLARAR',
    texto: 'Lo declarado no coincide con el PDF: faltan declarar 330 L como sobrante.',
    detalle: '{"tipo": "sobrante", "litros": 330, "unidad": "L"}',
  }
  beforeEach(() => {
    m.accionPorOperaria.mockReset()
  })

  function Panel() {
    const [visible, setVisible] = useState(true)
    return (
      <>{visible && <Prueba activas={async () => [ana]} onCambio={() => setVisible(false)} />}</>
    )
  }

  async function finalizar() {
    render(<Panel />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    await tocar('Finalizar', screen.getByRole('dialog', { name: '¿Finalizar la orden?' }))
  }

  it('pide la diferencia; al guardarla vuelve a finalizar con las mismas cantidades, sin otra pregunta', async () => {
    m.accionPorOperaria.mockResolvedValueOnce(diferencia).mockResolvedValueOnce({ ok: true })
    await finalizar()
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pregunta envasado v1 Pino · lote 18015 - falta 330 sobrante' })))
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(2)
    expect(m.accionPorOperaria.mock.calls[1][0]).toEqual(m.accionPorOperaria.mock.calls[0][0])
    expect(screen.queryByRole('button', { name: 'Finalizar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Pregunta/ })).toBeNull()
  })

  it('dice cuántas hay de cuántas y ofrece «Falta cargar algo» (078)', async () => {
    m.declarado.mockResolvedValue({ e1: 360 })
    m.accionPorOperaria.mockResolvedValueOnce(diferencia)
    const onFalta = vi.fn()
    render(<Prueba activas={async () => [ana]} onFalta={onFalta} />)
    await tocar('Finalizar tras pallet')
    expect(screen.getByText('Hay 360 de 400: faltan 40.')).toBeInTheDocument()
    await tocar('Falta de la diferencia')
    expect(onFalta).toHaveBeenCalled()
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
  })

  it('si todavía falta, la vuelve a pedir con lo nuevo', async () => {
    m.accionPorOperaria
      .mockResolvedValueOnce(diferencia)
      .mockResolvedValueOnce({ ...diferencia, detalle: '{"tipo": "sobrante", "litros": 30, "unidad": "L"}' })
    await finalizar()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /falta 330 sobrante$/ })))
    expect(screen.getByRole('button', { name: /falta 30 sobrante$/ })).toBeInTheDocument()
  })

  it('cancelar deja la orden abierta con el aviso', async () => {
    m.accionPorOperaria.mockResolvedValueOnce(diferencia)
    await finalizar()
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar pregunta' }))
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('faltan declarar 330 L como sobrante')
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeInTheDocument()
  })
})

// Etiquetado que no llega a su cantidad al finalizar: pregunta antes de cerrarlo (hoy se cerró uno con 178 de 400)
function PruebaEtiquetado({ activas }: { activas: () => Promise<OperariaEnOrden[]> }) {
  const g = useGestionOperarias({
    orden: { entidad: 'etiquetado', id: 'q1', estado: 'activo', producto_tipo: null, titulo: 'Frente 5 L', esperado: { cantidad: 400, hecho: 0 } },
    activas,
    onCambio: () => {},
  })
  return (
    <>
      <button type="button" onClick={() => void g.ejecutar('finalizar')}>
        Finalizar
      </button>
      {g.aviso && <p role="alert">{g.aviso}</p>}
      {g.dialogos}
    </>
  )
}

describe('useGestionOperarias: etiquetado que no llega a su cantidad', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true })
  })

  async function declarar(valor: string) {
    render(<PruebaEtiquetado activas={async () => [ana]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    fireEvent.change(screen.getByLabelText('Ana Rey'), { target: { value: valor } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar' })))
  }

  it('con menos de lo pedido pregunta; «Sacar solo a Ana» la saca con lo suyo y no finaliza', async () => {
    await declarar('178')
    const d = screen.getByRole('dialog', { name: 'Faltan unidades' })
    expect(within(d).getByText('Faltan 222 u (178 de 400)')).toBeInTheDocument()
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Sacar solo a Ana Rey' })))
    expect(m.accionPorOperaria).toHaveBeenCalledTimes(1)
    expect(m.accionPorOperaria).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 'etiquetado', accion: 'salir', empleadoId: 'e1', cantidades: [expect.objectContaining({ cantidad: 178 })] }),
    )
  })

  it('«Finalizar igual» lo cierra como antes', async () => {
    await declarar('178')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar igual' })))
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar', empleadoId: 'e1' }))
  })

  it('«Cancelar» no manda nada', async () => {
    await declarar('178')
    await act(async () => fireEvent.click(within(screen.getByRole('dialog', { name: 'Faltan unidades' })).getByRole('button', { name: 'Cancelar' })))
    expect(m.accionPorOperaria).not.toHaveBeenCalled()
  })

  it('si completa la cantidad, finaliza directo', async () => {
    await declarar('400')
    expect(screen.queryByRole('dialog', { name: 'Faltan unidades' })).not.toBeInTheDocument()
    expect(m.accionPorOperaria).toHaveBeenCalledWith(expect.objectContaining({ accion: 'finalizar' }))
  })
})
