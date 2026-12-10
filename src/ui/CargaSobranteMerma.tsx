import { useMemo, useRef, useState } from 'react'
import { buscarArticulos, sugerirArticulos, type Articulo, type TipoSM } from '../domain/sobranteMerma'
import type { Resultado } from '../lib/acciones'
import './CargaSobranteMerma.css'

// Carga de sobrante o merma (042), compartida por la tablet (al finalizar) y el panel (botón junto a Pallets):
// sugiere la presentación de la orden y las más chicas del mismo producto; «+ Agregar otro artículo» busca.
export function CargaSobranteMerma({
  tipo,
  titulo,
  articulos,
  codigoOrden,
  conConsumibles,
  onCargarConsumibles,
  onGuardar,
  onCancelar,
  textoCancelar = 'Cancelar',
}: {
  tipo: TipoSM
  /** P. ej. «Pino Silvestre · lote 18015». */
  titulo: string
  articulos: Articulo[]
  codigoOrden: string | null
  /** Códigos que ya tienen consumibles. */
  conConsumibles: Set<string>
  /** Solo panel/encargada: sin él, los artículos sin consumibles muestran «Sin consumibles». */
  onCargarConsumibles?: (a: Articulo) => void
  onGuardar: (renglones: { articulo: string; unidades: number }[]) => Promise<Resultado>
  onCancelar: () => void
  /** «Ahora no» al finalizar. */
  textoCancelar?: string
}) {
  const sugeridos = useMemo(() => sugerirArticulos(articulos, codigoOrden), [articulos, codigoOrden])
  const [lista, setLista] = useState<Articulo[]>(sugeridos)
  const [valores, setValores] = useState<Record<string, string>>({})
  const [buscando, setBuscando] = useState(sugeridos.length === 0)
  const [texto, setTexto] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const enCurso = useRef(false)

  const encontrados = useMemo(
    () => buscarArticulos(articulos, texto).filter((a) => !lista.some((l) => l.codigo === a.codigo)),
    [articulos, texto, lista],
  )

  function agregar(a: Articulo) {
    setLista((l) => [...l, a])
    setBuscando(false)
    setTexto('')
  }

  async function guardar() {
    if (enCurso.current) return
    const escritos = lista
      .map((a) => ({ articulo: a.codigo, valor: (valores[a.codigo] ?? '').trim() }))
      .filter((r) => r.valor !== '')
    if (escritos.some((r) => !/^\d+$/.test(r.valor))) return setAviso('Escribí unidades enteras.')
    const renglones = escritos.map((r) => ({ articulo: r.articulo, unidades: Number(r.valor) })).filter((r) => r.unidades > 0)
    if (renglones.length === 0) return setAviso('Escribí las unidades de al menos un artículo.')
    setAviso(null)
    enCurso.current = true
    setEnviando(true)
    try {
      const r = await onGuardar(renglones)
      if (!r.ok) setAviso(r.texto)
    } finally {
      enCurso.current = false
      setEnviando(false)
    }
  }

  return (
    <div className="carga-sm" data-tipo={tipo}>
      <header className="csm-cabeza">
        <strong>{tipo === 'sobrante' ? 'Sobrante' : 'Merma'}</strong>
        <span className="apagado">{titulo}</span>
        <p className="csm-ayuda">
          {tipo === 'sobrante'
            ? 'Unidades de más que se envasaron, por presentación.'
            : 'Unidades que faltaron, por presentación.'}
        </p>
      </header>
      {lista.length > 0 && (
        <ul className="csm-lista">
          {lista.map((a) => (
            <li key={a.codigo} className="csm-fila">
              <span className="csm-codigo">{a.codigo}</span>
              <span className="csm-desc">
                {a.descripcion}
                {!conConsumibles.has(a.codigo) &&
                  (onCargarConsumibles ? (
                    <button type="button" className="csm-sin" onClick={() => onCargarConsumibles(a)}>
                      Sin consumibles · Cargar
                    </button>
                  ) : (
                    <small className="csm-sin">Sin consumibles</small>
                  ))}
              </span>
              <input
                className="csm-unidades"
                inputMode="numeric"
                aria-label={`Unidades de ${a.descripcion}`}
                placeholder="0"
                value={valores[a.codigo] ?? ''}
                onChange={(e) => (setValores((v) => ({ ...v, [a.codigo]: e.target.value })), setAviso(null))}
              />
            </li>
          ))}
        </ul>
      )}
      {buscando ? (
        <div className="csm-buscar">
          <input
            type="search"
            aria-label="Buscar artículo por código o descripción"
            placeholder="Código o descripción"
            value={texto}
            autoFocus
            onChange={(e) => setTexto(e.target.value)}
          />
          {encontrados.length > 0 && (
            <ul className="csm-resultados">
              {encontrados.map((a) => (
                <li key={a.codigo}>
                  <button type="button" onClick={() => agregar(a)}>
                    <span className="csm-codigo">{a.codigo}</span> {a.descripcion}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <button type="button" className="boton-mini" onClick={() => setBuscando(true)}>
          + Agregar otro artículo
        </button>
      )}
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      <div className="csm-acciones">
        <button type="button" className="boton-mini" onClick={onCancelar} disabled={enviando}>
          {textoCancelar}
        </button>
        <button type="button" className="boton-mini principal" onClick={() => void guardar()} disabled={enviando}>
          Guardar
        </button>
      </div>
    </div>
  )
}
