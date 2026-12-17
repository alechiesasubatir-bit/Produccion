import type { Columna, FilaFlujo } from './flujo'
import type { ResumenDia } from './flujoDia'
import { unidadDeProducto } from './unidades'

// La línea de proceso del Flujo y del Monitor: cola → tanques → envasado → fraccionado → terminadas hoy.

export type IdEstacion = 'cola' | 'tanques' | 'envasado' | 'fraccionado' | 'terminadas'
export type EtapaEstacion = 'cola' | 'fabricando' | 'envasando' | 'fraccionado' | 'terminada'
export type Estacion = {
  id: IdEstacion
  numero: number
  titulo: string
  etapa: EtapaEstacion
  ordenes: FilaFlujo[]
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

/** Fabricación terminada que se está envasando: su tanque va en Envasado con sus envasados adentro. */
export const tanqueParaEnvasar = (f: FilaFlujo) => f.entidad === 'fabricacion' && f.estado === 'para_envasar'

function armarEstaciones(grupos: Record<Columna, FilaFlujo[]>, dia: ResumenDia): Estacion[] {
  const fabricando = grupos.fabricando
  // Envasado: primero los tanques listos (cada uno lleva sus envasados), después los envasados sueltos
  // (los de una fabricación que todavía no terminó y los que no se absorben en un tanque).
  const tanquesListos = grupos.para_envasar.filter(tanqueParaEnvasar)
  const enTanque = new Set(tanquesListos.map((f) => f.id))
  const envasados = [...grupos.envasando, ...grupos.para_envasar.filter((f) => !tanqueParaEnvasar(f))]
  const sueltos = envasados.filter((f) => !(f.fabricacion_id && enTanque.has(f.fabricacion_id)))
  return ESTACIONES.map((e) => {
    let ordenes: FilaFlujo[]
    let dato: string
    switch (e.id) {
      case 'cola':
        ordenes = grupos.cola
        dato = ordenes.length ? `${medidas(ordenes)} esperando` : 'sin órdenes'
        break
      case 'tanques':
        ordenes = fabricando
        dato = `${fabricando.length} fabricando`
        break
      case 'envasado':
        ordenes = [...tanquesListos, ...sueltos]
        // en marcha cuenta también los envasados que van dentro de un tanque
        dato = `${tanquesListos.length} ${tanquesListos.length === 1 ? 'tanque' : 'tanques'} · ${enMarchaDe(envasados)} en marcha`
        break
      case 'fraccionado':
        ordenes = grupos.fraccionado
        dato = `${enMarchaDe(ordenes)} en marcha`
        break
      case 'terminadas':
        ordenes = grupos.terminadas
        dato = `${num(dia.litros)} L${dia.kilos > 0 ? ` · ${num(dia.kilos)} kg` : ''} · ${num(dia.unidades)} u`
        break
    }
    const enMarcha = e.id !== 'cola' && e.id !== 'terminadas' && enMarchaDe(e.id === 'envasado' ? envasados : ordenes) > 0
    return { ...e, ordenes, cantidad: ordenes.length, dato, enMarcha }
  })
}
