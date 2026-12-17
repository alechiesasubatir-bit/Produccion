export type EventoRecorrido = {
  at: string
  accion: string
  /** Quien hizo el evento (operaria que lo disparó, o «Encargada»). */
  quien: string
  entidad: string
  /** Operaria a la que se refiere el evento, si es otra persona que `quien`. */
  sujeto?: string | null
  /** Usuario del panel que lo hizo (encargada), si se pudo resolver. */
  usuario?: string | null
  datos?: unknown
}

const nf = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 2 })
const fechaAr = (iso: string) => iso.split('-').reverse().join('/')

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const cant = (n: unknown, unidad: unknown) => (typeof n === 'number' ? `${nf.format(n)}${typeof unidad === 'string' ? ` ${unidad}` : ''}` : null)

/** Texto de los eventos de operarias; null si es un evento común (se arma con verbo y autor). */
export function textoEventoOperaria(e: EventoRecorrido): string | null {
  const d = obj(e.datos)
  if (d.pausa_general) {
    if (e.accion === 'pausar') return 'Pausa general'
    if (e.accion === 'reanudar') return 'Arranque'
    if (e.accion === 'sumarse') return `${e.quien} se sumó en el arranque`
    if (e.accion === 'salir') {
      const c = cant(d.cantidad, d.unidad)
      return `${e.quien} salió por la pausa general${c ? ` (${c})` : ''}`
    }
  }
  if (e.accion === 'sumarse') return `${e.quien} se sumó`
  if (e.accion === 'salir') {
    const c = cant(d.cantidad, d.unidad)
    return c ? `${e.quien} salió (${c})` : `${e.quien} salió`
  }
  if (e.accion === 'corregir') {
    const antes = typeof d.antes === 'number' ? nf.format(d.antes) : '—'
    const despues = cant(d.despues, d.unidad) ?? '—'
    return `${e.usuario || 'La encargada'} corrigió a ${e.sujeto ?? 'la operaria'}: ${antes} → ${despues}`
  }
  // control: desde la tablet lo firma la operaria (025); desde el panel, el usuario
  const firma = e.quien !== 'Encargada' ? e.quien : e.usuario || 'La encargada'
  if (e.accion === 'aprobar') return `${firma} aprobó los parámetros de liberación`
  if (e.accion === 'rechazar') {
    const motivo = typeof d.motivo === 'string' ? d.motivo.trim() : ''
    return `${firma} rechazó los parámetros de liberación${motivo ? `: ${motivo}` : ''}`
  }
  // asignar_tanque (029): {tanque: {antes, despues}} con los códigos
  const tq = obj(d.tanque)
  if (e.accion === 'editar' && ('antes' in tq || 'despues' in tq)) {
    const quien = e.usuario || 'El administrador'
    const antes = typeof tq.antes === 'string' ? tq.antes : null
    const despues = typeof tq.despues === 'string' ? tq.despues : null
    if (despues && antes) return `${quien} cambió el tanque de ${antes} a ${despues}`
    if (despues) return `${quien} asignó el tanque ${despues}`
    return `${quien} sacó el tanque${antes ? ` ${antes}` : ''}`
  }
  // sobrante / merma (042, 050): cargar, corregir, borrar y declarar a Macrosoft
  const sm = obj(d.sobrante_merma)
  const dm = obj(d.declarado_macrosoft)
  if (e.accion === 'editar' && (sm.tipo === 'merma' || sm.tipo === 'sobrante')) {
    const tipo = sm.tipo
    const cual = tipo === 'merma' ? 'la merma' : 'el sobrante'
    const art = typeof sm.articulo === 'string' ? ` de ${sm.articulo}` : ''
    if (typeof sm.renglones === 'number') {
      const n = `${sm.renglones} ${sm.renglones === 1 ? 'artículo' : 'artículos'}`
      return e.quien !== 'Encargada' ? `${e.quien} cargó ${tipo} (${n})` : `${e.usuario || 'La encargada'} cargó ${tipo} (${n})`
    }
    const quien = e.usuario || 'El administrador'
    const antes = typeof sm.antes === 'number' ? `${nf.format(sm.antes)} u` : '—'
    if (sm.despues === null) return `${quien} borró ${cual}${art} (${antes})`
    if (typeof sm.despues === 'number') return `${quien} corrigió ${cual}${art}: ${antes} → ${nf.format(sm.despues)} u`
  }
  if (e.accion === 'editar' && (dm.tipo === 'merma' || dm.tipo === 'sobrante')) {
    const n = typeof dm.renglones === 'number' ? ` (${dm.renglones} ${dm.renglones === 1 ? 'renglón' : 'renglones'})` : ''
    return `${e.usuario || 'El administrador'} declaró ${dm.tipo === 'merma' ? 'la merma' : 'el sobrante'} a Macrosoft${n}`
  }
  const venc = obj(d.vencimiento)
  // puesto por accion() al iniciar, según la vida útil del producto (023)
  if (e.accion === 'editar' && d.auto === true && typeof venc.despues === 'string') {
    const meses = typeof d.meses === 'number' ? ` (${d.meses} ${d.meses === 1 ? 'mes' : 'meses'})` : ''
    return `Vencimiento automático: ${fechaAr(venc.despues)}${meses}`
  }
  if (e.accion === 'editar' && typeof venc.despues === 'string') {
    const quien = e.quien !== 'Encargada' ? e.quien : e.usuario || 'La encargada'
    return `${quien} cambió el vencimiento a ${fechaAr(venc.despues)}`
  }
  return null
}

const VERBOS: Record<string, string> = {
  crear: 'creó',
  iniciar: 'inició',
  pausar: 'pausó',
  reanudar: 'reanudó',
  finalizar: 'finalizó',
  cancelar: 'canceló',
  editar: 'editó',
}

/** Texto de cualquier evento del recorrido: «Laura Paz inició», «Encargada pausó el envasado». */
export function textoEvento(e: EventoRecorrido): string {
  const propio = textoEventoOperaria(e)
  if (propio) return propio
  const verbo = VERBOS[e.accion] ?? e.accion
  return `${e.quien} ${verbo}${e.entidad === 'envasado' ? ' el envasado' : ''}`
}
