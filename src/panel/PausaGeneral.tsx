import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Entidad, EntidadAccion } from '../domain/acciones'
import type { Etiquetado } from '../domain/etiquetado'
import type { FilaFlujo } from '../domain/flujo'
import type { OperariaEnOrden } from '../domain/participaciones'
import {
  armarArranque,
  erroresArranque,
  faltanCantidades,
  ordenesEnMarcha,
  pideCantidad,
  unidadPorDefecto,
  yaDeclaro,
  type CantidadOrden,
  type EstadoArranque,
  type PausaAbierta,
  type RefOrden,
} from '../domain/pausaGeneral'
import { parsearCantidad } from '../domain/tareas'
import { arranqueGeneral, pausaGeneral } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { Modal } from './Modal'
import { horaMontevideo } from '../lib/hora'
import { cargarFlujo, cargarOperarias, type OperariaNombre } from './datosFlujo'
import { cargarEtiquetados } from './datosEtiquetados'
import { cargarOrdenesPausa, cargarUltimasPausas, cargarYaDeclarado, type YaDeclarado } from './datosPausaGeneral'

const GRUPOS: { entidad: Entidad; titulo: string }[] = [
  { entidad: 'fabricacion', titulo: 'Fabricación' },
  { entidad: 'envasado', titulo: 'Envasado' },
  { entidad: 'fraccionado', titulo: 'Fraccionado' },
]

// La pausa también congela los etiquetados en marcha (no están en el flujo).
const GRUPOS_PAUSA: { entidad: EntidadAccion; titulo: string }[] = [...GRUPOS, { entidad: 'etiquetado', titulo: 'Etiquetado' }]

// Lo que el diálogo de pausa muestra de cada orden en marcha.
type OrdenPausa = {
  entidad: EntidadAccion
  id: string
  enCurso: boolean
  nombre: string | null
  detalle: string | null
  /** Las que tienen que declarar lo hecho (envasado, fraccionado, etiquetado). */
  operarias: OperariaEnOrden[]
  /** 073: las que ya declararon al pausar la orden: salen sin cantidad. */
  yaDeclararon: OperariaEnOrden[]
  /** Color del producto (el de su tanque en el flujo), para la tarjeta. */
  color: string | null
}

const deFlujo = (o: FilaFlujo): OrdenPausa => ({
  entidad: o.entidad,
  id: o.id,
  color: o.color,
  enCurso: enCurso(o),
  nombre: nombreOrden(o),
  detalle: detalle(o),
  operarias: o.operarias,
  yaDeclararon: [],
})

const deEtiquetado = (e: Etiquetado): OrdenPausa => ({
  entidad: 'etiquetado',
  id: e.id,
  color: e.color,
  enCurso: e.estado === 'activo',
  nombre: e.producto,
  detalle: e.etiqueta,
  operarias: e.operarias,
  yaDeclararon: [],
})

// 073: en una orden ya pausada, quien entró en su última pausa ya declaró (no se le pide de nuevo).
const separarYaDeclaradas = (o: OrdenPausa, ultimas: Map<string, string>): OrdenPausa => {
  if (o.enCurso || !pideCantidad(o)) return o
  const ultima = ultimas.get(clave(o))
  return {
    ...o,
    operarias: o.operarias.filter((op) => !yaDeclaro(op.desde, ultima)),
    yaDeclararon: o.operarias.filter((op) => yaDeclaro(op.desde, ultima)),
  }
}

const NOMBRE_ENTIDAD: Record<EntidadAccion, string> = {
  etiquetado: 'etiquetado',
  fabricacion: 'fabricación',
  envasado: 'envasado',
  fraccionado: 'fraccionado',
}

const CERRADAS = new Set(['finalizada', 'finalizado', 'cancelada', 'cancelado'])

