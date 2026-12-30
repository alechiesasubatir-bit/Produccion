import { describe, expect, it } from 'vitest'
import { mensajeError } from './errores'
import { fetchAll } from './fetchAll'

describe('mensajeError', () => {
  it('ROL_NO_PERMITIDO', () => {
    expect(mensajeError({ codigo: 'ROL_NO_PERMITIDO' }).texto).toBe('Eso no se puede hacer desde acá.')
  })
  it('declarar a Macrosoft (050)', () => {
    expect(mensajeError({ codigo: 'YA_DECLARADO' }).texto).toBe('Ya está declarado a Macrosoft.')
    expect(mensajeError({ codigo: 'NO_DISPONIBLE' }).texto).toBe('Algún renglón ya no está pendiente; se actualizó la lista.')
  })
  it('PIN incorrecto', () => {
    expect(mensajeError({ message: 'PIN_INCORRECTO' })).toEqual({
      codigo: 'PIN_INCORRECTO',
      texto: 'PIN incorrecto. Probá de nuevo.',
    })
  })

  it('PIN bloqueado', () => {
    expect(mensajeError({ message: 'PIN_BLOQUEADO' }).texto).toBe('Demasiados intentos. Esperá un minuto.')
  })

  it('transición inválida usa el detalle', () => {
    expect(mensajeError({ message: 'TRANSICION_INVALIDA', details: 'ya la finalizó Laura Paz a las 14:02' }).texto).toBe(
      'Esta tarea ya la finalizó Laura Paz a las 14:02.',
    )
  })

  it('operaria ocupada usa el detalle', () => {
    expect(mensajeError({ message: 'OPERARIA_OCUPADA', details: 'Lavandina 5L' }).texto).toBe('Ya estás envasando Lavandina 5L.')
  })

  it('respuesta {ok:false} de accion()', () => {
    expect(mensajeError({ ok: false, codigo: 'OPERARIA_OCUPADA', detalle: 'Lavandina 5L' })).toEqual({
      codigo: 'OPERARIA_OCUPADA',
      texto: 'Ya estás envasando Lavandina 5L.',
    })
  })

  it('tanque con orden abierta (constraint única)', () => {
    expect(
      mensajeError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "fabricaciones_tanque_abierta_uk"',
      }),
    ).toEqual({ codigo: 'TANQUE_OCUPADO', texto: 'Ese tanque ya tiene una orden abierta.' })
  })

  it('tanque ocupado al iniciar (061): nombra el tanque', () => {
    expect(mensajeError({ ok: false, codigo: 'TANQUE_OCUPADO', detalle: 'T-3' })).toEqual({
      codigo: 'TANQUE_OCUPADO',
      texto: 'El tanque T-3 todavía está ocupado.',
    })
  })

  it('operaria duplicada', () => {
    expect(
      mensajeError({ code: '23505', message: 'duplicate key value violates unique constraint "operarias_pkey"' }).texto,
    ).toBe('Esa persona ya es operaria.')
  })

  it('no se puede cambiar el propio rol', () => {
    expect(mensajeError({ code: '42501', message: 'NO_PROPIO_ROL', details: 'No podés cambiar tu propio rol.' })).toEqual({
      codigo: 'NO_PROPIO_ROL',
      texto: 'No podés cambiar tu propio rol.',
    })
  })

  it('PIN inválido', () => {
    expect(mensajeError({ code: '22023', message: 'PIN_INVALIDO' }).texto).toBe('El PIN son 4 dígitos.')
  })

  it('sin red', () => {
    expect(mensajeError(new TypeError('Failed to fetch'))).toEqual({
      codigo: 'RED',
      texto: 'Sin conexión. Revisá el WiFi.',
    })
  })

  it('MP incompleta usa el detalle', () => {
    expect(mensajeError({ ok: false, codigo: 'MP_INCOMPLETA', detalle: '2' }).texto).toBe('Faltan 2 MP por completar.')
  })

  it('MP incompleta sin detalle', () => {
    expect(mensajeError({ ok: false, codigo: 'MP_INCOMPLETA' }).texto).toBe('Faltan algunas MP por completar.')
  })

  it('lote duplicado', () => {
    expect(mensajeError({ ok: false, codigo: 'LOTE_DUPLICADO' }).texto).toBe('Ya existe una fabricación con ese lote.')
  })

  it('datos inválidos', () => {
    expect(mensajeError({ ok: false, codigo: 'DATOS_INVALIDOS' }).texto).toBe('Faltan datos o hay datos inválidos en la orden.')
  })

  it('cualquier otro error', () => {
    expect(mensajeError(new Error('boom'))).toEqual({
      codigo: 'DESCONOCIDO',
      texto: 'Algo salió mal. Avisá a la encargada.',
    })
  })
})

