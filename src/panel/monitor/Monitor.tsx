import { LayoutGroup, MotionConfig } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { agruparFlujo, agruparFlujoPorLote, kpisFlujo, sinFabricacionesCubiertas } from '../../domain/flujo'
import { resumenDia } from '../../domain/flujoDia'
import { estacionesDe } from '../../domain/linea'
import { ahoraPlanta, horaMontevideo } from '../../lib/hora'
import { useRealtime } from '../../lib/useRealtime'
import { cargarFlujo, cargarOperarias } from '../datosFlujo'
import { usePausaGeneral } from '../datosPausaGeneral'
import { FranjaPausa } from '../PausaGeneral'
import { KpisFlujo } from '../KpisFlujo'
import { LineaProceso } from '../linea/LineaProceso'
import { TarjetaFlujo } from '../TarjetaFlujo'
import { TarjetaLote } from '../TarjetaLote'
import { palletsPendientes, pendientesPorOrden, type Pallet } from '../datosPallets'

const VISIBLES = 6 // tarjetas por columna debajo de la línea en una TV 16:9; el resto se cuenta

function useHora() {
  const [ahora, setAhora] = useState(ahoraPlanta)
  useEffect(() => {
    const id = setInterval(() => setAhora(ahoraPlanta()), 1000)
    return () => clearInterval(id)
  }, [])
  return horaMontevideo(ahora)
}

const sinAccion = () => {}

// Vista para la TV de la planta: la línea de proceso en grande, sin botones; las columnas usan todo el alto.
export function Monitor({ salir }: { salir: string }) {
  const flujo = useRealtime('v_flujo', cargarFlujo, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles', 'asignaciones'])
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const nombres = useMemo(() => new Map(operarias.datos.map((o) => [o.empleado_id, o.nombre])), [operarias.datos])
  // La fabricación ya repartida en envasados no se queda en «Para envasar»: la siguen sus envasados.
  const enLinea = useMemo(() => sinFabricacionesCubiertas(flujo.datos), [flujo.datos])
  const { grupos, loteDe } = useMemo(() => agruparFlujoPorLote(enLinea), [enLinea])
  const sueltas = useMemo(() => agruparFlujo(enLinea), [enLinea])
  // pallets sin retirar (039): unidades pendientes por orden
  const pallets = useRealtime<Pallet>('pallets', palletsPendientes, ['pallets'])
  const palletsPorOrden = useMemo(() => pendientesPorOrden(pallets.datos), [pallets.datos])
  const kpis = useMemo(() => kpisFlujo(flujo.datos), [flujo.datos])
  const dia = useMemo(() => resumenDia(flujo.datos), [flujo.datos])
  // la TV no lleva la fila de estaciones ni Terminadas hoy (LineaProceso no la dibuja): solo las cuatro columnas
  const estaciones = useMemo(() => estacionesDe(grupos, dia, sueltas), [grupos, dia, sueltas])
  const cargadoEn = useMemo(() => Date.now(), [flujo.datos])
  const hora = useHora()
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
            <span className="monitor-hora" role="timer" aria-label="Hora">
              {hora}
            </span>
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
            limite={VISIBLES}
            tarjeta={(f) => {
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
