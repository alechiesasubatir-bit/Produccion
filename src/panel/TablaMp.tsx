import { useCallback, useEffect, useRef, useState } from 'react'
import { mpCompleta } from '../domain/materiasPrimas'
import { agregarMp, guardarMp, quitarMp } from '../lib/acciones'
import { parsearCantidad } from '../domain/tareas'
import { crearColaPorFila } from '../lib/colaPorFila'
import { cargarMpDe, type FilaMp } from '../lib/datosMp'
import { mensajeError } from '../lib/errores'
import { db } from '../lib/supabase'
import { useCambios } from '../lib/useRealtime'
import { useModoPanel } from './modo'

const hora = (at: string) =>
  new Date(at).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Montevideo' })
const numero = (n: number) => n.toLocaleString('es-AR', { useGrouping: false, maximumFractionDigits: 3 })

type Valor = { lote: string; pesado: boolean }
type Fila = FilaMp & { borrador: string; error: string | null; ok: boolean }

// Fabricación en curso: la encargada puede cargar lote y pesado desde el panel
// (p. ej. una orden sin operaria asignada que ninguna tablet ve).
const EDITABLE = new Set(['fabricando', 'pausada'])
// La lista (agregar o quitar MP) la corrige el administrador mientras la orden no terminó (038).
const LISTA_EDITABLE = new Set(['cola', 'fabricando', 'pausada'])