describe('fetchAll', () => {
  it('pagina hasta recibir una página incompleta', async () => {
    const tamaños = [1000, 1000, 3]
    const llamadas: Array<[number, number]> = []
    const filas = await fetchAll<number>(async (from, to) => {
      llamadas.push([from, to])
      const n = tamaños[llamadas.length - 1]
      return { data: Array.from({ length: n }, (_, i) => from + i), error: null }
    })
    expect(filas).toHaveLength(2003)
    expect(llamadas).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ])
  })
})

describe('mensajeError: operarias múltiples', () => {
  it.each([
    ['YA_PARTICIPA', 'Ya estás en esta orden.'],
    ['NO_PARTICIPA', 'No estás en esta orden.'],
    ['ULTIMA_OPERARIA', 'Sos la última: dejala sin terminar o finalizala.'],
    ['CANTIDAD_REQUERIDA', 'Falta declarar cuánto se envasó.'],
    ['ETIQUETA_INACTIVA', 'Esa etiqueta está desactivada.'],
  ])('%s', (codigo, texto) => {
    expect(mensajeError({ codigo })).toEqual({ codigo, texto })
  })
})

describe('mensajeError: envasado por documento (trigger y RPC)', () => {
  it.each([
    ['SIN_TANQUE', 'Esta orden todavía no tiene tanque: asignale uno primero.'],
    ['GRANEL_DISTINTO', 'Ese tanque tiene otro granel.'],
    ['NO_EDITABLE', 'Este envasado ya terminó: no se puede modificar.'],
    ['TANQUE_EN_USO', 'El envasado ya empezó: para cambiar de tanque cancelalo y creá uno nuevo.'],
  ])('%s llega como message del trigger (PC001)', (message, texto) => {
    expect(mensajeError({ message, code: 'PC001' })).toEqual({ codigo: message, texto })
  })

  it('TRANSICION_INVALIDA del trigger sin detalle', () => {
    expect(mensajeError({ message: 'TRANSICION_INVALIDA', code: 'PC001' })).toMatchObject({ codigo: 'TRANSICION_INVALIDA' })
  })
})

describe('mensajeError: pausa general', () => {
  it('CANTIDAD_REQUERIDA de pausa_general nombra a la operaria y la orden', () => {
    expect(mensajeError({ codigo: 'CANTIDAD_REQUERIDA', detalle: 'Ana Gómez en Lavandina 5 L' }).texto).toBe(
      'Falta la cantidad de Ana Gómez en Lavandina 5 L.',
    )
    expect(mensajeError({ codigo: 'CANTIDAD_REQUERIDA', detalle: null }).texto).toBe('Falta declarar cuánto se envasó.')
  })

  it('PAUSA_GENERAL incluye la hora', () => {
    const r = mensajeError({ codigo: 'PAUSA_GENERAL', detalle: '18:05' })
    expect(r.codigo).toBe('PAUSA_GENERAL')
    expect(r.texto).toBe('La planta está en pausa general desde las 18:05. La encargada la levanta con Arranque.')
  })

  it.each([
    ['PAUSA_GENERAL_ACTIVA', 'Ya hay una pausa general en curso.'],
    ['SIN_PAUSA_GENERAL', 'No hay ninguna pausa general en curso.'],
    ['SIN_ORDENES', 'No hay órdenes en marcha para pausar.'],
  ])('%s', (codigo, texto) => {
    expect(mensajeError({ codigo })).toEqual({ codigo, texto })
  })

  it('SIN_OPERARIAS nombra la orden', () => {
    expect(mensajeError({ codigo: 'SIN_OPERARIAS', detalle: 'Lavandina 5 L' }).texto).toBe(
      'Cada orden que se reanuda necesita al menos una operaria (Lavandina 5 L).',
    )
  })
})

