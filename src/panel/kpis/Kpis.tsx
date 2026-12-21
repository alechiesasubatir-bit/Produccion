import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { aCSV, descargarCSV, type ColumnaCSV } from '../../domain/csv'
import { hoyMontevideo, rangoDe, type FilaHistorial, type Rango } from '../../domain/historial'
import { categoriasPorTiempo, CATEGORIAS, type Categoria, type TiempoCategoria } from '../../domain/kpiEtiquetado'
import { porProducto, rankingOperarias, resumenOperaciones, tiemposVsEstandar, type Estandar } from '../../domain/kpis'
import { mesesHasta, nombreMes, productividadMensual, rangoDeMeses, valorCelda, type GrupoProductividad } from '../../domain/productividad'
import { mensajeError } from '../../lib/errores'
import { cargarEstandares, cargarHistorial } from '../historial/datosHistorial'
import { SelectorRango } from '../historial/SelectorRango'
import { Contador } from '../KpisFlujo'
import { Comparar, type ExportacionComparar } from './Comparar'
import { Productividad } from './Productividad'

type Pestana = 'operaciones' | 'productos' | 'ranking' | 'tiempos' | 'productividad'

/** Cuántos meses compara la pestaña Productividad (terminando en el mes del rango elegido). */
const MESES_PRODUCTIVIDAD = 6

const PESTANAS: { id: Pestana; texto: string }[] = [
  { id: 'operaciones', texto: 'Operaciones' },
  { id: 'productos', texto: 'Productos' },
  { id: 'ranking', texto: 'Ranking' },
  { id: 'tiempos', texto: 'Tiempos vs. estándar' },
  { id: 'productividad', texto: 'Productividad' },
]

const MEDALLAS = ['🥇', '🥈', '🥉']
const num = (n: number | null) => (n === null ? '—' : n.toLocaleString('es-UY'))
const horas = (min: number) => (min / 60).toLocaleString('es-UY', { maximumFractionDigits: 1 })

// Una tabla genérica: columnas con título, celda y valor para el CSV.
type Col<T> = { titulo: string; celda: (f: T, i: number) => React.ReactNode; csv: ColumnaCSV<T>['valor'] }

