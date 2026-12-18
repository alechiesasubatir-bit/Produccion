import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesDe, subir, type Envio } from './datosDrive'

// Etiquetas de pallet a Drive (052): el despachador arma la etiqueta y la manda con el día.
const m = vi.hoisted(() => ({ generar: vi.fn(), invoke: vi.fn(), filas: {} as Record<string, unknown> }))

function consulta(tabla: string) {
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: () => Promise.resolve({ data: m.filas[tabla] ?? null, error: null }),
  }
  return q
}
vi.mock('../../lib/supabase', () => ({ db: { from: (t: string) => consulta(t) }, supabase: { functions: { invoke: m.invoke } } }))
vi.mock('../etiquetaPallet', () => ({ generarEtiquetaPallet: m.generar }))
vi.mock('../comprobante/armarComprobante', () => ({ armarComprobante: vi.fn() }))
vi.mock('../comprobante/datosComprobante', () => ({ descargar: vi.fn() }))

const envio: Envio = {
  id: '0a1b2c3d-0000-4000-8000-00000000abcd', clase: 'etiqueta', carpeta: 'ETIQUETAS', documento_id: null, entidad: 'envasado',
  entidad_id: 'V1', pallet_id: 'P1', subcarpeta: '2026-12-18', nombre: 'Etiqueta-Pallet-L52-N2.pdf', drive_id: null, version: 1,
}

describe('etiquetas de pallet a Drive (052)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.filas = {
      pallets: { entidad: 'envasado', entidad_id: 'V1', numero: 2, unidades: 80, declarado_at: '2026-12-18T13:05:00Z' },
      v_historial: { entidad: 'envasado', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: 'F1', lote_doc: 'L52' },
    }
    m.generar.mockResolvedValue(new Uint8Array([1, 2, 3]))
  })

  it('arma la etiqueta con el pallet y su orden', async () => {
    expect(await bytesDe(envio)).toEqual(new Uint8Array([1, 2, 3]))
    expect(m.generar).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'Lavandina 5 L', lote: 'L52', unidades: 80, numero: 2, tipo: 'Envasado', fecha: '18/12/2026 10:05' }),
    )
  })

  it('sin el pallet falla (y el despachador lo reintenta)', async () => {
    m.filas.pallets = null
    await expect(bytesDe(envio)).rejects.toThrow('No se encontró el pallet')
  })

  it('sube con la carpeta ETIQUETAS y el día', async () => {
    m.invoke.mockResolvedValue({ data: { ok: true, drive_id: 'D1', url: 'https://drive.google.com/d1' }, error: null })
    await subir(envio, new Uint8Array([1]))
    expect(m.invoke).toHaveBeenCalledWith('subir-drive', {
      body: expect.objectContaining({ carpeta: 'ETIQUETAS', subcarpeta: '2026-12-18', nombre: 'Etiqueta-Pallet-L52-N2.pdf' }),
    })
  })
})
