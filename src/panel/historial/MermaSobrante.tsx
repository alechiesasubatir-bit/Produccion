import { useCallback, useEffect, useMemo, useState } from 'react'
import { filtrarDeclaracionesSM, filtrarPendientesSM, type FiltroSM } from '../../domain/macrosoft'
import type { TipoSM } from '../../domain/sobranteMerma'
import { declararMacrosoft } from '../../lib/acciones'
import { mensajeError } from '../../lib/errores'
import { useCambios } from '../../lib/useRealtime'
import { bajarTxt, declaracionesDelRango, pendientesMacrosoft, type DeclaracionMacrosoft, type PendienteMacrosoft } from '../datosMacrosoft'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit' })
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

// Se cortó la red al declarar: la base pudo haberlo guardado igual (y el TXT no bajó). Si al releer esos renglones
// ya no están pendientes, se declararon: el TXT está en «Declarados a Macrosoft».
function avisoCorte(ids: string[], pendientes: PendienteMacrosoft[] | null): string {
  if (pendientes === null)
    return 'Se cortó la conexión al declarar. Cuando vuelva, fijate en «Declarados a Macrosoft»: si se llegó a declarar, el TXT está ahí para bajarlo.'
  if (ids.every((id) => !pendientes.some((r) => r.id === id)))
    return 'Se declaró, pero se cortó la conexión antes de bajar el TXT. Bajalo con «Descargar de nuevo» en «Declarados a Macrosoft».'
  return 'Se cortó la conexión y no se declaró. Probá de nuevo.'
}

const COLUMNAS: { tipo: TipoSM; titulo: string; boton: string }[] = [
  { tipo: 'merma', titulo: 'Merma', boton: 'Descargar TXT de egreso' },
  { tipo: 'sobrante', titulo: 'Sobrante', boton: 'Descargar TXT de ingreso' },
]

