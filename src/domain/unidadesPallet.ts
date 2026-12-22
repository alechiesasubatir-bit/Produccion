// Unidades de un pallet (039): entero positivo que entra en la base (int de Postgres); si no, null.
export const unidadesPallet = (t: string): number | null =>
  /^\d+$/.test(t.trim()) && Number(t) > 0 && Number(t) <= 2_147_483_647 ? Number(t) : null
