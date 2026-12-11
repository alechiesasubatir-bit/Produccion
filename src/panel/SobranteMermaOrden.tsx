import { useCallback, useEffect, useState } from 'react'
import type { FilaFlujo } from '../domain/flujo'
import { tituloOrden, type Articulo, type Consumible, type RenglonSM, type TipoSM } from '../domain/sobranteMerma'
import { borrarSobranteMerma, editarSobranteMerma, registrarSobranteMerma } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { CargaSobranteMerma } from '../ui/CargaSobranteMerma'
import { codigoDeOrden, codigosConConsumibles, consumiblesDe, listarArticulos, renglonesDe } from './datosArticulos'
import { FormConsumibles } from './FormConsumibles'
import { useModoPanel } from './modo'

const CARGABLE = ['activo', 'pausado', 'finalizado']
const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const dia = (iso: string) => new Date(iso).toLocaleDateString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit' })
const entero = (t: string): number | null => (/^\d+$/.test(t.trim()) && Number(t) > 0 && Number(t) <= 2_147_483_647 ? Number(t) : null)

type Catalogo = { articulos: Articulo[]; con: Set<string>; codigo: string | null }

// Sobrante y merma de un envasado o fraccionado (042), al lado de Pallets: cargar (admin y encargada, con
// la carga de consumibles faltantes en el momento) y, solo el admin, corregir o borrar renglones.
export function SobranteMermaOrden({ fila, habilitado }: { fila: FilaFlujo; habilitado: boolean }) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const esAdmin = modo.modo === 'admin'
  const entidad = fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'
  const [renglones, setRenglones] = useState<RenglonSM[]>([])
  const [error, setError] = useState<string | null>(null)
  const [nota, setNota] = useState<string | null>(null)
  const [eligiendo, setEligiendo] = useState(false)
  const [tipo, setTipo] = useState<TipoSM | null>(null)
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null)
  const [consumibles, setConsumibles] = useState<{ articulo: Articulo; inicial: Consumible[] } | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [nuevas, setNuevas] = useState('')
  const [borrando, setBorrando] = useState<string | null>(null)

  const cargar = useCallback(() => {
    renglonesDe(entidad, fila.id).then(setRenglones, (e: unknown) => setError(mensajeError(e).texto))
  }, [entidad, fila.id])
  useEffect(cargar, [cargar])

  async function abrir(t: TipoSM) {
    setEligiendo(false)
    setNota(null)
    try {
      const [articulos, con, codigo] = await Promise.all([listarArticulos(), codigosConConsumibles(), codigoDeOrden(entidad, fila.id)])
      setCatalogo({ articulos, con, codigo })
      setTipo(t)
    } catch (e) {
      setError(mensajeError(e).texto)
    }
  }

  async function abrirConsumibles(articulo: Articulo) {
    try {
      setConsumibles({ articulo, inicial: await consumiblesDe(articulo.codigo) })
    } catch (e) {
      setError(mensajeError(e).texto)
    }
  }

  async function consumiblesGuardados(completados: number) {
    setConsumibles(null)
    setNota(completados > 0 ? `Consumibles guardados. Se completaron ${completados} ${completados === 1 ? 'renglón' : 'renglones'}.` : 'Consumibles guardados.')
    try {
      const con = await codigosConConsumibles()
      setCatalogo((c) => (c ? { ...c, con } : c))
    } catch (e) {
      setError(mensajeError(e).texto)
    }
    cargar()
  }

  async function guardarEdicion(s: RenglonSM) {
    const n = entero(nuevas)
    if (!n) return setError('Escribí las unidades (un número entero mayor que 0).')
    const r = await editarSobranteMerma({ id: s.id, unidades: n })
    if (!r.ok) return setError(r.texto)
    setError(null)
    setEditando(null)
    cargar()
  }

  async function borrar(s: RenglonSM) {
    const r = await borrarSobranteMerma(s.id)
    setBorrando(null)
    if (!r.ok) return setError(r.texto)
    setError(null)
    cargar()
  }

  const puedeCargar = CARGABLE.includes(fila.estado)
  if (!puedeCargar && renglones.length === 0) return null
  const titulo = tituloOrden(fila)

  return (
    <section className="detalle-seccion sm-orden" aria-label="Sobrante y merma">
      <h3>Sobrante y merma</h3>
      {puedeCargar &&
        !tipo &&
        (eligiendo ? (
          <div className="sm-elegir">
            <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void abrir('sobrante')}>
              Sobró
            </button>
            <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void abrir('merma')}>
              Faltó
            </button>
            <button type="button" className="boton-mini" onClick={() => setEligiendo(false)}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" className="boton-sm" disabled={!habilitado} onClick={() => setEligiendo(true)}>
            Sobrante/Merma
          </button>
        ))}
      {tipo && catalogo && (
        <CargaSobranteMerma
          tipo={tipo}
          titulo={titulo}
          articulos={catalogo.articulos}
          codigoOrden={catalogo.codigo}
          conConsumibles={catalogo.con}
          onCargarConsumibles={(a) => void abrirConsumibles(a)}
          onCancelar={() => setTipo(null)}
          onGuardar={async (rs) => {
            const r = await registrarSobranteMerma({ entidad, id: fila.id, tipo, renglones: rs, ...(registra && { registra }) })
            if (!r.ok) {
              if (r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') {
                modo.olvidar()
                return { ok: true }
              }
              return r
            }
            setTipo(null)
            setError(null)
            cargar()
            return r
          }}
        />
      )}
      {consumibles && (
        <FormConsumibles
          articulo={consumibles.articulo}
          inicial={consumibles.inicial}
          registra={registra}
          onGuardado={(n) => void consumiblesGuardados(n)}
          onCancelar={() => setConsumibles(null)}
        />
      )}
      {nota && <p className="fc-hecho">{nota}</p>}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {renglones.length > 0 && (
        <ul className="pallets-lista sm-lista">
          {renglones.map((s) => (
            <li key={s.id}>
              <span className="pallets-dato">
                <span className={`sm-tipo sm-${s.tipo}`}>{s.tipo === 'sobrante' ? 'Sobrante' : 'Merma'}</span>
                {` ${s.articulo_codigo} · ${s.descripcion} · ${s.unidades.toLocaleString('es-UY')} u`}
              </span>
              <span className="apagado">{hora(s.cargado_at)}</span>
              {s.consumibles === null && <span className="sm-falta">Falta consumible</span>}
              {s.declaracion_id ? (
                <span className="sm-declarado">
                  {s.declarado_at ? `Declarado a Macrosoft el ${dia(s.declarado_at)}` : 'Declarado a Macrosoft'}
                </span>
              ) : esAdmin && (
                <span className="pallets-acciones">
                  {editando === s.id ? (
                    <>
                      <input
                        className="pallets-editar"
                        aria-label={`Unidades del renglón ${s.articulo_codigo}`}
                        inputMode="numeric"
                        value={nuevas}
                        onChange={(e) => setNuevas(e.target.value)}
                      />
                      <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void guardarEdicion(s)}>
                        Guardar corrección
                      </button>
                    </>
                  ) : (
                    <button type="button" className="boton-mini" onClick={() => (setEditando(s.id), setNuevas(String(s.unidades)))}>
                      Corregir
                    </button>
                  )}
                  {borrando === s.id ? (
                    <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void borrar(s)}>
                      Sí, borrar
                    </button>
                  ) : (
                    <button type="button" className="boton-mini" onClick={() => setBorrando(s.id)}>
                      Borrar
                    </button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
