// Textos y clases de cada estado de orden o tanque (los usan el chip y los nombres para el lector de pantalla).

export type Variante = { clase: string; texto: string; enCurso: boolean }

const VARIANTES: Record<string, Variante> = {
  fabricando: { clase: 'fabricando', texto: 'Fabricando', enCurso: true },
  envasando: { clase: 'envasando', texto: 'Envasando', enCurso: true },
  activo: { clase: 'envasando', texto: 'Envasando', enCurso: true },
  fraccionado: { clase: 'fraccionado', texto: 'Fraccionado', enCurso: true },
  etiquetando: { clase: 'envasando', texto: 'Etiquetando', enCurso: true },
  en_control: { clase: 'control', texto: 'En liberación', enCurso: false },
  pausada: { clase: 'pausado', texto: 'Pausado', enCurso: false },
  pausado: { clase: 'pausado', texto: 'Pausado', enCurso: false },
  env_pausado: { clase: 'pausado', texto: 'Pausado', enCurso: false },
  cola: { clase: 'cola', texto: 'En cola', enCurso: false },
  cola_env: { clase: 'cola', texto: 'En cola', enCurso: false },
  finalizada: { clase: 'terminada', texto: 'Terminada', enCurso: false },
  finalizado: { clase: 'terminada', texto: 'Terminada', enCurso: false },
  libre: { clase: 'libre', texto: 'Libre', enCurso: false },
}

function humanizar(estado: string): string {
  const texto = estado.replace(/_/g, ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Cómo se muestra un estado (clase del chip, texto y si está en curso); los desconocidos, humanizados. */
export function varianteEstado(estado: string): Variante {
  return VARIANTES[estado] ?? { clase: 'cola', texto: humanizar(estado), enCurso: false }
}
