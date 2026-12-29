import type { Etiquetado } from '../../domain/etiquetado'
import { ListaRotativa } from '../linea/ListaRotativa'

// Bloque de la TV al pie de Fraccionado: lo que se está etiquetando ahora (producto, quiénes y avance).
// Si no entran todos, rotan como las columnas. Sin etiquetados en curso no dibuja nada.
export function BloqueEtiquetando({ etiquetados }: { etiquetados: Etiquetado[] }) {
  if (etiquetados.length === 0) return null
  return (
    <section className="monitor-etiquetando" aria-label="Etiquetando">
      <ListaRotativa titulo="Etiquetando">
        {etiquetados.map((e) => {
          const pct = e.cantidad > 0 ? Math.min(100, Math.round((e.hecho / e.cantidad) * 100)) : 0
          return (
            <div key={e.id} className="me-item">
              <span className="me-producto">{[e.producto, e.presentacion].filter(Boolean).join(' · ')}</span>
              <span className="me-operarias">{e.operarias.map((o) => o.nombre).join(' · ')}</span>
              <span className="me-avance">
                <span className="me-barra" role="progressbar" aria-label={`Avance de ${e.producto ?? 'etiquetado'}`} aria-valuemin={0} aria-valuemax={e.cantidad} aria-valuenow={e.hecho}>
                  <i style={{ width: `${pct}%` }} />
                </span>
                <span className="me-cuenta mono">{`${e.hecho} / ${e.cantidad}`}</span>
              </span>
            </div>
          )
        })}
      </ListaRotativa>
    </section>
  )
}