// Alta de una materia prima (código, descripción, cantidad) en línea.
function AgregarMp({ fabricacionId, onHecho }: { fabricacionId: string; onHecho: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  if (!abierto)
    return (
      <button type="button" className="boton-mini" onClick={() => setAbierto(true)}>
        Agregar materia prima
      </button>
    )
  const guardar = async () => {
    const n = parsearCantidad(cantidad)
    if (!codigo.trim() || !descripcion.trim() || n === null) return setError('Completá código, descripción y cantidad (mayor que 0).')
    setGuardando(true)
    const r = await agregarMp({ fabricacionId, codigo: codigo.trim(), descripcion: descripcion.trim(), cantidad: n })
    setGuardando(false)
    if (!r.ok) return setError(r.texto)
    setCodigo('')
    setDescripcion('')
    setCantidad('')
    setError(null)
    setAbierto(false)
    onHecho()
  }
  return (
    <div className="mp-alta">
      <label>
        Código
        <input value={codigo} onChange={(e) => setCodigo(e.target.value)} />
      </label>
      <label>
        Descripción
        <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
      </label>
      <label>
        Cantidad
        <input inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
      </label>
      <button type="button" className="boton-mini principal" disabled={guardando} onClick={() => void guardar()}>
        Guardar
      </button>
      <button type="button" className="boton-mini" onClick={() => setAbierto(false)}>
        Cancelar
      </button>
      {error && (
        <span className="mp-error-panel" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

// Checklist de materias primas de una fabricación: código, cantidad, lote, pesado, quién y cuándo.
const incompleta = (f: FilaMp) => !mpCompleta(f)

// plegable (detalle de tanque): arranca plegada tras «Ver MP (N)» para que el panel entre en pantalla,
// salvo en curso con MP incompletas, que es cuando la encargada las tiene que cargar.
export function TablaMp({
  fabricacionId,
  estado,
  plegable = false,
}: {
  fabricacionId: string
  estado?: string | null
  plegable?: boolean
}) {
  const [filas, setFilas] = useState<Fila[]>([])
  const [nombres, setNombres] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const editable = !!estado && EDITABLE.has(estado)
  const modo = useModoPanel()
  const listaEditable = modo.modo === 'admin' && !!estado && LISTA_EDITABLE.has(estado)
  const [abierta, setAbierta] = useState(!plegable)
  // Para decidir al cargar si arranca desplegada (sin volver a cargar cuando cambia el estado).
  const editableRef = useRef(editable)
  useEffect(() => {
    editableRef.current = editable
  })
  // Por fila: número del último pedido y el último lote+pesado pedido (lo que se manda en su turno).
  const envios = useRef<Record<string, number>>({})
  const deseado = useRef<Record<string, Valor>>({})
  const [encolar] = useState(crearColaPorFila)
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  // Varias cargas pueden estar en vuelo (la inicial y las de Realtime): solo vale la última pedida.
  const pedido = useRef(0)
  // Guardados de cada fila todavía sin respuesta: mientras tanto el pesado local manda sobre la base.
  const enVuelo = useRef<Record<string, number>>({})
  const cargar = useCallback(
    (inicial: boolean) => {
      const n = ++pedido.current
      if (inicial) {
        setCargando(true)
        setError(null)
      }
      Promise.all([cargarMpDe(fabricacionId), db.from('v_nombres_operarias').select('empleado_id, nombre')]).then(
        ([mp, operarias]) => {
          if (!montado.current || n !== pedido.current) return
          if (inicial) {
            deseado.current = {}
            if (plegable) setAbierta(editableRef.current && mp.some(incompleta))
          }
          setFilas((previas) =>
            mp.map((f) => {
              const vieja = inicial ? undefined : previas.find((x) => x.id === f.id)
              if (!vieja) return { ...f, borrador: f.lote ?? '', error: null, ok: false }
              // Lo que la encargada está escribiendo o guardando manda sobre lo que llega de la base.
              const escribiendo = vieja.borrador !== (vieja.lote ?? '')
              const guardando = (enVuelo.current[f.id] ?? 0) > 0
              return {
                ...f,
                pesado: guardando ? vieja.pesado : f.pesado,
                borrador: escribiendo ? vieja.borrador : (f.lote ?? ''),
                error: vieja.error,
                ok: vieja.ok,
              }
            }),
          )
          if (!operarias.error)
            setNombres(new Map((operarias.data ?? []).map((o: { empleado_id: string; nombre: string }) => [o.empleado_id, o.nombre])))
          setError(null)
          setCargando(false)
        },
        (e: unknown) => {
          if (!montado.current || n !== pedido.current) return
          // Si falla una recarga se queda con lo que ya mostraba.
          if (inicial) setError(mensajeError(e).texto)
          setCargando(false)
        },
      )
    },
    [fabricacionId, plegable],
  )

  useEffect(() => {
    cargar(true)
  }, [cargar])
  // Lo que carga la tablet (o otra pestaña) aparece sin reabrir el detalle.
  useCambios(['fabricacion_mp'], () => cargar(false))

  const cambiar = (id: string, cambio: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, ...cambio } : f)))

  const guardar = (id: string, valor: Valor) => {
    const n = (envios.current[id] ?? 0) + 1
    envios.current[id] = n
    deseado.current[id] = valor
    cambiar(id, { error: null, ok: false })
    enVuelo.current[id] = (enVuelo.current[id] ?? 0) + 1
    void encolar(id, async () => {
      try {
        if (envios.current[id] !== n) return
        const v = deseado.current[id] ?? valor
        const r = await guardarMp({ id, lote: v.lote, pesado: v.pesado })
        if (!montado.current) return
        if (r.ok) cambiar(id, { lote: v.lote || null, cargado_at: new Date().toISOString() })
        if (envios.current[id] !== n) return
        if (!r.ok) delete deseado.current[id] // salir del campo sin cambiarlo vuelve a intentar
        cambiar(id, r.ok ? { ok: true } : { error: r.texto })
      } finally {
        enVuelo.current[id] -= 1
      }
    })
  }

  const salirDelLote = (f: Fila) => {
    const lote = f.borrador.trim()
    if (lote === (deseado.current[f.id]?.lote ?? f.lote ?? '')) return
    guardar(f.id, { lote, pesado: f.pesado })
  }

  const tildar = (f: Fila, pesado: boolean) => {
    cambiar(f.id, { pesado })
    guardar(f.id, { lote: f.borrador.trim(), pesado })
  }

  if (cargando) return null
  const aviso = error && (
    <p className="aviso-panel" role="alert">
      {error}
    </p>
  )
  const alta = listaEditable && <AgregarMp fabricacionId={fabricacionId} onHecho={() => cargar(false)} />
  const quitar = async (f: Fila) => {
    const r = await quitarMp(f.id)
    if (!r.ok) cambiar(f.id, { error: r.texto })
    else cargar(false)
  }
  if (plegable && !aviso && filas.length === 0 && !alta) return null
  if (plegable && aviso)
    return (
      <section className="detalle-seccion detalle-mp" aria-label="Materias primas">
        {aviso}
      </section>
    )
  if (aviso) return aviso
  if (filas.length === 0) {
    const vacio = (
      <>
        <p className="vacio">Sin materias primas (orden cargada a mano)</p>
        {alta}
      </>
    )
    return plegable ? (
      <section className="detalle-seccion detalle-mp" aria-label="Materias primas">
        {vacio}
      </section>
    ) : (
      vacio
    )
  }

  // En cola la base no deja cargar todavía: se avisa en vez de mostrar una tabla que parece rota.
  const pista = estado === 'cola' && (
    <p className="mp-pista">Lote y pesado se cargan cuando la fabricación está en curso: tocá «Iniciar».</p>
  )
  const tabla = (
    <div className="tabla-mp-caja">
      <table className={`tabla-mp${editable ? ' tabla-mp-editable' : ''}`}>
        <thead>
          <tr>
            <th scope="col">Código</th>
            <th scope="col">Descripción</th>
            <th scope="col">Cantidad</th>
            <th scope="col">Lote</th>
            <th scope="col">Pesado</th>
            <th scope="col">Cargó</th>
            <th scope="col">Hora</th>
            {listaEditable && (
              <th scope="col">
                <span className="sr-only">Quitar</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id}>
              <td>{f.codigo}</td>
              <td title={f.descripcion}>{f.descripcion}</td>
              <td>{numero(f.cantidad)}</td>
              <td>
                {f.sin_lote ? (
                  'Sin lote'
                ) : editable ? (
                  <input
                    className="mp-lote-panel"
                    type="text"
                    aria-label={`Lote de ${f.codigo}`}
                    placeholder="Lote"
                    autoComplete="off"
                    value={f.borrador}
                    onChange={(e) => cambiar(f.id, { borrador: e.target.value })}
                    onBlur={() => salirDelLote(f)}
                  />
                ) : (
                  (f.lote ?? '—')
                )}
              </td>
              <td>
                {editable ? (
                  <>
                    <input
                      type="checkbox"
                      aria-label={`Pesado ${f.codigo}`}
                      checked={f.pesado}
                      onChange={(e) => tildar(f, e.target.checked)}
                    />
                    {f.ok && <span className="mp-guardado">Guardado</span>}
                    {f.error && (
                      <span className="mp-error-panel" role="alert">
                        {f.error}
                      </span>
                    )}
                  </>
                ) : f.pesado ? (
                  '✓'
                ) : (
                  '—'
                )}
              </td>
              <td>{(f.cargado_por && nombres.get(f.cargado_por)) || '—'}</td>
              <td>{f.cargado_at ? hora(f.cargado_at) : '—'}</td>
              {listaEditable && (
                <td>
                  {!f.lote && !f.pesado && (
                    <button type="button" className="boton-mini" onClick={() => void quitar(f)}>
                      Quitar
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {alta}
    </div>
  )
  if (!plegable) return tabla
  return (
    <section className="detalle-seccion detalle-mp" aria-label="Materias primas">
      <button type="button" className="boton-mini" aria-expanded={abierta} onClick={() => setAbierta((a) => !a)}>
        {abierta ? 'Ocultar MP' : `Ver MP (${filas.length})`}
      </button>
      {abierta && pista}
      {abierta && tabla}
    </section>
  )
}
