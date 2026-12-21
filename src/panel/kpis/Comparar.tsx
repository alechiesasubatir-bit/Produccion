import { useEffect, useMemo, useState } from 'react'
import { aCSV } from '../../domain/csv'
import type { FilaHistorial } from '../../domain/historial'
import {
  horasMinutos,
  MINUTOS_CONFIABLES,
  productividadComparada,
  valorCelda,
  type Celda,
  type FilaComparada,
  type GrupoComparado,
  type Periodo,
} from '../../domain/productividad'
import { mensajeError } from '../../lib/errores'
import { cargarHistorial } from '../historial/datosHistorial'

const diaSiguiente = (s: string) => new Date(Date.parse(`${s}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

export type ExportacionComparar = { nombre: string; contenido: string }

const num = (n: number) => n.toLocaleString('es-UY', { maximumFractionDigits: 1 })
const horas = (min: number) => num(min / 60)
const redondear = (n: number) => Math.round(n * 10) / 10
const claseCambio = (p: number) => (p > 5 ? 'prod-sube' : p < -5 ? 'prod-baja' : 'prod-igual')
const flecha = (p: number) => (p > 5 ? '▲' : p < -5 ? '▼' : '=')

const poca = (c: Celda | null) => !!c && c.minutos < MINUTOS_CONFIABLES
const variacion = (a: Celda | null, b: Celda | null) =>
  a?.porHora && b?.porHora != null ? Math.round(((b.porHora - a.porHora) / a.porHora) * 100) : null

function Tasa({ c }: { c: Celda | null }) {
  if (!c || c.porHora === null) return <span className="prod-nada">—</span>
  const pocos = c.minutos < MINUTOS_CONFIABLES
  return (
    <span className={`prod-valor${pocos ? ' prod-poca' : ''}`} title={`${num(c.cantidad)} en ${horas(c.minutos)} h · ${c.tramos} ${c.tramos === 1 ? 'tramo' : 'tramos'}`}>
      {c.porProduccion != null ? horasMinutos(c.porProduccion) : num(c.porHora)}
    </span>
  )
}

function Cambio({ pct, dudoso }: { pct: number | null; dudoso: boolean }) {
  if (pct === null) return <span className="prod-nada">—</span>
  return (
    <span className={`prod-cambio ${dudoso ? 'prod-dudoso' : claseCambio(pct)}`}>
      {flecha(pct)} {pct > 0 ? '+' : ''}
      {pct} %
    </span>
  )
}

const Poca = ({ f }: { f: FilaComparada }) =>
  f.pocaMuestra ? (
    <span className="prod-poca-aviso" title="Menos de una hora medida: tomalo con cuidado">
      {' '}
      poca muestra
    </span>
  ) : null

function Grupo({ g, dos }: { g: GrupoComparado; dos: boolean }) {
  return (
    <section className="prod-grupo" aria-label={g.titulo}>
      <header className="prod-grupo-cabeza">
        <h3>
          {g.titulo} <span className="prod-unidad">{g.unidad}</span>
        </h3>
      </header>
      <div className="tabla-scroll">
        <table className="tabla tabla-prod">
          <thead>
            <tr>
              <th scope="col">Operaria</th>
              {dos ? (
                <>
                  <th scope="col">Tasa A</th>
                  <th scope="col">Tasa B</th>
                  <th scope="col">Variación</th>
                </>
              ) : (
                <>
                  <th scope="col">Cantidad</th>
                  <th scope="col">Horas</th>
                  <th scope="col">Tasa</th>
                  <th scope="col">vs. equipo</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {g.filas.map((f) => (
              <tr key={f.empleadoId}>
                <th scope="row">
                  {f.nombre}
                  <Poca f={f} />
                </th>
                {dos ? (
                  <>
                    <td><Tasa c={f.a} /></td>
                    <td><Tasa c={f.b} /></td>
                    <td><Cambio pct={f.variacionPct} dudoso={f.pocaMuestra} /></td>
                  </>
                ) : (
                  <>
                    <td>{f.a ? num(f.a.cantidad) : <span className="prod-nada">—</span>}</td>
                    <td>{f.a ? horas(f.a.minutos) : <span className="prod-nada">—</span>}</td>
                    <td><Tasa c={f.a} /></td>
                    <td><Cambio pct={f.vsEquipoPct} dudoso={f.pocaMuestra} /></td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Equipo</th>
              {dos ? (
                <>
                  <td><Tasa c={g.equipoA} /></td>
                  <td><Tasa c={g.equipoB} /></td>
                  <td><Cambio pct={variacion(g.equipoA, g.equipoB)} dudoso={poca(g.equipoA) || poca(g.equipoB)} /></td>
                </>
              ) : (
                <>
                  <td>{g.equipoA ? num(g.equipoA.cantidad) : <span className="prod-nada">—</span>}</td>
                  <td>{g.equipoA ? horas(g.equipoA.minutos) : <span className="prod-nada">—</span>}</td>
                  <td><Tasa c={g.equipoA} /></td>
                  <td />
                </>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}

type Fila = { g: GrupoComparado; f: FilaComparada }

export function csvComparada(grupos: GrupoComparado[], dos: boolean): string {
  const filas: Fila[] = grupos.flatMap((g) => g.filas.map((f) => ({ g, f })))
  const base = [
    { titulo: 'Producción', valor: ({ g }: Fila) => g.titulo },
    { titulo: 'Unidad', valor: ({ g }: Fila) => g.unidad },
    { titulo: 'Operaria', valor: ({ f }: Fila) => f.nombre },
  ]
  const cierre = { titulo: 'Poca muestra', valor: ({ f }: Fila) => (f.pocaMuestra ? 'sí' : 'no') }
  return aCSV<Fila>(
    dos
      ? [
          ...base,
          { titulo: 'Tasa A', valor: ({ f }) => valorCelda(f.a) },
          { titulo: 'Tasa B', valor: ({ f }) => valorCelda(f.b) },
          { titulo: 'Variación %', valor: ({ f }) => f.variacionPct },
          cierre,
        ]
      : [
          ...base,
          { titulo: 'Cantidad', valor: ({ f }) => (f.a ? redondear(f.a.cantidad) : null) },
          { titulo: 'Horas', valor: ({ f }) => (f.a ? redondear(f.a.minutos / 60) : null) },
          { titulo: 'Tasa', valor: ({ f }) => valorCelda(f.a) },
          { titulo: 'vs. equipo %', valor: ({ f }) => f.vsEquipoPct },
          cierre,
        ],
    filas,
  )
}

function CamposPeriodo({ id, titulo, p, onCambiar }: { id: string; titulo: string; p: Periodo; onCambiar: (p: Periodo) => void }) {
  return (
    <div className="selector-rango" role="group" aria-label={titulo}>
      <div className="campo campo-fecha">
        <label htmlFor={`${id}-desde`}>{titulo} · desde</label>
        <input id={`${id}-desde`} type="date" value={p.desde} max={p.hasta} onChange={(e) => e.target.value && onCambiar({ ...p, desde: e.target.value })} />
      </div>
      <div className="campo campo-fecha">
        <label htmlFor={`${id}-hasta`}>{titulo} · hasta</label>
        <input id={`${id}-hasta`} type="date" value={p.hasta} min={p.desde} onChange={(e) => e.target.value && onCambiar({ ...p, hasta: e.target.value })} />
      </div>
    </div>
  )
}

/** Productividad entre fechas: un período, o dos para ver la variación; operarias a elección. */
export function Comparar({
  inicial,
  alExportable,
}: {
  inicial: Periodo
  alExportable: (e: (() => ExportacionComparar) | null) => void
}) {
  const [a, setA] = useState<Periodo>(inicial)
  const [conB, setConB] = useState(false)
  const [b, setB] = useState<Periodo>(inicial)
  const [elegidas, setElegidas] = useState<string[] | null>(null) // null: todas las del período
  const [cargado, setCargado] = useState<{ desde: string; hasta: string; filas: FilaHistorial[] } | null>(null)

  const desde = conB && b.desde < a.desde ? b.desde : a.desde
  const hasta = conB && b.hasta > a.hasta ? b.hasta : a.hasta
  const invalido = a.desde > a.hasta || (conB && b.desde > b.hasta)
  const [fallo, setFallo] = useState<{ desde: string; hasta: string; texto: string } | null>(null)
  useEffect(() => {
    if (invalido) return
    let vigente = true
    setFallo(null)
    // un día más: un tramo que arranca el último día de una orden que termina al siguiente también cuenta
    // (el período lo decide el desde del tramo)
    cargarHistorial({ desde, hasta: diaSiguiente(hasta) }).then(
      (filas) => vigente && setCargado({ desde, hasta, filas }),
      (e: unknown) => vigente && setFallo({ desde, hasta, texto: mensajeError(e).texto }),
    )
    return () => {
      vigente = false
    }
  }, [desde, hasta, invalido])
  const errorCarga = !invalido && fallo?.desde === desde && fallo?.hasta === hasta ? fallo.texto : null
  const cargando = !invalido && !errorCarga && (cargado?.desde !== desde || cargado?.hasta !== hasta)
  const filas = cargado?.filas

  const periodoB = conB ? b : null
  const operarias = useMemo(() => {
    const todas = new Map<string, string>()
    if (filas) for (const g of productividadComparada(filas, a, periodoB, null)) for (const f of g.filas) todas.set(f.empleadoId, f.nombre)
    return [...todas.entries()].map(([id, nombre]) => ({ id, nombre })).sort((x, y) => x.nombre.localeCompare(y.nombre))
  }, [filas, a, periodoB])
  const grupos = useMemo(() => (filas ? productividadComparada(filas, a, periodoB, elegidas) : []), [filas, a, periodoB, elegidas])

  const marcada = (id: string) => (elegidas ? elegidas.includes(id) : true)
  const alternar = (id: string) => {
    const actuales = elegidas ?? operarias.map((o) => o.id)
    setElegidas(actuales.includes(id) ? actuales.filter((x) => x !== id) : [...actuales, id])
  }

  const listo = !invalido && !errorCarga && !cargando
  useEffect(() => {
    if (!listo) {
      alExportable(null)
      return
    }
    alExportable(() => ({
      nombre: `prodcontrol-kpis-productividad-comparar-${a.desde}_${a.hasta}${periodoB ? `_vs_${periodoB.desde}_${periodoB.hasta}` : ''}.csv`,
      contenido: csvComparada(grupos, !!periodoB),
    }))
  }, [alExportable, grupos, a, periodoB, listo])
  useEffect(() => () => alExportable(null), [alExportable])

  return (
    <div className="productividad">
      <div className="filtros">
        <CamposPeriodo id="cp-a" titulo="Período A" p={a} onCambiar={setA} />
        <label className="campo campo-check">
          <input type="checkbox" checked={conB} onChange={(e) => setConB(e.target.checked)} />
          Comparar con otro período
        </label>
        {conB && <CamposPeriodo id="cp-b" titulo="Período B" p={b} onCambiar={setB} />}
      </div>
      <fieldset className="campo prod-operarias">
        <legend>Operarias</legend>
        {operarias.length === 0 ? (
          <span className="prod-nada">Sin operarias en el período</span>
        ) : (
          operarias.map((o) => (
            <label key={o.id} className="campo-check">
              <input type="checkbox" checked={marcada(o.id)} onChange={() => alternar(o.id)} /> {o.nombre}
            </label>
          ))
        )}
      </fieldset>

      {invalido ? (
        <p className="aviso-panel" role="alert">
          La fecha desde es posterior a hasta.
        </p>
      ) : errorCarga ? (
        <p className="aviso-panel" role="alert">
          {errorCarga}
        </p>
      ) : cargando ? (
        <p className="vacio" aria-live="polite">
          Cargando…
        </p>
      ) : grupos.length === 0 ? (
        <p className="vacio" aria-live="polite">{operarias.length > 0 ? 'Elegí al menos una operaria.' : 'No hay cantidades declaradas por operaria en estas fechas.'}</p>
      ) : (
        <>
          <p className="prod-sub">
            Cantidad declarada por hora efectiva, en la misma producción.
            {conB ? ' La variación es de B contra A.' : ' «vs. equipo» compara con el promedio de todas.'} «Poca muestra»: menos de una hora medida.
          </p>
          {grupos.map((g) => (
            <Grupo key={g.clave} g={g} dos={!!periodoB} />
          ))}
        </>
      )}
    </div>
  )
}
