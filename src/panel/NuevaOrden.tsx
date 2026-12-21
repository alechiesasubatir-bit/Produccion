import { unidadDeProducto } from '../domain/unidades'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  SIN_TANQUE,
  tanqueDe,
  validarEnvasado,
  validarFabricacion,
  validarFraccionado,
  validarMpManual,
  type NuevaFabricacion,
  type NuevoEnvasado,
  type NuevoFraccionado,
} from '../domain/ordenes'
import { proyeccionEnvasado, proyeccionFabricacion, textoProyeccion } from '../domain/proyecciones'
import { parsearCantidad } from '../domain/tareas'
import { opcionTanque, tanqueOcupado } from '../domain/tanque'
import { agregarMp } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { useEnLinea } from '../lib/useEnLinea'
import { cargarDatosOrden, crearOrden, type DatosOrden } from './datosOrden'
import { CasillaPrioridad } from './CasillaPrioridad'
import { SubirEnvasado } from './SubirEnvasado'
import { useDocumentoOriginal } from './useDocumentoOriginal'
import { SubirFormula, type ArchivoInicial } from './SubirFormula'

export type TipoOrden = 'fabricacion' | 'envasado' | 'fraccionado'

const TIPOS: { id: TipoOrden; texto: string }[] = [
  { id: 'fabricacion', texto: 'Fabricación' },
  { id: 'envasado', texto: 'Envasado' },
  { id: 'fraccionado', texto: 'Fraccionado' },
]
const PARA_ENVASAR = ['para_envasar', 'cola_env', 'envasando', 'env_pausado']

const vacioFab = (tanque = ''): NuevaFabricacion => ({
  tanque_id: tanque,
  producto_id: '',
  litros: 0,
  lote: '',
  operaria_id: null,
  vencimiento: null,
  prioritaria: false,
})
const vacioEnv = (): NuevoEnvasado => ({
  fabricacion_id: '',
  presentacion_id: '',
  cantidad: 0,
  etiquetar: false,
  etiqueta_id: null,
  operaria_1: null,
  operaria_2: null,
})
const vacioFrac = (): NuevoFraccionado => ({
  tipo: '',
  descripcion: '',
  producto_id: null,
  presentacion_id: null,
  cantidad: 0,
  lote: '',
  etiquetar: false,
  etiqueta_id: null,
  operaria_id: null,
})

const num = (v: string) => (v === '' ? 0 : Number(v))
const opcional = (v: string) => (v === '' ? null : v)

function Campo({ id, etiqueta, error, children }: { id: string; etiqueta: string; error?: string; children: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {children}
      {error && <span className="campo-error">{error}</span>}
    </div>
  )
}

