import { horaMontevideo } from '../lib/hora'
import type { OperariaEnOrden } from './participaciones'

// Pallet abierto (078): junta lo que agrega cada operaria hasta que se cierra y pasa a ser un pallet más.
export type Aporte = { id: string; empleado_id: string; unidades: number; creado_at: string }
export type PalletAbierto = {
  id: string
  entidad_id: string
  abierto_at: string
  /** null mientras está abierto; al cerrarlo, el pallet que se creó. */
  pallet_id: string | null
  aportes: Aporte[]
}
export type PalletDeOperaria = { id: string; empleado_id: string | null; participacion_id: string | null; unidades: number }

export const totalAbierto = (p: PalletAbierto): number => p.aportes.reduce((a, x) => a + x.unidades, 0)

export type ResumenOperaria = {
  empleado_id: string
  nombre: string
  /** Unidades suyas en pallets cerrados. */
  cerradas: number
  /** Unidades suyas en pallets abiertos. */
  abiertas: number
  /** Lo declarado que no está en ningún pallet (de antes de la 078). */
  sinPallet: number
  /** Desde cuándo no carga nada, si ya pasó el margen; null si cargó (o entró) hace poco. */
  sinCargarDesde: string | null
}

/** Minutos sin cargar a partir de los cuales el resumen lo avisa. */
const MARGEN_SIN_CARGAR_MIN = 10

// Lo cargado por cada operaria, para mirar antes de pausar, finalizar o sacar (no se escribe nada ahí).
// Un pallet cerrado que viene de uno abierto se cuenta por sus aportes; los demás, por su dueña (075).
export function resumenOperarias({
  operarias,
  pallets,
  abiertos,
  declarado,
  ahora,
  enCurso = true,
}: {
  operarias: OperariaEnOrden[]
  pallets: PalletDeOperaria[]
  abiertos: PalletAbierto[]
  /** Lo declarado por cada una en tramos cerrados (pallets incluidos). */
  declarado: Record<string, number>
  ahora: number
  /** false: en una orden pausada nadie está trabajando, no se marca a quien «no cargó». */
  enCurso?: boolean
}): ResumenOperaria[] {
  const deAportes = new Set(abiertos.map((a) => a.pallet_id))
  return operarias.map((o) => {
    const suyos = (cerrado: boolean) =>
      abiertos
        .filter((a) => (a.pallet_id !== null) === cerrado)
        .flatMap((a) => a.aportes)
        .reduce((s, x) => s + (x.empleado_id === o.empleado_id ? x.unidades : 0), 0)
    const propios = pallets
      .filter((p) => p.empleado_id === o.empleado_id && p.participacion_id !== null && !deAportes.has(p.id))
      .reduce((s, p) => s + p.unidades, 0)
    const cerradas = propios + suyos(true)
    const abiertas = suyos(false)
    return {
      empleado_id: o.empleado_id,
      nombre: o.nombre,
      cerradas,
      abiertas,
      sinPallet: Math.max(0, (declarado[o.empleado_id] ?? 0) - cerradas - abiertas),
      sinCargarDesde: enCurso && ahora - Date.parse(o.desde) > MARGEN_SIN_CARGAR_MIN * 60_000 ? o.desde : null,
    }
  })
}

const u = (n: number) => `${n.toLocaleString('es-UY')} u`

export function textoResumen(r: ResumenOperaria): string {
  const partes = [
    ...(r.cerradas > 0 ? [`${u(r.cerradas)} cerradas`] : []),
    ...(r.abiertas > 0 ? [`${u(r.abiertas)} en pallet abierto`] : []),
    ...(r.sinPallet > 0 ? [`${u(r.sinPallet)} sin pallet`] : []),
    ...(r.sinCargarDesde ? [`sin cargar nada desde las ${horaMontevideo(Date.parse(r.sinCargarDesde))}`] : []),
  ]
  return partes.join(' · ') || 'todavía sin unidades'
}