function Tabla<T>({ columnas, filas, clave }: { columnas: Col<T>[]; filas: T[]; clave: (f: T) => string }) {
  if (filas.length === 0) return <p className="vacio">No hay datos en este rango.</p>
  return (
    <table className="tabla">
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c.titulo} scope="col">
              {c.titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={clave(f)}>
            {columnas.map((c) => (
              <td key={c.titulo}>{c.celda(f, i)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type Ranking = ReturnType<typeof rankingOperarias>[number]
type Producto = ReturnType<typeof porProducto>[number]
type Tiempo = ReturnType<typeof tiemposVsEstandar>[number]
type Operacion = { concepto: string; valor: number }

const COL_RANKING: Col<Ranking>[] = [
  { titulo: '#', celda: (_, i) => MEDALLAS[i] ?? i + 1, csv: () => null },
  { titulo: 'Operaria', celda: (f) => f.nombre, csv: (f) => f.nombre },
  { titulo: 'Tareas', celda: (f) => num(f.tareas), csv: (f) => f.tareas },
  { titulo: 'Unidades', celda: (f) => num(f.unidades), csv: (f) => f.unidades },
  { titulo: 'u/min', celda: (f) => num(f.unidadesPorMin), csv: (f) => f.unidadesPorMin },
  { titulo: 'Horas', celda: (f) => horas(f.minutos), csv: (f) => Math.round((f.minutos / 60) * 10) / 10 },
]
const COL_PRODUCTOS: Col<Producto>[] = [
  { titulo: 'Producto', celda: (f) => f.producto, csv: (f) => f.producto },
  { titulo: 'Presentación', celda: (f) => f.presentacion, csv: (f) => f.presentacion },
  { titulo: 'Tareas', celda: (f) => num(f.tareas), csv: (f) => f.tareas },
  { titulo: 'Unidades', celda: (f) => num(f.unidades), csv: (f) => f.unidades },
  { titulo: 'Cantidad', celda: (f) => num(f.cantidad), csv: (f) => f.cantidad },
  { titulo: 'Unidad', celda: (f) => f.unidad, csv: (f) => f.unidad },
  { titulo: 'u/min', celda: (f) => num(f.unidadesPorMin), csv: (f) => f.unidadesPorMin },
]
const claseDesvio = (d: number | null) => (d === null ? '' : d <= 0 ? 'desvio-ok' : d <= 20 ? 'desvio-medio' : 'desvio-alto')
const COL_TIEMPOS: Col<Tiempo>[] = [
  { titulo: 'Producto', celda: (f) => f.producto, csv: (f) => f.producto },
  { titulo: 'Real', celda: (f) => `${num(f.real)} ${f.unidad}/h`, csv: (f) => f.real },
  { titulo: 'Estándar', celda: (f) => (f.estandar === null ? '—' : `${num(f.estandar)} ${f.unidad}/h`), csv: (f) => f.estandar },
  { titulo: 'Unidad', celda: (f) => `${f.unidad}/h`, csv: (f) => `${f.unidad}/h` },
  {
    titulo: 'Desvío',
    celda: (f) => (f.desvioPct === null ? '—' : <span className={claseDesvio(f.desvioPct)}>{f.desvioPct} %</span>),
    csv: (f) => f.desvioPct,
  },
]
// CSV de Productividad: una fila por operaria y producción, con la tasa de cada mes.
function csvProductividad(grupos: GrupoProductividad[], meses: string[]): string {
  type Fila = { g: GrupoProductividad; f: GrupoProductividad['filas'][number] }
  const filas: Fila[] = grupos.flatMap((g) => g.filas.map((f) => ({ g, f })))
  return aCSV<Fila>(
    [
      { titulo: 'Producción', valor: ({ g }) => g.titulo },
      { titulo: 'Unidad', valor: ({ g }) => g.unidad },
      { titulo: 'Operaria', valor: ({ f }) => f.nombre },
      ...meses.map((m, i) => ({ titulo: nombreMes(m), valor: ({ f }: Fila) => valorCelda(f.meses[i]) })),
      { titulo: `Equipo ${nombreMes(meses[meses.length - 1])}`, valor: ({ g }) => valorCelda(g.equipo[meses.length - 1]) },
      { titulo: 'vs. equipo %', valor: ({ f }) => f.vsEquipoPct },
    ],
    filas,
  )
}

// Tiempo de las operarias según lo que hacían a la vez (spec etiquetado §3.1).
const NOMBRE_CATEGORIA: Record<Categoria, string> = {
  etiquetado: 'Etiquetado solo',
  'envasado+etiquetado': 'Envasado + etiquetado',
  'fraccionado+etiquetado': 'Fraccionado + etiquetado',
  envasado: 'Envasado solo',
  fraccionado: 'Fraccionado solo',
}

function TablaCategorias({ tiempos }: { tiempos: Record<Categoria, TiempoCategoria> }) {
  return (
    <section className="kpis-categorias">
      <h3 id="kpis-categorias-titulo">Tiempo por categoría</h3>
      <table className="tabla" aria-labelledby="kpis-categorias-titulo">
        <thead>
          <tr>
            <th scope="col">Categoría</th>
            <th scope="col">Horas</th>
            <th scope="col">Unidades</th>
            <th scope="col">u/h</th>
          </tr>
        </thead>
        <tbody>
          {CATEGORIAS.map((c) => {
            const t = tiempos[c]
            return (
              <tr key={c}>
                <th scope="row">{NOMBRE_CATEGORIA[c]}</th>
                <td>{horas(t.minutos)}</td>
                <td>{num(Math.round(t.unidades))}</td>
                <td>{num(t.porHora === null ? null : Math.round(t.porHora * 10) / 10)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

const COL_OPERACIONES: Col<Operacion>[] = [
  { titulo: 'Concepto', celda: (f) => f.concepto, csv: (f) => f.concepto },
  { titulo: 'Valor', celda: (f) => num(f.valor), csv: (f) => f.valor },
]

export function Kpis() {
  const [rango, setRango] = useState<Rango>(() => rangoDe('mes', hoyMontevideo()))
  const [pestana, setPestana] = useState<Pestana>('operaciones')
  const [filas, setFilas] = useState<FilaHistorial[]>([])
  const [estandares, setEstandares] = useState<Estandar[]>([])
  const [error, setError] = useState<string | null>(null)
  const [vistaProd, setVistaProd] = useState<'mes' | 'comparar'>('mes')
  const exportarComparar = useRef<(() => ExportacionComparar) | null>(null)
  const registrarExportable = useCallback((f: (() => ExportacionComparar) | null) => void (exportarComparar.current = f), [])

  useEffect(() => {
    let vigente = true
    Promise.all([cargarHistorial(rango), cargarEstandares()]).then(
      ([f, e]) => {
        if (!vigente) return
        setFilas(f)
        setEstandares(e)
        setError(null)
      },
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
  }, [rango])

  // Productividad: su propia carga, de varios meses hasta el mes del rango, solo si se abre la pestaña.
  const meses = useMemo(() => mesesHasta(rango.hasta, MESES_PRODUCTIVIDAD), [rango.hasta])
  const [filasMeses, setFilasMeses] = useState<{ meses: string[]; filas: FilaHistorial[] } | null>(null)
  useEffect(() => {
    if (pestana !== 'productividad') return
    let vigente = true
    cargarHistorial(rangoDeMeses(meses)).then(
      (f) => vigente && setFilasMeses({ meses, filas: f }),
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
  }, [pestana, meses])
  const cargandoMeses = filasMeses?.meses !== meses
  const productividad = useMemo(() => (filasMeses ? productividadMensual(filasMeses.filas, filasMeses.meses) : []), [filasMeses])

  const resumen = useMemo(() => resumenOperaciones(filas), [filas])
  // Las órdenes canceladas no cuentan tiempo (igual que en Productividad).
  const categorias = useMemo(() => categoriasPorTiempo(filas.filter((f) => f.estado !== 'cancelada' && f.estado !== 'cancelado')), [filas])
  const ranking = useMemo(() => rankingOperarias(filas), [filas])
  const productos = useMemo(() => porProducto(filas), [filas])
  const tiempos = useMemo(() => tiemposVsEstandar(filas, estandares), [filas, estandares])
  const operaciones: Operacion[] = [
    { concepto: 'Fabricaciones terminadas', valor: resumen.fabricaciones },
    { concepto: 'Envasados terminados', valor: resumen.envasados },
    { concepto: 'Fraccionados terminados', valor: resumen.fraccionados },
    { concepto: 'Litros fabricados', valor: resumen.litrosFabricados },
    { concepto: 'Kilos fabricados', valor: resumen.kilosFabricados },
    { concepto: 'Unidades envasadas', valor: resumen.unidadesEnvasadas },
    { concepto: 'Litros envasados', valor: resumen.litrosEnvasados },
    { concepto: 'Kilos envasados', valor: resumen.kilosEnvasados },
    { concepto: 'Litros fraccionados', valor: resumen.litrosFraccionados },
    { concepto: 'Kilos fraccionados', valor: resumen.kilosFraccionados },
    { concepto: 'Horas efectivas', valor: Math.round((resumen.minutosEfectivos / 60) * 10) / 10 },
    { concepto: 'Horas en pausa', valor: Math.round((resumen.minutosPausa / 60) * 10) / 10 },
    { concepto: 'Etiquetados terminados', valor: resumen.etiquetados },
    { concepto: 'Unidades etiquetadas', valor: resumen.unidadesEtiquetadas },
    { concepto: 'Horas de etiquetado', valor: Math.round((resumen.minutosEtiquetado / 60) * 10) / 10 },
  ]

  const exportar = () => {
    if (pestana === 'productividad' && vistaProd === 'comparar') {
      // sin datos listos (cargando, error o fechas mal) no se exporta nada
      const e = exportarComparar.current?.()
      if (e) descargarCSV(e.nombre, e.contenido)
      return
    }
    const nombre = `prodcontrol-kpis-${pestana}-${rango.desde}_${rango.hasta}.csv`
    const a = <T,>(cols: Col<T>[], f: T[]) => aCSV(cols.map((c) => ({ titulo: c.titulo, valor: c.csv })), f)
    const contenido =
      pestana === 'productividad'
        ? csvProductividad(productividad, filasMeses?.meses ?? meses)
        : pestana === 'ranking'
        ? a(COL_RANKING.slice(1), ranking)
        : pestana === 'productos'
          ? a(COL_PRODUCTOS, productos)
          : pestana === 'tiempos'
            ? a(COL_TIEMPOS, tiempos)
            : a(COL_OPERACIONES, operaciones)
    descargarCSV(nombre, contenido)
  }

  return (
    <div className="kpis-vista">
      <div className="vista-barra">
        <h1 className="titulo-panel">KPIs</h1>
        <button type="button" className="boton" onClick={exportar}>
          Exportar CSV
        </button>
      </div>
      <div className="filtros">
        <SelectorRango rango={rango} onCambiar={setRango} />
      </div>
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}

      <dl className="kpis kpis-grandes">
        {(
          [
            [resumen.litrosFabricados, 'litros fabricados'],
            [resumen.kilosFabricados, 'kilos fabricados'],
            [resumen.unidadesEnvasadas, 'unidades envasadas'],
            [resumen.fabricaciones + resumen.envasados + resumen.fraccionados, 'tareas terminadas'],
            [Math.round(resumen.minutosEfectivos / 60), 'horas efectivas'],
          ] as const
        ).map(([v, t]) => (
          <div key={t} className="kpi">
            <dd>
              <Contador valor={v} />
            </dd>
            <dt>{t}</dt>
          </div>
        ))}
      </dl>

      <nav className="segmentos" aria-label="Indicadores">
        {PESTANAS.map((p) => (
          <button key={p.id} type="button" className="segmento" aria-pressed={pestana === p.id} onClick={() => setPestana(p.id)}>
            {p.texto}
          </button>
        ))}
      </nav>

      {pestana === 'operaciones' && (
        <>
          <Tabla columnas={COL_OPERACIONES} filas={operaciones} clave={(f) => f.concepto} />
          <TablaCategorias tiempos={categorias} />
        </>
      )}
      {pestana === 'productos' && <Tabla columnas={COL_PRODUCTOS} filas={productos} clave={(f) => `${f.producto}|${f.presentacion}|${f.unidad}`} />}
      {pestana === 'ranking' && <Tabla columnas={COL_RANKING} filas={ranking} clave={(f) => f.nombre} />}
      {pestana === 'tiempos' && <Tabla columnas={COL_TIEMPOS} filas={tiempos} clave={(f) => f.producto} />}
      {pestana === 'productividad' && (
        <nav className="segmentos" aria-label="Vista de productividad">
          <button type="button" className="segmento" aria-pressed={vistaProd === 'mes'} onClick={() => setVistaProd('mes')}>
            Mes a mes
          </button>
          <button type="button" className="segmento" aria-pressed={vistaProd === 'comparar'} onClick={() => setVistaProd('comparar')}>
            Comparar
          </button>
        </nav>
      )}
      {pestana === 'productividad' && vistaProd === 'comparar' && (
        <Comparar inicial={rango} alExportable={registrarExportable} />
      )}
      {pestana === 'productividad' && vistaProd === 'mes' && <Productividad grupos={productividad} meses={filasMeses?.meses ?? meses} cargando={cargandoMeses} />}
    </div>
  )
}
