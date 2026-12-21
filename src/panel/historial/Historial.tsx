import { unidadDeProducto } from '../../domain/unidades'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ColumnaCSV } from '../../domain/csv'
import { aHojaExcel } from '../../domain/excel'
import { COLUMNAS_EXCEL_SM } from '../../domain/macrosoft'
import type { PendienteMacrosoft } from '../datosMacrosoft'
import { agruparPorLote, filtrarLotes, ordenarLotes, type ClaveLote, type LoteHistorial } from '../../domain/loteHistorial'
import { descargarExcel } from '../../lib/excel'
import {
  consumiblesTexto,
  controlAprobado,
  controlTexto,
  okTexto,
  filasPorParticipacion,
  filtrarHistorial,
  hoyMontevideo,
  moverRango,
  operariasTexto,
  unidadesDeParticipacion,
  rangoDe,
  type FilaHistorial,
  type Rango,
  type TipoHistorial,
} from '../../domain/historial'
import { cantidadEfectiva } from '../../domain/participaciones'
import { formatoCronometro } from '../../domain/tareas'
import { mensajeError } from '../../lib/errores'
import { Chip } from '../../ui/Chip'
import { Calendario, tituloRango } from './Calendario'
import { Comprobantes } from './Comprobantes'
import { PalletsHistorial } from './PalletsHistorial'
import { MermaSobrante } from './MermaSobrante'
import { useModoPanel } from '../modo'
import { FichaOrden } from './FichaOrden'
import { cargarHistorial } from './datosHistorial'
import { renglonesDeOrdenes } from '../datosArticulos'
import { modoDemo } from '../../lib/modoDemo'
import { resumenLote, type RenglonSM, type TipoSM } from '../../domain/sobranteMerma'
import { SelectorRango } from './SelectorRango'

type Vista = 'tabla' | 'mes' | 'semana' | 'comprobantes' | 'pallets' | 'macrosoft'

const TIPOS: Record<TipoHistorial, string> = { fabricacion: 'Fabricación', envasado: 'Envasado', fraccionado: 'Fraccionado', etiquetado: 'Etiquetado' }
const ESTADOS = ['cola', 'fabricando', 'pausada', 'en_control', 'para_envasar', 'finalizada', 'activo', 'pausado', 'finalizado', 'cancelada', 'cancelado']

export const fechaHora = (ts: string | null) =>
  ts
    ? new Date(ts).toLocaleString('es-UY', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'America/Montevideo',
      })
    : ''
const minutos = (m: number | null) => (m === null ? '' : formatoCronometro(Math.round(m * 60)))
const nombresOperarias = (f: FilaHistorial) => operariasTexto(f)
type FilaCSV = ReturnType<typeof filasPorParticipacion>[number]
const fechaHoraP = (ts: string | null | undefined) => (ts ? fechaHora(ts) : null)
/** «22/10 10:20 → 22/10 10:30; …»; «sigue» si la pausa no cerró (058). */
const pausasTexto = (f: FilaHistorial) =>
  (f.pausas ?? [])
    .map((p) => `${fechaHora(p.desde)} → ${p.hasta ? fechaHora(p.hasta) : 'sigue'}${p.motivo ? ` (${p.motivo})` : ''}`)
    .join('; ')

// Una línea por lote (fabricación + envasados del mismo lote). Con una sola orden se muestra como antes.
type Columna = { clave: ClaveLote | null; titulo: string; celda: (l: LoteHistorial, sm: Map<string, RenglonSM[]>) => React.ReactNode }
const sola = (l: LoteHistorial) => (l.miembros.length === 1 ? l.miembros[0] : null)