const hora = (iso: string) => horaMontevideo(new Date(iso).getTime())
const clave = (r: RefOrden | { entidad: EntidadAccion; id: string }) => `${r.entidad}:${r.id}`
// Fraccionado sin producto: se nombra por su descripción (como en la tarjeta del flujo).
const nombreOrden = (o: FilaFlujo) => o.producto ?? o.descripcion ?? null
const detalle = (o: FilaFlujo) => (o.entidad === 'fabricacion' ? o.tanque_codigo : o.presentacion ?? o.tanque_codigo)
// En el Arranque la orden puede ser un etiquetado (de v_etiquetados): se nombra por producto y etiqueta.
const esEtiquetado = (o: FilaFlujo | Etiquetado): o is Etiquetado => 'origen_id' in o
const nombreDe = (o: FilaFlujo | Etiquetado) => (esEtiquetado(o) ? o.producto : nombreOrden(o))
const detalleDe = (o: FilaFlujo | Etiquetado) => (esEtiquetado(o) ? o.etiqueta : detalle(o))
const enCurso = (o: FilaFlujo) => o.estado === 'fabricando' || o.estado === 'activo'

// Botón grande del encabezado: «Pausa General» o, con la planta en pausa, «Arranque».
// `onIr`: tocar una tarjeta del diálogo cierra el diálogo y abre esa orden en el Flujo (para cargar el dato
// desde ahí). Sin `onIr` las tarjetas no se tocan.
export function BotonPausaGeneral({
  pausa,
  onCambio,
  onIr,
}: {
  pausa: PausaAbierta | null
  onCambio?: () => void
  onIr?: (entidad: EntidadAccion, id: string) => void
}) {
  // El modo se fija al abrir: si la pausa cambia (otra pestaña, o la propia respuesta por realtime),
  // el diálogo se cierra; nunca se convierte en el opuesto.
  const [abierto, setAbierto] = useState<'pausa' | 'arranque' | null>(null)
  const modoActual = pausa ? 'arranque' : 'pausa'
  if (abierto !== null && abierto !== modoActual) setAbierto(null)
  const cerrar = () => setAbierto(null)
  const listo = () => {
    setAbierto(null)
    onCambio?.()
  }

  return (
    <>
      <button
        type="button"
        className={`boton-pausa-general${pausa ? ' es-arranque' : ''}`}
        onClick={() => setAbierto(modoActual)}
      >
        {pausa && <span className="bpg-desde">en pausa desde {hora(pausa.inicio)}</span>}
        {/* botón 3D: cúpula brillante (roja; verde en Arranque) sobre una base plateada */}
        <span className="bpg-base">
          <span className="bpg-cupula">
            <span className="bpg-texto">{pausa ? 'Arranque' : 'Pausa General'}</span>
          </span>
        </span>
      </button>
      {abierto === 'arranque' && pausa && <DialogoArranque pausa={pausa} onCerrar={cerrar} onListo={listo} onIr={onIr} />}
      {abierto === 'pausa' && !pausa && <DialogoPausa onCerrar={cerrar} onListo={listo} onIr={onIr} />}
    </>
  )
}

// `planta`: texto de la tablet, que además dice quién la levanta.
export function FranjaPausa({ pausa, planta = false }: { pausa: PausaAbierta; planta?: boolean }) {
  return (
    <div className="franja-pausa" role="status">
      Planta en pausa general desde {hora(pausa.inicio)}
      {planta && ' — la encargada la levanta con Arranque'}
    </div>
  )
}

// Cerrar un diálogo con datos cargados (Escape, click afuera, × o Cancelar) primero pregunta.
function useCierreSeguro(sucio: boolean, onCerrar: () => void, que: string) {
  // lo que se hace al descartar: cerrar, o cerrar e ir a una orden
  const [preguntando, setPreguntando] = useState<(() => void) | null>(null)
  const intentarY = (luego: () => void) => (sucio ? setPreguntando(() => luego) : luego())
  const intentar = () => intentarY(onCerrar)
  const aviso = preguntando && (
    <div className="pg-descartar" role="alert">
      <span>¿Descartar {que}?</span>
      <button type="button" className="boton boton-sec" onClick={() => setPreguntando(null)}>
        Seguir
      </button>
      <button type="button" className="boton" onClick={preguntando}>
        Descartar
      </button>
    </div>
  )
  return { intentar, intentarY, aviso }
}

type Ir = (entidad: EntidadAccion, id: string) => void

// Encabezado de una tarjeta de orden: con `onIr` es un botón que abre la orden en el Flujo.
function TituloOrden({ entidad, id, onIr, children }: { entidad: EntidadAccion; id: string; onIr?: () => void; children: ReactNode }) {
  if (!onIr) return <div className="pg-orden-titulo">{children}</div>
  return (
    <button type="button" className="pg-orden-titulo pg-ir" data-orden={`${entidad}:${id}`} onClick={onIr}>
      {children}
      <span className="pg-ir-flecha" aria-hidden="true">
        ›
      </span>
    </button>
  )
}

