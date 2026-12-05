import { useEffect, useState } from 'react'
import {
  activarPush,
  alCambiarInstalable,
  desactivarPush,
  enModoApp,
  instalarApp,
  leerEstadoPush,
  puedeInstalar,
  refrescarSuscripcion,
  type EstadoPush,
} from '../lib/push'
import './BotonAvisos.css'

const TEXTO: Record<EstadoPush, string> = {
  'no-soportado': '',
  'instalar-ios': 'Activar avisos',
  bloqueado: 'Avisos bloqueados',
  apagado: 'Activar avisos',
  activo: 'Avisos activos',
}

const AYUDA: Partial<Record<EstadoPush, string>> = {
  'instalar-ios':
    'En iPhone los avisos solo funcionan con la app instalada: tocá Compartir (el cuadrado con la flecha) → «Agregar a inicio», abrila desde el ícono y activá los avisos ahí.',
  bloqueado:
    'Este navegador tiene bloqueadas las notificaciones de esta página. Habilitalas en la configuración del sitio (el candado junto a la dirección, o Ajustes → Notificaciones) y volvé a tocar.',
}

/**
 * Campana de la barra del panel (admin/panel y encargada): pide el permiso de notificaciones y
 * registra el dispositivo para recibir alertas, Pausa General/Arranque y órdenes terminadas/liberadas.
 * También ofrece «Instalar app» donde el navegador lo permite (Android, Chrome/Edge de PC).
 */
export function BotonAvisos({ leer = leerEstadoPush }: { leer?: () => Promise<EstadoPush> }) {
  const [estado, setEstado] = useState<EstadoPush | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [instalable, setInstalable] = useState(puedeInstalar)

  useEffect(() => {
    let vivo = true
    void leer().then((e) => vivo && setEstado(e))
    void refrescarSuscripcion()
    const quitar = alCambiarInstalable(() => setInstalable(puedeInstalar()))
    return () => {
      vivo = false
      quitar()
    }
  }, [leer])

  if (!estado) return null

  async function tocar() {
    setError(null)
    if (estado === 'instalar-ios' || estado === 'bloqueado') {
      // el permiso pudo cambiar desde la configuración del navegador
      const ahora = await leer()
      setEstado(ahora)
      setAyuda(ahora === 'instalar-ios' || ahora === 'bloqueado')
      return
    }
    setOcupado(true)
    try {
      setEstado(estado === 'activo' ? await desactivarPush() : await activarPush())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron activar los avisos')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="avisos">
      {instalable && !enModoApp() && (
        <button type="button" className="boton boton-sec" onClick={() => void instalarApp()}>
          Instalar app
        </button>
      )}
      {estado !== 'no-soportado' && (
        <button
          type="button"
          className={`boton boton-sec avisos-boton avisos-${estado}`}
          onClick={() => void tocar()}
          disabled={ocupado}
          aria-pressed={estado === 'activo'}
          title={estado === 'activo' ? 'Tocá para dejar de recibir avisos en este dispositivo' : undefined}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            {estado === 'bloqueado' && <path d="M3 3l18 18" />}
          </svg>
          {ocupado ? 'Un momento…' : TEXTO[estado]}
        </button>
      )}
      {ayuda && AYUDA[estado] && (
        <div className="avisos-ayuda" role="dialog" aria-label="Cómo activar los avisos">
          <p>{AYUDA[estado]}</p>
          <button type="button" className="boton boton-sec" onClick={() => setAyuda(false)}>
            Entendido
          </button>
        </div>
      )}
      {error && (
        <p className="avisos-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
