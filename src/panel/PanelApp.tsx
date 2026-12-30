import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { salir, useSesion } from '../auth/useSesion'
import { BarraDemo } from '../demo/BarraDemo'
import { db, fetchAll } from '../lib/supabase'
import { useEnLinea } from '../lib/useEnLinea'
import { useRealtime } from '../lib/useRealtime'
import type { OperariaFila } from '../planta/QuienTrabaja'
import { Alertas } from './alertas/Alertas'
import { BarraMovil } from './BarraMovil'
import { useAlertas } from './alertas/useAlertas'
import { useAvisoSonoro } from './alertas/useAvisoSonoro'
import { Configuracion } from './config/Configuracion'
import { useEnvioDrive } from './drive/useEnvioDrive'
import { usePausaGeneralEnVivo } from './datosPausaGeneral'
import { Flujo } from './Flujo'
import { Historial } from './historial/Historial'
import { Kpis } from './kpis/Kpis'
import { Monitor } from './monitor/Monitor'
import { ModoPanelProvider, type ModoPanel } from './modo'
import { BotonPausaGeneral, FranjaPausa } from './PausaGeneral'
import { QuienSoy } from './QuienSoy'
import { Tanques } from './Tanques'
import { VistaTablet } from './VistaTablet'
import { PulsoVivo } from '../ui/PulsoVivo'
import './estilos/index.css'

type Pestana = { a: string; texto: string; end: boolean; enDemo: boolean; enEncargada: boolean }

const PESTANAS: Pestana[] = [
  { a: '', texto: 'Flujo', end: true, enDemo: true, enEncargada: true },
  { a: '/tanques', texto: 'Planta', end: false, enDemo: true, enEncargada: true },
  { a: '/historial', texto: 'Historial', end: false, enDemo: false, enEncargada: true },
  { a: '/kpis', texto: 'KPIs', end: false, enDemo: true, enEncargada: false },
  { a: '/alertas', texto: 'Alertas', end: false, enDemo: false, enEncargada: true },
  { a: '/config', texto: 'Configuración', end: false, enDemo: false, enEncargada: true },
  { a: '/monitor', texto: 'Monitor', end: false, enDemo: true, enEncargada: false },
  { a: '/tablet', texto: 'Tablet', end: false, enDemo: true, enEncargada: false },
]

const cargarOperarias = () =>
  fetchAll<OperariaFila>((from, to) => db.from('v_operarias').select('*').order('nombre').range(from, to))

// «¿Quién sos?»: solo las encargadas activas (el usuario de la tablet es compartido).
function ElegirEncargada({ onElegir }: { onElegir: (e: OperariaFila) => void }) {
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const encargadas = operarias.datos.filter((o) => o.rol === 'encargada')
  return <QuienSoy encargadas={encargadas} error={operarias.error} onElegir={onElegir} onSalir={() => void salir()} />
}

