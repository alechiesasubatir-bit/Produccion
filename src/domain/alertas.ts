import type { Database } from '../lib/database.types'

export type Alerta = Database['produccion']['Tables']['alertas']['Row']

// Activas: sin leer y sin posponer (o con el posponer vencido). Más nuevas primero.
export function separarAlertas(alertas: Alerta[], ahora: Date) {
  const t = ahora.getTime()
  const pospuesta = (a: Alerta) => !!a.pospuesta_hasta && new Date(a.pospuesta_hasta).getTime() > t
  const porFecha = (a: Alerta, b: Alerta) => b.creada.localeCompare(a.creada)
  return {
    activas: alertas.filter((a) => !a.leida && !pospuesta(a)).sort(porFecha),
    pospuestas: alertas.filter((a) => !a.leida && pospuesta(a)).sort(porFecha),
    leidas: alertas.filter((a) => a.leida).sort(porFecha),
  }
}

const ETIQUETAS: Record<string, string> = {
  exceso_9h: 'Más de 9 horas',
  desvio_estandar: 'Desvío del estándar',
  pausa_larga: 'Pausa larga',
  falta_envasado: 'Falta envasado',
  sin_operaria: 'Sin operaria',
  sin_control: 'Sin liberación',
}

/** Etiqueta legible del tipo de alerta. */
export const etiquetaTipo = (tipo: string): string => ETIQUETAS[tipo] ?? tipo
