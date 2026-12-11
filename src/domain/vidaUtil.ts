// Plazo de vida útil de un producto, como lo escribe la encargada en Configuración → Vencimientos.
export type MesesParseados = { ok: true; meses: number | null } | { ok: false; error: string }

const ERROR = 'Entero de 1 a 120 meses (vacío = manual).'

/** '' → sin plazo (null); entero 1–120 → meses; cualquier otra cosa → error. */
export function parsearMeses(texto: string): MesesParseados {
  const t = texto.trim()
  if (t === '') return { ok: true, meses: null }
  if (!/^\d+$/.test(t)) return { ok: false, error: ERROR }
  const n = Number(t)
  return n >= 1 && n <= 120 ? { ok: true, meses: n } : { ok: false, error: ERROR }
}

/** YYYY-MM-DD → dd/mm/aaaa (la fecha tal cual, sin pasar por zona horaria). */
export const fechaVence = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`
