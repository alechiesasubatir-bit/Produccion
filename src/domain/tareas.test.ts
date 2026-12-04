import { describe, expect, it } from 'vitest'
import {
  clasificarTareas,
  confirmacionPanel,
  estadoOperaria,
  esUltima,
  parsearCantidad,
  pideCantidad,
  pideVencimiento,
  unidadDeclarada,
  preguntaCantidad,
  etiquetaPanel,
  etiquetaAccion,
  formatoCronometro,
  pasadoAccion,
  segundosTranscurridos,
  tituloTarea,
  type Tarea,
} from './tareas'

let n = 0
function tarea(over: Partial<Tarea> = {}): Tarea {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `t${n}`,
    estado: 'cola',
    producto: 'Lavandina',
    color: '#0284c7',
    producto_tipo: null,
    operarias: [],
    etiqueta: null,
    control_intento: null,
    control_rechazo: null,
    lote_doc: null,
    consumibles_total: 0,
    consumibles_con_lote: 0,
    vencimiento: null,
    vida_util_meses: null, orden_cola: null, prioritaria: false,
    tanque_codigo: 'T-01',
    presentacion: null,
    cantidad: null,
    litros: 1000,
    lote: null,
    descripcion: null,
    operaria_1: null,
    operaria_2: null,
    listo: true,
    inicio: null,
    min_efectivos: null,
    corriendo: false,
    created_at: `2026-10-21T10:${String(n).padStart(2, '0')}:00Z`,
    mp_total: 0,
    mp_completas: 0,
    ...over,
  }
}

describe('clasificarTareas', () => {
  it('una tarea donde soy operaria_2 es mía', () => {
    const t = tarea({ estado: 'fabricando', operaria_1: 'E2', operaria_2: 'E1' })
    expect(clasificarTareas([t], 'E1').mias).toEqual([t])
  })

  it('ignora envasados y fraccionados en las cuatro listas', () => {
    const env = tarea({ entidad: 'envasado', estado: 'activo', operaria_1: 'E1', operarias: [op('E1')] })
    const fra = tarea({ entidad: 'fraccionado', estado: 'cola', listo: true })
    const otro = tarea({ entidad: 'envasado', estado: 'pausado', operaria_1: 'E2', operarias: [op('E2')] })
    const r = clasificarTareas([env, fra, otro], 'E1')
    expect(r).toEqual({ mias: [], enControl: [], enCurso: [], disponibles: [] })
  })

  it('una fabricante con dos fabricaciones propias las tiene ambas en mias', () => {
    const a = tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1', operarias: [op('E1')] })
    const b = tarea({ estado: 'pausada', operaria_1: 'E1', operarias: [op('E1')] })
    expect(clasificarTareas([a, b], 'E1').mias).toHaveLength(2)
  })

  it('una cola que todavía no está lista no es disponible', () => {
    const t = tarea({ listo: false })
    expect(clasificarTareas([t], 'E1').disponibles).toEqual([])
  })

  it('una cola preasignada a mí está en Mías (y no en Disponibles de otra)', () => {
    const t = tarea({ operaria_1: 'E1' })
    expect(clasificarTareas([t], 'E1').mias).toEqual([t])
    expect(clasificarTareas([t], 'E1').disponibles).toEqual([])
    expect(clasificarTareas([t], 'E2').mias).toEqual([])
    expect(clasificarTareas([t], 'E2').disponibles).toEqual([])
  })

  it('una cola preasignada a otra operaria no es disponible', () => {
    const t = tarea({ operaria_1: 'E2' })
    expect(clasificarTareas([t], 'E1').disponibles).toEqual([])
  })

  it('las del tanque del QR van primero aunque sean más nuevas', () => {
    const vieja = tarea({ tanque_codigo: 'T-01' })
    const delQr = tarea({ tanque_codigo: 'T-03' })
    expect(clasificarTareas([vieja, delQr], 'E1', 'T-03').disponibles.map((t) => t.id)).toEqual([delQr.id, vieja.id])
  })

  it('las disponibles siguen el orden de la cola del panel', () => {
    const vieja = tarea({ orden_cola: 2 })
    const primera = tarea({ orden_cola: 1, prioritaria: true })
    expect(clasificarTareas([vieja, primera], 'E1').disponibles.map((t) => t.id)).toEqual([primera.id, vieja.id])
  })
})

