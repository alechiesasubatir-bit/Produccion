import { useEffect, useState } from 'react'
import { normalizar } from '../../domain/historial'
import { parsearMeses } from '../../domain/vidaUtil'
import { mensajeError } from '../../lib/errores'
import { useEnLinea } from '../../lib/useEnLinea'
import { actualizar, listar } from './datosCatalogo'

type Producto = { id: string; nombre: string; codigo: string | null; vida_util_meses: number | null }
type EstadoFila = { texto: string; aviso: { tipo: 'ok' | 'error'; texto: string } | null }

const textoDe = (meses: number | null) => (meses === null ? '' : String(meses))

// Vida útil por producto: con plazo, el vencimiento se pone solo al iniciar la orden; vacío = a mano.
export function VidaUtil() {
  const enLinea = useEnLinea()
  const [productos, setProductos] = useState<Producto[]>([])
  const [error, setError] = useState<string | null>(null)
  const [filas, setFilas] = useState<Record<string, EstadoFila>>({})
  const [buscar, setBuscar] = useState('')
  const [soloSinPlazo, setSoloSinPlazo] = useState(false)

  useEffect(() => {
    let vivo = true
    listar('productos')
      .then((data) => {
        if (!vivo) return
        const activos = data
          .filter((f) => f.activo)
          .map((f) => ({
            id: f.id,
            nombre: String(f.nombre ?? ''),
            codigo: (f.codigo as string | null) ?? null,
            vida_util_meses: (f.vida_util_meses as number | null) ?? null,
          }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
        setProductos(activos)
      })
      .catch((e: unknown) => vivo && setError(mensajeError(e).texto))
    return () => {
      vivo = false
    }
  }, [])

  const fila = (p: Producto): EstadoFila => filas[p.id] ?? { texto: textoDe(p.vida_util_meses), aviso: null }
  const cambiarFila = (id: string, cambio: Partial<EstadoFila>) =>
    setFilas((fs) => ({ ...fs, [id]: { ...(fs[id] ?? { texto: '', aviso: null }), ...cambio } }))

  const guardar = async (p: Producto) => {
    const { texto } = fila(p)
    const r = parsearMeses(texto)
    if (!r.ok) return cambiarFila(p.id, { texto, aviso: { tipo: 'error', texto: r.error } })
    if (r.meses === p.vida_util_meses) return
    const { error: e } = await actualizar('productos', p.id, { vida_util_meses: r.meses })
    if (e) return cambiarFila(p.id, { texto, aviso: { tipo: 'error', texto: mensajeError(e).texto } })
    setProductos((ps) => ps.map((x) => (x.id === p.id ? { ...x, vida_util_meses: r.meses } : x)))
    cambiarFila(p.id, { texto: textoDe(r.meses), aviso: { tipo: 'ok', texto: 'Guardado' } })
  }

  const q = normalizar(buscar.trim())
  const visibles = productos.filter(
    (p) =>
      (!soloSinPlazo || p.vida_util_meses === null) &&
      (q === '' || normalizar(p.nombre).includes(q) || normalizar(p.codigo ?? '').includes(q)),
  )

  return (
    <div className="editor-catalogo">
      <p className="vacio">
        Con plazo, el vencimiento se pone solo al iniciar la orden (día de inicio + meses). Vacío: la operaria lo carga a mano.
      </p>
      <div className="editor-barra">
        <input
          type="search"
          aria-label="Buscar producto"
          placeholder="Buscar por nombre o código"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        <label>
          <input type="checkbox" checked={soloSinPlazo} onChange={(e) => setSoloSinPlazo(e.target.checked)} /> Sin plazo
        </label>
      </div>
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <table className="tabla">
        <thead>
          <tr>
            <th scope="col">Producto</th>
            <th scope="col">Código</th>
            <th scope="col">Vida útil (meses)</th>
          </tr>
        </thead>
        <tbody>
          {visibles.map((p) => {
            const f = fila(p)
            return (
              <tr key={p.id}>
                <td>{p.nombre}</td>
                <td className="mono">{p.codigo ?? ''}</td>
                <td>
                  <input
                    className="mono"
                    inputMode="numeric"
                    aria-label={`Vida útil de ${p.nombre} (meses)`}
                    value={f.texto}
                    disabled={!enLinea}
                    onChange={(e) => cambiarFila(p.id, { texto: e.target.value, aviso: null })}
                    onBlur={() => void guardar(p)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void guardar(p)
                    }}
                  />
                  {f.aviso && <span className={f.aviso.tipo === 'error' ? 'campo-error' : 'campo-ok'}>{f.aviso.texto}</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
