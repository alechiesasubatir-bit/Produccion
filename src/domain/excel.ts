import type { Cell, SheetData } from 'write-excel-file/browser'
import type { ColumnaCSV } from './csv'

// La misma definición de columnas que el CSV, como hoja de Excel: los números quedan como números
// (se pueden sumar), los textos como texto (el lote «018015» no pierde el cero) y el encabezado en negrita.
export function aHojaExcel<T>(columnas: ColumnaCSV<T>[], filas: T[]): SheetData {
  const celda = (v: string | number | null | undefined): Cell =>
    v === null || v === undefined || v === '' ? null : typeof v === 'number' ? { type: Number, value: v } : { type: String, value: v }
  return [columnas.map((c) => ({ value: c.titulo, fontWeight: 'bold' as const })), ...filas.map((f) => columnas.map((c) => celda(c.valor(f))))]
}
