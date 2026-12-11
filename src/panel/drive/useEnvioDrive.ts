import { useEffect, useRef } from 'react'
import { useCambios } from '../../lib/useRealtime'
import * as datos from './datosDrive'
import { procesarPendientes } from './envioDrive'

const CADA_MS = 5 * 60_000

// Sube a Drive los PDF pendientes: al abrir el panel, cada 5 minutos y cuando cambia la cola.
// Nunca dos corridas a la vez en la pestaña: un aviso durante una corrida repite al terminar.
export function useEnvioDrive(activo: boolean): void {
  const vivo = useRef(false)
  const corriendo = useRef(false)
  const otra = useRef(false)

  const correr = useRef(() => {
    if (!vivo.current) return
    if (corriendo.current) {
      otra.current = true
      return
    }
    corriendo.current = true
    void procesarPendientes(datos, () => vivo.current)
      .catch(() => {})
      .finally(() => {
        corriendo.current = false
        if (otra.current) {
          otra.current = false
          correr()
        }
      })
  }).current

  useEffect(() => {
    if (!activo) return
    vivo.current = true
    correr()
    const id = setInterval(correr, CADA_MS)
    return () => {
      vivo.current = false
      otra.current = false
      clearInterval(id)
    }
  }, [activo, correr])

  useCambios(['drive_envios'], correr)
}
