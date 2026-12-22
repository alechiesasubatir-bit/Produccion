// `fetch` falso para el cliente de Supabase en la DEMO: responde el mismo contrato HTTP de PostgREST
// (y de rpc) a partir del simulador en memoria. Ninguna request sale del navegador.
import type { Accion, Entidad, EntidadAccion } from '../domain/acciones'
import type { CantidadDeclarada, Fila, Simulador } from './simulador'

const JSON_H = { 'Content-Type': 'application/json' }
const responder = (cuerpo: unknown, status = 200) =>
  new Response(cuerpo === null ? null : JSON.stringify(cuerpo), { status, headers: JSON_H })

const IGNORAR = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'])

// Filtros PostgREST que usa la app: eq, neq, in, is, y los de rango gt, gte, lt, lte.
function filtrar(filas: Fila[], params: URLSearchParams): Fila[] {
  let r = filas
  for (const [col, expr] of params) {
    if (IGNORAR.has(col)) continue
    const punto = expr.indexOf('.')
    const op = expr.slice(0, punto)
    const valor = expr.slice(punto + 1)
    const texto = (f: Fila) => (f[col] === null || f[col] === undefined ? 'null' : String(f[col]))
    if (op === 'eq') r = r.filter((f) => texto(f) === valor)
    else if (op === 'neq') r = r.filter((f) => texto(f) !== valor)
    else if (op === 'is') r = r.filter((f) => texto(f) === valor)
    else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      // Números como números; fechas YYYY-MM-DD e ISO se comparan bien como texto.
      const cmp = (f: Fila) => {
        const x = f[col]
        if (x === null || x === undefined) return null
        const t = String(x)
        return typeof x === 'number' ? x - Number(valor) : t < valor ? -1 : t > valor ? 1 : 0
      }
      const ok = { gt: (c: number) => c > 0, gte: (c: number) => c >= 0, lt: (c: number) => c < 0, lte: (c: number) => c <= 0 }[op]
      r = r.filter((f) => {
        const c = cmp(f)
        return c !== null && ok(c)
      })
    } else if (op === 'in') {
      const lista = new Set(valor.replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, '')))
      r = r.filter((f) => lista.has(texto(f)))
    }
  }
  return r
}

function ordenar(filas: Fila[], order: string | null): Fila[] {
  if (!order) return filas
  const [col, dir] = order.split(',')[0].split('.')
  const signo = dir === 'desc' ? -1 : 1
  return [...filas].sort((a, b) => {
    const x = a[col]
    const y = b[col]
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * signo
    return String(x ?? '').localeCompare(String(y ?? '')) * signo
  })
}

async function cuerpo(init?: RequestInit): Promise<unknown> {
  if (!init?.body) return null
  return JSON.parse(typeof init.body === 'string' ? init.body : await new Response(init.body).text())
}