// Color del producto en el borde de la tarjeta (como la tarjeta del Flujo).
const conColor = (color: string | null | undefined) => (color ? ({ '--producto': color } as CSSProperties) : undefined)

function DialogoPausa({ onCerrar, onListo, onIr }: { onCerrar: () => void; onListo: () => void; onIr?: Ir }) {
  const [ordenes, setOrdenes] = useState<OrdenPausa[] | null>(null)
  const [textos, setTextos] = useState<Record<string, string>>({})
  // Motivo de cada cantidad en 0 (misma clave que textos): sin motivo, el 0 no cuenta como declarado.
  const [motivos, setMotivos] = useState<Record<string, string>>({})
  // 069: fraccionados tildados «Pausar sin declarar cantidad» (ids): sus operarias salen sin cantidad
  const [sinCantidad, setSinCantidad] = useState<ReadonlySet<string>>(new Set())
  const exento = (o: { entidad: EntidadAccion; id: string }) => o.entidad === 'fraccionado' && sinCantidad.has(o.id)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Ayudas para cargar solo lo suelto: lo ya declarado y lo que fue a pallets (por orden). Sin esto se pide igual.
  const [ya, setYa] = useState<Map<string, YaDeclarado>>(new Map())

  useEffect(() => {
    if (!ordenes) return
    let vigente = true
    cargarYaDeclarado(ordenes.filter(pideCantidad)).then(
      (m) => vigente && setYa(m),
      () => {},
    )
    return () => {
      vigente = false
    }
  }, [ordenes])

  useEffect(() => {
    let vigente = true
    Promise.all([cargarFlujo(), cargarEtiquetados()])
      .then(async ([flujo, etiquetados]) => {
        const todas = [
          ...ordenesEnMarcha(flujo).map(deFlujo),
          ...(etiquetados ?? []).filter((e) => e.estado === 'activo' || e.estado === 'pausado').map(deEtiquetado),
        ]
        // si no se pueden leer las pausas, se pide a todas (como antes): el servidor igual decide
        const ultimas = await cargarUltimasPausas(todas.filter((o) => !o.enCurso)).catch(() => new Map<string, string>())
        return todas.map((o) => separarYaDeclaradas(o, ultimas))
      })
      .then(
        (lista) => vigente && setOrdenes(lista),
        (e: unknown) => vigente && setError(mensajeError(e).texto),
      )
    return () => {
      vigente = false
    }
  }, [])

  const lista = ordenes ?? []
  const cantidades: CantidadOrden[] = lista.filter((o) => pideCantidad(o) && !exento(o)).flatMap((o) =>
    o.operarias.flatMap((op) => {
      const k = `${clave(o)}:${op.empleado_id}`
      const n = parsearCantidad(textos[k] ?? '', true)
      const motivo = (motivos[k] ?? '').trim()
      if (n === null || (n === 0 && !motivo)) return []
      // envasado, fraccionado y etiquetado se declaran en unidades (032)
      return [{ entidad: o.entidad, id: o.id, empleadoId: op.empleado_id, cantidad: n, unidad: unidadPorDefecto(), ...(n === 0 ? { motivo } : {}) }]
    }),
  )
  const puedeConfirmar =
    lista.length > 0 && faltanCantidades(lista.filter((o) => !exento(o)), cantidades).length === 0 && !enviando
  const sucio =
    Object.values(textos).some((t) => t.trim() !== '') ||
    Object.values(motivos).some((t) => t.trim() !== '')
  const cierre = useCierreSeguro(sucio, onCerrar, 'las cantidades cargadas')
  const ir = onIr && ((o: { entidad: EntidadAccion; id: string }) => () => cierre.intentarY(() => (onCerrar(), onIr(o.entidad, o.id))))

  const confirmar = async () => {
    setEnviando(true)
    setError(null)
    const sin = lista.filter(exento).map((o) => o.id)
    const r = await (sin.length > 0 ? pausaGeneral(cantidades, sin) : pausaGeneral(cantidades))
    setEnviando(false)
    if (r.ok) onListo()
    else setError(r.texto)
  }

  return (
    <Modal titulo="Pausa General" clase="modal-pausa-general" onCerrar={cierre.intentar}>
      {ordenes === null && !error && <p className="pg-nota">Cargando órdenes…</p>}
      {ordenes !== null && lista.length === 0 && <p className="pg-vacio">No hay órdenes en marcha</p>}
      {lista.length > 0 && (
        <p className="pg-nota">
          Se pausan todas las órdenes en marcha y salen las operarias. En envasado, fraccionado y etiquetado, cargá
          solo lo suelto de cada una: lo hecho desde la hora indicada que no fue a un pallet, no el total (un fraccionado
          se puede pausar sin declarar cantidad).
        </p>
      )}
      {GRUPOS_PAUSA.map((g) => {
        const delGrupo = lista.filter((o) => o.entidad === g.entidad)
        if (delGrupo.length === 0) return null
        return (
          <section key={g.entidad} className="pg-grupo">
            <h3>{g.titulo}</h3>
            <ul className="pg-ordenes">
              {delGrupo.map((o) => (
                <li key={o.id} className={`pg-orden${o.color ? ' con-color' : ''}`} style={conColor(o.color)}>
                  <TituloOrden entidad={o.entidad} id={o.id} onIr={ir?.(o)}>
                    <strong>{o.nombre ?? 'Sin producto'}</strong>
                    {o.detalle && <span className="pg-detalle">{o.detalle}</span>}
                    <span className={`pg-estado${o.enCurso ? ' en-curso' : ''}`}>
                      {o.enCurso ? 'En curso' : 'Pausada'}
                    </span>
                  </TituloOrden>
                  {o.entidad === 'fraccionado' && o.operarias.length > 0 && (
                    <label className="pg-sin-cantidad">
                      <input
                        type="checkbox"
                        checked={sinCantidad.has(o.id)}
                        onChange={(e) =>
                          setSinCantidad((s) => {
                            const n = new Set(s)
                            if (e.target.checked) n.add(o.id)
                            else n.delete(o.id)
                            return n
                          })
                        }
                      />
                      Pausar sin declarar cantidad
                    </label>
                  )}
                  {o.yaDeclararon.length > 0 && (
                    <p className="pg-operarias pg-ya-declararon">
                      {o.yaDeclararon.map((op) => op.nombre).join(', ')}: ya declaró al pausar
                    </p>
                  )}
                  {o.operarias.length === 0 && o.yaDeclararon.length > 0 ? null : !pideCantidad(o) ||
                    o.operarias.length === 0 ||
                    exento(o) ? (
                    <p className="pg-operarias">
                      {o.operarias.length > 0 ? o.operarias.map((op) => op.nombre).join(', ') : 'Sin operarias'}
                    </p>
                  ) : (
                    <div className="pg-cantidades">
                      {o.operarias.map((op) => {
                        const k = `${clave(o)}:${op.empleado_id}`
                        const texto = textos[k] ?? ''
                        const n = parsearCantidad(texto, true)
                        const invalida = texto.trim() !== '' && n === null
                        const motivo = motivos[k] ?? ''
                        const previo = ya.get(clave(o))?.previo[op.empleado_id] ?? 0
                        const enPallets = ya.get(clave(o))?.enPallets[op.empleado_id] ?? 0
                        const ayuda = [
                          `desde las ${hora(op.desde)}`,
                          ...(previo > 0 ? [`ya declaró ${previo} u`] : []),
                          ...(enPallets > 0 ? [`${enPallets} u en pallets`] : []),
                        ].join(' · ')
                        return (
                          <div key={op.empleado_id} className="pg-cantidad">
                            <label htmlFor={`pg-${k}`}>
                              {op.nombre}
                              <small className="pg-ayuda">{ayuda}</small>
                            </label>
                            <input
                              id={`pg-${k}`}
                              inputMode="decimal"
                              autoComplete="off"
                              aria-label={`Cantidad de ${op.nombre}`}
                              aria-invalid={invalida || (n === 0 && !motivo.trim())}
                              value={texto}
                              onChange={(e) => setTextos((t) => ({ ...t, [k]: e.target.value }))}
                            />
                            {invalida && <span className="campo-error">Poné un número: lo que hizo, o 0 si no hizo nada.</span>}
                            {previo > 0 && n === previo && (
                              <span className="pg-aviso" role="status">
                                {`Es lo mismo que ya declaró ${op.nombre}. Poné solo lo suelto desde las ${hora(op.desde)}.`}
                              </span>
                            )}
                            {n === 0 && (
                              <>
                                <input
                                  className="pg-motivo"
                                  autoComplete="off"
                                  placeholder="¿Por qué 0?"
                                  aria-label={`Por qué ${op.nombre} hizo 0`}
                                  aria-invalid={!motivo.trim()}
                                  value={motivo}
                                  onChange={(e) => setMotivos((m) => ({ ...m, [k]: e.target.value }))}
                                />
                                {!motivo.trim() && (
                                  <span className="campo-error">Con 0 hay que explicar por qué (por ejemplo: recién empezaba).</span>
                                )}
                              </>
                            )}
                          </div>
                        )
                      })}
                      <span className="pg-unidad">unidades</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {cierre.aviso}
      <footer className="modal-pie">
        <button type="button" className="boton boton-sec" onClick={cierre.intentar}>
          Cancelar
        </button>
        <button type="button" className="boton" disabled={!puedeConfirmar} onClick={() => void confirmar()}>
          {enviando ? 'Pausando…' : 'Confirmar pausa'}
        </button>
      </footer>
    </Modal>
  )
}

function DialogoArranque({
  pausa,
  onCerrar,
  onListo,
  onIr,
}: {
  pausa: PausaAbierta
  onCerrar: () => void
  onListo: () => void
  onIr?: Ir
}) {
  const [estados, setEstados] = useState<EstadoArranque[] | null>(null)
  // Operarias que se muestran por orden (las de ayer más las sumadas), aunque se destilden.
  const [candidatas, setCandidatas] = useState<Record<string, string[]>>({})
  const [operarias, setOperarias] = useState<OperariaNombre[]>([])
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    Promise.all([cargarOrdenesPausa(pausa.id), cargarFlujo(), cargarOperarias(), cargarEtiquetados()]).then(
      ([filas, flujo, ops, etiquetados]) => {
        if (!vigente) return
        const e = armarArranque(filas, flujo, new Set(ops.map((o) => o.empleado_id)), etiquetados ?? [])
        setOperarias(ops)
        setCandidatas(Object.fromEntries(e.map((x) => [clave(x.ref), [...x.empleados]])))
        setEstados(e)
      },
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
  }, [pausa.id])

  const nombres = new Map(operarias.map((o): [string, string] => [o.empleado_id, o.nombre]))
  const lista = estados ?? []
  const errores = erroresArranque(lista, nombres)

  const cambiar = (ref: RefOrden, f: (x: EstadoArranque) => EstadoArranque) => {
    setTocado(true)
    setEstados((es) => es && es.map((x) => (clave(x.ref) === clave(ref) ? f(x) : x)))
  }
  const alternarOperaria = (ref: RefOrden, id: string) =>
    cambiar(ref, (x) => ({
      ...x,
      empleados: x.empleados.includes(id) ? x.empleados.filter((e) => e !== id) : [...x.empleados, id],
    }))
  const sumar = (ref: RefOrden, id: string) => {
    setCandidatas((c) => ({ ...c, [clave(ref)]: [...(c[clave(ref)] ?? []), id] }))
    cambiar(ref, (x) => ({ ...x, empleados: [...x.empleados, id] }))
  }

  const puedeConfirmar = estados !== null && Object.keys(errores).length === 0 && !enviando
  const [tocado, setTocado] = useState(false)
  const cierre = useCierreSeguro(tocado, onCerrar, 'los cambios del arranque')
  const ir = onIr && ((r: RefOrden) => () => cierre.intentarY(() => (onCerrar(), onIr(r.entidad, r.id))))

  const confirmar = async () => {
    setEnviando(true)
    setError(null)
    const r = await arranqueGeneral(
      lista.filter((x) => x.reanudar && !x.cerrada).map((x) => ({ ...x.ref, empleados: x.empleados })),
    )
    setEnviando(false)
    if (r.ok) onListo()
    else setError(r.texto)
  }

  return (
    <Modal titulo="Arranque" clase="modal-pausa-general" onCerrar={cierre.intentar}>
      <p className="pg-nota">
        Planta en pausa desde las {hora(pausa.inicio)}. Marcá las órdenes que se reanudan y quiénes vuelven a cada una.
      </p>
      {estados === null && !error && <p className="pg-nota">Cargando órdenes…</p>}
      {GRUPOS_PAUSA.map((g) => {
        const delGrupo = lista.filter((x) => x.ref.entidad === g.entidad)
        if (delGrupo.length === 0) return null
        return (
          <section key={g.entidad} className="pg-grupo">
            <h3>{g.titulo}</h3>
            <ul className="pg-ordenes">
              {delGrupo.map((x) => {
                const k = clave(x.ref)
                const titulo = (x.orden && nombreDe(x.orden)) ?? `Orden de ${NOMBRE_ENTIDAD[x.ref.entidad]}`
                if (x.cerrada) {
                  const cerradaDeNoche = !x.orden || CERRADAS.has(x.orden.estado)
                  return (
                    <li key={k} className={`pg-orden es-cerrada${x.orden?.color ? ' con-color' : ''}`} style={conColor(x.orden?.color)} role="group" aria-label={titulo}>
                      <TituloOrden entidad={x.ref.entidad} id={x.ref.id} onIr={ir?.(x.ref)}>
                        <strong>{titulo}</strong>
                        {x.orden && detalleDe(x.orden) && <span className="pg-detalle">{detalleDe(x.orden)}</span>}
                        <span className="pg-estado">
                          {cerradaDeNoche ? 'cerrada en la noche' : 'reanudada durante la noche'}
                        </span>
                      </TituloOrden>
                    </li>
                  )
                }
                const disponibles = operarias.filter((o) => !(candidatas[k] ?? []).includes(o.empleado_id))
                return (
                  <li key={k} className={`pg-orden${x.orden?.color ? ' con-color' : ''}`} style={conColor(x.orden?.color)} role="group" aria-label={titulo}>
                    <div className="pg-orden-titulo">
                      {ir ? (
                        <button type="button" className="pg-ir pg-ir-titulo" data-orden={k} onClick={ir(x.ref)}>
                          <strong>{titulo}</strong>
                          {x.orden && detalleDe(x.orden) && <span className="pg-detalle">{detalleDe(x.orden)}</span>}
                          <span className="pg-ir-flecha" aria-hidden="true">
                            ›
                          </span>
                        </button>
                      ) : (
                        <>
                          <strong>{titulo}</strong>
                          {x.orden && detalleDe(x.orden) && <span className="pg-detalle">{detalleDe(x.orden)}</span>}
                        </>
                      )}
                      <label className="pg-reanudar">
                        <input
                          type="checkbox"
                          checked={x.reanudar}
                          onChange={(e) => cambiar(x.ref, (y) => ({ ...y, reanudar: e.target.checked }))}
                        />
                        Reanudar
                      </label>
                    </div>
                    <div className={`pg-operarias-arranque${x.reanudar ? '' : ' apagadas'}`}>
                      {(candidatas[k] ?? []).map((id) => (
                        <label key={id} className="pg-operaria">
                          <input
                            type="checkbox"
                            checked={x.empleados.includes(id)}
                            disabled={!x.reanudar}
                            onChange={() => alternarOperaria(x.ref, id)}
                          />
                          {nombres.get(id) ?? 'Operaria'}
                        </label>
                      ))}
                      <select
                        className="pg-sumar"
                        aria-label="Sumar operaria"
                        value=""
                        disabled={!x.reanudar || disponibles.length === 0}
                        onChange={(e) => e.target.value && sumar(x.ref, e.target.value)}
                      >
                        <option value="">Sumar operaria…</option>
                        {disponibles.map((o) => (
                          <option key={o.empleado_id} value={o.empleado_id}>
                            {o.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                    {errores[k] && <p className="campo-error">{errores[k]}</p>}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {cierre.aviso}
      <footer className="modal-pie">
        <button type="button" className="boton boton-sec" onClick={cierre.intentar}>
          Cancelar
        </button>
        <button type="button" className="boton boton-arranque" disabled={!puedeConfirmar} onClick={() => void confirmar()}>
          {enviando ? 'Arrancando…' : 'Confirmar arranque'}
        </button>
      </footer>
    </Modal>
  )
}