const COLUMNAS: Columna[] = [
  { clave: 'dia', titulo: 'Día', celda: (l) => l.dia.split('-').reverse().slice(0, 2).join('/') },
  { clave: 'lote', titulo: 'Lote', celda: (l) => <strong>{l.lote ?? '—'}</strong> },
  { clave: 'producto', titulo: 'Producto', celda: (l) => l.producto ?? '—' },
  { clave: 'presentaciones', titulo: 'Presentación', celda: (l) => l.presentaciones.join(' · ') || '—' },
  {
    clave: 'litros',
    titulo: 'Cant./Litros',
    celda: (l, sm) => {
      const resumen = resumenLote(l.miembros.flatMap((m) => sm.get(m.id) ?? []))
      return (
        <>
          {l.cantidadTexto || '—'}
          {resumen && <div className="apagado">{resumen}</div>}
        </>
      )
    },
  },
  { clave: 'tanque', titulo: 'Tanque', celda: (l) => l.tanque ?? '—' },
  {
    clave: 'operarias',
    titulo: 'Operaria(s)',
    celda: (l) => {
      const f = sola(l)
      return (
        <>
          {(f ? nombresOperarias(f) : l.operarias) || '—'}
          {f?.registro && <div className="apagado">{`registró: ${f.registro}`}</div>}
        </>
      )
    },
  },
  { clave: 'inicio', titulo: 'Inicio', celda: (l) => fechaHora(l.inicio) },
  { clave: 'fin', titulo: 'Fin', celda: (l) => fechaHora(l.fin) },
  { clave: 'minEfectivos', titulo: 'Efectivo', celda: (l) => minutos(l.minEfectivos) },
  { clave: 'minPausa', titulo: 'Pausas', celda: (l) => minutos(l.minPausa) },
  { clave: 'estado', titulo: 'Estado', celda: (l) => <Chip estado={l.estadoChip} /> },
  { clave: null, titulo: 'Parámetros de liberación', celda: (l) => controlTexto(l.principal) },
]

const CSV: ColumnaCSV<FilaCSV>[] = [
  { titulo: 'Día', valor: ({ fila: f }) => f.dia },
  { titulo: 'Tipo', valor: ({ fila: f }) => TIPOS[f.entidad] },
  { titulo: 'Producto', valor: ({ fila: f }) => f.producto },
  { titulo: 'Presentación', valor: ({ fila: f }) => f.presentacion },
  { titulo: 'Cantidad', valor: ({ fila: f, repetida }) => (repetida ? null : f.cantidad) },
  { titulo: 'Litros/kg', valor: ({ fila: f, repetida }) => (repetida ? null : f.litros) },
  { titulo: 'Unidad medida', valor: ({ fila: f, repetida }) => (repetida || f.litros === null ? null : unidadDeProducto(f.producto_tipo)) },
  { titulo: 'Lote', valor: ({ fila: f }) => f.lote },
  { titulo: 'Tanque', valor: ({ fila: f }) => f.tanque_codigo },
  { titulo: 'Operaria(s)', valor: ({ fila: f }) => nombresOperarias(f) },
  { titulo: 'Registró', valor: ({ fila: f, repetida }) => (repetida ? null : f.registro) },
  { titulo: 'Inicio', valor: ({ fila: f }) => fechaHora(f.inicio) },
  { titulo: 'Fin', valor: ({ fila: f }) => fechaHora(f.fin) },
  { titulo: 'Minutos efectivos', valor: ({ fila: f, repetida }) => (repetida || f.min_efectivos === null ? null : Math.round(f.min_efectivos)) },
  { titulo: 'Minutos de pausa', valor: ({ fila: f, repetida }) => (repetida || f.min_pausa === null ? null : Math.round(f.min_pausa)) },
  { titulo: 'Estado', valor: ({ fila: f }) => f.estado },
  { titulo: 'Operaria', valor: ({ p }) => p?.nombre },
  { titulo: 'Desde', valor: ({ p }) => fechaHoraP(p?.desde) },
  { titulo: 'Hasta', valor: ({ p }) => fechaHoraP(p?.hasta) },
  { titulo: 'Cantidad operaria', valor: ({ p }) => (p ? cantidadEfectiva(p) : null) },
  { titulo: 'Unidad', valor: ({ p }) => (p && cantidadEfectiva(p) !== null ? p.unidad : null) },
  { titulo: 'Unidades (estim.)', valor: ({ fila, p }) => unidadesDeParticipacion(fila, p) },
  // cantidad 0 en la Pausa General, o por qué dejó la fabricación (064)
  { titulo: 'Motivo', valor: ({ p }) => p?.motivo ?? null },
  { titulo: 'Minutos operaria', valor: ({ p }) => (p ? Math.round(p.minutos) : null) },
  { titulo: 'pH', valor: ({ fila, repetida }) => (repetida ? null : controlAprobado(fila)?.ph) },
  { titulo: 'Densidad', valor: ({ fila, repetida }) => (repetida ? null : controlAprobado(fila)?.densidad) },
  { titulo: 'Viscosidad', valor: ({ fila, repetida }) => (repetida ? null : controlAprobado(fila)?.viscosidad) },
  { titulo: 'Perfume', valor: ({ fila, repetida }) => { const c = repetida ? null : controlAprobado(fila); return c && okTexto(c.perfume_ok, c.perfume_comentario) } },
  { titulo: 'Visual', valor: ({ fila, repetida }) => { const c = repetida ? null : controlAprobado(fila); return c && okTexto(c.visual_ok, c.visual_comentario) } },
  { titulo: 'Liberó', valor: ({ fila, repetida }) => (repetida ? null : controlAprobado(fila)?.firmado_nombre) },
  { titulo: 'Fecha liberación', valor: ({ fila, repetida }) => (repetida ? null : fechaHoraP(controlAprobado(fila)?.created_at)) },
  { titulo: 'Lote documento', valor: ({ fila, repetida }) => (repetida ? null : fila.lote_doc) },
  { titulo: 'Consumibles', valor: ({ fila, repetida }) => (repetida ? null : consumiblesTexto(fila)) },
  { titulo: 'Etiqueta', valor: ({ fila, repetida }) => (repetida ? null : fila.etiqueta) },
  { titulo: 'Pausas', valor: ({ fila, repetida }) => (repetida ? null : pausasTexto(fila) || null) },
]

