import { useState, type ReactNode } from 'react'
import { ejecutarAccion, verificarTanqueLimpio } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { AsignarOperarias } from './AsignarOperarias'
import type { Candidata } from './asignar'
import { cargarFabricantes } from './datosFlujo'

// Una fabricación no se inicia sin fabricante (031) ni se reanuda sin nadie (033): desde el panel,
// «Iniciar» pregunta quién la fabrica y «Reanudar» de una que quedó sin terminar, quién la retoma
// (solo fabricantes activas); la acción va a nombre de esa persona.
export function useIniciarFabricacion({
  id,
  tanque = null,
  asignada = null,
  onHecho,
}: {
  id: string
  /** Fabricante asignada al crear la orden: viene marcada en «¿Quién la fabrica?». */
  asignada?: string | null
  /** Código del tanque, para la casilla de tanque limpio al iniciar (034). */
  tanque?: string | null
  /** null = iniciada; texto = por qué no. */
  onHecho: (error: string | null) => void
}): { pedir: (accion?: 'iniciar' | 'reanudar') => Promise<void>; dialogo: ReactNode } {
  const [candidatas, setCandidatas] = useState<Candidata[] | null>(null)
  const [accion, setAccion] = useState<'iniciar' | 'reanudar'>('iniciar')

  const pedir = async (que: 'iniciar' | 'reanudar' = 'iniciar') => {
    setAccion(que)
    try {
      setCandidatas(await cargarFabricantes())
    } catch (e) {
      onHecho(mensajeError(e).texto)
    }
  }

  const confirmar = async (ids: string[]) => {
    setCandidatas(null)
    if (!ids[0]) return
    // al iniciar, primero se registra que esa fabricante verificó el tanque limpio (034)
    if (accion === 'iniciar') {
      const v = await verificarTanqueLimpio(id, ids[0])
      if (!v.ok) return onHecho(v.texto)
    }
    const r = await ejecutarAccion({ entidad: 'fabricacion', id, accion, empleadoId: ids[0] })
    onHecho(r.ok ? null : r.texto)
  }

  const dialogo = candidatas && (
    <AsignarOperarias
      titulo={accion === 'iniciar' ? '¿Quién la fabrica?' : '¿Quién la retoma?'}
      operarias={candidatas}
      multiple={false}
      inicial={accion === 'iniciar' && asignada && candidatas.some((c) => c.empleado_id === asignada) ? [asignada] : []}
      vacio="No hay fabricantes activas: marcalas en Configuración → Operarias."
      requisito={accion === 'iniciar' ? `Verificó que el tanque ${tanque ?? ''} está limpio`.replace('  ', ' ') : undefined}
      onConfirmar={(ids) => void confirmar(ids)}
      onCancelar={() => setCandidatas(null)}
    />
  )
  return { pedir, dialogo }
}
