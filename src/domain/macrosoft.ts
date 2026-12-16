import type { ColumnaCSV } from './csv'
import { normalizar } from './historial'
import type { TipoSM } from './sobranteMerma'

// Historial › «Merma / Sobrante»: los filtros de arriba (Tipo y Buscar) y el Excel de lo pendiente que se ve.

export type FiltroSM = { tipo: TipoSM | ''; texto: string }

type Pendiente = {
  tipo: TipoSM
  articulo_codigo: string
  descripcion: string
  unidades: number
  cargado_at: string
  orden: { tipo: string; lote: string | null; titulo: string }
}

type Declaracion = { tipo: TipoSM; archivo: string; declarado_email: string | null; contenido: string }

// todas las palabras tienen que aparecer (en cualquier orden), sin importar tildes ni mayúsculas
const coincide = (campos: (string | null | undefined)[], texto: string) => {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return true
  const todo = normalizar(campos.filter(Boolean).join(' '))
  return palabras.every((p) => todo.includes(p))
}

/** Lo pendiente: por tipo y por código, descripción, lote, producto u orden (Envasado / Fraccionado). */
export const filtrarPendientesSM = <T extends Pendiente>(filas: T[], f: FiltroSM): T[] =>
  filas.filter(
    (r) =>
      (f.tipo === '' || r.tipo === f.tipo) &&
      coincide([r.articulo_codigo, r.descripcion, r.orden.lote, r.orden.titulo, r.orden.tipo], f.texto),
  )

/** Lo declarado: por tipo y por archivo, quién declaró o un código de los renglones del TXT. */
export const filtrarDeclaracionesSM = <T extends Declaracion>(filas: T[], f: FiltroSM): T[] =>
  filas.filter((d) => (f.tipo === '' || d.tipo === f.tipo) && coincide([d.archivo, d.declarado_email, d.contenido], f.texto))

const dia = (iso: string) =>
  new Date(iso).toLocaleDateString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', year: 'numeric' })

/** Columnas del Excel de lo pendiente: un renglón por fila, las unidades como número. */
export const COLUMNAS_EXCEL_SM: ColumnaCSV<Pendiente>[] = [
  { titulo: 'Cargado', valor: (r) => dia(r.cargado_at) },
  { titulo: 'Tipo', valor: (r) => (r.tipo === 'merma' ? 'Merma' : 'Sobrante') },
  { titulo: 'Orden', valor: (r) => r.orden.tipo },
  { titulo: 'Lote', valor: (r) => r.orden.lote },
  { titulo: 'Producto', valor: (r) => r.orden.titulo },
  { titulo: 'Código', valor: (r) => r.articulo_codigo },
  { titulo: 'Descripción', valor: (r) => r.descripcion },
  { titulo: 'Unidades', valor: (r) => r.unidades },
]
