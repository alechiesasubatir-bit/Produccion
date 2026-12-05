import { describe, expect, test } from 'vitest'
import { base64UrlABytes, decidirEstado, esIOS } from './push'

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'
const base = { ua: ANDROID, standalone: false, tienePush: true, permiso: 'default' as NotificationPermission, suscripto: false }

describe('decidirEstado', () => {
  test('iPhone en Safari: primero instalar', () => {
    expect(decidirEstado({ ...base, ua: IPHONE, tienePush: false, permiso: null })).toBe('instalar-ios')
  })
  test('iPhone con la app instalada: se puede activar', () => {
    expect(decidirEstado({ ...base, ua: IPHONE, standalone: true })).toBe('apagado')
  })
  test('sin push en el navegador', () => {
    expect(decidirEstado({ ...base, tienePush: false, permiso: null })).toBe('no-soportado')
  })
  test('permiso negado', () => {
    expect(decidirEstado({ ...base, permiso: 'denied' })).toBe('bloqueado')
  })
  test('permiso dado pero sin suscripción: ofrece activar', () => {
    expect(decidirEstado({ ...base, permiso: 'granted' })).toBe('apagado')
  })
  test('permiso dado y suscripto: activo', () => {
    expect(decidirEstado({ ...base, permiso: 'granted', suscripto: true })).toBe('activo')
  })
})

test('esIOS', () => {
  expect(esIOS(IPHONE)).toBe(true)
  expect(esIOS(ANDROID)).toBe(false)
})

test('base64UrlABytes decodifica la clave VAPID (65 bytes, empieza con 0x04)', () => {
  const b = base64UrlABytes('BDgvIHxTJmrhCWC7sROgLeY7LZQ7vMUlJ749GGNVd-IITFtSQmyz19sizEPymN3S9BFBn9_EtbxEhtJwGyzqXjY')
  expect(b.length).toBe(65)
  expect(b[0]).toBe(4)
})
