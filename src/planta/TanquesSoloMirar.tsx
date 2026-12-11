import { useMemo } from 'react'
import { useRealtime } from '../lib/useRealtime'
import { cargarFlujo, cargarOperarias } from '../panel/datosFlujo'
import { Sinoptico } from '../panel/planta/Sinoptico'
import { useTanques } from '../pages/ParedTanques'
import '../panel/estilos/planta.css'

// Tablet de fabricantes: la planta (los tanques y lo que pasa en cada uno), en vivo y solo para mirar.
// Sin onElegir ni onUsar el sinóptico no tiene nada para tocar.
export function TanquesSoloMirar({ onVolver }: { onVolver: () => void }) {
  const tanques = useTanques()
  const flujo = useRealtime('v_flujo', cargarFlujo, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles'])
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const nombres = useMemo(() => new Map(operarias.datos.map((o) => [o.empleado_id, o.nombre])), [operarias.datos])
  const cargadoEn = useMemo(() => Date.now(), [flujo.datos])

  return (
    <div className="planta-tanques">
      <button type="button" className="boton boton-sec planta-ver-tanques" onClick={onVolver}>
        Volver
      </button>
      {tanques.error && (
        <p className="aviso-planta" role="alert">
          {tanques.error}
        </p>
      )}
      {tanques.datos.length > 0 && (
        <Sinoptico tanques={tanques.datos} flujo={flujo.datos} nombres={nombres} cargadoEn={cargadoEn} elegido={null} />
      )}
    </div>
  )
}
