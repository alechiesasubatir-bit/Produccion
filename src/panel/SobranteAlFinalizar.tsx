import { useState } from 'react'
import type { Articulo, TipoSM } from '../domain/sobranteMerma'
import { registrarSobranteMerma } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { CargaSobranteMerma } from '../ui/CargaSobranteMerma'
import { codigoDeOrden, codigosConConsumibles, listarArticulos } from './datosArticulos'

type Catalogo = { articulos: Articulo[]; con: Set<string>; codigo: string | null }

// «¿Sobró o faltó producto?» después de finalizar un envasado o fraccionado (042): No, Sobró o Faltó.
// Los artículos sin consumibles solo se avisan; se cargan desde el botón Sobrante/Merma del detalle.
export function SobranteAlFinalizar({
  entidad,
  id,
  titulo,
  registra,
  onNoAutorizado,
  onFin,
}: {
  entidad: 'envasado' | 'fraccionado'
  id: string
  titulo: string
  registra?: string
  onNoAutorizado?: () => void
  onFin: () => void
}) {
  const [tipo, setTipo] = useState<TipoSM | null>(null)
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)

  async function abrir(t: TipoSM) {
    setCargando(true)
    try {
      const [articulos, con, codigo] = await Promise.all([listarArticulos(), codigosConConsumibles(), codigoDeOrden(entidad, id)])
      setCatalogo({ articulos, con, codigo })
      setTipo(t)
    } catch (e) {
      setError(mensajeError(e).texto)
    } finally {
      setCargando(false)
    }
  }

  if (tipo && catalogo)
    return (
      <CargaSobranteMerma
        tipo={tipo}
        titulo={titulo}
        articulos={catalogo.articulos}
        codigoOrden={catalogo.codigo}
        conConsumibles={catalogo.con}
        textoCancelar="Ahora no"
        onCancelar={onFin}
        onGuardar={async (renglones) => {
          const r = await registrarSobranteMerma({ entidad, id, tipo, renglones, ...(registra && { registra }) })
          if (!r.ok && r.codigo === 'NO_AUTORIZADO' && onNoAutorizado) {
            onNoAutorizado()
            return { ok: true }
          }
          if (r.ok) onFin()
          return r
        }}
      />
    )

  return (
    <div className="sobrante-pregunta" role="dialog" aria-label="¿Sobró o faltó producto?">
      <h2 className="declarar-titulo">¿Sobró o faltó producto?</h2>
      {titulo && <p className="apagado">{titulo}</p>}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <div className="csm-acciones">
        <button type="button" className="boton-mini" onClick={onFin}>
          No
        </button>
        <button type="button" className="boton-mini principal" disabled={cargando} onClick={() => void abrir('sobrante')}>
          Sobró
        </button>
        <button type="button" className="boton-mini principal" disabled={cargando} onClick={() => void abrir('merma')}>
          Faltó
        </button>
      </div>
    </div>
  )
}
