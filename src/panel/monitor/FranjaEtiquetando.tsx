import type { Etiquetado } from '../../domain/etiquetado'

// Franja de la TV: lo que se está etiquetando ahora (producto, quiénes y avance). Sin etiquetados en curso no dibuja nada.
export function FranjaEtiquetando({ etiquetados }: { etiquetados: Etiquetado[] }) {
  if (etiquetados.length === 0) return null
  return (
    <section className="monitor-etiquetando" aria-label="Etiquetando">
      <h2 className="me-titulo">Etiquetando</h2>
      <ul>
        {etiquetados.map((e) => {
          const pct = e.cantidad > 0 ? Math.min(100, Math.round((e.hecho / e.cantidad) * 100)) : 0
          return (
            <li key={e.id} className="me-item">
              <span className="me-producto">{[e.producto, e.presentacion].filter(Boolean).join(' · ')}</span>
              <span className="me-operarias">{e.operarias.map((o) => o.nombre).join(' · ')}</span>
              <span className="me-barra" role="progressbar" aria-label={`Avance de ${e.producto ?? 'etiquetado'}`} aria-valuemin={0} aria-valuemax={e.cantidad} aria-valuenow={e.hecho}>
                <i style={{ width: `${pct}%` }} />
              </span>
              <span className="me-cuenta mono">{`${e.hecho} / ${e.cantidad}`}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
