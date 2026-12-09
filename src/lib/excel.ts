import type { SheetData } from 'write-excel-file/browser'

/** Baja la hoja como .xlsx. La librería se carga recién al exportar. */
export async function descargarExcel(nombre: string, hoja: SheetData): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(hoja).toFile(nombre)
}
