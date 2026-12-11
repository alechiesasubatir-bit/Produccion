import { describe, expect, it } from 'vitest'
import { textoEspera } from './espera'

const ana = { empleado_id: 'A', nombre: 'Ana', ocupada_en: null }
const anaOcupada = { ...ana, ocupada_en: 'Envasado T-03' }
const rosa = { empleado_id: 'R', nombre: 'Rosa', ocupada_en: 'Fraccionado Pulidor' }

describe('textoEspera', () => {
  it('sin asignadas no hay chip', () => {
    expect(textoEspera([])).toBeNull()
    expect(textoEspera(null)).toBeNull()
  })
  it('todas ocupadas: espera a todas', () => {
    expect(textoEspera([anaOcupada, rosa])).toEqual({ texto: 'Espera a: Ana (en Envasado T-03), Rosa (en Fraccionado Pulidor)', lista: false })
  })
  it('una libre y otra ocupada: lista', () => {
    expect(textoEspera([ana, { ...rosa, ocupada_en: 'Envasado T-03' }])).toEqual({ texto: 'Lista: Ana libre · espera a Rosa (en Envasado T-03)', lista: true })
  })
  it('todas libres: lista', () => {
    expect(textoEspera([ana, { ...rosa, ocupada_en: null }])).toEqual({ texto: 'Lista: Ana, Rosa libres', lista: true })
  })
})
