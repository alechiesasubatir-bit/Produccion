import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { datosEtiqueta } from '../../domain/etiquetaPallet'
import { normalizar } from '../../domain/historial'
import { retirarPallet } from '../../lib/acciones'
import { mensajeError } from '../../lib/errores'
import { useModoPanel } from '../modo'
import { palletsDelRango, type PalletConOrden } from '../datosPallets'
import { abrirEtiquetaPallet } from '../etiquetaPallet'

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const titulo = (o: PalletConOrden['orden']) =>
  o ? o.descripcion?.trim() || [o.producto, o.presentacion].filter(Boolean).join(' ') || '—' : '—'
const loteDe = (o: PalletConOrden['orden']) => o?.lote_doc ?? o?.lote ?? null

// Historial → «Pallets» (039): los pallets declarados en el rango, con su estado y la etiqueta para reimprimir.
export function PalletsHistorial({ rango, texto }: { rango: { desde: string; hasta: string }; texto: string }) {
  const [filas, setFilas] = useState<PalletConOrden[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retirando, setRetirando] = useState<string | null>(null)
  const [recarga, setRecarga] = useState(0)
  const modo = useModoPanel()

  useEffect(() => {
    let vigente = true
    palletsDelRango(rango.desde, rango.hasta).then(
      (f) => {
        if (!vigente) return
        setFilas(f)
      },
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
  }, [rango.desde, rango.hasta, recarga])
  useEffect(() => setFilas(null), [rango.desde, rango.hasta])

  // Marcar retirado desde acá (admin o encargada firmando ella), igual que en el detalle de la orden.
  const retirar = useCallback(
    async (p: PalletConOrden) => {
      if (retirando) return
      setRetirando(p.id)
      const r = await retirarPallet({ id: p.id, ...(modo.modo === 'encargada' && { registra: modo.encargada.empleado_id }) })
      setRetirando(null)
      if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
      setError(r.ok ? null : r.texto)
      setRecarga((n) => n + 1)
    },
    [retirando, modo],
  )

  const visibles = useMemo(() => {
    const q = normalizar(texto.trim())
    return (filas ?? []).filter((p) => !q || normalizar(`${loteDe(p.orden) ?? ''} ${titulo(p.orden)}`).includes(q))
  }, [filas, texto])

  const etiqueta = (p: PalletConOrden) => {
    if (!p.orden) return
    void abrirEtiquetaPallet(datosEtiqueta(p.orden, p))
  }

  return (
    <div className="tabla-scroll">
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <table className="tabla tabla-densa">
        <thead>
          <tr>
            {['Declarado', 'Lote', 'Producto', 'Tipo', 'Nº', 'Unidades', 'Estado'].map((t) => (
              <th key={t} scope="col" className="th-plano">
                {t}
              </th>
            ))}
            <th scope="col" className="th-plano">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visibles.map((p) => (
            <tr key={p.id} className="fila-lote" style={{ '--producto': p.orden?.color ?? 'var(--slate-400)' } as CSSProperties}>
              <td>{fechaHora(p.declarado_at)}</td>
              <td className="mono">
                <strong>{loteDe(p.orden) ?? '—'}</strong>
              </td>
              <td>{titulo(p.orden)}</td>
              <td>{p.entidad === 'fraccionado' ? 'Fraccionado' : 'Envasado'}</td>
              <td className="num">{p.numero}</td>
              <td className="num">{p.unidades.toLocaleString('es-UY')}</td>
              <td>
                {p.retirado_at ? (
                  `Retirado ${fechaHora(p.retirado_at)}`
                ) : (
                  <span className="pallets-pendiente">Pendiente</span>
                )}
              </td>
              <td className="comprobante-acciones">
                <button type="button" className="boton-mini" disabled={!p.orden} onClick={() => etiqueta(p)}>
                  Etiqueta
                </button>
                {!p.retirado_at && (
                  <button type="button" className="boton-mini" disabled={retirando === p.id} onClick={() => void retirar(p)}>
                    Retirado
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {filas !== null && visibles.length === 0 && <p className="vacio">No hay pallets en este rango.</p>}
    </div>
  )
}
