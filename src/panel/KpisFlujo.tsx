import { animate } from 'motion'
import { useEffect, useRef, useState } from 'react'
import type { KpisDelFlujo } from '../domain/flujo'

function sinMovimiento(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Número que se desliza hasta su valor nuevo (instantáneo con reduced motion).
export function Contador({ valor }: { valor: number }) {
  const [mostrado, setMostrado] = useState(valor)
  const previo = useRef(valor)
  useEffect(() => {
    const desde = previo.current
    previo.current = valor
    if (sinMovimiento() || desde === valor) {
      setMostrado(valor)
      return
    }
    const control = animate(desde, valor, {
      duration: 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setMostrado(Math.round(v)),
    })
    return () => control.stop()
  }, [valor])
  return <b className="kpi-valor">{mostrado.toLocaleString('es-UY')}</b>
}

/** `extras`: más datos del día (el panel los muestra; el Monitor no, para que entren en la TV). */
export function KpisFlujo({
  kpis,
  extras = [],
}: {
  kpis: KpisDelFlujo
  extras?: Array<[number, string]>
}) {
  const items: Array<[number, string]> = [
    [kpis.cola, 'en cola'],
    [kpis.fabricando, 'fabricando'],
    [kpis.envasando, 'envasando'],
    [kpis.litrosHoy, 'litros hoy'],
    ...(kpis.kilosHoy > 0 ? ([[kpis.kilosHoy, 'kilos hoy']] as Array<[number, string]>) : []),
    ...extras,
  ]
  return (
    <dl className="kpis">
      {items.map(([v, etiqueta]) => (
        <div key={etiqueta} className="kpi">
          <dd>
            <Contador valor={v} />
          </dd>
          <dt>{etiqueta}</dt>
        </div>
      ))}
    </dl>
  )
}
