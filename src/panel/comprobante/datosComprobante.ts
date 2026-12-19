import type { ControlComprobante, DatosComprobante, OrdenComprobante } from '../../domain/comprobante'
import type { FilaHistorial } from '../../domain/historial'
import type { RenglonSM } from '../../domain/sobranteMerma'
import { db, supabase } from '../../lib/supabase'

export type RefComprobante = { documentoId: string } | { entidad: 'fabricacion' | 'envasado' | 'fraccionado'; id: string }
export type FilaComprobante = {
  ref: RefComprobante
  fecha: string // YYYY-MM-DD
  tipo: 'Fabricación' | 'Envasado' | 'Fraccionado'
  lote: string | null
  productos: string
  terminadas: number
  total: number
  cargadoPor: string | null
}

type Documento = { id: string; tipo: 'formula' | 'envasado'; lote: string | null; fecha: string | null; ruta: string; subido_por: string | null; created_at: string }

// El etiquetado (058) está en v_historial pero no tiene comprobante: el PDF no cambia.
type FilaOrden = FilaHistorial & { entidad: OrdenComprobante['entidad'] }
const sinEtiquetados = (fs: FilaHistorial[]): FilaOrden[] => fs.filter((f): f is FilaOrden => f.entidad !== 'etiquetado')

const TIPO: Record<FilaOrden['entidad'], FilaComprobante['tipo']> = {
  fabricacion: 'Fabricación',
  envasado: 'Envasado',
  fraccionado: 'Fraccionado',
}
const cancelada = (f: FilaHistorial) => f.estado === 'cancelada' || f.estado === 'cancelado'
// La fabricación queda «terminada» para el comprobante al aprobarse (para envasar) o al cerrarse.
const terminada = (f: FilaHistorial) =>
  f.entidad === 'fabricacion' ? f.estado === 'para_envasar' || f.estado === 'finalizada' : f.estado === 'finalizado'

async function leer<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as T[]
}

async function nombresDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))]
  if (!unicos.length) return new Map()
  const filas = await leer<{ id: string; nombre: string | null }>(supabase.from('perfiles').select('id, nombre').in('id', unicos))
  return new Map(filas.map((p) => [p.id, p.nombre ?? '']))
}

