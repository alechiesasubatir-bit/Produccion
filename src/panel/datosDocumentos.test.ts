import { beforeEach, describe, expect, it, vi } from 'vitest'
import { subirDocumento } from './datosDocumentos'

const m = vi.hoisted(() => ({ upload: vi.fn(), insert: vi.fn(), demo: { valor: false } }))

vi.mock('../lib/modoDemo', () => ({
  get modoDemo() {
    return m.demo.valor
  },
}))
vi.mock('../lib/supabase', () => ({
  supabase: { storage: { from: (b: string) => ({ upload: (...a: unknown[]) => m.upload(b, ...a) }) } },
  db: { from: (t: string) => ({ insert: (fila: unknown) => m.insert(t, fila) }) },
}))

const pdf = new Blob(['%PDF'], { type: 'application/pdf' })

describe('subirDocumento', () => {
  beforeEach(() => {
    m.upload.mockReset().mockResolvedValue({ data: {}, error: null })
    m.insert.mockReset().mockResolvedValue({ error: null })
    m.demo.valor = false
  })

  it('sube el original a comprobantes/originales/<id>.pdf y registra el documento con ese id', async () => {
    const r = await subirDocumento(pdf, 'formula', { lote: '17702', fecha: '2026-10-21' })
    expect(r.ok).toBe(true)
    const id = (r as { documentoId: string }).documentoId
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(m.upload).toHaveBeenCalledWith('comprobantes', `originales/${id}.pdf`, pdf, { contentType: 'application/pdf' })
    expect(m.insert).toHaveBeenCalledWith('documentos', { id, tipo: 'formula', lote: '17702', fecha: '2026-10-21', ruta: `originales/${id}.pdf` })
  })

  it('si la subida falla no registra nada y lo dice', async () => {
    m.upload.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const r = await subirDocumento(pdf, 'envasado', { lote: '99001', fecha: '2026-11-09' })
    expect(r).toMatchObject({ ok: false, texto: 'No se pudo guardar el PDF original: probá de nuevo.' })
    expect(m.insert).not.toHaveBeenCalled()
  })

  it('en la demo no hay almacenamiento: sigue sin documento', async () => {
    m.demo.valor = true
    expect(await subirDocumento(pdf, 'formula', { lote: '1', fecha: '2026-10-21' })).toEqual({ ok: true, documentoId: null })
    expect(m.upload).not.toHaveBeenCalled()
  })
})