describe('estadoOperaria', () => {
  it('trabajando si tiene alguna corriendo', () => {
    const ts = [
      tarea({ estado: 'fabricando', corriendo: true, operaria_1: 'E1' }),
      tarea({ estado: 'pausada', operaria_1: 'E1' }),
    ]
    expect(estadoOperaria(ts, 'E1')).toBe('trabajando')
  })
  it('pausada si solo tiene pausadas', () => {
    expect(estadoOperaria([tarea({ estado: 'pausado', entidad: 'envasado', operaria_1: 'E1' })], 'E1')).toBe('pausada')
  })
  it('null si no tiene nada', () => {
    expect(estadoOperaria([tarea()], 'E1')).toBeNull()
  })
})

describe('cronómetro', () => {
  it('suma lo transcurrido desde la carga si está corriendo', () => {
    expect(segundosTranscurridos({ min_efectivos: 2, corriendo: true }, 0, 5000)).toBe(125)
    expect(segundosTranscurridos({ min_efectivos: 2, corriendo: false }, 0, 5000)).toBe(120)
    expect(segundosTranscurridos({ min_efectivos: null, corriendo: false }, 0, 5000)).toBe(0)
  })
  it('formato', () => {
    expect(formatoCronometro(65)).toBe('01:05')
    expect(formatoCronometro(3725)).toBe('1:02:05')
  })
})

describe('textos', () => {
  it('etiquetas y pasado', () => {
    expect(etiquetaAccion('iniciar', true)).toBe('Tomar')
    expect(etiquetaAccion('iniciar', false)).toBe('Iniciar')
    expect(pasadoAccion('finalizar')).toBe('finalizaste')
  })
  it('título de envasado', () => {
    expect(tituloTarea(tarea({ entidad: 'fabricacion', producto: 'Cloro-test', litros: 200, producto_tipo: 'polvo' }))).toBe('Cloro-test · 200 kg')
    expect(tituloTarea(tarea({ entidad: 'fabricacion', producto: 'Lavandina', litros: 1000, producto_tipo: 'liquido' }))).toBe('Lavandina · 1000 L')
    expect(tituloTarea(tarea({ entidad: 'envasado', producto: 'Lavandina', cantidad: 120, presentacion: '5L' }))).toBe(
      'Lavandina · 120 × 5L',
    )
  })
})

describe('título de envasado con descripción', () => {
  it('usa la descripción del producto terminado y la cantidad', () => {
    expect(
      tituloTarea(tarea({ entidad: 'envasado', producto: 'Limpiador', cantidad: 630, presentacion: '1.5 L', descripcion: 'Limpiador Prueba x 1.5 L' })),
    ).toBe('Limpiador Prueba x 1.5 L · 630')
  })
})

describe('acciones del panel', () => {
  it('finalizar una fabricación que espera envasado es cerrar con merma, y lo confirma con su consecuencia', () => {
    expect(etiquetaPanel('fabricacion', 'para_envasar', 'finalizar')).toBe('Cerrar con merma')
    expect(confirmacionPanel('fabricacion', 'para_envasar', 'finalizar')).toBe('¿Cerrar sin envasar?')
  })

  it('el resto de las acciones conserva su nombre y su "¿Seguro?"', () => {
    expect(etiquetaPanel('fabricacion', 'fabricando', 'finalizar')).toBe('Finalizar')
    expect(etiquetaPanel('envasado', 'activo', 'finalizar')).toBe('Finalizar')
    expect(confirmacionPanel('fabricacion', 'cola', 'cancelar')).toBe('¿Seguro?')
  })
})

const op = (id: string) => ({ empleado_id: id, nombre: id, desde: '2026-10-21T10:00:00Z' })

describe('clasificación por participación', () => {
  it('separa mías, en curso ajenas y disponibles', () => {
    const mia = tarea({ estado: 'fabricando', operarias: [op('E1'), op('E2')] })
    const ajena = tarea({ estado: 'fabricando', operarias: [op('E2')] })
    const cola = tarea({ estado: 'cola' })
    const r = clasificarTareas([mia, ajena, cola], 'E1')
    expect(r.mias).toEqual([mia])
    expect(r.enCurso).toEqual([ajena])
    expect(r.disponibles).toEqual([cola])
  })
  it('estadoOperaria usa operarias', () => {
    const t = tarea({ estado: 'fabricando', corriendo: true, operarias: [op('E1')] })
    expect(estadoOperaria([t], 'E1')).toBe('trabajando')
    expect(estadoOperaria([t], 'E2')).toBeNull()
  })
  it('esUltima', () => {
    expect(esUltima(tarea({ estado: 'activo', operarias: [op('E1')] }), 'E1')).toBe(true)
    expect(esUltima(tarea({ estado: 'activo', operarias: [op('E1'), op('E2')] }), 'E1')).toBe(false)
  })
})

