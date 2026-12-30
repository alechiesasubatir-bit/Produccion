import { leerDiferencia, textoDiferencia } from '../domain/sobranteMerma'
export type CodigoError =
  | 'NO_AUTORIZADO'
  | 'ROL_NO_PERMITIDO'
  | 'PIN_INCORRECTO'
  | 'PIN_BLOQUEADO'
  | 'OPERARIA_INACTIVA'
  | 'TRANSICION_INVALIDA'
  | 'OPERARIA_OCUPADA'
  | 'TANQUE_NO_LISTO'
  | 'NO_ENCONTRADO'
  | 'TANQUE_OCUPADO'
  | 'OPERARIA_DUPLICADA'
  | 'NO_PROPIO_ROL'
  | 'PIN_INVALIDO'
  | 'NOMBRE_DUPLICADO'
  | 'MP_INCOMPLETA'
  | 'VENCIMIENTO_FALTA'
  | 'OPERARIA_REQUERIDA'
  | 'FABRICANTE_REQUERIDA'
  | 'LOTE_DUPLICADO'
  | 'DATOS_INVALIDOS'
  | 'YA_PARTICIPA'
  | 'NO_PARTICIPA'
  | 'ULTIMA_OPERARIA'
  | 'CANTIDAD_REQUERIDA'
  | 'MOTIVO_REQUERIDO'
  | 'ETIQUETA_INACTIVA'
  | 'SIN_TANQUE'
  | 'CAPACIDAD_EXCEDIDA'
  | 'COLA_CAMBIO'
  | 'TANQUE_SIN_VERIFICAR'
  | 'GRANEL_EXCEDIDO'
  | 'SIN_EXCESO'
  | 'NADA_PARA_BORRAR'
  | 'ETIQUETADO_EN_CURSO'
  | 'SIN_FIRMA'
  | 'SIN_MP'
  | 'SIN_CAMBIOS'
  | 'GRANEL_DISTINTO'
  | 'PALLET_SIN_OPERARIA'
  | 'PALLET_CERRADO'
  | 'NO_EDITABLE'
  | 'TANQUE_EN_USO'
  | 'DIFERENCIA_SIN_DECLARAR'
  | 'PAUSA_GENERAL'
  | 'PAUSA_GENERAL_ACTIVA'
  | 'SIN_PAUSA_GENERAL'
  | 'SIN_ORDENES'
  | 'SIN_OPERARIAS'
  | 'NO_ASIGNADA'
  | 'YA_DECLARADO'
  | 'NO_DISPONIBLE'
  | 'RED'
  | 'DESCONOCIDO'

