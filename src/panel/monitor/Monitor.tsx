import { LayoutGroup, MotionConfig } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { agruparFlujo, agruparFlujoPorLote, kpisFlujo, type FilaFlujo } from '../../domain/flujo'
import { claveOrigen, pendiente, porOrigen, resumenEtiquetas } from '../../domain/etiquetado'
import { hoyMontevideo } from '../../domain/historial'
import { resumenDia } from '../../domain/flujoDia'
import { estacionesDe, tanqueParaEnvasar } from '../../domain/linea'
import { ahoraPlanta, horaMontevideo } from '../../lib/hora'
import { useRealtime } from '../../lib/useRealtime'
import { cargarFlujo, cargarOperarias } from '../datosFlujo'
import { cargarEtiquetados } from '../datosEtiquetados'
import { BloqueEtiquetando } from './BloqueEtiquetando'
import { usePausaGeneral } from '../datosPausaGeneral'
import { FranjaPausa } from '../PausaGeneral'
import { KpisFlujo } from '../KpisFlujo'
import { LineaProceso } from '../linea/LineaProceso'
import { TarjetaFlujo } from '../TarjetaFlujo'
import { TarjetaLote } from '../TarjetaLote'
import { TarjetaTanque } from '../TarjetaTanque'
import { palletsPendientes, pendientesPorOrden, type Pallet } from '../datosPallets'

// Aparte para que el reloj no vuelva a dibujar toda la línea cada segundo.
function Hora() {
  const [ahora, setAhora] = useState(ahoraPlanta)
  useEffect(() => {
    const id = setInterval(() => setAhora(ahoraPlanta()), 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <span className="monitor-hora" role="timer" aria-label="Hora">
      {horaMontevideo(ahora)}
    </span>
  )
}

const sinAccion = () => {}

// Vista para la TV de la planta: la línea de proceso en grande, sin botones; las columnas usan todo el alto
// y la que no entra va pasando de página sola.
export function Monitor({ salir }: { salir: string }) {
  const flujo = useRealtime('v_flujo', cargarFlujo, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles', 'asignaciones'])
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const nombres = useMemo(() => new Map(operarias.datos.map((o) => [o.empleado_id, o.nombre])), [operarias.datos])
  // La fabricación terminada va a Envasado como un tanque con sus envasados adentro (linea.ts).
  const enLinea = flujo.datos
  const envasadosDe = useMemo(() => {
    const m = new Map<string, FilaFlujo[]>()
    for (const f of flujo.datos) if (f.entidad === 'envasado' && f.fabricacion_id) m.set(f.fabricacion_id, [...(m.get(f.fabricacion_id) ?? []), f])
    return m
  }, [flujo.datos])
  // Etiquetados: el envasado terminado sigue en su columna mientras falte etiquetar, y el bloque «Etiquetando».
  const etiquetados = useRealtime('v_etiquetados', cargarEtiquetados, ['etiquetados', 'participaciones', 'asignaciones'])
  const etiquetadosDe = useMemo(() => porOrigen(etiquetados.datos), [etiquetados.datos])
  const conEtiquetadoPendiente = useMemo(() => new Set(etiquetados.datos.filter(pendiente).map(claveOrigen)), [etiquetados.datos])
  // el bloque dice «Etiquetando»: los pausados no van (siguen en el cajón del panel)
  const enCursoEtq = useMemo(
    () => resumenEtiquetas(etiquetados.datos, hoyMontevideo(new Date(ahoraPlanta()))).enCurso.filter((e) => e.corriendo),
    [etiquetados.datos],
  )
  const { grupos, loteDe } = useMemo(() => agruparFlujoPorLote(enLinea, conEtiquetadoPendiente), [enLinea, conEtiquetadoPendiente])
  const sueltas = useMemo(() => agruparFlujo(enLinea, conEtiquetadoPendiente), [enLinea, conEtiquetadoPendiente])
  // pallets sin retirar (039): unidades pendientes por orden
  const pallets = useRealtime<Pallet>('pallets', palletsPendientes, ['pallets'])
  const palletsPorOrden = useMemo(() => pendientesPorOrden(pallets.datos), [pallets.datos])
  const kpis = useMemo(() => kpisFlujo(flujo.datos), [flujo.datos])
  const dia = useMemo(() => resumenDia(flujo.datos), [flujo.datos])
  // la TV no lleva la fila de estaciones ni Terminadas hoy (LineaProceso no la dibuja): solo las cuatro columnas
  const estaciones = useMemo(() => estacionesDe(grupos, dia, sueltas), [grupos, dia, sueltas])
  const cargadoEn = useMemo(() => Date.now(), [flujo.datos])
  const pausa = usePausaGeneral()

  const pantallaCompleta = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.()
    else void document.documentElement.requestFullscreen?.()
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="monitor">
        <header className="monitor-cabecera">
          <div className="monitor-marca">
            <span className="marca-nombre">Control de Producción</span>
            <span className="monitor-etiqueta">Monitor</span>
          </div>
          <KpisFlujo kpis={kpis} />
          <div className="monitor-derecha">
            <span className={`monitor-vivo${flujo.conectado ? '' : ' caido'}`}>
              <i aria-hidden="true" /> {flujo.conectado ? 'En vivo' : 'Sin conexión'}
            </span>
            <Hora />
            <div className="monitor-botones">
              <button type="button" className="boton-mini" onClick={pantallaCompleta}>
                Pantalla completa
              </button>
              <Link className="boton-mini" to={salir}>
                Salir del monitor
              </Link>
            </div>
          </div>
        </header>
        {pausa && <FranjaPausa pausa={pausa} />}

        <LayoutGroup>
          <LineaProceso
            estaciones={estaciones}
            conEstaciones={false}
            cargado={flujo.cargado}
            rotar
            pie={{ fraccionado: enCursoEtq.length > 0 && <BloqueEtiquetando etiquetados={enCursoEtq} /> }}
            tarjeta={(f) => {
              if (tanqueParaEnvasar(f)) {
                const suyos = envasadosDe.get(f.id) ?? []
                return (
                  <TarjetaTanque
                    key={`tanque-${f.id}`}
                    fila={f}
                    envasados={suyos}
                    nombres={nombres}
                    habilitado={false}
                    cargadoEn={cargadoEn}
                    soloLectura
                    onAccion={sinAccion}
                    palletUnidades={suyos.reduce((a, m) => a + (palletsPorOrden.get(m.id) ?? 0), 0)}
                  />
                )
              }
              const lote = loteDe.get(f.id)
              if (lote)
                return (
                  <TarjetaLote
                    key={`lote-${lote.clave}`}
                    lote={lote}
                    nombres={nombres}
                    habilitado={false}
                    cargadoEn={cargadoEn}
                    soloLectura
                    onAccion={sinAccion}
                    palletUnidades={lote.miembros.reduce((a, m) => a + (palletsPorOrden.get(m.id) ?? 0), 0)}
                    etiquetados={lote.miembros.flatMap((m) => etiquetadosDe.get(claveOrigen({ origen_entidad: m.entidad, origen_id: m.id })) ?? [])}
                  />
                )
              return (
                <TarjetaFlujo
                  key={`${f.entidad}-${f.id}`}
                  fila={f}
                  nombres={nombres}
                  habilitado={false}
                  cargadoEn={cargadoEn}
                  soloLectura
                  onAccion={sinAccion}
                  palletUnidades={palletsPorOrden.get(f.id) ?? 0}
                />
              )
            }}
          />
        </LayoutGroup>
      </div>
    </MotionConfig>
  )
}
