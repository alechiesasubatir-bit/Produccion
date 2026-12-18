import type { FilaFlujo } from '../domain/flujo'
import { accionPorOperaria, asignarEnEspera } from '../lib/acciones'
import type { CodigoError } from '../lib/errores'

export type Candidata = { empleado_id: string; nombre: string; ocupadaEn: string | null; asignadaEn: string | null }
type PersonaFila = { empleado_id: string; nombre: string; rol?: string; activo?: boolean }
type OrdenEnvasable = { entidad: 'envasado' | 'fraccionado' | 'etiquetado'; id: string; estado: string; esperando?: string[] }

export type ResultadoAsignar = { ok: true; enEspera?: string[] } | { ok: false; texto: string; codigo?: CodigoError }

const nombreOrden = (f: FilaFlujo) =>
  `${f.entidad === 'envasado' ? 'Envasado' : 'Fraccionado'} ${f.tanque_codigo ?? f.descripcion ?? ''}`.trim()

// Operarias que se pueden asignar (rol 'operaria', activas) y dónde está ocupada cada una: una operaria
// trabaja en un solo envasado o fraccionado a la vez. `excluir`: las que ya están en la orden.
export function candidatasDe(personas: PersonaFila[], flujo: FilaFlujo[], excluir: string[] = [], ordenId?: string): Candidata[] {
  const ocupadas = new Map<string, string>()
  for (const f of flujo) {
    if (f.entidad === 'fabricacion' || f.estado !== 'activo') continue
    for (const o of f.operarias ?? []) ocupadas.set(o.empleado_id, nombreOrden(f))
  }
  // En espera de otra orden (la orden `ordenId` no cuenta: ahí ya es de ella).
  const enEspera = new Map<string, string>()
  for (const f of flujo) {
    if (f.entidad === 'fabricacion' || f.id === ordenId) continue
    for (const a of f.asignadas ?? []) enEspera.set(a.empleado_id, nombreOrden(f))
  }
  return personas
    .filter((p) => p.rol === 'operaria' && p.activo !== false && !excluir.includes(p.empleado_id))
    .map((p) => ({
      empleado_id: p.empleado_id,
      nombre: p.nombre,
      ocupadaEn: ocupadas.get(p.empleado_id) ?? null,
      asignadaEn: enEspera.get(p.empleado_id) ?? null,
    }))
}

// «Ana, Rosa y Luz»
export const unirNombres = (n: string[]) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : (n[0] ?? ''))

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
  ocupadas?: Set<string>,
): Promise<ResultadoAsignar> {
  const hayOcupadas = ids.some((id) => ocupadas?.has(id))
  // Con alguna ocupada, en cola todas quedan en espera (la orden no arranca sin gente); en una orden ya
  // iniciada las libres se suman y las ocupadas esperan, junto con las que ya esperaban (el RPC reemplaza el conjunto).
  const enCola = orden.estado === 'cola'
  const libres = hayOcupadas && !enCola ? ids.filter((id) => !ocupadas?.has(id)) : hayOcupadas ? [] : ids
  for (const [i, empleadoId] of libres.entries()) {
    const inicia = i === 0 && enCola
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
  if (!hayOcupadas) return { ok: true }
  const esperan = [...new Set(enCola ? ids : [...(orden.esperando ?? []).filter((id) => !libres.includes(id)), ...ids.filter((id) => ocupadas?.has(id))])]
  const r = await asignarEnEspera({ entidad: orden.entidad, id: orden.id, empleados: esperan, ...(registra && { registra }) })
  if (!r.ok) return { ok: false, texto: r.texto, ...(r.codigo === 'NO_AUTORIZADO' && { codigo: r.codigo }) }
  return { ok: true, enEspera: esperan.map((id) => nombres.get(id) ?? 'la operaria') }
}