// Historial › «Merma / Sobrante» (050), solo admin: lo pendiente de declarar a Macrosoft en dos columnas, el
// TXT de egreso (merma) o ingreso (sobrante) de lo tildado, y las declaraciones del rango para bajarlas de nuevo.
// `filtro` son Tipo y Buscar de la barra del Historial; `onVisibles` le pasa lo pendiente que se ve (para el Excel).
export function MermaSobrante({
  rango,
  filtro = { tipo: '', texto: '' },
  onVisibles,
}: {
  rango: { desde: string; hasta: string }
  filtro?: FiltroSM
  onVisibles?: (filas: PendienteMacrosoft[]) => void
}) {
  const [pendientes, setPendientes] = useState<PendienteMacrosoft[] | null>(null)
  const [declaraciones, setDeclaraciones] = useState<DeclaracionMacrosoft[] | null>(null)
  const [tildados, setTildados] = useState<Set<string>>(new Set())
  const [declarando, setDeclarando] = useState<TipoSM | null>(null)
  // dos avisos aparte: el de leer la lista se va solo cuando vuelve a leerse bien; el de declarar queda
  // hasta el próximo intento (recargar no lo borra)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Lee lo pendiente y lo declarado; devuelve lo pendiente, o null si no se pudo leer. */
  const cargar = useCallback(async (): Promise<PendienteMacrosoft[] | null> => {
    try {
      const [p, d] = await Promise.all([pendientesMacrosoft(), declaracionesDelRango(rango.desde, rango.hasta)])
      setPendientes(p)
      setDeclaraciones(d)
      setErrorCarga(null)
      // lo tildado que ya no está pendiente se destilda
      setTildados((t) => new Set([...t].filter((id) => p.some((r) => r.id === id))))
      return p
    } catch (e) {
      setErrorCarga(mensajeError(e).texto)
      return null
    }
  }, [rango.desde, rango.hasta])
  useEffect(() => void cargar(), [cargar])
  // Solo sobrantes_mermas está en Realtime, y alcanza: declarar marca sus renglones (declaracion_id) en la
  // misma transacción, así que el aviso llega igual y la recarga trae también «Declarados a Macrosoft».
  useCambios(['sobrantes_mermas'], () => void cargar())

  const { tipo: tipoFiltro, texto } = filtro
  const visibles = useMemo(() => (pendientes ? filtrarPendientesSM(pendientes, { tipo: tipoFiltro, texto }) : null), [pendientes, tipoFiltro, texto])
  const declaradas = useMemo(
    () => (declaraciones ? filtrarDeclaracionesSM(declaraciones, { tipo: tipoFiltro, texto }) : null),
    [declaraciones, tipoFiltro, texto],
  )
  useEffect(() => onVisibles?.(visibles ?? []), [visibles, onVisibles])
  const filtrando = tipoFiltro !== '' || texto.trim() !== ''

  const tildar = (ids: string[], si: boolean) =>
    setTildados((t) => {
      const n = new Set(t)
      for (const id of ids) if (si) n.add(id)
      else n.delete(id)
      return n
    })

  async function descargar(tipo: TipoSM, ids: string[]) {
    setDeclarando(tipo)
    setError(null)
    const r = await declararMacrosoft({ tipo, ids })
    if (r.ok) bajarTxt(r.archivo, r.contenido)
    const p = await cargar()
    if (!r.ok) setError(r.codigo === 'RED' ? avisoCorte(ids, p) : r.texto)
    setDeclarando(null)
  }

  return (
    <div className="macrosoft">
      {(error ?? errorCarga) && (
        <p className="aviso-panel" role="alert">
          {error ?? errorCarga}
        </p>
      )}
      {pendientes === null ? (
        <p className="apagado">Cargando…</p>
      ) : pendientes.length === 0 ? (
        <p className="apagado">No hay merma ni sobrante para declarar.</p>
      ) : (
        <div className="macrosoft-columnas">
          {COLUMNAS.filter((c) => tipoFiltro === '' || c.tipo === tipoFiltro).map(({ tipo, titulo, boton }) => {
            // solo lo que se ve se tilda y se declara: lo tildado que la búsqueda oculta no entra en el TXT
            const filas = (visibles ?? []).filter((r) => r.tipo === tipo)
            const elegidos = filas.filter((r) => tildados.has(r.id)).map((r) => r.id)
            const todos = filas.length > 0 && elegidos.length === filas.length
            return (
              <section key={tipo} className={`macrosoft-columna sm-${tipo}`} aria-label={titulo}>
                <h2>{titulo}</h2>
                {filas.length === 0 ? (
                  <p className="apagado">{filtrando && pendientes.some((r) => r.tipo === tipo) ? 'Nada coincide con la búsqueda.' : 'Nada pendiente.'}</p>
                ) : (
                  <>
                    <label className="macrosoft-todo">
                      <input type="checkbox" checked={todos} onChange={() => tildar(filas.map((r) => r.id), !todos)} />
                      Tildar todo
                    </label>
                    <ul className="macrosoft-lista">
                      {filas.map((r) => (
                        <li key={r.id}>
                          <input
                            type="checkbox"
                            aria-label={`${r.articulo_codigo} ${r.descripcion}, ${r.unidades} u`}
                            checked={tildados.has(r.id)}
                            onChange={(e) => tildar([r.id], e.target.checked)}
                          />
                          <span className="apagado">{fecha(r.cargado_at)}</span>
                          <span className="macrosoft-orden">{`${r.orden.tipo} · lote ${r.orden.lote ?? '—'} · ${r.orden.titulo}`}</span>
                          <span className="macrosoft-codigo">{r.articulo_codigo}</span>
                          <span>{r.descripcion}</span>
                          <span className="macrosoft-u">{`${r.unidades.toLocaleString('es-UY')} u`}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <button
                  type="button"
                  className="boton principal"
                  disabled={elegidos.length === 0 || declarando !== null}
                  onClick={() => void descargar(tipo, elegidos)}
                >
                  {elegidos.length > 0 ? `${boton} (${elegidos.length})` : boton}
                </button>
              </section>
            )
          })}
        </div>
      )}

      <section className="macrosoft-declarados" aria-label="Declarados a Macrosoft">
        <h2>Declarados a Macrosoft</h2>
        {declaradas === null || declaraciones === null ? null : declaradas.length === 0 ? (
          <p className="apagado">{declaraciones.length > 0 ? 'Ninguna declaración coincide con la búsqueda.' : 'No hay declaraciones en este período.'}</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Renglones</th>
                <th>Quién</th>
                <th>Archivo</th>
              </tr>
            </thead>
            <tbody>
              {declaradas.map((d) => (
                <tr key={d.id}>
                  <td>{fechaHora(d.declarado_at)}</td>
                  <td>{d.tipo === 'merma' ? 'Merma' : 'Sobrante'}</td>
                  <td>{`${d.renglones} ${d.renglones === 1 ? 'renglón' : 'renglones'}`}</td>
                  <td>{d.declarado_email ?? '—'}</td>
                  <td>
                    <button type="button" className="boton-mini" aria-label={`Descargar de nuevo ${d.archivo}`} onClick={() => bajarTxt(d.archivo, d.contenido)}>
                      Descargar de nuevo
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
