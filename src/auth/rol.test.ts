import { describe, expect, it } from 'vitest'
import { rolDePerfil } from './rol'

describe('rolDePerfil', () => {
  it('admin de plataforma es panel aunque tenga rol de planta', () => {
    expect(rolDePerfil({ rol: 'admin', rol_produccion: 'planta', activo: true })).toBe('panel')
  })
  it('rol_produccion planta', () => {
    expect(rolDePerfil({ rol: 'sin_acceso', rol_produccion: 'planta', activo: true })).toBe('planta')
  })
  it('rol_produccion encargada', () => {
    expect(rolDePerfil({ rol: 'empleado', rol_produccion: 'encargada', activo: true })).toBe('encargada')
  })
  it('admin con rol_produccion encargada sigue siendo panel', () => {
    expect(rolDePerfil({ rol: 'admin', rol_produccion: 'encargada', activo: true })).toBe('panel')
  })
  it('sin rol de producción', () => {
    expect(rolDePerfil({ rol: 'sin_acceso', rol_produccion: null, activo: true })).toBeNull()
  })
  it('perfil inactivo no tiene rol', () => {
    expect(rolDePerfil({ rol: 'admin', rol_produccion: 'panel', activo: false })).toBeNull()
  })
  it('sin perfil', () => {
    expect(rolDePerfil(null)).toBeNull()
  })
})
