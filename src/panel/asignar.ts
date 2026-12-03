import type { FilaFlujo } from '../domain/flujo'
import { accionPorOperaria } from '../lib/acciones'
import type { CodigoError } from '../lib/errores'

export type Candidata = { empleado_id: string; nombre: string; ocupadaEn: string | null }
type PersonaFila = { empleado_id: string; nombre: string; rol?: string; activo?: boolean }
type OrdenEnvasable = { entidad: 'envasado' | 'fraccionado'; id: string; estado: string }

export type ResultadoAsignar = { ok: true } | { ok: false; texto: string; codigo?: CodigoError }

const nombreOrden = (f: FilaFlujo) =>
  `${f.entidad === 'envasado' ? 'Envasado' : 'Fraccionado'} ${f.tanque_codigo ?? f.descripcion ?? ''}`.trim()

// Operarias que se pueden asignar (rol 'operaria', activas) y dónde está ocupada cada una: una operaria
// trabaja en un solo envasado o fraccionado a la vez. `excluir`: las que ya están en la orden.
export function candidatasDe(personas: PersonaFila[], flujo: FilaFlujo[], excluir: string[] = []): Candidata[] {
  const ocupadas = new Map<string, string>()
  for (const f of flujo) {
    if (f.entidad === 'fabricacion' || f.estado !== 'activo') continue
    for (const o of f.operarias ?? []) ocupadas.set(o.empleado_id, nombreOrden(f))
  }
  return personas
    .filter((p) => p.rol === 'operaria' && p.activo !== false && !excluir.includes(p.empleado_id))
    .map((p) => ({ empleado_id: p.empleado_id, nombre: p.nombre, ocupadaEn: ocupadas.get(p.empleado_id) ?? null }))
}

// Las respuestas de accion() le hablan a la operaria («Ya estás envasando …»); acá lee la encargada.
const yaEstaEn = (detalle?: string) => `ya está en ${detalle ?? 'otra orden'}`
// La encargada (la que firma con `registra`) no edita órdenes: el vencimiento lo carga un administrador.
const VENCIMIENTO_ENCARGADA = 'Falta el vencimiento: pedile a un administrador que lo cargue.'

// En cola, la primera operaria inicia la orden y las demás se suman; en una orden ya iniciada (o pausada)
// todas se suman. Corta en la primera falla: lo hecho hasta ahí queda hecho.
export async function asignar(
  orden: OrdenEnvasable,
  ids: string[],
  nombres: Map<string, string>,
  registra?: string,
): Promise<ResultadoAsignar> {
  for (const [i, empleadoId] of ids.entries()) {
    const inicia = i === 0 && orden.estado === 'cola'
    const r = await accionPorOperaria({
      entidad: orden.entidad,
      id: orden.id,
      accion: inicia ? 'iniciar' : 'sumarse',
      empleadoId,
      ...(registra && { registra }),
    })
    if (r.ok) continue
    const quien = nombres.get(empleadoId) ?? 'la operaria'
    const ocupada = r.codigo === 'OPERARIA_OCUPADA'
    if (r.codigo === 'NO_AUTORIZADO') return { ok: false, codigo: r.codigo, texto: r.texto }
    if (r.codigo === 'VENCIMIENTO_FALTA' && registra) return { ok: false, texto: VENCIMIENTO_ENCARGADA }
    if (inicia) return { ok: false, texto: ocupada ? `${quien} ${yaEstaEn(r.detalle)}.` : r.texto }
    return { ok: false, texto: `No pude sumar a ${quien}: ${ocupada ? `${yaEstaEn(r.detalle)}.` : r.texto}` }
  }
  return { ok: true }
}
