// Carpetas de Drive permitidas y validación del pedido de subir-drive.
// Sin imports de Deno: lo carga también vitest.
export const CARPETAS = {
  FABRICACION: '1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_',
  ENVASADO: '1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz',
  FRACCIONADO: '14orXq8yoJ4tREiUmE5kT73iNWdBwExo0',
  TERMINADAS: '1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z',
} as const

export type Carpeta = keyof typeof CARPETAS

export type Pedido = { envio: string; carpeta: Carpeta; nombre: string; drive_id: string | null; pdf: string }

export function validarPedido(x: unknown): { ok: true; pedido: Pedido } | { ok: false; error: string } {
  if (typeof x !== 'object' || x === null) return { ok: false, error: 'pedido inválido' }
  const p = x as Record<string, unknown>
  // id de la fila de drive_envios: el script marca el archivo con él para no duplicarlo si se reintenta
  if (typeof p.envio !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.envio)) return { ok: false, error: 'envio inválido' }
  if (typeof p.carpeta !== 'string' || !Object.prototype.hasOwnProperty.call(CARPETAS, p.carpeta)) {
    return { ok: false, error: 'carpeta desconocida' }
  }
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
    },
  }
}
