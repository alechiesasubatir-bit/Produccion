import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { salir as salirDispositivo } from '../auth/useSesion'
import type { Accion } from '../domain/acciones'
import type { Cantidad } from '../domain/participaciones'
import { pasadoAccion, tituloTarea, type Tarea } from '../domain/tareas'
import { ejecutarAccion } from '../lib/acciones'
import { usePausaGeneral } from '../panel/datosPausaGeneral'
import { FranjaPausa } from '../panel/PausaGeneral'
import { db, fetchAll } from '../lib/supabase'
import { useRealtime } from '../lib/useRealtime'
import { Confirmacion } from './Confirmacion'
import { MisTareas, type ParametrosEnviados } from './MisTareas'
import { QuienTrabaja, type OperariaFila } from './QuienTrabaja'
import { TanquesSoloMirar } from './TanquesSoloMirar'
import { PulsoVivo } from '../ui/PulsoVivo'
import './planta.css'

const MANTENER_LOGO_MS = 2_000

const cargarOperarias = () =>
  fetchAll<OperariaFila>((from, to) => db.from('v_operarias').select('*').order('nombre').range(from, to))
const cargarTareas = () =>
  fetchAll<Tarea>((from, to) => db.from('v_tareas').select('*').order('created_at').range(from, to))
// Parámetros de liberación ya enviados (037): pocos, uno por fabricación en control.
const cargarEnviados = () =>
  fetchAll<ParametrosEnviados>((from, to) => db.from('parametros_enviados').select('*').order('fabricacion_id').range(from, to))

type Pantalla = 'quien' | 'tareas' | 'confirmacion' | 'tanques'

function Reloj() {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])
  return <span className="planta-reloj">{ahora.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
}