describe('mensajeError: datos mal formados', () => {
  it.each(['22P02', '22003', '22007', '23502', '23514'])('el error %s de Postgres pide revisar los datos', (code) => {
    expect(mensajeError({ code, message: 'invalid input syntax for type numeric: "abc"' })).toEqual({
      codigo: 'DATOS_INVALIDOS',
      texto: 'Faltan datos o hay datos inválidos en la orden.',
    })
  })

  it('otros errores de Postgres siguen siendo desconocidos', () => {
    expect(mensajeError({ code: '42501', message: 'permission denied' }).codigo).toBe('DESCONOCIDO')
  })
})

describe('envasados que se pasan del granel (036)', () => {
  it('DIFERENCIA_SIN_DECLARAR cuenta cuánto falta declarar (045)', () => {
    expect(mensajeError({ ok: false, codigo: 'DIFERENCIA_SIN_DECLARAR', detalle: '{"tipo": "sobrante", "litros": 330, "unidad": "L"}' }).texto).toBe(
      'Lo declarado no coincide con el PDF: faltan declarar 330 L como sobrante.',
    )
  })

  it('GRANEL_EXCEDIDO usa el detalle', () => {
    expect(mensajeError({ ok: false, codigo: 'GRANEL_EXCEDIDO', detalle: 'suman 105 L y el granel es 100 L' }).texto).toBe(
      'Los envasados de este lote suman 105 L y el granel es 100 L. Hay que borrarlos y cargar el envasado correcto.',
    )
  })
  it('SIN_EXCESO', () => {
    expect(mensajeError({ ok: false, codigo: 'SIN_EXCESO', detalle: null }).texto).toBe('Ya está corregido.')
  })
  it('ETIQUETADO_EN_CURSO: del RPC (jsonb) y del trigger de borrado (PC001)', () => {
    const texto = 'No se puede borrar: su etiquetado está en curso. Terminalo o cancelalo primero.'
    expect(mensajeError({ ok: false, codigo: 'ETIQUETADO_EN_CURSO', detalle: null })).toEqual({ codigo: 'ETIQUETADO_EN_CURSO', texto })
    expect(mensajeError({ message: 'ETIQUETADO_EN_CURSO', code: 'PC001' })).toEqual({ codigo: 'ETIQUETADO_EN_CURSO', texto })
  })
  it('NADA_PARA_BORRAR', () => {
    expect(mensajeError({ ok: false, codigo: 'NADA_PARA_BORRAR', detalle: null }).texto).toBe(
      'Ya empezaron todos: no quedan envasados sin iniciar para borrar.',
    )
  })
})

describe('liberación con firma (037)', () => {
  it('SIN_FIRMA', () => {
    expect(mensajeError({ ok: false, codigo: 'SIN_FIRMA', detalle: null }).texto).toBe(
      'Para liberar necesitás tu firma cargada en Configuración → Firmas.',
    )
  })
})

describe('materias primas a mano (038)', () => {
  it('SIN_MP', () => {
    expect(mensajeError({ ok: false, codigo: 'SIN_MP', detalle: null }).texto).toBe(
      'La fabricación no tiene materias primas cargadas: el administrador las carga desde el detalle de la fabricación.',
    )
  })
})

describe('pallets (039)', () => {
  it('SIN_CAMBIOS', () => {
    expect(mensajeError({ ok: false, codigo: 'SIN_CAMBIOS', detalle: null }).texto).toBe('Ese pallet ya estaba retirado.')
    expect(mensajeError({ ok: false, codigo: 'PALLET_CERRADO', detalle: null }).texto).toBe('Ese pallet ya se cerró.')
  })

  it('NO_ASIGNADA nombra a quienes espera la orden', () => {
    expect(mensajeError({ codigo: 'NO_ASIGNADA', detalle: 'Ana, Rosa' }).texto).toBe(
      'Esta orden espera a Ana, Rosa: iniciala con ellas o cambiá la asignación.',
    )
  })
})
