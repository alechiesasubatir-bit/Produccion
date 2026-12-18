import { describe, expect, it } from 'vitest'
import { CARPETAS, RAIZ, destino, validarPedido } from './carpetas'

const valido = { envio: '0a1b2c3d-0000-4000-8000-00000000abcd', carpeta: 'FABRICACION', nombre: 'Orden 12.pdf', drive_id: null, pdf: 'JVBERi0=' }

describe('validarPedido', () => {
  it('acepta un pedido válido', () => {
    const r = validarPedido(valido)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.pedido).toEqual({ ...valido, subcarpeta: null })
  })
  it('acepta drive_id string', () => {
    expect(validarPedido({ ...valido, drive_id: 'abc' }).ok).toBe(true)
  })
  it('rechaza carpeta desconocida', () => {
    expect(validarPedido({ ...valido, carpeta: 'OTRA' }).ok).toBe(false)
  })
  it('rechaza nombre sin .pdf', () => {
    expect(validarPedido({ ...valido, nombre: 'Orden 12' }).ok).toBe(false)
  })
  it('rechaza pdf vacío', () => {
    expect(validarPedido({ ...valido, pdf: '' }).ok).toBe(false)
  })
  it('rechaza drive_id que no es string ni null', () => {
    expect(validarPedido({ ...valido, drive_id: 5 }).ok).toBe(false)
  })
  it('rechaza sin envio o con envio que no es uuid', () => {
    expect(validarPedido({ ...valido, envio: undefined }).ok).toBe(false)
    expect(validarPedido({ ...valido, envio: '' }).ok).toBe(false)
    expect(validarPedido({ ...valido, envio: "x' or name contains '" }).ok).toBe(false)
  })
  it('etiquetas (052): exige el día y lo manda a ETIQUETAS/<día> dentro de la raíz', () => {
    const etiqueta = { ...valido, carpeta: 'ETIQUETAS', subcarpeta: '2026-12-18' }
    const r = validarPedido(etiqueta)
    expect(r.ok).toBe(true)
    if (r.ok) expect(destino(r.pedido)).toEqual({ carpeta: RAIZ, ruta: ['ETIQUETAS', '2026-12-18'] })
    expect(validarPedido({ ...etiqueta, subcarpeta: undefined }).ok).toBe(false)
    expect(validarPedido({ ...etiqueta, subcarpeta: '../otra' }).ok).toBe(false)
  })
  it('las demás carpetas ignoran la subcarpeta y van a su id', () => {
    const r = validarPedido({ ...valido, subcarpeta: '2026-12-18' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(destino(r.pedido)).toEqual({ carpeta: CARPETAS.FABRICACION, ruta: null })
  })
  it('rechaza lo que no es objeto', () => {
    expect(validarPedido(null).ok).toBe(false)
  })
})

describe('CARPETAS', () => {
  it('tiene las cuatro con sus ids', () => {
    expect(CARPETAS).toEqual({
      FABRICACION: '1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_',
      ENVASADO: '1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz',
      FRACCIONADO: '14orXq8yoJ4tREiUmE5kT73iNWdBwExo0',
      TERMINADAS: '1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z',
    })
  })
})
