import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { datosEtiqueta } from '../../domain/etiquetaPallet'
import { normalizar } from '../../domain/historial'
import { retirarPallet } from '../../lib/acciones'
import { mensajeError } from '../../lib/errores'
import { useModoPanel } from '../modo'
import { palletsDelRango, type PalletConOrden } from '../datosPallets'
import { guardarEtiquetaPallet } from '../etiquetaPallet'

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const titulo = (o: PalletConOrden['orden']) =>
  o ? o.descripcion?.trim() || [o.producto, o.presentacion].filter(Boolean).join(' ') || '—' : '—'
const loteDe = (o: PalletConOrden['orden']) => o?.lote_doc ?? o?.lote ?? null
const u = (n: number) => `${n.toLocaleString('es-UY')} u`

type LotePallets = { clave: string; lote: string | null; producto: string | null; color: string | null; pallets: PalletConOrden[] }

/** Un grupo por lote (y producto), en el orden en que llegan (lo más nuevo primero). */
function porLote(pallets: PalletConOrden[]): LotePallets[] {
  const grupos = new Map<string, LotePallets>()
  for (const p of pallets) {
    const lote = p.orden?.lote ?? p.orden?.lote_doc ?? null
    const clave = lote ? `${lote}|${p.orden?.producto ?? ''}` : `sin-lote:${p.entidad_id}`
    const g = grupos.get(clave) ?? { clave, lote, producto: p.orden?.producto ?? null, color: p.orden?.color ?? null, pallets: [] }
    g.pallets.push(p)
    grupos.set(clave, g)
  }
  return [...grupos.values()]
}

// Historial → «Pallets» (039): los pallets declarados en el rango, con su estado y la etiqueta para guardar.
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

  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const alternar = (clave: string) =>
    setAbiertos((a) => {
      const n = new Set(a)
      if (n.has(clave)) n.delete(clave)
      else n.add(clave)
      return n
    })

  const visibles = useMemo(() => {
    const q = normalizar(texto.trim())
    return porLote(filas ?? []).filter(
      (l) => !q || l.pallets.some((p) => normalizar(`${loteDe(p.orden) ?? ''} ${l.lote ?? ''} ${titulo(p.orden)}`).includes(q)),
    )
  }, [filas, texto])

  const etiqueta = (p: PalletConOrden) => {
    if (!p.orden) return
    void guardarEtiquetaPallet(datosEtiqueta(p.orden, p)).catch((e: unknown) => setError(mensajeError(e).texto))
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
            {['Lote', 'Producto', 'Pallets', 'Unidades', 'Pendientes', 'Último declarado'].map((t) => (
              <th key={t} scope="col" className="th-plano">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        {visibles.map((l) => {
          const abierto = abiertos.has(l.clave)
          const total = l.pallets.reduce((a, p) => a + p.unidades, 0)
          const pend = l.pallets.filter((p) => !p.retirado_at)
          const nombre = l.lote ?? 'sin número'
          return (
            <tbody key={l.clave}>
              <tr className="fila-lote fila-enlace" style={{ '--producto': l.color ?? 'var(--slate-400)' } as CSSProperties} onClick={() => alternar(l.clave)}>
                <td>
                  <button
                    type="button"
                    className="pallets-lote-boton"
                    aria-expanded={abierto}
                    onClick={(e) => {
                      e.stopPropagation()
                      alternar(l.clave)
                    }}
                  >
                    <strong>{`Lote ${nombre}`}</strong>
                  </button>
                </td>
                <td>{l.producto ?? '—'}</td>
                <td className="num">{l.pallets.length === 1 ? '1 pallet' : `${l.pallets.length} pallets`}</td>
                <td className="num">{u(total)}</td>
                <td>
                  {pend.length === 0 ? (
                    <span className="apagado">Todos retirados</span>
                  ) : (
                    <span className="pallets-pendiente">
                      {`${pend.length === 1 ? '1 pendiente' : `${pend.length} pendientes`} (${u(pend.reduce((a, p) => a + p.unidades, 0))})`}
                    </span>
                  )}
                </td>
                <td>{fechaHora(l.pallets[0].declarado_at)}</td>
              </tr>
              {abierto && (
                <tr className="pallets-detalle-fila">
                  <td colSpan={6}>
                    <table className="tabla tabla-densa pallets-detalle" aria-label={`Pallets del lote ${nombre}`}>
                      <thead>
                        <tr>
                          {['Declarado', 'Presentación', 'Tipo', 'Nº', 'Unidades', 'Estado'].map((t) => (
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
                        {l.pallets.map((p) => (
                          <tr key={p.id}>
                            <td>{fechaHora(p.declarado_at)}</td>
                            <td>{titulo(p.orden)}</td>
                            <td>{p.entidad === 'fraccionado' ? 'Fraccionado' : 'Envasado'}</td>
                            <td className="num">{p.numero}</td>
                            <td className="num">{p.unidades.toLocaleString('es-UY')}</td>
                            <td>
                              {p.retirado_at ? `Retirado ${fechaHora(p.retirado_at)}` : <span className="pallets-pendiente">Pendiente</span>}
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
                  </td>
                </tr>
              )}
            </tbody>
          )
        })}
      </table>
      {filas !== null && visibles.length === 0 && <p className="vacio">No hay pallets en este rango.</p>}
    </div>
  )
}
