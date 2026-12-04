import { describe, expect, it } from 'vitest'
import { datosControl, FALTA_MOTIVO_RECHAZO, FORM_CONTROL_VACIO, hayNoOk, motivoRechazo, validarControl, type FormControl } from './control'

const ok: FormControl = { ...FORM_CONTROL_VACIO, conParametros: true, ph: '7,5', densidad: '1.02', viscosidad: '850', perfumeOk: true, visualOk: true }

describe('validarControl', () => {
  it('formulario completo sin errores', () => {
    expect(validarControl(ok)).toEqual({})
  })
  it('nada es obligatorio: sin tilde o con tilde y todo vacío se aprueba', () => {
    expect(validarControl(FORM_CONTROL_VACIO)).toEqual({})
    expect(validarControl({ ...FORM_CONTROL_VACIO, conParametros: true })).toEqual({})
  })
  it('pH de 0 a 14 con coma decimal', () => {
    expect(validarControl({ ...ok, ph: '0' }).ph).toBeUndefined()
    expect(validarControl({ ...ok, ph: '14' }).ph).toBeUndefined()
    expect(validarControl({ ...ok, ph: '14,1' }).ph).toBe('El pH va de 0 a 14.')
    expect(validarControl({ ...ok, ph: 'abc' }).ph).toBe('El pH va de 0 a 14.')
  })
  it('densidad y viscosidad mayores a 0', () => {
    expect(validarControl({ ...ok, densidad: '0' }).densidad).toBe('La densidad tiene que ser mayor a 0.')
    expect(validarControl({ ...ok, densidad: '-1' }).densidad).toBe('La densidad tiene que ser mayor a 0.')
    expect(validarControl({ ...ok, viscosidad: '0' }).viscosidad).toBe('La viscosidad tiene que ser mayor a 0.')
    expect(validarControl({ ...ok, viscosidad: '1.200,5' }).viscosidad).toBe('La viscosidad tiene que ser mayor a 0.')
  })
  it('sin el tilde no se validan los valores (no se guardan)', () => {
    expect(validarControl({ ...ok, conParametros: false, ph: '99', perfumeOk: false })).toEqual({})
  })
  it('No OK exige comentario', () => {
    const e = validarControl({ ...ok, perfumeOk: false, visualOk: false, visualComentario: '  ' })
    expect(e).toEqual({ perfumeComentario: 'Explicá qué está mal.', visualComentario: 'Explicá qué está mal.' })
  })
  it('rechazar exige un motivo: algo No OK o una observación', () => {
    expect(FALTA_MOTIVO_RECHAZO).toBe('Para rechazar, marcá qué está mal o escribí una observación.')
    expect(validarControl(ok, 'rechazado')).toEqual({ observaciones: FALTA_MOTIVO_RECHAZO })
    expect(validarControl(FORM_CONTROL_VACIO, 'rechazado')).toEqual({ observaciones: FALTA_MOTIVO_RECHAZO })
    expect(validarControl({ ...ok, observaciones: '   ' }, 'rechazado')).toEqual({ observaciones: FALTA_MOTIVO_RECHAZO })
    expect(validarControl({ ...ok, observaciones: 'grumoso' }, 'rechazado')).toEqual({})
    expect(validarControl({ ...ok, perfumeOk: false, perfumeComentario: 'flojo' }, 'rechazado')).toEqual({})
    // un No OK sin el tilde no cuenta como motivo
    expect(validarControl({ ...ok, conParametros: false, perfumeOk: false, perfumeComentario: 'flojo' }, 'rechazado')).toEqual({
      observaciones: FALTA_MOTIVO_RECHAZO,
    })
  })
  it('aprobar no exige motivo', () => {
    expect(validarControl(ok, 'aprobado')).toEqual({})
  })
})

describe('datosControl', () => {
  it('convierte a número y deja null lo vacío', () => {
    expect(datosControl({ ...ok, densidad: '', perfumeOk: null })).toEqual({
      conParametros: true, ph: 7.5, densidad: null, viscosidad: 850, perfumeOk: null, perfumeComentario: '',
      visualOk: true, visualComentario: '', observaciones: '',
    })
  })
  it('sin el tilde manda todo vacío salvo las observaciones', () => {
    expect(datosControl({ ...ok, conParametros: false, observaciones: 'nota' })).toEqual({
      conParametros: false, ph: null, densidad: null, viscosidad: null, perfumeOk: null, perfumeComentario: '',
      visualOk: null, visualComentario: '', observaciones: 'nota',
    })
  })
})

describe('hayNoOk', () => {
  it('detecta cualquier No OK', () => {
    expect(hayNoOk(ok)).toBe(false)
    expect(hayNoOk({ ...ok, visualOk: false })).toBe(true)
    expect(hayNoOk({ perfumeOk: null, visualOk: null })).toBe(false)
  })
})

describe('motivoRechazo', () => {
  it('une los No OK y las observaciones con «; »', () => {
    expect(
      motivoRechazo({ ...ok, perfumeOk: false, perfumeComentario: 'muy suave', visualOk: false, visualComentario: 'turbio', observaciones: 'repetir' }),
    ).toBe('perfume No OK (muy suave); visual No OK (turbio); repetir')
  })
  it('solo observaciones o vacío', () => {
    expect(motivoRechazo({ ...ok, observaciones: 'ok igual' })).toBe('ok igual')
    expect(motivoRechazo(ok)).toBe('')
  })
})