// `embebida`: la vista de la tablet dentro del panel (pestaña Tablet). Datos y acciones reales,
// pero sin el menú del dispositivo (cerraría la sesión del panel).
export function PlantaApp({ embebida = false }: { embebida?: boolean } = {}) {
  const [params] = useSearchParams()
  const tanque = params.get('tanque')

  const operarias = useRealtime('v_operarias', cargarOperarias, [])
  const tareas = useRealtime('v_tareas', cargarTareas, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles', 'consumibles'])
  const enviados = useRealtime('parametros_enviados', cargarEnviados, ['parametros_enviados'])
  const enviadosPorFab = useMemo(() => new Map(enviados.datos.map((p) => [p.fabricacion_id, p])), [enviados.datos])
  const pausa = usePausaGeneral()
  // El cronómetro suma desde el momento en que llegaron los datos.
  const cargadoEn = useMemo(() => Date.now(), [tareas.datos])

  const [pantalla, setPantalla] = useState<Pantalla>('quien')
  const [operaria, setOperaria] = useState<OperariaFila | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // Sube cuando la base rechaza Finalizar por MP incompletas: el checklist se vuelve a leer.
  const [recargaMp, setRecargaMp] = useState(0)
  const [confirmacion, setConfirmacion] = useState<{ color: string; texto: string } | null>(null)
  const enviando = useRef(false)
  // Cada vez que cambia la persona se incrementa: una respuesta que llega tarde de una sesión
  // anterior se descarta en vez de pisar la sesión actual.
  const sesion = useRef(0)

  const volverAlInicio = () => {
    sesion.current += 1
    enviando.current = false
    operarias.recargar()
    tareas.recargar()
    setPantalla('quien')
    setOperaria(null)
    setAviso(null)
    setConfirmacion(null)
  }

  const sinConexion = pantalla === 'tareas' ? !tareas.conectado : !operarias.conectado
  const errorCarga =
    pantalla === 'quien' ? (operarias.error ?? tareas.error) : pantalla === 'tareas' ? tareas.error : null

  const elegir = (o: OperariaFila) => {
    sesion.current += 1
    setOperaria(o)
    setAviso(null)
    setPantalla('tareas')
  }

  const accionar = async (t: Tarea, a: Accion, cantidades?: Cantidad[], motivo?: string) => {
    if (!operaria || enviando.current) return
    const mia = sesion.current
    enviando.current = true
    const r = await ejecutarAccion({ entidad: t.entidad, id: t.id, accion: a, empleadoId: operaria.empleado_id, ...(cantidades ? { cantidades } : {}), ...(motivo ? { motivo } : {}) })
    if (mia !== sesion.current) return
    enviando.current = false
    if (r.ok) {
      setAviso(null)
      setConfirmacion({ color: t.color ?? '#0f172a', texto: `Listo: ${pasadoAccion(a)} ${tituloTarea(t)}` })
      setPantalla('confirmacion')
      return
    }
    tareas.recargar()
    if (r.codigo === 'MP_INCOMPLETA') setRecargaMp((n) => n + 1)
    setAviso(r.texto)
  }

  const controlado = (t: Tarea, _resultado: 'enviado') => {
    setAviso(null)
    setConfirmacion({ color: t.color ?? '#0f172a', texto: 'Parámetros enviados a liberación' })
    enviados.recargar()
    setPantalla('confirmacion')
  }

  const terminarConfirmacion = () => {
    setConfirmacion(null)
    setPantalla('tareas')
    tareas.recargar()
  }

  // Menú del dispositivo: mantener apretado el logo 2 s (las operarias no lo ven).
  const [menu, setMenu] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const soltarLogo = () => clearTimeout(temporizador.current)
  const apretarLogo = () => {
    if (embebida) return
    soltarLogo()
    temporizador.current = setTimeout(() => setMenu(true), MANTENER_LOGO_MS)
  }

  return (
    <div className="planta">
      <header className="planta-barra">
        <span
          className="marca-nombre"
          onPointerDown={apretarLogo}
          onPointerUp={soltarLogo}
          onPointerLeave={soltarLogo}
        >
          Control de Producción
        </span>
        <div className="planta-barra-der">
          <PulsoVivo />
          <Reloj />
        </div>
      </header>
      {menu && (
        <div className="menu-dispositivo" role="dialog" aria-label="Menú del dispositivo">
          <button type="button" className="boton" onClick={() => void salirDispositivo()}>
            Cerrar sesión de la tablet
          </button>
          <button type="button" className="boton boton-sec" onClick={() => setMenu(false)}>
            Cancelar
          </button>
        </div>
      )}
      <main className="planta-cuerpo">
        {(pausa || sinConexion) && (
          <div className="avisos-fijos">
            {pausa && <FranjaPausa pausa={pausa} planta />}
            {sinConexion && (
              <div className="banda-offline" role="status">
                Sin conexión — no se pueden registrar acciones.
              </div>
            )}
          </div>
        )}
        {errorCarga && (
          <p className="aviso-planta" role="alert">
            {errorCarga}
          </p>
        )}
        {pantalla === 'quien' && (
          <>
            <button type="button" className="boton boton-sec planta-ver-tanques" onClick={() => setPantalla('tanques')}>
              Tanques
            </button>
            <QuienTrabaja operarias={operarias.datos} tareas={tareas.datos} onElegir={elegir} />
          </>
        )}
        {pantalla === 'tanques' && <TanquesSoloMirar onVolver={() => setPantalla('quien')} />}
        {pantalla === 'tareas' && operaria && (
          <MisTareas
            enviados={enviadosPorFab}
            nombre={operaria.nombre}
            tareas={tareas.datos}
            empleadoId={operaria.empleado_id}
            tanque={tanque}
            conectado={tareas.conectado}
            enPausa={pausa !== null}
            cargadoEn={cargadoEn}
            aviso={aviso}
            recargaMp={recargaMp}
            operarias={operarias.datos}
            onAccion={(t, a, c, motivo) => void accionar(t, a, c, motivo)}
            onControlado={controlado}
            onSalir={volverAlInicio}
          />
        )}
        {pantalla === 'confirmacion' && confirmacion && (
          <Confirmacion color={confirmacion.color} texto={confirmacion.texto} onFin={terminarConfirmacion} />
        )}
      </main>
    </div>
  )
}