describe('cantidades', () => {
  it('envasado y fraccionado se declaran en unidades; la fabricación en L, o kg si es polvo (032)', () => {
    expect(unidadDeclarada({ entidad: 'envasado', producto_tipo: 'polvo' })).toBe('u')
    expect(unidadDeclarada({ entidad: 'fraccionado', producto_tipo: 'polvo' })).toBe('u')
    expect(unidadDeclarada({ entidad: 'fabricacion', producto_tipo: 'polvo' })).toBe('kg')
    expect(unidadDeclarada({ entidad: 'fabricacion', producto_tipo: 'liquido' })).toBe('L')
    expect(unidadDeclarada({ entidad: 'fabricacion', producto_tipo: null })).toBe('L')
  })
  it('pideCantidad: envasado/fraccionado al salir y finalizar; la fabricación solo al dejarla a medias', () => {
    expect(pideCantidad('envasado', 'finalizar')).toBe(true)
    expect(pideCantidad('fraccionado', 'salir')).toBe(true)
    expect(pideCantidad('fabricacion', 'finalizar')).toBe(false)
    expect(pideCantidad('fabricacion', 'salir')).toBe(true)
  })
  it('preguntaCantidad', () => {
    expect(preguntaCantidad('fraccionado', 'u', 'yo')).toBe('¿Cuántas unidades fraccionaste?')
    expect(preguntaCantidad('envasado', 'u', 'cada una')).toBe('¿Cuántas unidades envasó cada una?')
    expect(preguntaCantidad('fabricacion', 'L', 'yo')).toBe('¿Cuántos litros fabricaste?')
    expect(preguntaCantidad('fabricacion', 'kg', 'Ana')).toBe('¿Cuántos kg fabricó Ana?')
  })
  it('parsearCantidad', () => {
    expect(parsearCantidad('12,5')).toBe(12.5)
    expect(parsearCantidad('12.5')).toBe(12.5)
    for (const x of ['0', '', '-3', 'abc', '1,2,3']) expect(parsearCantidad(x)).toBeNull()
  })
})

describe('filas sin operarias (demo)', () => {
  it('sin operarias y con operaria_1 en curso es mía, sin tirar', () => {
    const t = { ...tarea({ estado: 'activo', operaria_1: 'E1' }), operarias: undefined } as unknown as Tarea
    expect(clasificarTareas([t], 'E1').mias).toEqual([t])
    expect(estadoOperaria([t], 'E1')).toBeNull()
  })
})

describe('fabricación rechazada en control', () => {
  it('vuelve sin nadie: no cae a operaria_1, está en curso para todas y no cuenta como suya', () => {
    const t = tarea({ estado: 'fabricando', operaria_1: 'E1', operarias: [], control_intento: 2, control_rechazo: 'pH alto', corriendo: true })
    const c = clasificarTareas([t], 'E1')
    expect(c.mias).toEqual([])
    expect(c.enCurso).toEqual([t])
    expect(clasificarTareas([t], 'E2').enCurso).toEqual([t])
    expect(estadoOperaria([t], 'E1')).toBeNull()
    expect(esUltima(t, 'E1')).toBe(false)
  })
  it('pausada también va a «sumarme»', () => {
    const t = tarea({ estado: 'pausada', operaria_1: 'E1', operarias: [], control_intento: 3 })
    expect(clasificarTareas([t], 'E1').enCurso).toEqual([t])
    expect(estadoOperaria([t], 'E1')).toBeNull()
  })
  it('con operarias sumadas, es de quienes se sumaron', () => {
    const t = tarea({ estado: 'fabricando', operaria_1: 'E1', operarias: [{ empleado_id: 'E2', nombre: 'Rosa Díaz', desde: '' }], control_intento: 2, corriendo: true })
    expect(clasificarTareas([t], 'E2').mias).toEqual([t])
    expect(clasificarTareas([t], 'E1').enCurso).toEqual([t])
  })
  it('primer intento sin operarias (anterior a la 014) sigue cayendo a operaria_1', () => {
    const t = tarea({ estado: 'fabricando', operaria_1: 'E1', operarias: [], control_intento: 1, corriendo: true })
    expect(clasificarTareas([t], 'E1').mias).toEqual([t])
  })
})

describe('pideVencimiento', () => {
  const t = (vencimiento: string | null, vida_util_meses: number | null) => ({ vencimiento, vida_util_meses })
  it('solo sin fecha y sin plazo', () => {
    expect(pideVencimiento(t(null, null))).toBe(true)
    expect(pideVencimiento(t(null, 12))).toBe(false)
    expect(pideVencimiento(t('2027-12-02', null))).toBe(false)
    expect(pideVencimiento(t('2027-12-02', 12))).toBe(false)
  })
})
