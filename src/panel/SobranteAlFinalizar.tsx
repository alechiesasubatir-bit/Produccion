import { useState } from 'react'
import { textoDiferencia, type Articulo, type Diferencia, type TipoSM } from '../domain/sobranteMerma'
import { registrarSobranteMerma } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { CargaSobranteMerma } from '../ui/CargaSobranteMerma'
import { codigoDeOrden, codigosConConsumibles, listarArticulos } from './datosArticulos'

type Catalogo = { articulos: Articulo[]; con: Set<string>; codigo: string | null }

// Al finalizar un envasado o fraccionado, lo declarado no coincide con el PDF (045): la orden todavía no se
// finalizó y hay que cargar esa diferencia como sobrante o merma (el tipo lo dice la base, no se pregunta);
// onFin(true) si se guardó, para volver a finalizar. Los artículos sin consumibles solo se avisan; se cargan
// en Configuración → Artículos.
export function SobranteAlFinalizar({
  entidad,
  id,
  titulo,
  registra,
  onNoAutorizado,
  diferencia,
  carga = null,
  onFaltaCargar,
  onFin,
}: {
  entidad: 'envasado' | 'fraccionado'
  id: string
  titulo: string
  registra?: string
  onNoAutorizado?: () => void
  diferencia: Diferencia
  /** «Hay 360 de 400: faltan 40.», si se sabe. */
  carga?: string | null
  /** Lleva a los cuadros de Pallets: la diferencia puede ser algo sin cargar (078). */
  onFaltaCargar?: () => void
  onFin: (guardado: boolean) => void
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
        diferencia={diferencia}
        onCancelar={() => onFin(false)}
        onGuardar={async (renglones) => {
          const r = await registrarSobranteMerma({ entidad, id, tipo, renglones, ...(registra && { registra }) })
          if (!r.ok && r.codigo === 'NO_AUTORIZADO' && onNoAutorizado) {
            onNoAutorizado()
            return { ok: true }
          }
          if (r.ok) onFin(true)
          return r
        }}
      />
    )

  return (
    <div className="sobrante-pregunta" role="dialog" aria-label="Falta declarar la diferencia">
      <h2 className="declarar-titulo">Falta declarar la diferencia</h2>
      {titulo && <p className="apagado">{titulo}</p>}
      {carga && <p>{carga}</p>}
      <p className="aviso-panel" role="alert">
        {error ?? textoDiferencia(diferencia)}
      </p>
      <div className="csm-acciones">
        <button type="button" className="boton-mini" onClick={() => onFin(false)}>
          Cancelar
        </button>
        {onFaltaCargar && (
          <button type="button" className="boton-mini" onClick={onFaltaCargar}>
            Falta cargar algo
          </button>
        )}
        <button type="button" className="boton-mini principal" disabled={cargando} onClick={() => void abrir(diferencia.tipo)}>
          {diferencia.tipo === 'sobrante' ? 'Cargar sobrante' : 'Cargar merma'}
        </button>
      </div>
    </div>
  )
}
