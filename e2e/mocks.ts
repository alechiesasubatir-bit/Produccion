import { readFileSync } from 'node:fs'
import type { Page, Route } from '@playwright/test'

// Simula Supabase (auth, REST y RPC de produccion) para la tablet. Estado en memoria por test.
const UID = '00000000-0000-0000-0000-00000000aaaa'

function b64url(o: object): string {
  return Buffer.from(JSON.stringify(o)).toString('base64url')
}

function sesionFalsa() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: UID, role: 'authenticated', aud: 'authenticated', exp })}.firma`
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'refresh-falso',
    user: { id: UID, aud: 'authenticated', role: 'authenticated', email: 'tablet@prueba.local', app_metadata: {}, user_metadata: {} },
  }
}

export const operarias = [
  { empleado_id: 'E1', nombre: 'Laura Paz', foto_url: null, categoria: 'A', color_avatar: '#db2777', activo: true, rol: 'fabricante' },
  { empleado_id: 'E2', nombre: 'Rosa Díaz', foto_url: null, categoria: 'A', color_avatar: '#0284c7', activo: true, rol: 'fabricante' },
]

export type MpMock = { codigo: string; descripcion: string; cantidad: number }

// Materias primas de BACTIPRO.pdf (la fórmula de e2e/fixtures).
export const MP_BACTIPRO: MpMock[] = [
  { codigo: '900101', descripcion: 'Esencia Floral Prueba x Kg ( MP )', cantidad: 6.5 },
  { codigo: '900102', descripcion: 'Colorante Azul Prueba ( MP )', cantidad: 0.3 },
  { codigo: '900103', descripcion: 'Tensioactivo Prueba X Kg (Materia Prima)', cantidad: 22.5 },
  { codigo: '900104', descripcion: 'Agua Prueba ( MP )', cantidad: 970.7 },
]

type OperariaEnOrden = { empleado_id: string; nombre: string; desde: string }
export type LlamadaControl = Record<string, unknown> & { p_fab_id: string; p_ph: number | null; p_resultado: string; p_firmante?: string }
export type LlamadaAccion = { p_entidad: string; p_id: string; p_accion: string; p_empleado_id?: string; p_cantidades?: { empleado_id: string; cantidad: number; unidad: string }[] }

type FilaMp = MpMock & { id: string; fabricacion_id: string; orden: number; lote: string | null; pesado: boolean; cargado_por: string | null; cargado_at: string | null }

/**
 * `opciones.mp`: la fabricación F1 de la tablet viene con ese checklist de MP (como si se hubiera
 * creado desde el PDF de la fórmula). Sin MP, F1 es una fabricación cargada a mano.
 */
export async function simularSupabase(
  page: Page,
  rol: 'planta' | 'panel' = 'planta',
  // `equipo`: hay una fabricación en curso de Rosa Díaz (para sumarse y salir). `tanqueListo`: el tanque T-01 espera envasado.
  // `enControl`: F1 ya terminó de fabricarse y espera el control para liberación.
  opciones: { mp?: MpMock[]; equipo?: boolean; tanqueListo?: boolean; enControl?: boolean } = {},
) {
  const mp: FilaMp[] = (opciones.mp ?? []).map((m, i) => ({
    ...m, id: `MP${i + 1}`, fabricacion_id: 'F1', orden: i + 1, lote: null, pesado: false, cargado_por: null, cargado_at: null,
  }))
  const mpCompleta = (m: FilaMp) => !!m.lote?.trim() && m.pesado
  const tarea = {
    entidad: 'fabricacion',
    id: 'F1',
    estado: 'cola',
    producto: 'Lavandina',
    color: '#0284c7',
    tanque_codigo: 'T-01',
    presentacion: null,
    cantidad: null,
    litros: 1200,
    lote: 'L-001',
    descripcion: null,
    operaria_1: null as string | null,
    operaria_2: null,
    listo: true,
    inicio: null as string | null,
    min_efectivos: null as number | null,
    corriendo: false,
    created_at: '2026-10-21T09:00:00Z',
    producto_tipo: 'liquido',
    operarias: [] as OperariaEnOrden[],
    etiqueta: null,
    vencimiento: null,
    control_intento: null as number | null,
    control_rechazo: null as string | null,
  }
  if (opciones.enControl) {
    Object.assign(tarea, { estado: 'en_control', operaria_1: 'E2', inicio: '2026-10-21T09:05:00Z', min_efectivos: 60, control_intento: 1 })
  }
  // Fabricación en curso de otra fabricante (solo con `opciones.equipo`): la tablet no maneja envasados.
  const envasadoEquipo = {
    ...tarea,
    id: 'F2',
    estado: 'fabricando',
    tanque_codigo: 'T-02',
    litros: 800,
    operaria_1: 'E2',
    inicio: '2026-10-21T09:30:00Z',
    min_efectivos: 12,
    corriendo: true,
    created_at: '2026-10-21T09:10:00Z',
    mp_total: 0,
    mp_completas: 0,
    operarias: [{ empleado_id: 'E2', nombre: 'Rosa Díaz', desde: '2026-10-21T09:30:00Z' }] as OperariaEnOrden[],
  }
  // Lo que la tablet mandó a accion() (para verificar sumarse/salir y las cantidades declaradas).
  const llamadas: LlamadaAccion[] = []
  // Lo que se mandó a registrar_control (panel/encargada) y a enviar_parametros (tablet, 037).
  const controlesRegistrados: LlamadaControl[] = []
  const parametrosEnviados: Record<string, unknown>[] = []
  // Lo que el panel mandó a insertar en envasados.
  const envasadosCreados: Record<string, unknown>[] = []
  const etiquetas = [
    { id: 'et1', nombre: 'Etiqueta Demo A', activo: true, created_at: '2026-10-01T00:00:00Z' },
    { id: 'et2', nombre: 'Etiqueta Demo B', activo: true, created_at: '2026-10-02T00:00:00Z' },
  ]
  let abierta = true
  const conMp = () => ({ ...tarea, mp_total: mp.length, mp_completas: mp.filter(mpCompleta).length })
  // Lo que el panel mandó a crear_fabricacion_formula (para verificar el payload).
  const formulasCreadas: { p_fab: Record<string, unknown> & { lote: string; vencimiento: string; tanque_id: string }; p_mp: MpMock[] }[] = []
  // Estado del panel: un tanque libre y las fabricaciones que se van creando.
  const productos = [
    { id: 'p1', nombre: 'Lavandina', color: '#0284c7', codigo: null, tipo: 'liquido', litros_hora_std: null, activo: true },
    { id: 'p2', nombre: 'Bactipro', color: '#16a34a', codigo: null, tipo: 'liquido', litros_hora_std: null, activo: true },
  ]
  const presentaciones = [{ id: 'pr1', nombre: '5L', litros_equiv: 5, activo: true }]
  const tanque = {
    tanque_id: 't1', codigo: 'T-01', capacidad_l: 2000, orden: 1, estado: 'libre',
    fabricacion_id: null as string | null, producto_id: null as string | null, producto: null as string | null,
    color: null as string | null, litros: null as number | null, litros_restantes: null as number | null,
    envasado_id: null, operaria_id: null, inicio: null,
  }
  if (opciones.tanqueListo) {
    Object.assign(tanque, { estado: 'para_envasar', fabricacion_id: 'F1', producto_id: 'p1', producto: 'Lavandina', color: '#0284c7', litros: 1200, litros_restantes: 1200 })
  }
  const flujo: object[] = []
  const hoy = new Date().toISOString().slice(0, 10)
  const historial = [
    { entidad: 'fabricacion', id: 'H1', estado: 'finalizada', producto: 'Lavandina', color: '#0284c7', tanque_codigo: 'T-01',
      presentacion: null, cantidad: null, litros: 1200, litros_equiv: null, lote: 'L-1', descripcion: null,
      operaria_1: 'E1', operaria_1_nombre: 'Laura Paz', operaria_2: null, operaria_2_nombre: null,
      inicio: `${hoy}T11:00:00Z`, fin: `${hoy}T13:00:00Z`, created_at: `${hoy}T10:00:00Z`,
      min_brutos: 120, min_pausa: 10, min_efectivos: 110, dia: hoy, participaciones: [], pausas: [], etiqueta: null, controles: [] },
    { entidad: 'envasado', id: 'H2', estado: 'finalizado', producto: 'Lavandina', color: '#0284c7', tanque_codigo: 'T-01',
      presentacion: '5L', cantidad: 200, litros: 1000, litros_equiv: 5, lote: 'L-1', descripcion: null,
      operaria_1: 'E2', operaria_1_nombre: 'Rosa Díaz', operaria_2: null, operaria_2_nombre: null,
      inicio: `${hoy}T14:00:00Z`, fin: `${hoy}T15:00:00Z`, created_at: `${hoy}T13:30:00Z`,
      min_brutos: 60, min_pausa: 0, min_efectivos: 60, dia: hoy, participaciones: [], pausas: [], etiqueta: null, controles: [] },
  ]
  // Comprobantes (034): originales subidos al storage y su registro en `documentos`.
  const archivos = new Map<string, Buffer>()
  const documentos: Record<string, unknown>[] = []
  const alertas = [
    { id: 'AL1', tipo: 'exceso_9h', entidad: 'fabricacion', entidad_id: 'F9', texto: 'Fabricación de Cloro en T-02 lleva más de 9 horas.',
      creada: new Date().toISOString(), leida: false, pospuesta_hasta: null as string | null },
  ]

  await page.addInitScript((s) => localStorage.setItem('prodcontrol_auth', s), JSON.stringify(sesionFalsa()))
  await page.routeWebSocket(/realtime/, (ws) => ws.close())
  await page.route('**/auth/v1/**', (r: Route) => r.fulfill({ json: sesionFalsa().user }))

  await page.route('**/storage/v1/object/**', async (r: Route) => {
    const ruta = decodeURIComponent(new URL(r.request().url()).pathname.replace(/^.*\/storage\/v1\/object\/(authenticated\/)?/, ''))
    if (r.request().method() === 'POST' || r.request().method() === 'PUT') {
      // supabase-js sube el Blob como multipart: se guarda solo el PDF (de «%PDF» a «%%EOF»)
      const crudo = r.request().postDataBuffer() ?? Buffer.alloc(0)
      const desde = crudo.indexOf('%PDF')
      const hasta = crudo.lastIndexOf('%%EOF')
      // Chromium no le pasa a Playwright el contenido de un Blob dentro de un FormData: si no se ve el PDF,
      // se guarda el fixture que suben los tests (BACTIPRO.pdf), que es el mismo archivo.
      archivos.set(ruta, desde >= 0 && hasta > desde ? crudo.subarray(desde, hasta + 5) : readFileSync('e2e/fixtures/BACTIPRO.pdf'))
      return r.fulfill({ json: { Key: ruta, Id: ruta } })
    }
    const archivo = archivos.get(ruta)
    return archivo ? r.fulfill({ body: archivo, contentType: 'application/pdf' }) : r.fulfill({ status: 404, json: { message: 'no' } })
  })

  await page.route('**/rest/v1/**', async (r: Route) => {
    const url = new URL(r.request().url())
    const ruta = url.pathname.replace('/rest/v1/', '')
    const metodo = r.request().method()
    // nombres de quien subió cada PDF (comprobantes): una lista; la sesión pide su propio perfil como objeto
    if (ruta === 'perfiles' && (url.searchParams.get('id') ?? '').startsWith('in.')) return r.fulfill({ json: [{ id: 'U1', nombre: 'Alejandro' }] })
    if (ruta === 'perfiles') return r.fulfill({ json: { rol: 'sin_acceso', rol_produccion: rol, activo: true } })
    if (ruta === 'v_flujo') return r.fulfill({ json: flujo })
    if (ruta === 'v_tanque_estado') return r.fulfill({ json: [tanque] })
    if (ruta === 'productos' && metodo === 'GET') return r.fulfill({ json: productos })
    if (ruta === 'presentaciones' && metodo === 'GET') return r.fulfill({ json: presentaciones })
    if (ruta === 'tanques' && metodo === 'GET') return r.fulfill({ json: [{ id: 't1', codigo: 'T-01', capacidad_l: 2000, orden: 1, activo: true }] })
    if (ruta === 'eventos') return r.fulfill({ json: [] })
    if (ruta === 'v_historial') return r.fulfill({ json: historial })
    if (ruta === 'v_tiempos_estandar') return r.fulfill({ json: [] })
    if (ruta === 'alertas' && metodo === 'GET') return r.fulfill({ json: alertas })
    if (ruta === 'alertas' && metodo === 'PATCH') {
      Object.assign(alertas[0], r.request().postDataJSON())
      return r.fulfill({ status: 204, body: '' })
    }
    if (ruta === 'envasados' && metodo === 'GET') return r.fulfill({ json: [] })
    if (ruta === 'envasados' && metodo === 'POST') {
      envasadosCreados.push(r.request().postDataJSON())
      return r.fulfill({ status: 201, body: '' })
    }
    if (ruta === 'etiquetas' && metodo === 'GET') {
      const activo = url.searchParams.get('activo')
      return r.fulfill({ json: etiquetas.filter((e) => !activo || String(e.activo) === activo.replace(/^eq\./, '')) })
    }
    if (ruta === 'participaciones') return r.fulfill({ json: [] })
    if ((ruta === 'fraccionados' || ruta === 'consumibles') && metodo === 'GET') return r.fulfill({ json: [] })
    if (ruta === 'controles') return r.fulfill({ json: [] })
    if (ruta === 'parametros_enviados') return r.fulfill({ json: [] })
    if (ruta === 'rpc/enviar_parametros') {
      const pedido = r.request().postDataJSON()
      parametrosEnviados.push(pedido)
      if (tarea.estado !== 'en_control') return r.fulfill({ json: { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: null } })
      return r.fulfill({ json: { ok: true } })
    }
    if (ruta === 'rpc/registrar_control') {
      const pedido: LlamadaControl = r.request().postDataJSON()
      controlesRegistrados.push(pedido)
      // como la RPC: en la tablet firma la operaria de la sesión y hay que estar en_control
      if (!pedido.p_firmante) return r.fulfill({ json: { ok: false, codigo: 'NO_AUTORIZADO', detalle: null } })
      if (tarea.estado !== 'en_control') return r.fulfill({ json: { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: null } })
      if (pedido.p_resultado === 'aprobado') abierta = false
      else Object.assign(tarea, { estado: 'fabricando', corriendo: true, control_intento: 2, control_rechazo: 'visual No OK' })
      return r.fulfill({ json: { ok: true, intento: 1 } })
    }
    // Sobrante y merma (042)
    if (ruta === 'articulos' || ruta === 'articulo_consumibles' || ruta === 'sobrantes_mermas') return r.fulfill({ json: [] })
    if (ruta === 'rpc/registrar_sobrante_merma') return r.fulfill({ json: { ok: true, ids: [] } })
    if (ruta === 'rpc/guardar_consumibles') return r.fulfill({ json: { ok: true, completados: 0 } })
    if (ruta === 'rpc/editar_sobrante_merma' || ruta === 'rpc/borrar_sobrante_merma' || ruta === 'rpc/guardar_articulo') return r.fulfill({ json: { ok: true } })
    if (ruta === 'rpc/listar_usuarios') return r.fulfill({ json: [] })
    if (ruta === 'rpc/corregir_cantidad' || ruta === 'rpc/set_vencimiento') return r.fulfill({ json: { ok: true } })
    if (ruta === 'fabricaciones' && metodo === 'GET') return r.fulfill({ json: [] })
    if (ruta === 'documentos' && metodo === 'POST') {
      documentos.push({ ...r.request().postDataJSON(), subido_por: 'U1', created_at: new Date().toISOString() })
      return r.fulfill({ status: 201, body: '' })
    }
    if (ruta === 'documentos') return r.fulfill({ json: documentos })
    if (ruta === 'rpc/verificar_tanque_limpio') return r.fulfill({ json: { ok: true } })
    if (ruta === 'rpc/agregar_mp') return r.fulfill({ json: { ok: true, id: `mp-${Date.now()}` } })
    if (ruta === 'rpc/quitar_mp') return r.fulfill({ json: { ok: true } })
    if (ruta === 'rpc/crear_fabricacion_formula') {
      const pedido = r.request().postDataJSON()
      formulasCreadas.push(pedido)
      altaFabricacion(pedido.p_fab)
      // para el comprobante: la fabricación ya aprobada, con el lote de su primera MP cargado
      if (pedido.p_fab.documento_id) {
        historial.push({
          ...historial[0], id: 'NF1', estado: 'para_envasar', producto: 'Bactipro', lote: pedido.p_fab.lote, tanque_codigo: 'T-01',
          documento_id: pedido.p_fab.documento_id, documento_bloque: pedido.p_fab.documento_bloque,
          tanque_limpio_nombre: 'Laura Paz', tanque_limpio_at: `${hoy}T10:30:00Z`,
          participaciones: [{ empleado_id: 'E1', nombre: 'Laura Paz', desde: `${hoy}T11:00:00Z`, hasta: `${hoy}T13:00:00Z`, cantidad: null, unidad: null, cantidad_corregida: null, minutos: 120 }],
          controles: [{ intento: 1, resultado: 'aprobado', con_parametros: true, ph: 7.2, densidad: 1.02, viscosidad: null, perfume_ok: true, perfume_comentario: null,
            visual_ok: true, visual_comentario: null, observaciones: null, firmado_nombre: 'Marta Sol', origen: 'panel', created_at: `${hoy}T13:30:00Z` }],
        } as (typeof historial)[number])
        pedido.p_mp.forEach((m: MpMock, i: number) =>
          mp.push({ ...m, id: `NFM${i}`, fabricacion_id: 'NF1', orden: i + 1, lote: i === 0 ? 'L-PRUEBA-1' : null, pesado: i === 0 } as never),
        )
      }
      return r.fulfill({ json: { ok: true, id: 'NF1' } })
    }
    if (ruta === 'fabricaciones' && metodo === 'POST') {
      altaFabricacion(r.request().postDataJSON())
      return r.fulfill({ status: 201, body: '' })
    }
    // MP que no llevan lote (024): el agua desionizada
    if (ruta === 'mp_sin_lote') return r.fulfill({ json: [{ codigo: '220215' }] })
    if (ruta === 'fabricacion_mp' && metodo === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '')
      const filtroFab = url.searchParams.get('fabricacion_id') ?? ''
      // eq.X o in.(X,Y) (el comprobante pide las MP de varias fabricaciones)
      const fabs = filtroFab.startsWith('in.(') ? filtroFab.slice(4, -1).split(',') : filtroFab ? [filtroFab.replace(/^eq\./, '')] : null
      return r.fulfill({ json: mp.filter((m) => (!id || m.id === id) && (!fabs || fabs.includes(m.fabricacion_id))) })
    }
    if (ruta === 'rpc/cargar_mp') {
      const { p_mp_id, p_lote, p_pesado, p_empleado_id } = r.request().postDataJSON()
      if (!p_empleado_id) return r.fulfill({ json: { ok: false, codigo: 'NO_AUTORIZADO' } })
      const fila = mp.find((m) => m.id === p_mp_id)
      if (!fila) return r.fulfill({ json: { ok: false, codigo: 'NO_ENCONTRADO' } })
      Object.assign(fila, { lote: p_lote?.trim() || null, pesado: !!p_pesado, cargado_por: p_empleado_id, cargado_at: new Date().toISOString() })
      return r.fulfill({ json: { ok: true } })
    }
    if (ruta === 'v_operarias') return r.fulfill({ json: operarias })
    if (ruta === 'v_tareas') return r.fulfill({ json: [...(abierta ? [conMp()] : []), ...(opciones.equipo ? [envasadoEquipo] : [])] })
    if (ruta === 'rpc/accion') {
      const llamada: LlamadaAccion = r.request().postDataJSON()
      const { p_accion, p_empleado_id } = llamada
      llamadas.push(llamada)
      if (llamada.p_id === envasadoEquipo.id) {
        const nombre = operarias.find((o) => o.empleado_id === p_empleado_id)?.nombre ?? ''
        if (p_accion === 'sumarse') {
          envasadoEquipo.operarias.push({ empleado_id: p_empleado_id as string, nombre, desde: new Date().toISOString() })
        }
        if (p_accion === 'salir') {
          envasadoEquipo.operarias = envasadoEquipo.operarias.filter((o) => o.empleado_id !== p_empleado_id)
        }
        return r.fulfill({ json: { ok: true, fabricacion_cerrada: false } })
      }
      if (p_accion === 'iniciar') {
        Object.assign(tarea, {
          estado: 'fabricando', operaria_1: p_empleado_id, corriendo: true, min_efectivos: 0, inicio: new Date().toISOString(),
          operarias: [{ empleado_id: p_empleado_id as string, nombre: operarias.find((o) => o.empleado_id === p_empleado_id)?.nombre ?? '', desde: new Date().toISOString() }],
        })
      }
      if (p_accion === 'finalizar') {
        // como accion(): no se finaliza con MP sin lote o sin pesar
        const faltan = mp.filter((m) => !mpCompleta(m)).length
        if (faltan > 0) return r.fulfill({ json: { ok: false, codigo: 'MP_INCOMPLETA', detalle: String(faltan) } })
        abierta = false
      }
      return r.fulfill({ json: { ok: true, fabricacion_cerrada: false } })
    }
    return r.fulfill({ status: 404, json: { message: `sin mock: ${ruta}` } })
  })

  // Alta de una fabricación en el panel (a mano o desde la fórmula): ocupa T-01 y aparece en el flujo.
  function altaFabricacion(d: { producto_id: string; litros: number; lote: string | null; operaria_id?: string | null }) {
    const prod = productos.find((p) => p.id === d.producto_id)
    flujo.push({
      entidad: 'fabricacion', id: 'NF1', estado: 'cola', producto: prod?.nombre ?? null, color: prod?.color ?? null,
      tanque_codigo: 'T-01', presentacion: null, cantidad: null, litros: d.litros, lote: d.lote, descripcion: null,
      operaria_1: d.operaria_id ?? null, operaria_2: null, listo: true, inicio: null, min_efectivos: null, corriendo: false,
      created_at: new Date().toISOString(), fin: null, fabricacion_id: null, litros_restantes: d.litros,
      operarias: [], etiqueta: null, control_intento: 1, control_rechazo: null,
    })
    Object.assign(tanque, { estado: 'cola', fabricacion_id: 'NF1', producto_id: d.producto_id, producto: prod?.nombre, color: prod?.color, litros: d.litros, litros_restantes: d.litros })
  }

  return { formulasCreadas, llamadas, envasadosCreados, controlesRegistrados, parametrosEnviados }
}
