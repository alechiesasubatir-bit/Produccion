// Quiénes estaban en la orden cuando se declaró un pallet: las operarias con un tramo abierto en ese
// momento (desde <= declarado < hasta). Sus cantidades declaradas son las que corresponden a ese pallet.
export type TramoNombre = { nombre: string; desde: string; hasta: string | null }

export function quienesAl(tramos: TramoNombre[], iso: string): string[] {
  const t = Date.parse(iso)
  const nombres = tramos.filter((r) => Date.parse(r.desde) <= t && (r.hasta === null || Date.parse(r.hasta) > t)).map((r) => r.nombre)
  return [...new Set(nombres)].sort((a, b) => a.localeCompare(b, 'es'))
}

/** «Envasando: Ana y Laura» / «Fraccionando: …»; sin nadie, «Sin operaria en la orden». */
export function textoQuienes(entidad: 'envasado' | 'fraccionado', nombres: string[]): string {
  if (nombres.length === 0) return 'Sin operaria en la orden'
  const lista = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
  return `${entidad === 'fraccionado' ? 'Fraccionando' : 'Envasando'}: ${lista}`
}