const TEXTOS: Record<CodigoError, (detalle: string | null) => string> = {
  NO_AUTORIZADO: () => 'No tenés permiso para esta acción.',
  ROL_NO_PERMITIDO: () => 'Eso no se puede hacer desde acá.',
  PIN_INCORRECTO: () => 'PIN incorrecto. Probá de nuevo.',
  PIN_BLOQUEADO: () => 'Demasiados intentos. Esperá un minuto.',
  OPERARIA_INACTIVA: () => 'Tu usuario está inactivo. Avisá a la encargada.',
  TRANSICION_INVALIDA: (d) => (d ? `Esta tarea ${d}.` : 'Esta tarea ya cambió de estado.'),
  OPERARIA_OCUPADA: (d) => (d ? `Ya estás envasando ${d}.` : 'Ya estás en otro envasado.'),
  TANQUE_NO_LISTO: () => 'El tanque todavía no está listo para envasar.',
  NO_ENCONTRADO: () => 'La tarea ya no existe.',
  // detalle de accion(iniciar) y verificar_tanque_limpio (061): el código del tanque
  TANQUE_OCUPADO: (d) => (d ? `El tanque ${d} todavía está ocupado.` : 'Ese tanque ya tiene una orden abierta.'),
  OPERARIA_DUPLICADA: () => 'Esa persona ya es operaria.',
  NO_PROPIO_ROL: () => 'No podés cambiar tu propio rol.',
  PIN_INVALIDO: () => 'El PIN son 4 dígitos.',
  NOMBRE_DUPLICADO: () => 'Ya existe uno con ese nombre.',
  MP_INCOMPLETA: (d) => `Faltan ${d ?? 'algunas'} MP por completar.`,
  VENCIMIENTO_FALTA: () => 'Falta la fecha de vencimiento: cargala para iniciar.',
  FABRICANTE_REQUERIDA: () => 'Para iniciar una fabricación hace falta una fabricante: elegí quién la fabrica.',
  OPERARIA_REQUERIDA: () => 'Para iniciar hace falta una operaria: asignala en la orden o que la tome desde la tablet.',
  LOTE_DUPLICADO: () => 'Ya existe una fabricación con ese lote.',
  DATOS_INVALIDOS: () => 'Faltan datos o hay datos inválidos en la orden.',
  YA_PARTICIPA: () => 'Ya estás en esta orden.',
  NO_PARTICIPA: () => 'No estás en esta orden.',
  ULTIMA_OPERARIA: () => 'Sos la última: dejala sin terminar o finalizala.',
  // detalle solo desde pausa_general(): «<operaria> en <producto> <presentación>»
  MOTIVO_REQUERIDO: (d) =>
    d === 'fabricacion' ? 'Falta el motivo de la pausa.' : d ? `Falta explicar por qué es 0 lo de ${d}.` : 'Falta explicar por qué la cantidad es 0.',
  CANTIDAD_REQUERIDA: (d) => (d ? `Falta la cantidad de ${d}.` : 'Falta declarar cuánto se envasó.'),
  ETIQUETA_INACTIVA: () => 'Esa etiqueta está desactivada.',
  SIN_TANQUE: () => 'Esta orden todavía no tiene tanque: asignale uno primero.',
  // detalle de asignar_tanque(): la capacidad del tanque en litros
  CAPACIDAD_EXCEDIDA: (d) => (d ? `No entra: ese tanque es de ${d} L.` : 'No entra en ese tanque.'),
  TANQUE_SIN_VERIFICAR: () => 'Falta verificar que el tanque está limpio.',
  // detalle de accion() (036): «suman 105 L y el granel es 100 L»
  GRANEL_EXCEDIDO: (d) =>
    `Los envasados de este lote ${d ?? 'suman más que el granel'}. Hay que borrarlos y cargar el envasado correcto.`,
  SIN_EXCESO: () => 'Ya está corregido.',
  NADA_PARA_BORRAR: () => 'Ya empezaron todos: no quedan envasados sin iniciar para borrar.',
  // (060) borrar un envasado/fraccionado cuyo etiquetado está en marcha o pausado (RPC o trigger)
  ETIQUETADO_EN_CURSO: () => 'No se puede borrar: su etiquetado está en curso. Terminalo o cancelalo primero.',
  SIN_FIRMA: () => 'Para liberar necesitás tu firma cargada en Configuración → Firmas.',
  SIN_CAMBIOS: () => 'Ese pallet ya estaba retirado.',
  SIN_MP: () => 'La fabricación no tiene materias primas cargadas: el administrador las carga desde el detalle de la fabricación.',
  COLA_CAMBIO: () => 'La cola cambió mientras la ordenabas: ya está actualizada, probá de nuevo.',
  GRANEL_DISTINTO: () => 'Ese tanque tiene otro granel.',
  PALLET_SIN_OPERARIA: () => 'Elegí de qué operaria es el pallet (tiene que haber pasado por la orden).',
  PALLET_CERRADO: () => 'Ese pallet ya se cerró.',
  NO_EDITABLE: () => 'Este envasado ya terminó: no se puede modificar.',
  // detalle de accion() (045): {"tipo": "sobrante", "litros": 330, "unidad": "L"}
  DIFERENCIA_SIN_DECLARAR: (d) => {
    const dif = leerDiferencia(d)
    return dif ? textoDiferencia(dif) : 'Lo declarado no coincide con el PDF: falta declarar la diferencia como sobrante o merma.'
  },
  TANQUE_EN_USO: () => 'El envasado ya empezó: para cambiar de tanque cancelalo y creá uno nuevo.',
  PAUSA_GENERAL: (d) =>
    `La planta está en pausa general${d ? ` desde las ${d}` : ''}. La encargada la levanta con Arranque.`,
  PAUSA_GENERAL_ACTIVA: () => 'Ya hay una pausa general en curso.',
  SIN_PAUSA_GENERAL: () => 'No hay ninguna pausa general en curso.',
  SIN_ORDENES: () => 'No hay órdenes en marcha para pausar.',
  SIN_OPERARIAS: (d) => `Cada orden que se reanuda necesita al menos una operaria${d ? ` (${d})` : ''}.`,
  YA_DECLARADO: () => 'Ya está declarado a Macrosoft.',
  NO_DISPONIBLE: () => 'Algún renglón ya no está pendiente; se actualizó la lista.',
  NO_ASIGNADA: (d) => `Esta orden espera a ${d ?? 'otras operarias'}: iniciala con ellas o cambiá la asignación.`,
  RED: () => 'Sin conexión. Revisá el WiFi.',
  DESCONOCIDO: () => 'Algo salió mal. Avisá a la encargada.',
}

