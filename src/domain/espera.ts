import type { Asignada } from './flujo'

/** Texto del chip «Espera a…» de una orden con operarias asignadas; `lista` si alguna ya está libre para iniciar. */
export function textoEspera(asignadas: Asignada[] | null): { texto: string; lista: boolean } | null {
  if (!asignadas || asignadas.length === 0) return null
  const ocupadas = asignadas.filter((a) => a.ocupada_en)
  const libres = asignadas.filter((a) => !a.ocupada_en)
  const de = (a: Asignada) => `${a.nombre} (en ${a.ocupada_en})`
  if (libres.length === 0) return { texto: `Espera a: ${ocupadas.map(de).join(', ')}`, lista: false }
  const libre = `Lista: ${libres.map((a) => a.nombre).join(', ')} libre${libres.length > 1 ? 's' : ''}`
  return { texto: ocupadas.length > 0 ? `${libre} · espera a ${ocupadas.map(de).join(', ')}` : libre, lista: true }
}
