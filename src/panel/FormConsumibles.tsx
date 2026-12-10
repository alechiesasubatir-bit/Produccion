import { useState } from 'react'
import type { Articulo, Consumible } from '../domain/sobranteMerma'
import { guardarConsumibles } from '../lib/acciones'

type Fila = { codigo: string; descripcion: string; cantidad: string }
const vacia = (): Fila => ({ codigo: '', descripcion: '', cantidad: '' })
const numero = (t: string): number | null => {
  const s = t.trim().replace(',', '.')
  return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? Number(s) : null
}

// Consumibles por unidad de un artículo (042): admin o encargada. Reemplaza la lista entera; los renglones
// cargados sin consumibles se completan con esta lista.
export function FormConsumibles({
  articulo,
  inicial,
  registra,
  onGuardado,
  onCancelar,
}: {
  articulo: Articulo
  inicial: Consumible[]
  registra?: string
  onGuardado: (completados: number) => void
  onCancelar: () => void
}) {
  const [filas, setFilas] = useState<Fila[]>(
    inicial.length ? inicial.map((c) => ({ codigo: c.codigo, descripcion: c.descripcion, cantidad: String(c.cantidad).replace('.', ',') })) : [vacia()],
  )
  const [aviso, setAviso] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const cambiar = (i: number, campo: keyof Fila, v: string) => {
    setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, [campo]: v } : f)))
    setAviso(null)
  }

  async function guardar() {
    const usadas = filas.filter((f) => f.codigo.trim() || f.descripcion.trim() || f.cantidad.trim())
    const consumibles: Consumible[] = []
    for (const f of usadas) {
      const cantidad = numero(f.cantidad)
      if (!f.codigo.trim() || !f.descripcion.trim() || cantidad === null)
        return setAviso('Completá código, descripción y cantidad por unidad (mayor que 0) de cada consumible.')
      consumibles.push({ codigo: f.codigo.trim(), descripcion: f.descripcion.trim(), cantidad })
    }
    if (new Set(consumibles.map((c) => c.codigo)).size !== consumibles.length) return setAviso('Hay códigos de consumible repetidos.')
    setEnviando(true)
    const r = await guardarConsumibles({ articulo: articulo.codigo, consumibles, ...(registra && { registra }) })
    setEnviando(false)
    if (!r.ok) return setAviso(r.texto)
    setHecho(r.completados > 0 ? `Se completaron ${r.completados} ${r.completados === 1 ? 'renglón' : 'renglones'}.` : 'Consumibles guardados.')
    onGuardado(r.completados)
  }

  return (
    <div className="form-consumibles" aria-label={`Consumibles de ${articulo.descripcion}`} role="group">
      <p className="fc-titulo">
        <strong>Consumibles por unidad</strong> <span className="apagado">{`${articulo.codigo} · ${articulo.descripcion}`}</span>
      </p>
      <ul className="fc-filas">
        {filas.map((f, i) => (
          <li key={i} className="fc-fila">
            <input aria-label="Código del consumible" placeholder="Código" value={f.codigo} onChange={(e) => cambiar(i, 'codigo', e.target.value)} />
            <input
              aria-label="Descripción del consumible"
              placeholder="Descripción"
              value={f.descripcion}
              onChange={(e) => cambiar(i, 'descripcion', e.target.value)}
            />
            <input
              aria-label="Cantidad por unidad"
              placeholder="Cant."
              inputMode="decimal"
              value={f.cantidad}
              onChange={(e) => cambiar(i, 'cantidad', e.target.value)}
            />
            <button
              type="button"
              className="boton-mini"
              aria-label="Quitar consumible"
              onClick={() => setFilas((fs) => (fs.length > 1 ? fs.filter((_, j) => j !== i) : [vacia()]))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="boton-mini" onClick={() => setFilas((fs) => [...fs, vacia()])}>
        + Agregar consumible
      </button>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      {hecho && <p className="fc-hecho">{hecho}</p>}
      <div className="csm-acciones">
        <button type="button" className="boton-mini" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </button>
        <button type="button" className="boton-mini principal" onClick={() => void guardar()} disabled={enviando}>
          Guardar consumibles
        </button>
      </div>
    </div>
  )
}
