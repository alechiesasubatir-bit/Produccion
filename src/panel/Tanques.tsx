import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useRealtime } from '../lib/useRealtime'
import { useTanques } from '../pages/ParedTanques'
import { DetalleTanque } from './DetalleTanque'
import { useModoPanel } from './modo'
import { NuevaOrden } from './NuevaOrden'
import { cargarFlujo, cargarOperarias } from './datosFlujo'
import { Sinoptico } from './planta/Sinoptico'

// Pestaña «Planta»: el sinóptico de los tanques; al elegir uno se abre su panel encima, a la derecha.
export function Tanques({ base = '/panel' }: { base?: string }) {
  const esEncargada = useModoPanel().modo === 'encargada'
  const tanques = useTanques()
  // la orden activa de cada tanque (operarias, cronómetro, etapas) sale del flujo en vivo
  const flujo = useRealtime('v_flujo', cargarFlujo, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles', 'asignaciones'])
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const nombres = useMemo(() => new Map(operarias.datos.map((o) => [o.empleado_id, o.nombre])), [operarias.datos])
  const cargadoEn = useMemo(() => Date.now(), [flujo.datos])
  const [params] = useSearchParams()
  const navegar = useNavigate()
  const [elegido, setElegido] = useState<string | null>(null)
  // ?tanque=T-01 (desde el historial): elegirlo cuando lleguen los datos.
  // Se aplica una sola vez: después, cerrar el panel tiene que cerrarlo.
  const codigoInicial = params.get('tanque')
  const aplicado = useRef(false)
  useEffect(() => {
    if (!codigoInicial || aplicado.current) return
    const t = tanques.datos.find((x) => x.codigo === codigoInicial)
    if (t) {
      aplicado.current = true
      setElegido(t.tanque_id)
    }
  }, [codigoInicial, tanques.datos])
  const [nuevaEn, setNuevaEn] = useState<string | null>(null)
  // "Cargar envasado" desde el panel del tanque: Nueva orden → Envasado con esa fabricación.
  const [envasarFab, setEnvasarFab] = useState<string | null>(null)
  const cerrarNueva = () => {
    setNuevaEn(null)
    setEnvasarFab(null)
  }
  // El detalle siempre muestra la fila más reciente que llegó por Realtime.
  const fila = tanques.datos.find((t) => t.tanque_id === elegido) ?? null

  useEffect(() => {
    if (!elegido) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setElegido(null)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [elegido])

  return (
    <div className={`tanques${fila ? ' con-detalle' : ''}`}>
      <h1 className="titulo-panel">Planta</h1>
      {!tanques.conectado && (
        <div className="banda-offline" role="alert">
          Sin conexión — los datos pueden estar desactualizados.
        </div>
      )}
      {tanques.error && <p className="aviso-error">{tanques.error}</p>}
      {tanques.datos.length === 0 && !tanques.error ? (
        <p className="vacio">Todavía no hay tanques cargados.</p>
      ) : (
        <Sinoptico
          tanques={tanques.datos}
          flujo={flujo.datos}
          nombres={nombres}
          cargadoEn={cargadoEn}
          elegido={elegido}
          onElegir={setElegido}
          onUsar={esEncargada ? undefined : setNuevaEn}
        />
      )}
      {fila && (
        <DetalleTanque
          key={fila.tanque_id}
          tanque={fila}
          onCerrar={() => setElegido(null)}
          onNuevaOrden={esEncargada ? undefined : (id) => setNuevaEn(id)}
          onCargarEnvasado={esEncargada ? undefined : (fabId) => setEnvasarFab(fabId)}
          onAbrirOrden={(id) => navegar(`${base}?orden=envasado:${encodeURIComponent(id)}`)}
          onCambio={() => tanques.recargar()}
        />
      )}
      {!esEncargada && (
        <NuevaOrden
          abierta={nuevaEn !== null || envasarFab !== null}
          tipoInicial={envasarFab ? 'envasado' : 'fabricacion'}
          tanqueInicial={nuevaEn ?? undefined}
          fabricacionInicial={envasarFab ?? undefined}
          onCerrar={cerrarNueva}
          onCreada={() => {
            cerrarNueva()
            tanques.recargar()
          }}
        />
      )}
    </div>
  )
}
