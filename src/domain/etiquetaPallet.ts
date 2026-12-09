// Etiqueta de un pallet (039): qué va impreso. El PDF lo arma panel/etiquetaPallet.ts.

export type DatosEtiqueta = { titulo: string; lote: string; unidades: number; numero: number; fecha: string; tipo: 'Envasado' | 'Fraccionado' }

const dosCifras = (n: number) => String(n).padStart(2, '0')
function fechaHora(iso: string): string {
  const partes = new Intl.DateTimeFormat('es-UY', {
    timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(iso))
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0)
  return `${dosCifras(v('day'))}/${dosCifras(v('month'))}/${v('year')} ${dosCifras(v('hour') % 24)}:${dosCifras(v('minute'))}`
}

export function datosEtiqueta(
  orden: { entidad: string; producto: string | null; presentacion: string | null; descripcion: string | null; lote: string | null; lote_doc: string | null },
  pallet: { numero: number; unidades: number; declarado_at: string },
): DatosEtiqueta {
  const titulo = orden.descripcion?.trim() || [orden.producto, orden.presentacion].filter(Boolean).join(' ') || 'Orden'
  return {
    titulo,
    lote: orden.lote_doc ?? orden.lote ?? 'sin número',
    unidades: pallet.unidades,
    numero: pallet.numero,
    fecha: fechaHora(pallet.declarado_at),
    tipo: orden.entidad === 'fraccionado' ? 'Fraccionado' : 'Envasado',
  }
}

/** Qué dibuja el botón: bidones para líquidos y densos; cajas para polvo o productos que se cuentan. */
export const tipoPallet = (productoTipo: string | null | undefined): 'bidones' | 'cajas' =>
  productoTipo === 'liquido' || productoTipo === 'denso' ? 'bidones' : 'cajas'