// Datos de cada orden para el comprobante: MP (fabricación), tanque limpio de la fabricación de origen
// (envasado), control aprobado y rechazos (de v_historial.controles).
async function ordenesDe(filas: FilaOrden[]): Promise<OrdenComprobante[]> {
  const vivas = filas.filter((f) => !cancelada(f)).sort((a, b) => (a.documento_bloque ?? 0) - (b.documento_bloque ?? 0))
  const fabIds = vivas.filter((f) => f.entidad === 'fabricacion').map((f) => f.id)
  const envIds = vivas.filter((f) => f.entidad === 'envasado').map((f) => f.id)
  const fracIds = vivas.filter((f) => f.entidad === 'fraccionado').map((f) => f.id)
  const [mps, sinLote, envFab, fracVenc] = await Promise.all([
    fabIds.length
      ? leer<{ fabricacion_id: string; codigo: string; descripcion: string; cantidad: number; lote: string | null; pesado: boolean }>(
          db.from('fabricacion_mp').select('fabricacion_id, codigo, descripcion, cantidad, lote, pesado').in('fabricacion_id', fabIds).order('orden'),
        )
      : Promise.resolve([]),
    fabIds.length ? leer<{ codigo: string }>(db.from('mp_sin_lote').select('codigo')) : Promise.resolve([]),
    envIds.length
      ? leer<{ id: string; fabricacion_id: string | null; vencimiento: string | null }>(db.from('envasados').select('id, fabricacion_id, vencimiento').in('id', envIds))
      : Promise.resolve([]),
    fracIds.length ? leer<{ id: string; vencimiento: string | null }>(db.from('fraccionados').select('id, vencimiento').in('id', fracIds)) : Promise.resolve([]),
  ])
  const origenes = [...new Set(envFab.map((e) => e.fabricacion_id).filter((x): x is string => !!x))]
  const limpiezas = origenes.length
    ? await leer<FilaHistorial>(db.from('v_historial').select('*').eq('entidad', 'fabricacion').in('id', origenes))
    : []
  const sinLoteSet = new Set(sinLote.map((s) => s.codigo))
  const conFab = [...new Set([...fabIds, ...origenes])]
  const fabVenc = conFab.length
    ? await leer<{ id: string; vencimiento: string | null }>(db.from('fabricaciones').select('id, vencimiento').in('id', conFab))
    : []
  // Firma de quien liberó (037): la imagen guardada en el control aprobado, no la firma actual.
  // Si la consulta falla (p. ej. la base todavía sin la 037) el comprobante sale igual, con el nombre.
  const archivos = fabIds.length
    ? await leer<{ fabricacion_id: string; intento: number; firma_archivo: string | null }>(
        db.from('controles').select('fabricacion_id, intento, firma_archivo').in('fabricacion_id', fabIds).eq('resultado', 'aprobado'),
      ).catch(() => [])
    : []
  const firmas = new Map<string, ControlComprobante['firma']>()
  await Promise.all(
    archivos
      .filter((a) => a.firma_archivo)
      .map(async (a) => firmas.set(`${a.fabricacion_id}:${a.intento}`, await bajarFirma(a.firma_archivo!))),
  )
  // Sobrante y merma de envasados y fraccionados (042); sin la tabla, el comprobante sale igual.
  const smIds = [...envIds, ...fracIds]
  const sm = smIds.length
    ? await leer<RenglonSM>(db.from('sobrantes_mermas').select('*').in('entidad_id', smIds).order('cargado_at')).catch(() => [] as RenglonSM[])
    : []
  const vencDeFab = (id: string | null | undefined) => (id ? (fabVenc.find((v) => v.id === id)?.vencimiento ?? null) : null)
  // vencimiento efectivo: el de la fabricación; el envasado, el de su tanque o el propio (granel sin fecha)
  const vencimientoDe = (f: FilaHistorial) => {
    if (f.entidad === 'fabricacion') return vencDeFab(f.id)
    if (f.entidad === 'envasado') {
      const e = envFab.find((x) => x.id === f.id)
      return vencDeFab(e?.fabricacion_id) ?? e?.vencimiento ?? null
    }
    return fracVenc.find((x) => x.id === f.id)?.vencimiento ?? null
  }

  return vivas.map((f) => {
    const origen = f.entidad === 'envasado' ? limpiezas.find((l) => l.id === envFab.find((e) => e.id === f.id)?.fabricacion_id) : f
    const controles = [...(f.controles ?? [])].sort((a, b) => a.intento - b.intento)
    const aprobado = [...controles].reverse().find((c) => c.resultado === 'aprobado') ?? null
    return {
      entidad: f.entidad,
      id: f.id,
      bloque: f.documento_bloque,
      terminada: terminada(f),
      fin: f.fin,
      producto: [f.producto ?? f.descripcion ?? 'Orden', f.presentacion].filter(Boolean).join(' '),
      presentacion: f.presentacion,
      cantidad: f.cantidad,
      litros: f.litros,
      lote: f.entidad === 'fabricacion' ? f.lote : (f.lote_doc ?? f.lote),
      loteGranel: f.entidad === 'envasado' ? f.lote : null,
      vencimiento: vencimientoDe(f),
      tanque: f.tanque_codigo,
      tanqueLimpio: origen?.tanque_limpio_nombre && origen.tanque_limpio_at ? { nombre: origen.tanque_limpio_nombre, at: origen.tanque_limpio_at } : null,
      mp: mps
        .filter((m) => m.fabricacion_id === f.id)
        .map((m) => ({ codigo: m.codigo, descripcion: m.descripcion, cantidad: m.cantidad, lote: m.lote, sinLote: sinLoteSet.has(m.codigo), pesado: m.pesado })),
      participaciones: (f.participaciones ?? []).map((p) => ({
        nombre: p.nombre,
        cantidad: p.cantidad_corregida ?? p.cantidad,
        unidad: p.unidad,
      })),
      control: aprobado && {
        ph: aprobado.ph,
        densidad: aprobado.densidad,
        viscosidad: aprobado.viscosidad,
        perfumeOk: aprobado.perfume_ok,
        perfumeComentario: aprobado.perfume_comentario,
        visualOk: aprobado.visual_ok,
        visualComentario: aprobado.visual_comentario,
        observaciones: aprobado.observaciones,
        firmante: aprobado.firmado_nombre,
        fecha: aprobado.created_at,
        firma: firmas.get(`${f.id}:${aprobado.intento}`) ?? null,
      },
      rechazos: controles.filter((c) => c.resultado === 'rechazado').map((c) => ({ motivo: c.observaciones ?? 'sin motivo', fecha: c.created_at })),
      ...(f.entidad !== 'fabricacion' && { sobranteMerma: sm.filter((r) => r.entidad_id === f.id) }),
    }
  })
}

// La imagen de una firma del bucket privado `firmas`; null si no se puede (el comprobante sale con el nombre).
async function bajarFirma(ruta: string): Promise<ControlComprobante['firma']> {
  try {
    const { data, error } = await supabase.storage.from('firmas').download(ruta)
    if (error || !data) return null
    return { bytes: new Uint8Array(await data.arrayBuffer()), tipo: /\.png$/i.test(ruta) ? 'png' : 'jpg' }
  } catch {
    return null
  }
}

