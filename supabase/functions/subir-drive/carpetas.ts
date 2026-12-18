// Carpetas de Drive permitidas y validación del pedido de subir-drive.
// Sin imports de Deno: lo carga también vitest.
export const CARPETAS = {
  FABRICACION: '1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_',
  ENVASADO: '1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz',
  FRACCIONADO: '14orXq8yoJ4tREiUmE5kT73iNWdBwExo0',
  TERMINADAS: '1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z',
} as const

// Las etiquetas de pallet (052) van a PRODUCCION COMPROBANTES / ETIQUETAS / <AAAA-MM-DD>: el Apps Script crea
// esas dos carpetas si no existen, así que no tienen id fijo; se manda la carpeta raíz y la ruta.
export const RAIZ = '1_OoUr71haP3fz-slJA-l1NEAPpvBTuRn'
export const ETIQUETAS = 'ETIQUETAS'

export type Carpeta = keyof typeof CARPETAS | typeof ETIQUETAS

export type Pedido = {
  envio: string
  carpeta: Carpeta
  nombre: string
  drive_id: string | null
  pdf: string
  /** Solo para ETIQUETAS: el día (AAAA-MM-DD). */
  subcarpeta: string | null
}

/** Lo que recibe el Apps Script: id de la carpeta y, para las etiquetas, la ruta de subcarpetas a crear o usar. */
export function destino(p: Pedido): { carpeta: string; ruta: string[] | null } {
  return p.carpeta === ETIQUETAS ? { carpeta: RAIZ, ruta: [ETIQUETAS, p.subcarpeta!] } : { carpeta: CARPETAS[p.carpeta], ruta: null }
}

export function validarPedido(x: unknown): { ok: true; pedido: Pedido } | { ok: false; error: string } {
  if (typeof x !== 'object' || x === null) return { ok: false, error: 'pedido inválido' }
  const p = x as Record<string, unknown>
  // id de la fila de drive_envios: el script marca el archivo con él para no duplicarlo si se reintenta
  if (typeof p.envio !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.envio)) return { ok: false, error: 'envio inválido' }
  if (typeof p.carpeta !== 'string' || (p.carpeta !== ETIQUETAS && !Object.prototype.hasOwnProperty.call(CARPETAS, p.carpeta))) {
    return { ok: false, error: 'carpeta desconocida' }
  }
  const dia = typeof p.subcarpeta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.subcarpeta) ? p.subcarpeta : null
  if (p.carpeta === ETIQUETAS && !dia) return { ok: false, error: 'falta el día de la etiqueta' }
  if (typeof p.nombre !== 'string' || !p.nombre.trim() || !p.nombre.toLowerCase().endsWith('.pdf')) {
    return { ok: false, error: 'el nombre debe terminar en .pdf' }
  }
  if (typeof p.pdf !== 'string' || !p.pdf) return { ok: false, error: 'falta el pdf' }
  if (p.drive_id !== null && p.drive_id !== undefined && typeof p.drive_id !== 'string') {
    return { ok: false, error: 'drive_id inválido' }
  }
  return {
    ok: true,
    pedido: {
      envio: p.envio,
      carpeta: p.carpeta as Carpeta,
      nombre: p.nombre,
      drive_id: (p.drive_id as string | null | undefined) ?? null,
      pdf: p.pdf,
      subcarpeta: p.carpeta === ETIQUETAS ? dia : null,
    },
  }
}