// `base` es la raíz de las rutas ('/panel', '/encargada' o '/demo'). En la demo se ven solo las vistas en vivo,
// con datos simulados (ver src/demo) y sin usuario. `modo="encargada"`: la tablet compartida de las encargadas,
// con su nombre elegido y solo Flujo, Planta, Historial y Alertas.
export function PanelApp({
  base = '/panel',
  demo = false,
  modo: modoApp = 'admin',
}: {
  base?: string
  demo?: boolean
  modo?: 'admin' | 'encargada'
}) {
  const { usuario } = useSesion()
  const navegar = useNavigate()
  const [encargada, setEncargada] = useState<{ empleado_id: string; nombre: string } | null>(null)
  const olvidar = useCallback(() => setEncargada(null), [])
  const esEncargada = modoApp === 'encargada'
  const modo = useMemo<ModoPanel>(
    () => (esEncargada && encargada ? { modo: 'encargada', encargada, olvidar } : { modo: 'admin' }),
    [esEncargada, encargada, olvidar],
  )
  const enLinea = useEnLinea()
  // Una sola suscripción a alertas para todo el panel (contador, sonido y la vista).
  const alertas = useAlertas()
  useAvisoSonoro(alertas.activas.map((a) => a.id), alertas.cargado)
  const { pausa, recargar: recargarPausa } = usePausaGeneralEnVivo()
  // Sube a Drive los PDF pendientes (en la demo no).
  useEnvioDrive(!demo)
  // En pantallas angostas el encabezado baja a dos renglones: las franjas fijas se pegan debajo de su alto real.
  const encabezado = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = encabezado.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--alto-encabezado', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => {
      ro.disconnect()
      document.documentElement.style.removeProperty('--alto-encabezado')
    }
  }, [esEncargada && !encargada])

  const secciones = PESTANAS.filter((p) => (esEncargada ? p.enEncargada : !demo || p.enDemo))

  if (esEncargada && !encargada) {
    return <ElegirEncargada onElegir={(o) => setEncargada({ empleado_id: o.empleado_id, nombre: o.nombre })} />
  }

  return (
    <ModoPanelProvider valor={modo}>
      <div className={`app panel${demo ? ' es-demo' : ''}`}>
        <header className="encabezado" ref={encabezado}>
          <div className="marca">
            <span className="marca-nombre">Control de Producción</span>
            <nav className="pestanas" aria-label="Secciones del panel">
              {secciones.map((p) => (
                <NavLink key={p.a} to={base + p.a} end={p.end} className="pestana">
                  {p.texto}
                  {p.a === '/alertas' && alertas.activas.length > 0 && (
                    <span className="globo" aria-label={`${alertas.activas.length} activas`}>
                      {alertas.activas.length}
                    </span>
                  )}
                </NavLink>
              ))}
              {!demo && !esEncargada && (
                <a className="pestana pestana-demo" href={`${import.meta.env.BASE_URL}demo`} target="_blank" rel="noopener">
                  DEMO
                </a>
              )}
            </nav>
          </div>
          <div className="encabezado-derecha">
            {demo ? (
              <BarraDemo />
            ) : esEncargada ? (
              <div className="encabezado-usuario">
                <span className="encargada-nombre">Encargada: {encargada?.nombre}</span>
                <button type="button" className="boton boton-sec" onClick={olvidar}>
                  Cambiar
                </button>
                <button type="button" className="boton boton-sec" onClick={() => void salir()}>
                  Salir
                </button>
              </div>
            ) : (
              <div className="encabezado-usuario">
                <span>{usuario?.email}</span>
                <button type="button" className="boton boton-sec" onClick={() => void salir()}>
                  Salir
                </button>
              </div>
            )}
            <PulsoVivo forzarVivo={demo} />
            <BotonPausaGeneral
              pausa={pausa}
              onCambio={recargarPausa}
              onIr={(entidad, id) => navegar(`${base}?orden=${entidad}:${encodeURIComponent(id)}`)}
            />
          </div>
        </header>
        <main className="contenido">
          {/* una sola caja fija arriba: la franja de pausa y la de sin conexión se apilan, no se tapan */}
          {(pausa || (!enLinea && !demo)) && (
            <div className="avisos-fijos">
              {pausa && <FranjaPausa pausa={pausa} />}
              {!enLinea && !demo && (
                <div className="banda-offline" role="status">
                  Sin conexión — no se pueden guardar cambios.
                </div>
              )}
            </div>
          )}
          <Routes>
            <Route index element={<Flujo />} />
            <Route path="tanques" element={<Tanques base={base} />} />
            {!esEncargada && (
              <>
                <Route path="monitor" element={<Monitor salir={base} />} />
                <Route path="tablet" element={<VistaTablet demo={demo} />} />
                <Route path="kpis" element={<Kpis />} />
              </>
            )}
            {!demo && (
              <>
                <Route path="historial" element={<Historial />} />
                <Route path="alertas" element={<Alertas todas={alertas.todas} recargar={alertas.recargar} base={base} />} />
                <Route path="config" element={<Configuracion soloAvisos={esEncargada} />} />
              </>
            )}
          </Routes>
        </main>
        <BarraMovil
          base={base}
          secciones={secciones}
          alertas={alertas.activas.length}
          usuario={demo ? undefined : esEncargada ? `Encargada: ${encargada?.nombre}` : usuario?.email}
          onSalir={demo ? undefined : () => void salir()}
          enlaceDemo={!demo && !esEncargada ? `${import.meta.env.BASE_URL}demo` : undefined}
        />
      </div>
    </ModoPanelProvider>
  )
}
