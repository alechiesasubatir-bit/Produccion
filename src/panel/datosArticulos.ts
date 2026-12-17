import type { Articulo, Consumible, RenglonSM } from '../domain/sobranteMerma'
import { db, fetchAll } from '../lib/supabase'

// Artículos, consumibles y renglones de sobrante/merma (042). La planta lee artículos y consumibles;
// los renglones solo el panel y la encargada.

export const listarArticulos = (): Promise<Articulo[]> =>
  fetchAll<Articulo>((from, to) =>
    db
      .from('articulos')
      .select('codigo, descripcion, producto_base, presentacion, contenido, activo')
      .order('descripcion')
      .order('codigo')
      .range(from, to),
  ).then((xs) => xs.map((a) => ({ ...a, contenido: a.contenido == null ? null : Number(a.contenido) })))

/** Presentaciones activas, para elegir la de un artículo que no la tiene. */
export type PresentacionCargada = { nombre: string; litros_equiv: number }
export async function listarPresentaciones(): Promise<PresentacionCargada[]> {
  const { data, error } = await db.from('presentaciones').select('nombre, litros_equiv').eq('activo', true).order('litros_equiv').order('nombre')
  if (error) throw error
  return (data ?? []).map((p) => ({ nombre: p.nombre, litros_equiv: Number(p.litros_equiv) }))
}

export async function consumiblesDe(codigo: string): Promise<Consumible[]> {
  const { data, error } = await db
    .from('articulo_consumibles')
    .select('codigo, descripcion, cantidad')
    .eq('articulo_codigo', codigo)
    .order('orden')
  if (error) throw error
  return (data ?? []).map((c) => ({ ...c, cantidad: Number(c.cantidad) }))
}

export async function codigosConConsumibles(): Promise<Set<string>> {
  const filas = await fetchAll<{ articulo_codigo: string }>((from, to) =>
    db.from('articulo_consumibles').select('articulo_codigo').range(from, to),
  )
  return new Set(filas.map((f) => f.articulo_codigo))
}

/** Código de artículo de la orden (envasados/fraccionados.codigo). */
export async function codigoDeOrden(entidad: 'envasado' | 'fraccionado', id: string): Promise<string | null> {
  const tabla = entidad === 'envasado' ? 'envasados' : 'fraccionados'
  const { data, error } = await db.from(tabla).select('codigo').eq('id', id).maybeSingle()
  if (error) throw error
  return (data as { codigo: string | null } | null)?.codigo ?? null
}

export async function renglonesDe(entidad: 'envasado' | 'fraccionado', id: string): Promise<RenglonSM[]> {
  const { data, error } = await db
    .from('sobrantes_mermas')
    .select('*, declaraciones_macrosoft(declarado_at)')
    .eq('entidad', entidad)
    .eq('entidad_id', id)
    .order('cargado_at')
  if (error) throw error
  // la fecha de la declaración (050) viene anidada; la encargada no la lee (RLS) y queda null
  type Fila = RenglonSM & { declaraciones_macrosoft?: { declarado_at: string } | null }
  return ((data ?? []) as unknown as Fila[]).map(({ declaraciones_macrosoft: d, ...r }) => ({ ...r, declarado_at: d?.declarado_at ?? null }))
}

/** Renglones de varias órdenes (Historial y comprobante), en tandas de 100 ids. */
export async function renglonesDeOrdenes(ids: string[]): Promise<RenglonSM[]> {
  const r: RenglonSM[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const tanda = ids.slice(i, i + 100)
    const filas = await fetchAll<RenglonSM>((from, to) =>
      db.from('sobrantes_mermas').select('*').in('entidad_id', tanda).order('cargado_at').range(from, to) as never,
    )
    r.push(...filas)
  }
  return r
}
