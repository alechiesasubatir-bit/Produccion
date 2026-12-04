import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useDocumentoOriginal } from './useDocumentoOriginal'

const m = vi.hoisted(() => ({ subir: vi.fn() }))
vi.mock('./datosDocumentos', () => ({ subirDocumento: m.subir }))

describe('useDocumentoOriginal', () => {
  it('#6 el mismo archivo elegido de nuevo (otra pestaña) sigue siendo un solo documento', async () => {
    m.subir.mockReset().mockResolvedValue({ ok: true, documentoId: 'd1' })
    const { result } = renderHook(() => useDocumentoOriginal('envasado'))
    const pdf = new File(['%PDF'], 'x.pdf')
    act(() => result.current.elegir(pdf))
    await act(async () => void (await result.current.guardar({ lote: '1', fecha: '2026-11-09' })))
    act(() => result.current.elegir(pdf))
    const r = await result.current.guardar({ lote: '1', fecha: '2026-11-09' })
    expect(r).toEqual({ ok: true, documentoId: 'd1' })
    expect(m.subir).toHaveBeenCalledTimes(1)
  })

  it('otro archivo es otro documento', async () => {
    m.subir.mockReset().mockResolvedValueOnce({ ok: true, documentoId: 'd1' }).mockResolvedValueOnce({ ok: true, documentoId: 'd2' })
    const { result } = renderHook(() => useDocumentoOriginal('envasado'))
    act(() => result.current.elegir(new File(['%PDF'], 'a.pdf')))
    await result.current.guardar({ lote: '1', fecha: '' })
    act(() => result.current.elegir(new File(['%PDF'], 'b.pdf')))
    expect(await result.current.guardar({ lote: '2', fecha: '' })).toEqual({ ok: true, documentoId: 'd2' })
  })
})

describe('useDocumentoOriginal · otra selección', () => {
  it('el mismo PDF elegido otra vez en otra pestaña (objeto nuevo, mismos datos) es el mismo documento', async () => {
    m.subir.mockReset().mockResolvedValue({ ok: true, documentoId: 'd1' })
    const { result } = renderHook(() => useDocumentoOriginal('envasado'))
    act(() => result.current.elegir(new File(['%PDF'], 'x.pdf', { lastModified: 5 })))
    await result.current.guardar({ lote: '1', fecha: '' })
    act(() => result.current.elegir(new File(['%PDF'], 'x.pdf', { lastModified: 5 })))
    await result.current.guardar({ lote: '1', fecha: '' })
    expect(m.subir).toHaveBeenCalledTimes(1)
  })
})
