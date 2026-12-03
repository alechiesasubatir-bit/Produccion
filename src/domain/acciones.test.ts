import { expect, test } from 'vitest'
import { accionesPosibles } from './acciones'

test('fabricacion fabricando panel/planta puede pausar o finalizar', () => {
  expect(accionesPosibles('fabricacion', 'fabricando', 'planta')).toEqual(['pausar', 'finalizar'])
})

test('fabricacion cola panel puede iniciar o cancelar', () => {
  expect(accionesPosibles('fabricacion', 'cola', 'panel')).toEqual(['iniciar', 'cancelar'])
})

test('envasado pausado planta solo puede reanudar', () => {
  expect(accionesPosibles('envasado', 'pausado', 'planta')).toEqual(['reanudar'])
})

test('fraccionado finalizado panel no tiene acciones', () => {
  expect(accionesPosibles('fraccionado', 'finalizado', 'panel')).toEqual([])
})

test('estado desconocido devuelve array vacio', () => {
  expect(accionesPosibles('fabricacion', 'estado_inexistente', 'panel')).toEqual([])
})

test('rol planta nunca incluye cancelar', () => {
  expect(accionesPosibles('fabricacion', 'cola', 'planta')).not.toContain('cancelar')
  expect(accionesPosibles('envasado', 'activo', 'planta')).not.toContain('cancelar')
  expect(accionesPosibles('fraccionado', 'pausado', 'planta')).not.toContain('cancelar')
})

test('fabricacion cancelable desde cola, fabricando y pausada para panel', () => {
  expect(accionesPosibles('fabricacion', 'cola', 'panel')).toContain('cancelar')
  expect(accionesPosibles('fabricacion', 'fabricando', 'panel')).toContain('cancelar')
  expect(accionesPosibles('fabricacion', 'pausada', 'panel')).toContain('cancelar')
})

test('envasado activo panel puede pausar, finalizar y cancelar en ese orden', () => {
  expect(accionesPosibles('envasado', 'activo', 'panel')).toEqual(['pausar', 'finalizar', 'cancelar'])
})

test('fraccionado cola panel puede iniciar y cancelar', () => {
  expect(accionesPosibles('fraccionado', 'cola', 'panel')).toEqual(['iniciar', 'cancelar'])
})

test('fraccionado pausado panel puede reanudar y cancelar', () => {
  expect(accionesPosibles('fraccionado', 'pausado', 'panel')).toEqual(['reanudar', 'cancelar'])
})

test('fabricación en_control: solo el panel puede cancelar', () => {
  expect(accionesPosibles('fabricacion', 'en_control', 'panel')).toEqual(['cancelar'])
  expect(accionesPosibles('fabricacion', 'en_control', 'planta')).toEqual([])
})

test('fabricación para_envasar: solo el panel la cierra (merma)', () => {
  expect(accionesPosibles('fabricacion', 'para_envasar', 'panel')).toEqual(['finalizar'])
  expect(accionesPosibles('fabricacion', 'para_envasar', 'planta')).toEqual([])
})

test('no ofrece sumarse/salir: los decide la tablet según la participación', () => {
  for (const estado of ['cola', 'activo', 'pausado']) {
    const a = accionesPosibles('envasado', estado, 'planta')
    expect(a).not.toContain('sumarse')
    expect(a).not.toContain('salir')
  }
})

test('encargada: opera envasado y fraccionado, no la fabricación ni cancela', () => {
  expect(accionesPosibles('envasado', 'cola', 'encargada')).toEqual(['iniciar'])
  expect(accionesPosibles('envasado', 'activo', 'encargada')).toEqual(['pausar', 'finalizar'])
  expect(accionesPosibles('fraccionado', 'activo', 'encargada')).toEqual(['pausar', 'finalizar'])
  expect(accionesPosibles('fabricacion', 'fabricando', 'encargada')).toEqual([])
  expect(accionesPosibles('fabricacion', 'cola', 'encargada')).toEqual([])
})
