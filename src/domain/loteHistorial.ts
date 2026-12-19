import { filtrarHistorial, type FilaHistorial, type TipoHistorial } from './historial'
import { estadoChip } from './etiquetado'
import { unidadesDeclaradas } from './participaciones'
import { unidadDeProducto } from './unidades'

// Historial por lote: la fabricación y sus envasados (o los fraccionados del mismo lote) en una sola línea.
// Los etiquetados (058) van en el lote de su origen, pero sus unidades se cuentan aparte (son las mismas
// unidades envasadas, etiquetadas después).
export type LoteHistorial = {
  clave: string
  lote: string | null
  producto: string | null
  color: string | null
  dia: string
  presentaciones: string[]
  cantidadTexto: string
  litros: number
  unidades: number
  tanque: string | null
  operarias: string
  inicio: string | null
  /** null mientras alguna parte siga abierta. */
  fin: string | null
  minEfectivos: number
  minPausa: number
  /** El de la parte más atrasada (las canceladas solo cuentan si todas lo están). */
  estado: FilaHistorial['estado']
  /** `estado` para el chip: con partes en marcha, «Envasando» si hay un envasado/fraccionado activo, si no «Etiquetando». */
  estadoChip: string
  /** Fabricación primero, después por inicio. */
  miembros: FilaHistorial[]
  /** La fabricación del lote, o la primera parte si no hay. */
  principal: FilaHistorial
}

export type ClaveLote = Exclude<keyof LoteHistorial, 'clave' | 'miembros' | 'principal' | 'color' | 'estadoChip'>

const AVANCE: Record<string, number> = {
  cola: 0, fabricando: 1, activo: 1, pausada: 2, pausado: 2, en_control: 3, para_envasar: 4, finalizada: 5, finalizado: 5, cancelada: 9, cancelado: 9,
}
const avance = (e: string) => AVANCE[e] ?? 5
const unicos = <T,>(xs: T[]) => [...new Set(xs)]
const miles = (n: number) => n.toLocaleString('es-UY')

const nombresDe = (f: FilaHistorial): string[] =>
  (f.participaciones ?? []).length > 0
    ? f.participaciones.map((p) => p.nombre)
    : [f.operaria_1_nombre, f.operaria_2_nombre].filter((n): n is string => !!n)

// Con varias partes en marcha la más atrasada sería la primera por inicio; el chip no depende de eso:
// un envasado/fraccionado activo dice «Envasando», si no, un etiquetado activo «Etiquetando».
function chipLote(ms: FilaHistorial[], atrasada: FilaHistorial): string {
  if (atrasada.estado !== 'activo') return estadoChip(atrasada.entidad, atrasada.estado)
  const envasando = ms.some((m) => (m.entidad === 'envasado' || m.entidad === 'fraccionado') && m.estado === 'activo')
  return envasando ? 'activo' : estadoChip('etiquetado', 'activo')
}

function resumir(clave: string, miembros: FilaHistorial[]): LoteHistorial {
  const ms = [...miembros].sort(
    (a, b) =>
      Number(b.entidad === 'fabricacion') - Number(a.entidad === 'fabricacion') ||
      (a.inicio ?? '￿').localeCompare(b.inicio ?? '￿') ||
      a.id.localeCompare(b.id),
  )
  const fab = ms.find((m) => m.entidad === 'fabricacion') ?? null
  const base = fab ?? ms[0]
  const fabs = ms.filter((m) => m.entidad === 'fabricacion')
  const otras = ms.filter((m) => m.entidad === 'envasado' || m.entidad === 'fraccionado')
  const etiquetados = ms.filter((m) => m.entidad === 'etiquetado')
  const litros = fabs.reduce((a, m) => a + (m.litros ?? 0), 0)
  const unidades = otras.reduce((a, m) => a + (m.cantidad ?? 0), 0)
  // lo que declararon las operarias, no lo pedido
  const etiquetadas = etiquetados.reduce((a, m) => a + unidadesDeclaradas(m.participaciones ?? []), 0)
  // El etiquetado corre en paralelo al envasado: sus minutos no se suman a los del lote (salvo que sea lo único).
  const conTiempo = etiquetados.length < ms.length ? ms.filter((m) => m.entidad !== 'etiquetado') : ms
  const partes = [
    ...(fabs.length > 0 ? [`${miles(litros)} ${unidadDeProducto(base.producto_tipo)}`] : []),
    ...(otras.length > 0 ? [`${miles(unidades)} u`] : []),
    ...(etiquetados.length > 0 ? [`${miles(etiquetadas)} u etiquetadas`] : []),
  ]
  const vivas = ms.filter((m) => avance(m.estado) < 9)
  const atrasada = (vivas.length > 0 ? vivas : ms).reduce((a, m) => (avance(m.estado) < avance(a.estado) ? m : a))
  const estado = atrasada.estado
  const inicios = ms.map((m) => m.inicio).filter((x): x is string => !!x).sort()
  const abierta = vivas.some((m) => !m.fin)
  const fines = ms.map((m) => m.fin).filter((x): x is string => !!x).sort()
  return {
    clave,
    lote: base.lote,
    producto: base.producto,
    color: base.color,
    dia: ms.map((m) => m.dia).sort()[0],
    presentaciones: unicos([...otras, ...etiquetados].map((m) => m.presentacion).filter((p): p is string => !!p)),
    cantidadTexto: partes.join(' · '),
    litros,
    unidades,
    tanque: fab?.tanque_codigo ?? null,
    operarias: unicos(ms.flatMap(nombresDe)).join(', '),
    inicio: inicios[0] ?? null,
    fin: abierta ? null : (fines[fines.length - 1] ?? null),
    minEfectivos: conTiempo.reduce((a, m) => a + (m.min_efectivos ?? 0), 0),
    minPausa: conTiempo.reduce((a, m) => a + (m.min_pausa ?? 0), 0),
    estado,
    estadoChip: chipLote(ms, atrasada),
    miembros: ms,
    principal: base,
  }
}

/** Un lote por (lote, producto); las órdenes sin lote quedan solas. Respeta el orden de llegada. */
export function agruparPorLote(filas: FilaHistorial[]): LoteHistorial[] {
  const grupos = new Map<string, FilaHistorial[]>()
  for (const f of filas) {
    const clave = f.lote?.trim() ? `lote:${f.lote.trim()}|${f.producto ?? ''}` : `${f.entidad}:${f.id}`
    const g = grupos.get(clave)
    if (g) g.push(f)
    else grupos.set(clave, [f])
  }
  return [...grupos].map(([clave, ms]) => resumir(clave, ms))
}

/** El lote queda entero si alguna de sus partes pasa los filtros. */
export function filtrarLotes(lotes: LoteHistorial[], f: { entidad?: TipoHistorial | ''; estado?: string; texto?: string }): LoteHistorial[] {
  if (!f.entidad && !f.estado && !f.texto?.trim()) return lotes
  return lotes.filter((l) => filtrarHistorial(l.miembros, f).length > 0)
}

// Orden por cualquier columna; los vacíos siempre al final.
export function ordenarLotes(lotes: LoteHistorial[], por: ClaveLote, asc: boolean): LoteHistorial[] {
  return [...lotes].sort((a, b) => {
    const plano = (v: LoteHistorial[ClaveLote]) => (Array.isArray(v) ? v.join(', ') : v)
    const x = plano(a[por])
    const y = plano(b[por])
    if (x === null || x === undefined || x === '') return y === null || y === undefined || y === '' ? 0 : 1
    if (y === null || y === undefined || y === '') return -1
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })
    return asc ? c : -c
  })
}
