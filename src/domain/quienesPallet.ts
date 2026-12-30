// De quién es un pallet (075): sus unidades suman a lo hecho por esa operaria. Con una sola trabajando
// es de ella; con varias se elige entre ellas; sin nadie trabajando, entre las que pasaron por la orden.
export type TramoNombre = { empleado_id: string; nombre: string; desde: string; hasta: string | null }
export type Candidata = { empleado_id: string; nombre: string }

const unicas = (ts: TramoNombre[]): Candidata[] => {
  const m = new Map<string, string>()
  for (const t of ts) m.set(t.empleado_id, t.nombre)
  return [...m].map(([empleado_id, nombre]) => ({ empleado_id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * De quién puede ser lo que se carga en un pallet (078): las que trabajan ahora y, aparte, las que ya salieron
 * (se puede cargar después). `porDefecto`: la única que trabaja o, sin nadie trabajando, la única que pasó.
 */
export function opcionesDuena(tramos: TramoNombre[]): { trabajando: Candidata[]; otras: Candidata[]; porDefecto: string | null } {
  const trabajando = unicas(tramos.filter((t) => t.hasta === null))
  const ids = new Set(trabajando.map((c) => c.empleado_id))
  const otras = unicas(tramos).filter((c) => !ids.has(c.empleado_id))
  const candidatas = trabajando.length ? trabajando : otras
  return { trabajando, otras, porDefecto: candidatas.length === 1 ? candidatas[0].empleado_id : null }
}

/** Las que pasaron por la orden (para adjudicar un pallet anterior a la 075). */
export const pasaronPorLaOrden = (tramos: TramoNombre[]): Candidata[] => unicas(tramos)

/** Quiénes estaban trabajando cuando se declaró un pallet (desde <= declarado < hasta). */
export function quienesAl(tramos: TramoNombre[], iso: string): string[] {
  const t = Date.parse(iso)
  return unicas(tramos.filter((r) => Date.parse(r.desde) <= t && (r.hasta === null || Date.parse(r.hasta) > t))).map((c) => c.nombre)
}

/** «Ana», «Ana y Laura», «Ana, Laura y Marta». */
export function listaNombres(nombres: string[]): string {
  return nombres.length <= 1 ? (nombres[0] ?? '') : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/** Unidades en pallets de cada operaria (solo los que suman a lo hecho: con tramo, 075). */
export function enPalletsPorOperaria(pallets: { empleado_id: string | null; participacion_id: string | null; unidades: number }[]): Record<string, number> {
  const r: Record<string, number> = {}
  for (const p of pallets) if (p.empleado_id && p.participacion_id) r[p.empleado_id] = (r[p.empleado_id] ?? 0) + p.unidades
  return r
}
