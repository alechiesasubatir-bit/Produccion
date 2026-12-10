import { useEffect, useState } from 'react'
import type { RenglonSM } from '../../domain/sobranteMerma'
import { renglonesDe } from '../datosArticulos'

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const nf = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 3 })

// Historial (042): el sobrante y la merma de un envasado o fraccionado, con los consumibles copiados
// al cargarlos (para las altas y bajas del stock).
export function SobranteMermaFicha({ entidad, id }: { entidad: 'envasado' | 'fraccionado'; id: string }) {
  const [renglones, setRenglones] = useState<RenglonSM[]>([])
  useEffect(() => {
    let vivo = true
    renglonesDe(entidad, id).then(
      (r) => vivo && setRenglones(r),
      () => vivo && setRenglones([]),
    )
    return () => {
      vivo = false
    }
  }, [entidad, id])
  if (renglones.length === 0) return null
  return (
    <section className="ficha-seccion" aria-labelledby={`ficha-sm-${id}`}>
      <h3 id={`ficha-sm-${id}`}>Sobrante y merma</h3>
      <table className="ficha-tabla">
        <thead>
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Código</th>
            <th scope="col">Artículo</th>
            <th scope="col">Unidades</th>
            <th scope="col">Consumibles</th>
            <th scope="col">Cuándo</th>
          </tr>
        </thead>
        <tbody>
          {renglones.map((r) => (
            <tr key={r.id}>
              <td>{r.tipo === 'sobrante' ? 'Sobrante' : 'Merma'}</td>
              <td>{r.articulo_codigo}</td>
              <td>{r.descripcion}</td>
              <td className="ficha-num">{r.unidades.toLocaleString('es-UY')}</td>
              <td>
                {r.consumibles === null ? (
                  <span className="sm-falta">Falta consumible</span>
                ) : (
                  r.consumibles.map((c) => `${c.codigo} × ${nf.format(Number(c.total))}`).join('; ') || '—'
                )}
              </td>
              <td>{fechaHora(r.cargado_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