export function crearFetchDemo(sim: Simulador, onCambio: () => void): typeof fetch {
  return async (entrada, init) => {
    const pedido = entrada instanceof Request ? entrada : null
    const url = new URL(pedido ? pedido.url : String(entrada))
    const metodo = (init?.method ?? pedido?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers ?? pedido?.headers)

    if (url.pathname.startsWith('/auth/v1/')) return responder({}, 200)
    if (!url.pathname.startsWith('/rest/v1/')) return responder({ message: 'demo' }, 404)

    const ruta = url.pathname.slice('/rest/v1/'.length)

    if (ruta.startsWith('rpc/')) {
      const args = ((await cuerpo(init)) ?? {}) as Record<string, unknown>
      const texto = (k: string) => (args[k] === undefined || args[k] === null ? null : String(args[k]))
      let r: { ok: boolean } | null = null
      if (ruta === 'rpc/accion') {
        r = sim.accion(
          args.p_entidad as EntidadAccion,
          String(args.p_id),
          args.p_accion as Accion,
          texto('p_empleado_id'),
          (args.p_cantidades ?? null) as CantidadDeclarada[] | null,
          texto('p_registra'),
        )
      } else if (ruta === 'rpc/corregir_cantidad') {
        r = sim.corregirCantidad(String(args.p_participacion_id), Number(args.p_cantidad), texto('p_unidad'))
      } else if (ruta === 'rpc/set_vencimiento_orden') {
        r = sim.setVencimientoOrden(texto('p_entidad') as Entidad, String(args.p_id), texto('p_fecha'), texto('p_empleado_id'))
      } else if (ruta === 'rpc/set_vencimiento') {
        r = sim.setVencimiento(String(args.p_fab_id), texto('p_fecha'), texto('p_empleado_id'))
      } else if (ruta === 'rpc/enviar_parametros') {
        // la tablet envía los parámetros (037); la DEMO no guarda el envío: se libera desde el panel
        r = { ok: true }
      } else if (ruta === 'rpc/registrar_control') {
        const numero = (k: string) => (args[k] === null || args[k] === undefined ? null : Number(args[k]))
        const bool = (k: string) => (typeof args[k] === 'boolean' ? (args[k] as boolean) : null)
        r = sim.registrarControl({
          fabricacionId: String(args.p_fab_id),
          ph: numero('p_ph'),
          densidad: numero('p_densidad'),
          viscosidad: numero('p_viscosidad'),
          conParametros: bool('p_con_parametros'),
          perfumeOk: bool('p_perfume_ok'),
          perfumeComentario: texto('p_perfume_comentario'),
          visualOk: bool('p_visual_ok'),
          visualComentario: texto('p_visual_comentario'),
          observaciones: texto('p_observaciones'),
          resultado: texto('p_resultado'),
          firmante: texto('p_firmante'),
          vencimiento: texto('p_vencimiento'),
        })
      } else if (ruta === 'rpc/asignar_tanque') {
        r = sim.asignarTanque(String(args.p_fab_id), args.p_tanque_id ? String(args.p_tanque_id) : null)
      } else if (ruta === 'rpc/verificar_tanque_limpio') {
        r = sim.verificarTanqueLimpio(String(args.p_fab), String(args.p_empleado))
      } else if (ruta === 'rpc/ordenar_cola') {
        r = sim.ordenarCola(Array.isArray(args.p_ids) ? args.p_ids.map(String) : [])
      } else if (ruta === 'rpc/listar_liberadoras') {
        return responder(sim.liberadoras())
      } else if (ruta === 'rpc/listar_usuarios') {
        return responder(sim.usuarios())
      } else if (ruta === 'rpc/crear_fabricacion_formula') {
        r = sim.crearFormula((args.p_fab ?? {}) as Fila, (args.p_mp ?? []) as Fila[])
      } else if (ruta === 'rpc/crear_granel_stock') {
        r = sim.crearGranelStock({
          tanque_id: String(args.p_tanque_id),
          producto_id: String(args.p_producto_id),
          litros: Number(args.p_litros),
          lote: texto('p_lote'),
        })
      } else if (ruta === 'rpc/crear_envasado_documento') {
        r = sim.crearEnvasadoDocumento((args.p_env ?? {}) as Fila, (args.p_consumibles ?? []) as Fila[])
      } else if (ruta === 'rpc/crear_fraccionado_documento') {
        r = sim.crearFraccionadoDocumento((args.p_frac ?? {}) as Fila, (args.p_consumibles ?? []) as Fila[])
      } else if (ruta === 'rpc/cargar_consumible') {
        r = sim.cargarConsumible(String(args.p_id), texto('p_lote'), texto('p_empleado_id'), texto('p_registra'))
      } else if (ruta === 'rpc/pausa_general') {
        r = sim.pausaGeneral((args.p_cantidades ?? null) as Fila[] | null, (args.p_sin_cantidad ?? null) as string[] | null)
      } else if (ruta === 'rpc/arranque_general') {
        r = sim.arranqueGeneral((args.p_ordenes ?? null) as Fila[] | null)
      } else if (ruta === 'rpc/agregar_mp') {
        r = sim.agregarMp(String(args.p_fab), String(args.p_codigo ?? ''), String(args.p_descripcion ?? ''), Number(args.p_cantidad))
      } else if (ruta === 'rpc/quitar_mp') {
        r = sim.quitarMp(String(args.p_id))
      } else if (ruta === 'rpc/cargar_mp') {
        r = sim.cargarMp(String(args.p_mp_id), texto('p_lote'), args.p_pesado === true, texto('p_empleado_id'))
      }
      if (r) {
        if (r.ok) onCambio()
        return responder(r)
      }
      // Sobrante y merma (042): en la demo no se guarda nada.
      const SM: Record<string, object> = {
        'rpc/registrar_sobrante_merma': { ok: true, ids: [] },
        'rpc/editar_sobrante_merma': { ok: true },
        'rpc/borrar_sobrante_merma': { ok: true },
        'rpc/guardar_articulo': { ok: true },
        'rpc/guardar_consumibles': { ok: true, completados: 0 },
      }
      if (SM[ruta]) return responder(SM[ruta])
      return responder(ruta === 'rpc/verificar_pin' ? { ok: true } : true)
    }

    if (metodo === 'GET' || metodo === 'HEAD') {
      let filas = ordenar(filtrar(sim.consultar(ruta), url.searchParams), url.searchParams.get('order'))
      const desde = Number(url.searchParams.get('offset') ?? 0)
      const limite = url.searchParams.get('limit')
      filas = filas.slice(desde, limite === null ? undefined : desde + Number(limite))
      if ((headers.get('Accept') ?? '').includes('vnd.pgrst.object')) {
        return filas.length ? responder(filas[0]) : responder({ message: 'sin filas', code: 'PGRST116' }, 406)
      }
      return responder(filas)
    }

    if (metodo === 'POST') {
      const datos = await cuerpo(init)
      const ids: (string | null)[] = []
      try {
        for (const d of Array.isArray(datos) ? datos : [datos]) ids.push(sim.insertar(ruta, d as Fila))
      } catch (e) {
        return responder({ code: '23505', message: (e as Error).message, details: null, hint: null }, 409)
      }
      onCambio()
      // insert(...).select('id'): como PostgREST con return=representation (solo el id)
      if ((headers.get('Prefer') ?? '').includes('return=representation')) {
        const filas = ids.map((id) => ({ id }))
        return responder((headers.get('Accept') ?? '').includes('vnd.pgrst.object') ? filas[0] : filas, 201)
      }
      return responder(null, 201)
    }

    // Edición de un envasado: el trigger de la base rechaza con PC001 y el código en el mensaje.
    if (metodo === 'PATCH' && ruta === 'envasados') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '')
      const r = id ? sim.editarEnvasado(id, ((await cuerpo(init)) ?? {}) as Fila) : null
      if (r && !r.ok) return responder({ code: 'PC001', message: r.codigo, details: r.detalle, hint: null }, 400)
      onCambio()
      return responder(null, 204)
    }

    // PATCH / DELETE (alertas, catálogos): en la demo no hay nada que guardar.
    return responder(null, 204)
  }
}
