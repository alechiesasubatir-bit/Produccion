import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OperariaEnOrden } from '../domain/participaciones'
import { useState } from 'react'
import { useGestionOperarias } from './GestionOperarias'

const m = vi.hoisted(() => ({ accionPorOperaria: vi.fn(), cargarCandidatas: vi.fn() }))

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
    onFin: (guardado: boolean) => void
  }) => (
    <>
      <button type="button" onClick={() => p.onFin(true)}>
        {`Pregunta ${p.entidad} ${p.id} ${p.titulo} ${p.registra ?? '-'}${p.diferencia ? ` falta ${p.diferencia.litros} ${p.diferencia.tipo}` : ''}`}
      </button>
      <button type="button" onClick={() => p.onFin(false)}>
        Cerrar pregunta
      </button>
    </>
  ),
}))

const ana: OperariaEnOrden = { empleado_id: 'e1', nombre: 'Ana Rey', desde: '2026-10-21T10:00:00Z' }
const rosa: OperariaEnOrden = { empleado_id: 'e2', nombre: 'Rosa Díaz', desde: '2026-10-21T10:00:00Z' }

function Prueba({ activas, entidad = 'envasado', onCambio = () => {} }: { activas: () => Promise<OperariaEnOrden[]>; entidad?: 'envasado' | 'fraccionado'; onCambio?: () => void }) {
  const g = useGestionOperarias({
    orden: { entidad, id: 'v1', estado: 'activo', producto_tipo: null, titulo: 'Pino · lote 18015' },
    activas,
    onCambio,
  })
  return (
    <>
      <button type="button" onClick={() => void g.ejecutar('sacar')}>
        Sacar
      </button>
      <button type="button" onClick={() => void g.ejecutar('finalizar')}>
        Finalizar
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

describe('useGestionOperarias: sacar a quien no llegó a hacer nada (070)', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true })
    m.cargarCandidatas.mockReset().mockResolvedValue([])
  })

  it('acepta 0 con el motivo y lo manda al salir', async () => {
    render(<Prueba activas={async () => [ana, rosa]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sacar' })))
    const d = screen.getByRole('dialog', { name: 'Sacar operaria' })
    fireEvent.click(within(d).getByRole('radio', { name: /Rosa Díaz/ }))
    await act(async () => fireEvent.click(within(d).getByRole('button', { name: 'Confirmar' })))
    const cant = screen.getByRole('dialog', { name: /Rosa Díaz/ })
    fireEvent.change(within(cant).getByLabelText('Rosa Díaz'), { target: { value: '0' } })
    const confirmar = within(cant).getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    fireEvent.change(within(cant).getByLabelText('Por qué 0'), { target: { value: 'No llegó a hacer nada' } })
    await act(async () => fireEvent.click(confirmar))
    expect(m.accionPorOperaria).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'salir', empleadoId: rosa.empleado_id, motivo: 'No llegó a hacer nada', cantidades: [expect.objectContaining({ cantidad: 0 })] }),
    )
  })
})

describe('useGestionOperarias: finalizar con 0 y motivo (074)', () => {
  beforeEach(() => {
    m.accionPorOperaria.mockReset().mockResolvedValue({ ok: true })
    m.cargarCandidatas.mockReset().mockResolvedValue([])
  })

  it('la última que entró y no hizo nada cierra la orden ya completa con 0 y el motivo', async () => {
    render(<Prueba activas={async () => [rosa]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Finalizar' })))
    const cant = screen.getByRole('dialog', { name: /envasó cada una/ })
    fireEvent.change(within(cant).getByLabelText('Rosa Díaz'), { target: { value: '0' } })
    const confirmar = within(cant).getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    fireEvent.change(within(cant).getByLabelText('Por qué 0'), { target: { value: 'La orden ya estaba completa' } })
    await act(async () => fireEvent.click(confirmar))
    expect(m.accionPorOperaria).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'finalizar', empleadoId: rosa.empleado_id, motivo: 'La orden ya estaba completa', cantidades: [expect.objectContaining({ cantidad: 0 })] }),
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
    fireEvent.change(screen.getByLabelText('Ana Rey'), { target: { value: '200' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar' })))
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
    fireEvent.change(screen.getByLabelText('Ana Rey'), { target: { value: '6100' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar' })))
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
