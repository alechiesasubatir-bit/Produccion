import { textoEspera } from '../domain/espera'
import type { Asignada } from '../domain/flujo'

/** «Espera a…» / «Lista: …»: la orden (en cola o ya iniciada) con operarias asignadas que quizá siguen ocupadas. */
export function ChipEspera({ asignadas }: { asignadas: Asignada[] | null }) {
  const e = textoEspera(asignadas)
  return e && <span className={`chip-espera${e.lista ? ' lista' : ''}`}>{e.texto}</span>
}