export function NuevaOrden({
  abierta,
  tipoInicial = 'fabricacion',
  tanqueInicial,
  fabricacionInicial,
  onCerrar,
  onCreada,
}: {
  abierta: boolean
  tipoInicial?: TipoOrden
  tanqueInicial?: string
  /** Envasado: la fabricación (tanque listo) que viene elegida. */
  fabricacionInicial?: string
  onCerrar: () => void
  onCreada: () => void
}) {
  const enLinea = useEnLinea()
  const [datos, setDatos] = useState<DatosOrden | null>(null)
  const [tipo, setTipo] = useState<TipoOrden>(tipoInicial)
  const [fab, setFab] = useState<NuevaFabricacion>(() => vacioFab(tanqueInicial))
  const [env, setEnv] = useState<NuevoEnvasado>(vacioEnv)
  const [frac, setFrac] = useState<NuevoFraccionado>(vacioFrac)
  const [tocados, setTocados] = useState<Set<string>>(new Set())
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conPdf, setConPdf] = useState(false)
  // Hoja subida en la pestaña equivocada: la pestaña correcta la lee sola y explica por qué.
  const [pendiente, setPendiente] = useState<ArchivoInicial | null>(null)
  // Desde el PDF se pueden crear algunas y dejar otras con error: al cerrar hay que recargar igual.
  const algunaCreada = useRef(false)
  // Fabricación recién creada a mano: la ventana ofrece cargarle el envasado antes de cerrar.
  const [creada, setCreada] = useState<{ id: string; titulo: string } | null>(null)
  // Materias primas de la fabricación a mano (038): sin ellas no se puede finalizar.
  const [mps, setMps] = useState<{ codigo: string; descripcion: string; cantidad: string }[]>([{ codigo: '', descripcion: '', cantidad: '' }])
  const mpsNum = mps.map((f) => ({ codigo: f.codigo.trim(), descripcion: f.descripcion.trim(), cantidad: parsearCantidad(f.cantidad) ?? 0 }))
  const errorMp = validarMpManual(mpsNum)
  const cambiarMp = (i: number, k: 'codigo' | 'descripcion' | 'cantidad', v: string) =>
    setMps((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  // Fabricación a la que va el envasado que se carga después de crearla (PDF o a mano).
  const [fabPreferida, setFabPreferida] = useState<string | undefined>(undefined)
  // un PDF de envasado cargado en Envasado y en Fraccionado es un solo documento (034)
  const docEnvasado = useDocumentoOriginal('envasado')

  useEffect(() => {
    if (!abierta) return
    setTipo(tipoInicial)
    setFab(vacioFab(tanqueInicial))
    setEnv({ ...vacioEnv(), fabricacion_id: fabricacionInicial ?? '' })
    setFrac(vacioFrac())
    setTocados(new Set())
    setError(null)
    setConPdf(false)
    setPendiente(null)
    setCreada(null)
    setFabPreferida(undefined)
    algunaCreada.current = false
    cargarDatosOrden().then(setDatos, (e: unknown) => setError(mensajeError(e).texto))
  }, [abierta, tipoInicial, tanqueInicial, fabricacionInicial])

  useEffect(() => {
    if (!abierta) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (algunaCreada.current ? onCreada() : onCerrar())
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [abierta, onCerrar, onCreada])

  if (!abierta) return null

  const tanques = datos?.tanques ?? []
  const aEnvasar = tanques.filter((t) => PARA_ENVASAR.includes(t.estado) && t.fabricacion_id)
  const tanqueFab = tanques.find((t) => t.tanque_id === fab.tanque_id)
  const tanqueEnv = aEnvasar.find((t) => t.fabricacion_id === env.fabricacion_id)
  // Fabricaciones que todavía no están para envasar (en cola, aun sin tanque, o en proceso): el envasado
  // queda ligado y espera a que termine (029).
  const enProceso = (datos?.fabricacionesAbiertas ?? []).filter((f) => f.estado !== 'para_envasar')
  const fabEnv = enProceso.find((f) => f.id === env.fabricacion_id)
  const nombreProducto = (id: string) => datos?.productos.find((p) => p.id === id)?.nombre ?? '?'
  const presentacion = datos?.presentaciones.find((p) => p.id === env.presentacion_id)
  // Lo que queda en el tanque menos lo ya pedido en envasados abiertos.
  const sinAsignar = (fabricacionId: string | null, restantes: number | null) =>
    restantes === null || !fabricacionId ? null : Math.max(0, restantes - (datos?.asignados[fabricacionId] ?? 0))

  // Tiempo estimado con la velocidad histórica (por producto o por presentación).
  const productoFab = datos?.productos.find((p) => p.id === fab.producto_id)
  const stdFab = datos?.estandares.find((e) => e.entidad === 'fabricacion' && e.clave === productoFab?.nombre)
  const stdEnv = datos?.estandares.find((e) => e.entidad === 'envasado' && e.clave === presentacion?.nombre)
  const minFab = proyeccionFabricacion(fab.litros, stdFab)
  const minEnv = proyeccionEnvasado(env.cantidad, stdEnv)

  const erroresFab = validarFabricacion(fab, { capacidad: tanqueFab?.capacidad_l ?? null })
  const { errores: erroresEnv, advertencia } = validarEnvasado(env, {
    litrosRestantes: tanqueEnv ? sinAsignar(tanqueEnv.fabricacion_id, tanqueEnv.litros_restantes) : (fabEnv?.sinAsignar ?? null),
    litrosEquiv: presentacion?.litros_equiv ?? null,
  })
  const erroresFrac = validarFraccionado(frac)
  const errores: Record<string, string | undefined> =
    tipo === 'fabricacion' ? { ...erroresFab, mp: errorMp ?? undefined } : tipo === 'envasado' ? erroresEnv : erroresFrac
  const hayErrores = Object.values(errores).some(Boolean)
  const err = (c: string) => (tocados.has(c) ? errores[c] : undefined)
  const tocar = (c: string) => setTocados((t) => new Set(t).add(c))

  const cambiarPestana = (t: TipoOrden, aviso: string, archivo: File) => {
    setTipo(t)
    setTocados(new Set())
    setPendiente({ archivo, aviso })
  }

  const cerrar = () => (algunaCreada.current ? onCreada() : onCerrar())

  const crear = async () => {
    setEnviando(true)
    setError(null)
    // `etiquetar` es solo del formulario: no es columna.
    const { etiquetar: _e, ...envIns } = env
    const { etiquetar: _f, ...fracIns } = frac
    const r = await crearOrden(tipo, tipo === 'fabricacion' ? fab : tipo === 'envasado' ? envIns : fracIns)
    if (r.error) {
      setEnviando(false)
      setError(mensajeError(r.error).texto)
      return
    }
    if (tipo === 'fabricacion' && r.id) {
      // las MP se cargan una por una y en el orden de la lista (es el del comprobante); el botón sigue
      // deshabilitado hasta terminar, así un segundo toque no duplica la orden. Si alguna falla, la orden
      // queda y se completa desde el detalle.
      let fallidas = 0
      for (const m of mpsNum) if (!(await agregarMp({ fabricacionId: r.id, ...m })).ok) fallidas += 1
      setEnviando(false)
      if (fallidas)
        setError(
          fallidas === 1
            ? '1 materia prima no se pudo guardar: cargala desde el detalle de la fabricación.'
            : `${fallidas} materias primas no se pudieron guardar: cargalas desde el detalle de la fabricación.`,
        )
      algunaCreada.current = true
      setCreada({ id: r.id, titulo: `${nombreProducto(fab.producto_id)} · ${fab.litros.toLocaleString('es-UY')} ${unidadDeProducto(productoFab?.tipo)}` })
      return
    }
    setEnviando(false)
    onCreada()
  }

  // «Cargar envasado para esta fabricación»: Envasado con esa fabricación elegida, en el modo PDF
  // (con «Cargar a mano» al lado). Los datos se recargan para que la fabricación nueva esté en la lista.
  const cargarEnvasadoDe = (fabricacionId: string) => {
    setCreada(null)
    setFabPreferida(fabricacionId)
    setTipo('envasado')
    setEnv({ ...vacioEnv(), fabricacion_id: fabricacionId })
    setTocados(new Set())
    setPendiente(null)
    setError(null)
    setConPdf(true)
    cargarDatosOrden().then(setDatos, (e: unknown) => setError(mensajeError(e).texto))
  }

  // La fabricación la inicia una fabricante; envasado y fraccionado, operarias (la base rechaza otro rol).
  const opcionesDe = (rol: 'fabricante' | 'operaria') => (
    <>
      <option value="">— Sin asignar —</option>
      {datos?.operarias
        .filter((o) => o.rol === rol)
        .map((o) => (
          <option key={o.empleado_id} value={o.empleado_id}>
            {o.nombre}
          </option>
        ))}
    </>
  )
  const operariasOpciones = opcionesDe('operaria')

  return (
    <div className="modal-fondo" onClick={cerrar}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nueva-orden-titulo"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-cabecera">
          <h2 id="nueva-orden-titulo">Nueva orden</h2>
          <button type="button" className="boton boton-sec" onClick={cerrar} aria-label="Cerrar">
            ×
          </button>
        </header>
        <div className="segmentos" role="group" aria-label="Tipo de orden">
          {TIPOS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="segmento"
              aria-pressed={tipo === t.id}
              onClick={() => {
                setTipo(t.id)
                setPendiente(null)
                setTocados(new Set())
                setCreada(null)
              }}
            >
              {t.texto}
            </button>
          ))}
        </div>

        {!creada && (
          <button type="button" className="boton boton-sec subir-formula-boton" onClick={() => setConPdf((v) => !v)} disabled={!datos}>
            {conPdf ? 'Cargar a mano' : tipo === 'fabricacion' ? 'Subir PDF de fórmula' : 'Subir PDF'}
          </button>
        )}

        {conPdf && datos ? (
          tipo === 'fabricacion' ? (
            <SubirFormula
              key={`fab-${pendiente ? 'p' : ''}`}
              datos={datos}
              // con todas creadas la ventana queda abierta: cada tarjeta ofrece cargar su envasado
              onCreadas={() => {}}
              onAlgunaCreada={() => {
                algunaCreada.current = true
              }}
              onOtroTipo={cambiarPestana}
              inicial={pendiente ?? undefined}
              onCargarEnvasado={cargarEnvasadoDe}
            />
          ) : (
            <SubirEnvasado
              key={`${tipo}-${pendiente ? 'p' : ''}`}
              datos={datos}
              tipo={tipo}
              onCreadas={onCreada}
              onAlgunaCreada={() => {
                algunaCreada.current = true
              }}
              onOtroTipo={cambiarPestana}
              inicial={pendiente ?? undefined}
              fabricacionPreferida={tipo === 'envasado' ? fabPreferida : undefined}
              documento={docEnvasado}
            />
          )
        ) : creada ? (
          <section className="orden-creada" aria-labelledby="orden-creada-titulo">
            <p id="orden-creada-titulo" role="status">
              <span aria-hidden="true">✓</span> Fabricación creada · {creada.titulo}
            </p>
            {error && (
              <p className="aviso-panel" role="alert">
                {error}
              </p>
            )}
            <footer className="modal-pie">
              <button type="button" className="boton boton-sec" onClick={cerrar}>
                Listo
              </button>
              <button type="button" className="boton" onClick={() => cargarEnvasadoDe(creada.id)}>
                Cargar envasado para esta fabricación
              </button>
            </footer>
          </section>
        ) : (
          <form
            className="formulario"
            onSubmit={(e) => {
              e.preventDefault()
              if (!hayErrores) void crear()
            }}
          >
            {tipo === 'fabricacion' && (
              <>
                <Campo id="o-tanque" etiqueta="Tanque" error={err('tanque_id')}>
                  <select
                    id="o-tanque"
                    value={fab.tanque_id}
                    onChange={(e) => {
                      setFab({ ...fab, tanque_id: e.target.value })
                      tocar('tanque_id')
                    }}
                  >
                    <option value="">— Elegí un tanque —</option>
                    <option value={SIN_TANQUE}>Sin tanque: queda en cola y se asigna después</option>
                    {tanques.map((t) => (
                      <option key={t.tanque_id} value={t.tanque_id}>
                        {opcionTanque(t)}
                      </option>
                    ))}
                  </select>
                </Campo>
                {tanqueFab && tanqueOcupado(tanqueFab.estado) && (
                  <p className="proyeccion">{tanqueFab.codigo} está ocupado: la orden queda en cola y se inicia cuando se libere.</p>
                )}
                {fab.tanque_id === SIN_TANQUE && (
                  <p className="proyeccion">La tablet no la muestra hasta que le asignes un tanque desde el Flujo.</p>
                )}
                <Campo id="o-producto" etiqueta="Producto" error={err('producto_id')}>
                  <select
                    id="o-producto"
                    value={fab.producto_id}
                    onChange={(e) => {
                      setFab({ ...fab, producto_id: e.target.value })
                      tocar('producto_id')
                    }}
                  >
                    <option value="">— Elegí un producto —</option>
                    {datos?.productos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="o-litros" etiqueta="Litros" error={err('litros')}>
                  <input
                    id="o-litros"
                    type="number"
                    min="1"
                    inputMode="decimal"
                    placeholder={tanqueFab ? String(tanqueFab.capacidad_l) : ''}
                    value={fab.litros || ''}
                    onChange={(e) => {
                      setFab({ ...fab, litros: num(e.target.value) })
                      tocar('litros')
                    }}
                  />
                </Campo>
                {minFab !== null && stdFab && <p className="proyeccion">{textoProyeccion(minFab, stdFab.velocidad, unidadDeProducto(productoFab?.tipo))}</p>}
                <Campo id="o-lote" etiqueta="Lote">
                  <input id="o-lote" value={fab.lote} onChange={(e) => setFab({ ...fab, lote: e.target.value })} />
                </Campo>
                <Campo id="o-venc" etiqueta="Vencimiento">
                  <input
                    id="o-venc"
                    type="date"
                    value={fab.vencimiento ?? ''}
                    onChange={(e) => setFab({ ...fab, vencimiento: opcional(e.target.value) })}
                  />
                </Campo>
                <Campo id="o-operaria" etiqueta="Fabricante (opcional)">
                  <select
                    id="o-operaria"
                    value={fab.operaria_id ?? ''}
                    onChange={(e) => setFab({ ...fab, operaria_id: opcional(e.target.value) })}
                  >
                    {opcionesDe('fabricante')}
                  </select>
                </Campo>
                <CasillaPrioridad marcada={!!fab.prioritaria} onCambio={(v) => setFab({ ...fab, prioritaria: v })} />
                <fieldset className="mp-manual">
                  <legend>Materias primas</legend>
                  {mps.map((f, i) => (
                    <div key={i} className="mp-manual-fila">
                      <input aria-label={`Código de MP ${i + 1}`} placeholder="Código" value={f.codigo} onChange={(e) => cambiarMp(i, 'codigo', e.target.value)} />
                      <input
                        aria-label={`Descripción de MP ${i + 1}`}
                        placeholder="Descripción"
                        value={f.descripcion}
                        onChange={(e) => cambiarMp(i, 'descripcion', e.target.value)}
                      />
                      <input
                        aria-label={`Cantidad de MP ${i + 1}`}
                        placeholder="Cantidad"
                        inputMode="decimal"
                        value={f.cantidad}
                        onChange={(e) => cambiarMp(i, 'cantidad', e.target.value)}
                      />
                      {mps.length > 1 && (
                        <button type="button" className="boton-mini" onClick={() => setMps((xs) => xs.filter((_, j) => j !== i))}>
                          Quitar
                        </button>
                      )}
                    </div>
                  ))}
                  <button type="button" className="boton-mini" onClick={() => setMps((xs) => [...xs, { codigo: '', descripcion: '', cantidad: '' }])}>
                    Agregar materia prima
                  </button>
                  {errorMp && <p className="ayuda-error">{errorMp}</p>}
                </fieldset>
              </>
            )}

            {tipo === 'envasado' && (
              <>
                <Campo id="o-fab" etiqueta="Fabricación a envasar" error={err('fabricacion_id')}>
                  <select
                    id="o-fab"
                    value={env.fabricacion_id}
                    onChange={(e) => {
                      setEnv({ ...env, fabricacion_id: e.target.value })
                      tocar('fabricacion_id')
                    }}
                  >
                    <option value="">— Elegí una fabricación —</option>
                    {aEnvasar.length > 0 && (
                      <optgroup label="Listas para envasar">
                        {aEnvasar.map((t) => (
                          <option key={t.fabricacion_id} value={t.fabricacion_id ?? ''}>
                            {t.codigo} · {t.producto} · quedan {sinAsignar(t.fabricacion_id, t.litros_restantes) ?? '?'} L sin asignar
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {enProceso.length > 0 && (
                      <optgroup label="En cola o en proceso">
                        {enProceso.map((f) => (
                          <option key={f.id} value={f.id}>
                            {tanqueDe(datos, f.tanque_id)} · {nombreProducto(f.producto_id)}
                            {f.lote ? ` · Lote ${f.lote}` : ''} · quedan {f.sinAsignar} L sin asignar
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </Campo>
                <Campo id="o-pres" etiqueta="Presentación" error={err('presentacion_id')}>
                  <select
                    id="o-pres"
                    value={env.presentacion_id}
                    onChange={(e) => {
                      setEnv({ ...env, presentacion_id: e.target.value })
                      tocar('presentacion_id')
                    }}
                  >
                    <option value="">— Elegí una presentación —</option>
                    {datos?.presentaciones.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="o-cant" etiqueta="Cantidad" error={err('cantidad')}>
                  <input
                    id="o-cant"
                    type="number"
                    min="1"
                    step="1"
                    value={env.cantidad || ''}
                    onChange={(e) => {
                      setEnv({ ...env, cantidad: num(e.target.value) })
                      tocar('cantidad')
                    }}
                  />
                </Campo>
                {minEnv !== null && stdEnv && <p className="proyeccion">{textoProyeccion(minEnv, stdEnv.velocidad, 'u')}</p>}
                {advertencia && (
                  <p className="advertencia" role="status">
                    {advertencia}
                  </p>
                )}
                <fieldset className="campo campo-opciones">
                  <legend>Etiquetado</legend>
                  <label>
                    <input
                      type="radio"
                      name="o-etiquetar"
                      checked={!env.etiquetar}
                      onChange={() => setEnv({ ...env, etiquetar: false, etiqueta_id: null })}
                    />{' '}
                    No
                  </label>{' '}
                  <label>
                    <input
                      type="radio"
                      name="o-etiquetar"
                      checked={env.etiquetar}
                      onChange={() => {
                        setEnv({ ...env, etiquetar: true })
                        tocar('etiqueta_id')
                      }}
                    />{' '}
                    Sí
                  </label>
                </fieldset>
                {env.etiquetar && <p className="ayuda">Se crea la orden de etiquetado con esta presentación y cantidad.</p>}
                {env.etiquetar && (
                  <Campo id="o-etiqueta" etiqueta="Etiqueta" error={err('etiqueta_id')}>
                    <select
                      id="o-etiqueta"
                      value={env.etiqueta_id ?? ''}
                      onChange={(e) => {
                        setEnv({ ...env, etiqueta_id: opcional(e.target.value) })
                        tocar('etiqueta_id')
                      }}
                    >
                      <option value="">Elegí una etiqueta</option>
                      {datos?.etiquetas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nombre}
                        </option>
                      ))}
                    </select>
                  </Campo>
                )}
                <Campo id="o-op1" etiqueta="Operaria 1 (opcional)">
                  <select id="o-op1" value={env.operaria_1 ?? ''} onChange={(e) => setEnv({ ...env, operaria_1: opcional(e.target.value) })}>
                    {operariasOpciones}
                  </select>
                </Campo>
                <Campo id="o-op2" etiqueta="Operaria 2 (opcional)" error={erroresEnv.operaria_2}>
                  <select id="o-op2" value={env.operaria_2 ?? ''} onChange={(e) => setEnv({ ...env, operaria_2: opcional(e.target.value) })}>
                    {operariasOpciones}
                  </select>
                </Campo>
              </>
            )}

            {tipo === 'fraccionado' && (
              <>
                <Campo id="o-tipo" etiqueta="Tipo" error={err('tipo')}>
                  <input
                    id="o-tipo"
                    value={frac.tipo}
                    onChange={(e) => {
                      setFrac({ ...frac, tipo: e.target.value })
                      tocar('tipo')
                    }}
                  />
                </Campo>
                <Campo id="o-desc" etiqueta="Descripción">
                  <input id="o-desc" value={frac.descripcion} onChange={(e) => setFrac({ ...frac, descripcion: e.target.value })} />
                </Campo>
                <Campo id="o-fprod" etiqueta="Producto (opcional)">
                  <select
                    id="o-fprod"
                    value={frac.producto_id ?? ''}
                    onChange={(e) => setFrac({ ...frac, producto_id: opcional(e.target.value) })}
                  >
                    <option value="">—</option>
                    {datos?.productos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="o-fpres" etiqueta="Presentación (opcional)">
                  <select
                    id="o-fpres"
                    value={frac.presentacion_id ?? ''}
                    onChange={(e) => setFrac({ ...frac, presentacion_id: opcional(e.target.value) })}
                  >
                    <option value="">—</option>
                    {datos?.presentaciones.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="o-fcant" etiqueta="Cantidad" error={err('cantidad')}>
                  <input
                    id="o-fcant"
                    type="number"
                    min="1"
                    step="1"
                    value={frac.cantidad || ''}
                    onChange={(e) => {
                      setFrac({ ...frac, cantidad: num(e.target.value) })
                      tocar('cantidad')
                    }}
                  />
                </Campo>
                <Campo id="o-flote" etiqueta="Lote">
                  <input id="o-flote" value={frac.lote} onChange={(e) => setFrac({ ...frac, lote: e.target.value })} />
                </Campo>
                <fieldset className="campo campo-opciones">
                  <legend>Etiquetado</legend>
                  <label>
                    <input
                      type="radio"
                      name="o-f-etiquetar"
                      checked={!frac.etiquetar}
                      onChange={() => setFrac({ ...frac, etiquetar: false, etiqueta_id: null })}
                    />{' '}
                    No
                  </label>{' '}
                  <label>
                    <input
                      type="radio"
                      name="o-f-etiquetar"
                      checked={frac.etiquetar}
                      onChange={() => {
                        setFrac({ ...frac, etiquetar: true })
                        tocar('etiqueta_id')
                      }}
                    />{' '}
                    Sí
                  </label>
                </fieldset>
                {frac.etiquetar && <p className="ayuda">Se crea la orden de etiquetado con esta presentación y cantidad.</p>}
                {frac.etiquetar && (
                  <Campo id="o-f-etiqueta" etiqueta="Etiqueta" error={err('etiqueta_id')}>
                    <select
                      id="o-f-etiqueta"
                      value={frac.etiqueta_id ?? ''}
                      onChange={(e) => {
                        setFrac({ ...frac, etiqueta_id: opcional(e.target.value) })
                        tocar('etiqueta_id')
                      }}
                    >
                      <option value="">Elegí una etiqueta</option>
                      {datos?.etiquetas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nombre}
                        </option>
                      ))}
                    </select>
                  </Campo>
                )}
                <Campo id="o-fop" etiqueta="Operaria (opcional)">
                  <select
                    id="o-fop"
                    value={frac.operaria_id ?? ''}
                    onChange={(e) => setFrac({ ...frac, operaria_id: opcional(e.target.value) })}
                  >
                    {operariasOpciones}
                  </select>
                </Campo>
              </>
            )}

            {error && (
              <p className="aviso-panel" role="alert">
                {error}
              </p>
            )}
            <footer className="modal-pie">
              <button type="button" className="boton boton-sec" onClick={cerrar}>
                Cancelar
              </button>
              <button type="submit" className="boton" disabled={hayErrores || enviando || !enLinea || !datos}>
                Crear orden
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  )
}
