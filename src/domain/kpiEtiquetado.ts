// Regla de tiempos de los KPI con etiquetado (spec 2026-12-18-etiquetado §3.1–3.2).
// Por operaria, sus tramos (sin las pausas de cada orden) se cortan donde se superponen y cada sub-intervalo cae
// en UNA categoría según qué órdenes tiene abiertas. Las unidades de cada tramo se reparten entre sus sub-intervalos
// en proporción al tiempo. Solo cuentan unidades declaradas en 'u' (lo viejo en L/kg suma minutos pero no
// unidades), y la u/h se calcula sobre el tiempo de los tramos que declararon: un tramo abierto o sin declarar
// suma minutos sin bajar la tasa.
import { cantidadEfectiva, type Participacion } from './participaciones'
import { MINUTOS_MINIMOS } from './productividad'

export type Categoria = 'etiquetado' | 'envasado+etiquetado' | 'fraccionado+etiquetado' | 'envasado' | 'fraccionado'

export const CATEGORIAS: readonly Categoria[] = ['etiquetado', 'envasado+etiquetado', 'fraccionado+etiquetado', 'envasado', 'fraccionado']

type EntidadTiempos = 'fabricacion' | 'envasado' | 'fraccionado' | 'etiquetado'

/** Lo mínimo de una fila de v_historial que usa la regla. */
export type FilaTiempos = {
  entidad: EntidadTiempos
  participaciones: Participacion[]
  pausas: { desde: string; hasta: string | null }[]
}

export type TiempoCategoria = { minutos: number; unidades: number; porHora: number | null }

type Intervalo = [number, number]

// Pedazo efectivo de una participación (ya sin pausas); `tramo` identifica la participación de origen.
type Pedazo = { entidad: EntidadTiempos; ini: number; fin: number; tramo: number }

function categoriaDe(abiertas: Set<EntidadTiempos>): Categoria | null {
  const etiq = abiertas.has('etiquetado')
  if (abiertas.has('envasado')) return etiq ? 'envasado+etiquetado' : 'envasado'
  if (abiertas.has('fraccionado')) return etiq ? 'fraccionado+etiquetado' : 'fraccionado'
  return etiq ? 'etiquetado' : null
}

// [ini, fin] menos los intervalos de pausa.
function restarPausas(ini: number, fin: number, pausas: Intervalo[]): Intervalo[] {
  let partes: Intervalo[] = [[ini, fin]]
  for (const [pi, pf] of pausas) {
    partes = partes.flatMap(([a, b]): Intervalo[] => {
      if (pf <= a || pi >= b) return [[a, b]]
      const quedan: Intervalo[] = []
      if (pi > a) quedan.push([a, pi])
      if (pf < b) quedan.push([pf, b])
      return quedan
    })
  }
  return partes.filter(([a, b]) => b > a)
}

export function categoriasPorTiempo(filas: FilaTiempos[], ahora: Date = new Date()): Record<Categoria, TiempoCategoria> {
  const tAhora = ahora.getTime()
  const acum = Object.fromEntries(CATEGORIAS.map((c) => [c, { ms: 0, msDeclarados: 0, unidades: 0 }])) as Record<
    Categoria,
    { ms: number; msDeclarados: number; unidades: number }
  >

  // Pedazos por operaria; unidades y duración efectiva por participación.
  const porOperaria = new Map<string, Pedazo[]>()
  const unidades: number[] = []
  const declaro: boolean[] = []
  const duracion: number[] = []
  for (const f of filas) {
    const pausas: Intervalo[] = f.pausas.map((p) => [Date.parse(p.desde), p.hasta === null ? tAhora : Date.parse(p.hasta)])
    for (const p of f.participaciones) {
      const ini = Date.parse(p.desde)
      const fin = p.hasta === null ? tAhora : Date.parse(p.hasta)
      const partes = restarPausas(ini, fin, pausas)
      const tramo = unidades.length
      const c = cantidadEfectiva(p)
      const enU = f.entidad !== 'fabricacion' && c !== null && (p.unidad ?? 'u') === 'u'
      declaro.push(enU)
      unidades.push(enU ? (c as number) : 0)
      duracion.push(partes.reduce((s, [a, b]) => s + (b - a), 0))
      const lista = porOperaria.get(p.empleado_id) ?? []
      for (const [a, b] of partes) lista.push({ entidad: f.entidad, ini: a, fin: b, tramo })
      porOperaria.set(p.empleado_id, lista)
    }
  }

  for (const pedazos of porOperaria.values()) {
    const bordes = [...new Set(pedazos.flatMap((p) => [p.ini, p.fin]))].sort((a, b) => a - b)
    for (let i = 0; i < bordes.length - 1; i++) {
      const a = bordes[i]
      const b = bordes[i + 1]
      const abiertos = pedazos.filter((p) => p.ini <= a && p.fin >= b)
      const cat = categoriaDe(new Set(abiertos.map((p) => p.entidad)))
      if (cat === null) continue
      acum[cat].ms += b - a
      if (abiertos.some((p) => declaro[p.tramo])) acum[cat].msDeclarados += b - a
      // Un mismo tramo puede tener un solo pedazo abierto a la vez (las pausas no se solapan con lo que dejan).
      for (const p of abiertos) acum[cat].unidades += (unidades[p.tramo] * (b - a)) / duracion[p.tramo]
    }
  }

  return Object.fromEntries(
    CATEGORIAS.map((c) => {
      const minutos = acum[c].ms / 60000
      const declarados = acum[c].msDeclarados / 60000
      const u = acum[c].unidades
      return [c, { minutos, unidades: u, porHora: declarados >= MINUTOS_MINIMOS ? u / (declarados / 60) : null }]
    }),
  ) as Record<Categoria, TiempoCategoria>
}
