import type { Columna, FilaFlujo } from './flujo'
import type { ResumenDia } from './flujoDia'
import { unidadDeProducto } from './unidades'

// La línea de proceso del Flujo y del Monitor: cola → tanques → envasado → fraccionado → terminadas hoy.

export type IdEstacion = 'cola' | 'tanques' | 'envasado' | 'fraccionado' | 'terminadas'
export type EtapaEstacion = 'cola' | 'fabricando' | 'envasando' | 'fraccionado' | 'terminada'
export type Subgrupo = { titulo: 'Fabricando' | 'Listas para envasar'; ordenes: FilaFlujo[] }
export type Estacion = {
  id: IdEstacion
  numero: number
  titulo: string
  etapa: EtapaEstacion
  ordenes: FilaFlujo[]
  /** Solo Tanques: los subgrupos no vacíos (fabricando, listas para envasar). */
  subgrupos: Subgrupo[] | null
  cantidad: number
  dato: string
  enMarcha: boolean
}

export const ESTACIONES: { id: IdEstacion; numero: number; titulo: string; etapa: EtapaEstacion }[] = [
  { id: 'cola', numero: 1, titulo: 'Cola', etapa: 'cola' },
  { id: 'tanques', numero: 2, titulo: 'Tanques', etapa: 'fabricando' },
  { id: 'envasado', numero: 3, titulo: 'Envasado', etapa: 'envasando' },
  { id: 'fraccionado', numero: 4, titulo: 'Fraccionado', etapa: 'fraccionado' },
  { id: 'terminadas', numero: 5, titulo: 'Terminadas hoy', etapa: 'terminada' },
]

const num = (n: number) => n.toLocaleString('es-UY')
/** «1.200 L» o «1.200 L · 300 kg»: litros y kilos nunca se suman; los kg solo si hay. */
function medidas(ordenes: FilaFlujo[]): string {
  let l = 0
  let kg = 0
  for (const o of ordenes) {
    if (unidadDeProducto(o.producto_tipo) === 'kg') kg += o.litros ?? 0
    else l += o.litros ?? 0
  }
  if (kg > 0 && l === 0) return `${num(kg)} kg`
  return kg > 0 ? `${num(l)} L · ${num(kg)} kg` : `${num(l)} L`
}
const enMarchaDe = (ordenes: FilaFlujo[]) => ordenes.filter((o) => o.corriendo).length

// `grupos` da las tarjetas (con lotes, una por lote); `conteo` (las órdenes sueltas) da los números de la
// estación. Sin `conteo` cuenta las tarjetas.
export function estacionesDe(grupos: Record<Columna, FilaFlujo[]>, dia: ResumenDia, conteo?: Record<Columna, FilaFlujo[]>): Estacion[] {
  const tarjetas = armarEstaciones(grupos, dia)
  if (!conteo) return tarjetas
  const numeros = armarEstaciones(conteo, dia)
  return tarjetas.map((e, i) => ({ ...e, cantidad: numeros[i].cantidad, dato: numeros[i].dato, enMarcha: numeros[i].enMarcha }))
}

function armarEstaciones(grupos: Record<Columna, FilaFlujo[]>, dia: ResumenDia): Estacion[] {
  const fabricando = grupos.fabricando
  const listas = grupos.para_envasar
  return ESTACIONES.map((e) => {
    let ordenes: FilaFlujo[]
    let subgrupos: Subgrupo[] | null = null
    let dato: string
    switch (e.id) {
      case 'cola':
        ordenes = grupos.cola
        dato = ordenes.length ? `${medidas(ordenes)} esperando` : 'sin órdenes'
        break
      case 'tanques':
        ordenes = [...fabricando, ...listas]
        subgrupos = [
          { titulo: 'Fabricando' as const, ordenes: fabricando },
          { titulo: 'Listas para envasar' as const, ordenes: listas },
        ].filter((s) => s.ordenes.length > 0)
        dato = `${fabricando.length} fabricando · ${listas.length} listas`
        break
      case 'envasado':
      case 'fraccionado':
        ordenes = grupos[e.id === 'envasado' ? 'envasando' : 'fraccionado']
        dato = `${enMarchaDe(ordenes)} en marcha`
        break
      case 'terminadas':
        ordenes = grupos.terminadas
        dato = `${num(dia.litros)} L${dia.kilos > 0 ? ` · ${num(dia.kilos)} kg` : ''} · ${num(dia.unidades)} u`
        break
    }
    const enMarcha = e.id !== 'cola' && e.id !== 'terminadas' && enMarchaDe(ordenes) > 0
    return { ...e, ordenes, subgrupos, cantidad: ordenes.length, dato, enMarcha }
  })
}