// Sobrante y merma por orden (042): unidades, sin repetir en las filas de cada operaria.
const columnasSM = (sm: Map<string, RenglonSM[]>): ColumnaCSV<FilaCSV>[] =>
  (['sobrante', 'merma'] as const).map((tipo) => ({
    titulo: tipo === 'sobrante' ? 'Sobrante (u)' : 'Merma (u)',
    valor: ({ fila, repetida }) => {
      if (repetida) return null
      const n = (sm.get(fila.id) ?? []).filter((r) => r.tipo === tipo).reduce((s, r) => s + r.unidades, 0)
      return n > 0 ? n : null
    },
  }))

const ABIERTA = ['cola', 'fabricando', 'pausada', 'en_control', 'para_envasar']

export function Historial() {
  const navegar = useNavigate()
  const [rango, setRango] = useState<Rango>(() => rangoDe('mes', hoyMontevideo()))
  const [vista, setVista] = useState<Vista>('tabla')
  const esAdmin = useModoPanel().modo === 'admin'
  const [filas, setFilas] = useState<FilaHistorial[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [entidad, setEntidad] = useState<TipoHistorial | ''>('')
  const [estado, setEstado] = useState('')
  const [texto, setTexto] = useState('')
  // Merma / Sobrante tiene su propio Tipo; el Excel baja lo pendiente que esa pestaña muestra.
  const [tipoSM, setTipoSM] = useState<TipoSM | ''>('')
  const [smVisibles, setSmVisibles] = useState<PendienteMacrosoft[]>([])
  const alVerSM = useCallback((f: PendienteMacrosoft[]) => setSmVisibles(f), [])
  const [orden, setOrden] = useState<{ por: ClaveLote; asc: boolean } | null>(null)
  // El lote abierto en la ficha: sigue abierto aunque cambien filtros u orden. `parte`: la orden del lote
  // que se está mirando (entidad-id), o null para ver el lote entero.
  const [elegida, setElegida] = useState<string | null>(null)
  const [parte, setParte] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    setCargando(true)
    cargarHistorial(rango).then(
      (f) => {
        if (!vigente) return
        setFilas(f)
        setError(null)
        setCargando(false)
      },
      (e: unknown) => {
        if (!vigente) return
        setError(mensajeError(e).texto)
        setCargando(false)
      },
    )
    return () => {
      vigente = false
    }
  }, [rango])

  // Sobrante y merma de los envasados y fraccionados del rango (042), por id de orden.
  const [sm, setSm] = useState<Map<string, RenglonSM[]>>(new Map())
  const idsSM = useMemo(() => filas.filter((f) => f.entidad === 'envasado' || f.entidad === 'fraccionado').map((f) => f.id), [filas])
  useEffect(() => {
    let vigente = true
    // sin órdenes no hay nada que leer (el mapa viejo no tiene ids de este rango)
    if (modoDemo || idsSM.length === 0) return
    renglonesDeOrdenes(idsSM).then(
      (rs) => {
        if (!vigente) return
        const m = new Map<string, RenglonSM[]>()
        for (const r of rs) m.set(r.entidad_id, [...(m.get(r.entidad_id) ?? []), r])
        setSm(m)
      },
      () => vigente && setSm(new Map()),
    )
    return () => {
      vigente = false
    }
  }, [idsSM])

  // Mes y Semana siguen por orden; la tabla, por lote.
  const visibles = useMemo(() => filtrarHistorial(filas, { entidad, estado, texto }), [filas, entidad, estado, texto])
  const lotes = useMemo(() => {
    const l = filtrarLotes(agruparPorLote(filas), { entidad, estado, texto })
    return orden ? ordenarLotes(l, orden.por, orden.asc) : l
  }, [filas, entidad, estado, texto, orden])

  const claveDe = (f: FilaHistorial) => `${f.entidad}-${f.id}`
  const posicion = elegida === null ? -1 : lotes.findIndex((l) => l.clave === elegida)
  const loteElegido = posicion >= 0 ? lotes[posicion] : null
  const unica = loteElegido && loteElegido.miembros.length === 1 ? loteElegido.miembros[0] : null
  const filaElegida = unica ?? loteElegido?.miembros.find((m) => claveDe(m) === parte) ?? null
  const elegir = (clave: string | null) => {
    setElegida(clave)
    setParte(null)
  }
  const mover = (d: number) => {
    const l = lotes[posicion + d]
    if (l) elegir(l.clave)
  }
  const irAlTanque = (f: FilaHistorial) =>
    f.entidad === 'fabricacion' && ABIERTA.includes(f.estado) && f.tanque_codigo
      ? () => navegar(`/panel/tanques?tanque=${encodeURIComponent(f.tanque_codigo!)}`)
      : undefined

  const esDocumento = vista === 'comprobantes' || vista === 'pallets'

  const cambiarVista = (v: Vista) => {
    setVista(v)
    if (v === 'mes' || v === 'semana') setRango(moverRango(rango, v, 0))
  }

  const ordenarPor = (por: ClaveLote) =>
    setOrden((o) => (o?.por === por ? { por, asc: !o.asc } : { por, asc: true }))

  // El Excel sigue con una fila por orden y operaria (para planillas), de las órdenes de los lotes visibles.
  const exportar = () =>
    vista === 'macrosoft'
      ? void descargarExcel(`merma-sobrante-pendiente-${hoyMontevideo()}.xlsx`, aHojaExcel(COLUMNAS_EXCEL_SM, smVisibles))
      : void descargarExcel(
          `prodcontrol-historial-${rango.desde}_${rango.hasta}.xlsx`,
          aHojaExcel([...CSV, ...columnasSM(sm)], filasPorParticipacion(lotes.flatMap((l) => l.miembros))),
        )

  return (
    <div className="historial">
      <div className="vista-barra">
        <h1 className="titulo-panel">Historial</h1>
        <div className="segmentos" role="group" aria-label="Vista">
          {(['tabla', 'mes', 'semana'] as const).map((v) => (
            <button key={v} type="button" className="segmento" aria-pressed={vista === v} onClick={() => cambiarVista(v)}>
              {v === 'tabla' ? 'Tabla' : v === 'mes' ? 'Mes' : 'Semana'}
            </button>
          ))}
        </div>
        {/* aparte, a la derecha: los documentos del período */}
        <div className="segmentos segmentos-aparte" role="group" aria-label="Documentos">
          {(esAdmin ? (['comprobantes', 'pallets', 'macrosoft'] as const) : (['comprobantes', 'pallets'] as const)).map((v) => (
            <button key={v} type="button" className="segmento" aria-pressed={vista === v} onClick={() => cambiarVista(v)}>
              {v === 'comprobantes' ? 'Comprobante de Producción' : v === 'pallets' ? 'Pallets' : 'Merma / Sobrante'}
            </button>
          ))}
        </div>
        {/* Comprobantes y Pallets no tienen Excel; Merma / Sobrante baja lo pendiente que se ve */}
        {!esDocumento && (
          <button
            type="button"
            className="boton"
            onClick={exportar}
            disabled={vista === 'macrosoft' ? smVisibles.length === 0 : lotes.length === 0}
          >
            Exportar Excel
          </button>
        )}
      </div>

      <div className="filtros">
        {vista === 'tabla' || vista === 'comprobantes' || vista === 'pallets' || vista === 'macrosoft' ? (
          <SelectorRango rango={rango} onCambiar={setRango} />
        ) : (
          <div className="navegador-periodo">
            <button type="button" className="boton-mini" aria-label="Anterior" onClick={() => setRango(moverRango(rango, vista, -1))}>
              ‹
            </button>
            <strong>{tituloRango(vista, rango)}</strong>
            <button type="button" className="boton-mini" aria-label="Siguiente" onClick={() => setRango(moverRango(rango, vista, 1))}>
              ›
            </button>
          </div>
        )}
        {vista === 'macrosoft' ? (
          <div className="campo">
            <label htmlFor="h-tipo">Tipo</label>
            <select id="h-tipo" value={tipoSM} onChange={(e) => setTipoSM(e.target.value as TipoSM | '')}>
              <option value="">Todos</option>
              <option value="merma">Merma</option>
              <option value="sobrante">Sobrante</option>
            </select>
          </div>
        ) : (
          !esDocumento && (
            <div className="campo">
              <label htmlFor="h-tipo">Tipo</label>
              <select id="h-tipo" value={entidad} onChange={(e) => setEntidad(e.target.value as TipoHistorial | '')}>
                <option value="">Todos</option>
                {Object.entries(TIPOS).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )
        )}
        {/* Estado es de las órdenes: en las pestañas de documentos no aplica */}
        {!esDocumento && vista !== 'macrosoft' && (
          <div className="campo">
            <label htmlFor="h-estado">Estado</label>
            <select id="h-estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="">Todos</option>
              {ESTADOS.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="campo">
          <label htmlFor="h-buscar">Buscar</label>
          <input id="h-buscar" type="search" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </div>
      </div>

      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}

      {vista === 'comprobantes' ? (
        <Comprobantes rango={rango} texto={texto} />
      ) : vista === 'pallets' ? (
        <PalletsHistorial rango={rango} texto={texto} />
      ) : vista === 'macrosoft' ? (
        esAdmin && <MermaSobrante rango={rango} filtro={{ tipo: tipoSM, texto }} onVisibles={alVerSM} />
      ) : vista === 'tabla' ? (
        <div className="tabla-scroll">
          <table className="tabla tabla-densa">
            <thead>
              <tr>
                {COLUMNAS.map((c) => {
                  const clave = c.clave
                  return (
                    <th
                      key={c.titulo}
                      scope="col"
                      aria-sort={clave && orden?.por === clave ? (orden.asc ? 'ascending' : 'descending') : clave ? 'none' : undefined}
                    >
                      {clave ? (
                        <button type="button" className="th-orden" onClick={() => ordenarPor(clave)}>
                          {c.titulo}
                        </button>
                      ) : (
                        c.titulo
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {lotes.map((l) => {
                const f = sola(l)
                const nombre = f
                  ? `${TIPOS[f.entidad]} de ${f.producto ?? 'sin producto'}, ${f.dia.split('-').reverse().join('/')}`
                  : `lote ${l.lote} de ${l.producto ?? 'sin producto'}`
                return (
                  <tr
                    key={l.clave}
                    className={`fila-enlace fila-lote${l.clave === elegida ? ' fila-elegida' : ''}`}
                    style={{ '--producto': l.color ?? 'var(--slate-400)' } as CSSProperties}
                    tabIndex={0}
                    aria-label={`Abrir la ficha: ${nombre}`}
                    onClick={() => elegir(l.clave)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        elegir(l.clave)
                      }
                    }}
                  >
                    {COLUMNAS.map((c) => (
                      <td key={c.titulo}>{c.celda(l, sm)}</td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!cargando && lotes.length === 0 && <p className="vacio">No hay tareas en este rango.</p>}
        </div>
      ) : (
        <Calendario
          modo={vista}
          rango={rango}
          filas={visibles}
          onElegirDia={(dia) => {
            setRango({ desde: dia, hasta: dia })
            setVista('tabla')
          }}
        />
      )}

      <FichaOrden
        fila={vista === 'tabla' ? filaElegida : null}
        lote={vista === 'tabla' && !unica ? loteElegido : null}
        posicion={posicion}
        total={lotes.length}
        onAnterior={() => mover(-1)}
        onSiguiente={() => mover(1)}
        onIrAlTanque={filaElegida ? irAlTanque(filaElegida) : undefined}
        onElegirParte={(f) => setParte(claveDe(f))}
        onVolverAlLote={() => setParte(null)}
        onCerrar={() => elegir(null)}
      />
    </div>
  )
}
