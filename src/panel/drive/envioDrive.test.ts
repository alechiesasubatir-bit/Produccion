import { describe, expect, it, vi } from 'vitest'
import { claveFinal } from './datosDrive'
import type { Envio } from './datosDrive'
import { procesarPendientes } from './envioDrive'

const envio = (id: string, version = 1): Envio => ({
  id,
  clase: 'original',
  carpeta: 'FABRICACION',
  documento_id: 'd',
  entidad: null,
  entidad_id: null,
  nombre: `${id}.pdf`,
  drive_id: null,
  version,
})

function deps(cola: Envio[]) {
  return {
    tomar: vi.fn(async () => cola.shift() ?? null),
    bytesDe: vi.fn(async () => new Uint8Array([1])),
    subir: vi.fn(async (e: Envio) => ({ drive_id: `drive-${e.id}`, url: `https://x/${e.id}` })),
    listo: vi.fn(async () => {}),
    fallo: vi.fn(async () => {}),
  }
}

describe('procesarPendientes', () => {
  it('sube dos pendientes y marca listo con su versión', async () => {
    const d = deps([envio('a', 3), envio('b', 5)])
    expect(await procesarPendientes(d, () => true)).toBe(2)
    expect(d.listo).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'a', version: 3 }), { drive_id: 'drive-a', url: 'https://x/a' })
    expect(d.listo).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 'b', version: 5 }), { drive_id: 'drive-b', url: 'https://x/b' })
    expect(d.fallo).not.toHaveBeenCalled()
  })

  it('error al armar: fallo con el mensaje y sigue con la próxima', async () => {
    const d = deps([envio('a'), envio('b')])
    d.bytesDe.mockRejectedValueOnce(new Error('no armó'))
    expect(await procesarPendientes(d, () => true)).toBe(1)
    expect(d.fallo).toHaveBeenCalledWith('a', 'no armó')
    expect(d.listo).toHaveBeenCalledTimes(1)
    expect(d.listo).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }), expect.anything())
  })

  it('error al subir: fallo, no listo', async () => {
    const d = deps([envio('a')])
    d.subir.mockRejectedValueOnce(new Error('Drive caído'))
    expect(await procesarPendientes(d, () => true)).toBe(0)
    expect(d.fallo).toHaveBeenCalledWith('a', 'Drive caído')
    expect(d.listo).not.toHaveBeenCalled()
  })

  it('sin pendientes: no sube nada (0)', async () => {
    const d = deps([])
    expect(await procesarPendientes(d, () => true)).toBe(0)
    expect(d.subir).not.toHaveBeenCalled()
  })

  it('corta cuando sigue() es false', async () => {
    const d = deps([envio('a'), envio('b'), envio('c')])
    let n = 0
    expect(await procesarPendientes(d, () => n++ < 1)).toBe(1)
    expect(d.tomar).toHaveBeenCalledTimes(1)
  })

  it('tope de 50', async () => {
    const d = deps([])
    d.tomar.mockImplementation(async () => envio('x'))
    expect(await procesarPendientes(d, () => true)).toBe(50)
    expect(d.tomar).toHaveBeenCalledTimes(50)
  })
})

describe('claveFinal', () => {
  it('por documento', () => expect(claveFinal({ documentoId: 'abc' })).toBe('final:doc:abc'))
  it('por orden', () => expect(claveFinal({ entidad: 'envasado', id: 'xyz' })).toBe('final:envasado:xyz'))
})