export async function descargar(ruta: string): Promise<Blob | null> {
  try {
    const { data, error } = await supabase.storage.from('comprobantes').download(ruta)
    return error || !data ? null : data
  } catch {
    return null
  }
}

export async function cargarComprobante(ref: RefComprobante): Promise<{ datos: DatosComprobante; original: Blob | null }> {
  let documentoId: string | null = 'documentoId' in ref ? ref.documentoId : null
  let sueltas: FilaOrden[] = []
  if (!documentoId && 'id' in ref) {
    sueltas = sinEtiquetados(await leer<FilaHistorial>(db.from('v_historial').select('*').eq('entidad', ref.entidad).eq('id', ref.id))).filter(
      (f) => f.id === ref.id,
    )
    documentoId = sueltas[0]?.documento_id ?? null
  }
  if (!documentoId) {
    const ordenes = await ordenesDe(sueltas)
    const f = sueltas[0]
    return {
      datos: { tipo: 'sin_pdf', lote: f ? (f.lote_doc ?? f.lote) : null, fecha: f?.dia ?? null, cargadoPor: null, cargadoAt: null, ordenes },
      original: null,
    }
  }
  const [docs, todas] = await Promise.all([
    leer<Documento>(db.from('documentos').select('*').eq('id', documentoId)),
    leer<FilaHistorial>(db.from('v_historial').select('*').eq('documento_id', documentoId)),
  ])
  const doc = docs.find((d) => d.id === documentoId)
  const filas = sinEtiquetados(todas).filter((f) => f.documento_id === documentoId)
  const [nombres, ordenes, original] = await Promise.all([
    nombresDe([doc?.subido_por ?? null]),
    ordenesDe(filas),
    doc ? descargar(doc.ruta) : Promise.resolve(null),
  ])
  return {
    datos: {
      tipo: doc?.tipo ?? 'sin_pdf',
      lote: doc?.lote ?? null,
      fecha: doc?.fecha ?? null,
      cargadoPor: doc?.subido_por ? (nombres.get(doc.subido_por) ?? null) : null,
      cargadoAt: doc?.created_at ?? null,
      ordenes,
    },
    original,
  }
}

const productosDe = (filas: FilaHistorial[]) => [...new Set(filas.map((f) => f.producto ?? f.descripcion).filter(Boolean))].join(' · ')

/** Un renglón por comprobante en el rango: por documento (con todas sus órdenes) o por orden sin PDF. */
export async function listarComprobantes(desde: string, hasta: string): Promise<FilaComprobante[]> {
  const enRango = sinEtiquetados(await leer<FilaHistorial>(db.from('v_historial').select('*').gte('dia', desde).lte('dia', hasta))).filter(
    (f) => !cancelada(f),
  )
  const docIds = [...new Set(enRango.map((f) => f.documento_id).filter((x): x is string => !!x))]
  const [docs, deDocs] = docIds.length
    ? await Promise.all([
        leer<Documento>(db.from('documentos').select('*').in('id', docIds)),
        leer<FilaHistorial>(db.from('v_historial').select('*').in('documento_id', docIds)),
      ])
    : [[], []]
  const nombres = await nombresDe(docs.map((d) => d.subido_por))
  const filas: FilaComprobante[] = []
  for (const f of enRango.filter((x) => !x.documento_id)) {
    filas.push({
      ref: { entidad: f.entidad, id: f.id },
      fecha: f.dia,
      tipo: TIPO[f.entidad],
      lote: f.lote_doc ?? f.lote,
      productos: productosDe([f]),
      terminadas: terminada(f) ? 1 : 0,
      total: 1,
      cargadoPor: null,
    })
  }
  for (const id of docIds) {
    const doc = docs.find((d) => d.id === id)
    const ordenes = sinEtiquetados(deDocs).filter((f) => f.documento_id === id && !cancelada(f))
    const primera = ordenes[0]
    filas.push({
      ref: { documentoId: id },
      fecha: doc?.fecha ?? doc?.created_at.slice(0, 10) ?? primera?.dia ?? desde,
      tipo: primera ? TIPO[primera.entidad] : doc?.tipo === 'formula' ? 'Fabricación' : 'Envasado',
      lote: doc?.lote ?? null,
      productos: productosDe(ordenes),
      terminadas: ordenes.filter(terminada).length,
      total: ordenes.length,
      cargadoPor: doc?.subido_por ? (nombres.get(doc.subido_por) ?? null) : null,
    })
  }
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha))
}

export function nombreArchivo(f: Pick<FilaComprobante, 'tipo' | 'lote'>): string {
  const limpio = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-')
  return `Comprobante-${[limpio(f.tipo), f.lote ? limpio(f.lote) : null].filter(Boolean).join('-')}.pdf`
}
