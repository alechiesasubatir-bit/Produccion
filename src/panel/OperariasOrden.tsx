import { useCallback, useEffect, useState } from 'react'
import type { EntidadAccion } from '../domain/acciones'
import { cantidadEfectiva, totalDeclarado, type Unidad } from '../domain/participaciones'
import { parsearCantidad } from '../domain/tareas'
import { sufijoUnidades } from '../domain/unidades'
import { corregirCantidad } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { horaMontevideo } from '../lib/hora'
import { useCambios } from '../lib/useRealtime'
import { useModoPanel } from './modo'
import {
  cargarCantidadOrden,
  cargarMpPorOperaria,
  cargarOperariasLegacy,
  cargarParticipaciones,
  type ParticipacionFila,
} from './datosTanque'

const hora = (iso: string) => horaMontevideo(new Date(iso).getTime())
const nf = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 2 })
// «480 u», «120 L»; lo viejo en kg de un fraccionado suma «≈ N u» (antes de la 032 se declaraba en kg).
const texto = (n: number, u: Unidad | null, peso: number | null = null) => `${nf.format(n)} ${u ?? 'L'}${u === 'kg' ? sufijoUnidades(n, peso) : ''}`

// Envasado y fraccionado se corrigen en unidades (032); la fabricación, en L o kg.
function Edicion({ p, unidades, onListo, onCancelar }: { p: ParticipacionFila; unidades: Unidad[]; onListo: () => void; onCancelar: () => void }) {
  const [valor, setValor] = useState('')
  const [unidad, setUnidad] = useState<Unidad>(p.unidad && unidades.includes(p.unidad) ? p.unidad : unidades[0])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const cantidad = parsearCantidad(valor)

  const guardar = async () => {
    if (cantidad === null) return
    setGuardando(true)
    const r = await corregirCantidad({ participacionId: p.id, cantidad, unidad })
    setGuardando(false)
    if (r.ok) onListo()
    else setError(r.texto)
  }

  return (
    <span className="operarias-edicion">
      <input
        type="text"
        inputMode="decimal"
        aria-label={`Cantidad de ${p.nombre}`}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        autoFocus
      />
      {unidades.length > 1 ? (
        <select aria-label="Unidad" value={unidad} onChange={(e) => setUnidad(e.target.value as Unidad)}>
          {unidades.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      ) : (
        <span className="operarias-unidad">{unidad}</span>
      )}
      <button type="button" className="boton-mini principal" disabled={cantidad === null || guardando} onClick={() => void guardar()}>
        Guardar
      </button>
      <button type="button" className="boton-mini" onClick={onCancelar}>
        Cancelar
      </button>
      {error && <span role="alert">{error}</span>}
    </span>
  )
}

export function OperariasOrden({
  entidad,
  id,
  cantidad,
  pesoPresentacion = null,
}: {
  entidad: EntidadAccion
  id: string
  /** Unidades de la orden (envasado/fraccionado): lo esperado. Si no viene, se lee. */
  cantidad?: number
  /** kg por unidad de la presentación (solo fraccionado): muestra «30 kg ≈ 10 u». */
  pesoPresentacion?: number | null
}) {
  // Corregir cantidades es solo del administrador: la encargada ve la lista sin editar.
  const soloLectura = useModoPanel().modo === 'encargada'
  const [filas, setFilas] = useState<ParticipacionFila[] | null>(null)
  const [mp, setMp] = useState<Map<string, number>>(new Map())
  const [legacy, setLegacy] = useState<string[]>([])
  const [esperadoCargado, setEsperadoCargado] = useState<number | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  // `vigente` descarta respuestas de una carga vieja (cambió la orden o se desmontó).
  const cargar = useCallback(
    async (vigente: () => boolean = () => true) => {
      try {
        const ps = await cargarParticipaciones(entidad, id)
        // el etiquetado nació con participaciones: no tiene operarias de antes
        const leg = ps.length === 0 && entidad !== 'etiquetado' ? await cargarOperariasLegacy(entidad, id) : []
        const mps = entidad === 'fabricacion' && ps.length > 0 ? await cargarMpPorOperaria(id) : null
        if (!vigente()) return
        setFilas(ps)
        setLegacy(leg)
        if (mps) setMp(mps)
        setAviso(null)
      } catch (e) {
        if (vigente()) setAviso(mensajeError(e).texto)
      }
    },
    [entidad, id],
  )

  useEffect(() => {
    let vigente = true
    void cargar(() => vigente)
    return () => {
      vigente = false
    }
  }, [cargar])

  // En vivo: alguien se sumó/salió, se corrigió una cantidad o se marcó una MP.
  useCambios(['participaciones', 'fabricacion_mp'], () => void cargar())

  const esperadoDado = cantidad != null
  useEffect(() => {
    if (entidad === 'fabricacion' || entidad === 'etiquetado' || esperadoDado) return
    let vigente = true
    cargarCantidadOrden(entidad, id).then(
      (n) => vigente && setEsperadoCargado(n),
      () => vigente && setEsperadoCargado(null),
    )
    return () => {
      vigente = false
    }
  }, [entidad, id, esperadoDado])
  const esperado = esperadoDado ? cantidad : esperadoCargado

  if (aviso)
    return (
      <p className="aviso-panel" role="alert">
        {aviso}
      </p>
    )
  if (!filas) return <p className="operarias-vacio">Cargando…</p>

  // Orden anterior a las participaciones: solo se conocen los nombres.
  if (filas.length === 0) {
    return legacy.length > 0 ? (
      <p className="operarias-legacy">{legacy.join(' · ')}</p>
    ) : (
      <p className="operarias-vacio">Sin operarias registradas.</p>
    )
  }

  const esFab = entidad === 'fabricacion'
  // desde la 064 las fabricantes no declaran: la columna queda solo para lo declarado antes
  const conDeclarado = esFab && filas.some((p) => p.cantidad !== null)
  const peso = entidad === 'fraccionado' ? pesoPresentacion : null
  const tot = totalDeclarado(filas)
  const unidades = Object.entries(tot.porUnidad) as [Unidad, number][]
  const totalTxt = unidades.length ? unidades.map(([u, n]) => texto(n, u, peso)).join(' + ') : texto(0, null)
  // Lo esperado es en unidades: se compara solo si todo lo declarado está en u.
  const soloUnidades = unidades.length > 0 && unidades.every(([u]) => u === 'u')
  const desvio = soloUnidades && esperado !== null && tot.faltan === 0 && Math.abs(tot.total - esperado) > 1e-9

  return (
    <div className="operarias-orden">
      <table className="operarias-tabla">
        <thead>
          <tr>
            <th>Operaria</th>
            <th>Desde</th>
            <th>Hasta</th>
            {esFab ? (
              <>
                <th>MP cargadas</th>
                {conDeclarado && <th>Declaró al salir</th>}
                <th>Motivo</th>
              </>
            ) : (
              <>
                <th>Declaró</th>
                <th>Corregido</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((p) => {
            const cerrada = p.hasta !== null
            const corregida = p.cantidad_corregida !== null
            return (
              <tr key={p.id}>
                <td>{p.nombre}</td>
                <td>{hora(p.desde)}</td>
                <td>{cerrada ? hora(p.hasta!) : 'sigue'}</td>
                {esFab ? (
                  <>
                    <td>{mp.get(p.empleado_id) ?? 0}</td>
                    {/* lo que declaró la que la dejó a medias antes de la 064 (032) */}
                    {conDeclarado && <td>{p.cantidad !== null ? texto(cantidadEfectiva(p) ?? p.cantidad, p.unidad) : '—'}</td>}
                    {/* por qué la dejó (064) */}
                    <td>{p.motivo ?? '—'}</td>
                  </>
                ) : (
                  <>
                    <td>
                      {p.cantidad !== null ? (
                        corregida ? (
                          <s>{texto(p.cantidad, p.unidad, peso)}</s>
                        ) : (
                          texto(p.cantidad, p.unidad, peso)
                        )
                      ) : cerrada && !corregida ? (
                        <span className="operarias-falta">Falta declarar</span>
                      ) : (
                        '—'
                      )}
                      {p.cantidad === 0 && p.motivo && <span className="operarias-motivo">{p.motivo}</span>}
                    </td>
                    <td>
                      {editando === p.id ? (
                        <Edicion
                          p={p}
                          unidades={['u']}
                          onCancelar={() => setEditando(null)}
                          onListo={() => {
                            setEditando(null)
                            void cargar()
                          }}
                        />
                      ) : (
                        <>
                          {corregida && (
                            <span>
                              {`${texto(p.cantidad_corregida!, p.unidad, peso)} · corregido por ${p.corregida_por_nombre ?? 'Encargada'}${p.corregida_at ? ` ${hora(p.corregida_at)}` : ''}`}
                            </span>
                          )}{' '}
                          {cerrada && !soloLectura && (
                            <button type="button" className="boton-mini" onClick={() => setEditando(p.id)}>
                              {cantidadEfectiva(p) === null ? 'Cargar' : 'Corregir'}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!esFab && (
        <p className={`operarias-total${desvio ? ' aviso' : ''}`}>
          <span>{`Total declarado: ${totalTxt}`}</span>
          {tot.faltan > 0 && <span>{` · Faltan declarar: ${tot.faltan}`}</span>}
          {esperado !== null && <span>{` · Esperado: ${texto(esperado, 'u')}`}</span>}
        </p>
      )}
    </div>
  )
}
