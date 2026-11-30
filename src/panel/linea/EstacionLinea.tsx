import type { Estacion } from '../../domain/linea'
import { useSalto } from '../../ui/useSalto'

// Una estación de la línea: círculo con la cantidad de órdenes, título y un dato siempre visible.
// El número salta cuando cambia la cantidad; si hay algo en marcha, el círculo respira.
// Mientras la pestaña carga (`cargado` falso) la cantidad no cuenta como cambio: así no salta al abrir.
export function EstacionLinea({ estacion: e, cargado = true }: { estacion: Estacion; cargado?: boolean }) {
  const numero = useSalto<HTMLSpanElement>(cargado ? e.cantidad : undefined, `estacion-${e.id}`)
  return (
    <li className={`estacion estacion-${e.id} etapa-${e.etapa}${e.enMarcha ? ' en-marcha' : ''}`}>
      <span ref={numero} className="estacion-n">
        {e.cantidad}
      </span>
      <span className="estacion-titulo">
        {e.numero} · {e.titulo}
      </span>
      <span className="estacion-dato">{e.dato}</span>
    </li>
  )
}
