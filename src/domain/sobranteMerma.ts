import { normalizar } from './historial'

// Sobrante y merma de envasado/fraccionado (042): artículos del sistema de stock, sus consumibles y los
// renglones cargados en cada orden (con la copia de los consumibles al momento de cargarlos).

export type Articulo = {
  codigo: string
  descripcion: string
  producto_base: string | null
  presentacion: string | null
  contenido: number | null
  activo: boolean
}

export type Consumible = { codigo: string; descripcion: string; cantidad: number }

export type ConsumibleCopia = { codigo: string; descripcion: string; por_unidad: number; total: number }

export type TipoSM = 'sobrante' | 'merma'

export type RenglonSM = {
  id: string
  entidad: 'envasado' | 'fraccionado'
  entidad_id: string
  tipo: TipoSM
  articulo_codigo: string
  descripcion: string
  unidades: number
  consumibles: ConsumibleCopia[] | null
  cargado_at: string
  cargado_por: string | null
  cargado_empleado: string | null
  /** Declarado a Macrosoft (050); la fecha solo la ve el panel. */
  declaracion_id?: string | null
  declarado_at?: string | null
}

/** «Pino Silvestre x 5 L · lote 18015»: lo que se muestra arriba de la carga. */
export function tituloOrden(o: { descripcion?: string | null; producto?: string | null; presentacion?: string | null; lote?: string | null }): string {
  const nombre = o.descripcion ?? [o.producto, o.presentacion].filter(Boolean).join(' ')
  return [nombre, o.lote && `lote ${o.lote}`].filter(Boolean).join(' · ')
}

/** El artículo de la orden y, después, las presentaciones más chicas del mismo producto (de mayor a menor). */
export function sugerirArticulos(articulos: Articulo[], codigoOrden: string | null): Articulo[] {
  const orden = codigoOrden ? articulos.find((a) => a.codigo === codigoOrden) : undefined
  if (!orden) return []
  const tope = orden.contenido
  const chicas = articulos
    .filter(
      (a) =>
        a.codigo !== orden.codigo &&
        a.activo &&
        a.producto_base != null &&
        a.producto_base === orden.producto_base &&
        a.contenido != null &&
        (tope == null || a.contenido < tope),
    )
    .sort((a, b) => (b.contenido ?? 0) - (a.contenido ?? 0))
  return [orden, ...chicas]
}

/** Búsqueda libre por código o descripción (activos, máximo 20). */
export function buscarArticulos(articulos: Articulo[], texto: string): Articulo[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return []
  const r: Articulo[] = []
  for (const a of articulos) {
    if (!a.activo) continue
    const heno = `${normalizar(a.codigo)} ${normalizar(a.descripcion)}`
    if (palabras.every((p) => heno.includes(p))) r.push(a)
    if (r.length === 20) break
  }
  return r
}

const ETIQUETA: Record<TipoSM, string> = { sobrante: 'Sobrante', merma: 'Merma' }

/** «Sobrante N u · Merma M u» (omite el lado en 0; null si no hay renglones). */
export function resumenLote(renglones: RenglonSM[]): string | null {
  const partes = (['sobrante', 'merma'] as const)
    .map((t) => [t, renglones.filter((r) => r.tipo === t).reduce((s, r) => s + r.unidades, 0)] as const)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${ETIQUETA[t]} ${n} u`)
  return partes.length ? partes.join(' · ') : null
}

/** Consumibles totales por tipo y código (sobrante primero), para el stock. */
export function totalesConsumibles(
  renglones: RenglonSM[],
): { tipo: TipoSM; codigo: string; descripcion: string; cantidad: number }[] {
  const m = new Map<string, { tipo: TipoSM; codigo: string; descripcion: string; cantidad: number }>()
  for (const r of renglones)
    for (const c of r.consumibles ?? []) {
      const k = `${r.tipo}|${c.codigo}`
      const prev = m.get(k)
      if (prev) prev.cantidad += Number(c.total)
      else m.set(k, { tipo: r.tipo, codigo: c.codigo, descripcion: c.descripcion, cantidad: Number(c.total) })
    }
  const orden = { sobrante: 0, merma: 1 }
  return [...m.values()].sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.codigo.localeCompare(b.codigo))
}

/** Renglones cargados cuando el artículo todavía no tenía consumibles. */
export const faltanConsumibles = (renglones: RenglonSM[]): RenglonSM[] => renglones.filter((r) => r.consumibles === null)

/** Lo que falta declarar al finalizar (045): accion() devuelve DIFERENCIA_SIN_DECLARAR con este detalle. */
export type Diferencia = { tipo: TipoSM; litros: number; unidad: 'L' | 'kg' }

export function leerDiferencia(detalle: string | null | undefined): Diferencia | null {
  if (!detalle) return null
  try {
    const d = JSON.parse(detalle) as Partial<Diferencia>
    if ((d.tipo !== 'sobrante' && d.tipo !== 'merma') || typeof d.litros !== 'number' || !(d.litros > 0)) return null
    return { tipo: d.tipo, litros: d.litros, unidad: d.unidad === 'kg' ? 'kg' : 'L' }
  } catch {
    return null
  }
}

export const textoDiferencia = (d: Diferencia): string =>
  `Lo declarado no coincide con el PDF: faltan declarar ${d.litros.toLocaleString('es-UY', { maximumFractionDigits: 3 })} ${d.unidad} como ${d.tipo}.`