// Violaciones de constraint de Postgres (vienen de inserts directos del panel) → código propio.
const CONSTRAINTS: Array<[string, CodigoError]> = [
  ['fabricaciones_tanque_abierta_uk', 'TANQUE_OCUPADO'],
  ['operarias_pkey', 'OPERARIA_DUPLICADA'],
]

function esCodigo(x: unknown): x is CodigoError {
  return typeof x === 'string' && x in TEXTOS
}

function campo(err: object, nombre: string): unknown {
  return (err as Record<string, unknown>)[nombre]
}

// Fallas de red: fetch de Chrome/Firefox/Safari, y el {message:'TypeError: …'} con que postgrest-js
// resuelve (no rechaza) cuando no hay conexión.
const RED = /^(TypeError|FetchError)|Failed to fetch|Load failed|NetworkError|network/i

// Acepta errores de PostgREST ({message, details}), respuestas {ok:false, codigo, detalle}
// de produccion.accion() y fallas de red de fetch.
export function mensajeError(err: unknown): { codigo: CodigoError; texto: string } {
  if (err instanceof TypeError && RED.test(err.message)) {
    return { codigo: 'RED', texto: TEXTOS.RED(null) }
  }
  if (err && typeof err === 'object') {
    const codigo = campo(err, 'codigo') ?? campo(err, 'message')
    const detalle = campo(err, 'detalle') ?? campo(err, 'details')
    if (typeof codigo === 'string' && RED.test(codigo)) return { codigo: 'RED', texto: TEXTOS.RED(null) }
    if (campo(err, 'code') === '23505' && typeof codigo === 'string') {
      const c = CONSTRAINTS.find(([nombre]) => codigo.includes(nombre))
      if (c) return { codigo: c[1], texto: TEXTOS[c[1]](null) }
      return { codigo: 'NOMBRE_DUPLICADO', texto: TEXTOS.NOMBRE_DUPLICADO(null) }
    }
    if (esCodigo(codigo) && codigo !== 'RED' && codigo !== 'DESCONOCIDO') {
      return { codigo, texto: TEXTOS[codigo](typeof detalle === 'string' && detalle ? detalle : null) }
    }
    // Datos mal formados que la base rechaza al convertir o guardar (texto donde va un número, fuera
    // de rango, fecha inválida, campo obligatorio vacío, check): en vez del «Algo salió mal» genérico.
    const sqlstate = campo(err, 'code')
    if (typeof sqlstate === 'string' && (sqlstate.startsWith('22') || sqlstate === '23502' || sqlstate === '23514')) {
      return { codigo: 'DATOS_INVALIDOS', texto: TEXTOS.DATOS_INVALIDOS(null) }
    }
  }
  return { codigo: 'DESCONOCIDO', texto: TEXTOS.DESCONOCIDO(null) }
}
