// Unidad de medida de un producto: los polvos se pesan (kg); líquidos y densos se miden en litros.
// `presentaciones.litros_equiv` sigue la misma regla: kg por unidad en polvos, litros en el resto.
export type UnidadMedida = 'L' | 'kg'

export function unidadDeProducto(tipo: string | null | undefined): UnidadMedida {
  return tipo === 'polvo' ? 'kg' : 'L'
}

/** Unidades de la presentación que representan los kilos declarados (fraccionado). null si no se puede saber. */
export function unidadesEstimadas(kg: number | null, peso: number | null): number | null {
  if (kg === null || peso === null || !(peso > 0)) return null
  const u = Math.round(kg / peso)
  return u > 0 ? u : null
}

const nfUnidades = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 0 })

/** « ≈ 10 u» para pegar tras «30 kg»; vacío si no se puede estimar. */
export function sufijoUnidades(kg: number | null, peso: number | null): string {
  const u = unidadesEstimadas(kg, peso)
  return u === null ? '' : ` ≈ ${nfUnidades.format(u)} u`
}
