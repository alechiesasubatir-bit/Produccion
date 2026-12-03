// Una materia prima de la fórmula está completa con lote y pesado. Las MP sin lote (agua
// desionizada, agua de OSE: produccion.mp_sin_lote, migración 024) solo necesitan pesado.
export function mpCompleta(m: { lote: string | null; pesado: boolean; sin_lote: boolean }): boolean {
  return (m.sin_lote || (m.lote ?? '').trim() !== '') && m.pesado
}
