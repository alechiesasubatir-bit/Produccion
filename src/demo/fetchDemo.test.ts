import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../lib/database.types'
import { mensajeError } from '../lib/errores'
import { crearFetchDemo } from './fetchDemo'
import { crearSimulador } from './simulador'

const INICIO = Date.parse('2026-10-21T09:00:00-03:00')

function cliente(onCambio = vi.fn()) {
  const sim = crearSimulador({ inicio: INICIO, semilla: 4, calentar: 0, autonomo: false })
  const supabase = createClient<Database>('https://demo.invalid', 'demo', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: crearFetchDemo(sim, onCambio) },
  })
  return { sim, supabase, db: supabase.schema('produccion'), onCambio }
}

describe('fetch de la demo (contrato PostgREST sobre el simulador)', () => {
  it('lista vistas con orden y rango, como fetchAll', async () => {
    const { db } = cliente()
    const { data, error } = await db.from('v_tanque_estado').select('*').order('orden').range(0, 999)
    expect(error).toBeNull()
    expect(data).toHaveLength(16)
    expect(data?.[0]).toMatchObject({ codigo: 'T-01', estado: 'libre' })
  })

  it('aplica filtros eq e in', async () => {
    const { db, sim } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
    const fab = sim.consultar('v_flujo')[0].id as string
    sim.insertar('envasados', { fabricacion_id: fab, presentacion_id: 'dr2', cantidad: 50 })
    const activos = await db.from('presentaciones').select('id, nombre').eq('activo', true)
    expect(activos.data?.length).toBeGreaterThan(0)
    const abiertos = await db.from('envasados').select('fabricacion_id, cantidad').in('estado', ['cola', 'activo'])
    expect(abiertos.data).toEqual([expect.objectContaining({ fabricacion_id: fab, cantidad: 50 })])
    const ninguno = await db.from('envasados').select('id').eq('fabricacion_id', 'otra')
    expect(ninguno.data).toEqual([])
  })

  it('aplica filtros de rango gte, lte, gt y lt (el rango de fechas de Historial y KPIs)', async () => {
    const { db } = cliente()
    const dias = await db.from('tanques').select('codigo').gte('orden', 3).lte('orden', 5).order('orden')
    expect(dias.data?.map((t) => t.codigo)).toEqual(['T-03', 'T-04', 'T-05'])
    const abiertos = await db.from('tanques').select('codigo').gt('orden', 3).lt('orden', 5)
    expect(abiertos.data?.map((t) => t.codigo)).toEqual(['T-04'])
    const fuera = await db.from('v_historial').select('*').gte('dia', '2020-01-01').lte('dia', '2020-01-31')
    expect(fuera.data).toEqual([])
  })

  it('una nueva orden aparece en el flujo; otra en cola puede compartir el tanque (061)', async () => {
    const onCambio = vi.fn()
    const { db } = cliente(onCambio)
    const alta = { tanque_id: 'dt2', producto_id: 'dp2', litros: 800, lote: 'L-77' }
    expect((await db.from('fabricaciones').insert(alta as never)).error).toBeNull()
    expect(onCambio).toHaveBeenCalled()
    const flujo = await db.from('v_flujo').select('*')
    expect(flujo.data).toEqual([expect.objectContaining({ lote: 'L-77', estado: 'cola', tanque_codigo: 'T-02' })])
    const otra = await db.from('fabricaciones').insert({ ...alta, lote: 'L-78' } as never)
    expect(otra.error).toBeNull()
  })

  it('las acciones van por rpc/accion con la respuesta del RPC real', async () => {
    const { db, sim, onCambio } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt3', producto_id: 'dp3', litros: 300, lote: 'L-3' })
    const id = sim.consultar('v_flujo')[0].id as string
    const ok = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: id, p_accion: 'iniciar' } as never)
    expect(ok.data).toMatchObject({ ok: true })
    expect(onCambio).toHaveBeenCalled()
    const mal = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: id, p_accion: 'iniciar' } as never)
    expect(mal.data).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
  })

  it('rpc/crear_fabricacion_formula crea la fabricación con sus MP; fabricacion_mp las devuelve en orden', async () => {
    const { db, onCambio } = cliente()
    const fab = { tanque_id: 'dt4', producto_id: 'dp1', litros: 1000, lote: '17702', vencimiento: '2028-11-06', fecha_formula: '2026-11-06' }
    const mp = [
      { codigo: 'MP1', descripcion: 'Agua', cantidad: 900 },
      { codigo: 'MP2', descripcion: 'Tensioactivo', cantidad: 100 },
    ]
    const r = await db.rpc('crear_fabricacion_formula', { p_fab: fab, p_mp: mp } as never)
    expect(r.data).toMatchObject({ ok: true, id: expect.any(String) })
    expect(onCambio).toHaveBeenCalled()
    const id = (r.data as { id: string }).id
    const filas = await db.from('fabricacion_mp').select('*').eq('fabricacion_id', id).order('orden')
    expect(filas.data).toEqual([
      expect.objectContaining({ fabricacion_id: id, orden: 1, codigo: 'MP1', descripcion: 'Agua', cantidad: 900, lote: null, pesado: false }),
      expect.objectContaining({ fabricacion_id: id, orden: 2, codigo: 'MP2', lote: null, pesado: false }),
    ])
    const flujo = await db.from('v_flujo').select('*')
    expect(flujo.data).toEqual([expect.objectContaining({ id, lote: '17702', tanque_codigo: 'T-04' })])

    const lote = await db.rpc('crear_fabricacion_formula', { p_fab: { ...fab, tanque_id: 'dt5' }, p_mp: mp } as never)
    expect(lote.data).toMatchObject({ ok: false, codigo: 'LOTE_DUPLICADO' })
    // otra en cola en el mismo tanque: se crea igual (061)
    const tanque = await db.rpc('crear_fabricacion_formula', { p_fab: { ...fab, lote: '17703' }, p_mp: mp } as never)
    expect(tanque.data).toMatchObject({ ok: true })
    const mal = await db.rpc('crear_fabricacion_formula', { p_fab: { ...fab, tanque_id: 'dt6', lote: '17704', litros: 0 }, p_mp: mp } as never)
    expect(mal.data).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
  })

  it('rpc/cargar_mp completa la MP; finalizar con MP incompleta da MP_INCOMPLETA; v_tareas trae el avance', async () => {
    const { db } = cliente()
    const fab = { tanque_id: 'dt4', producto_id: 'dp1', litros: 1000, lote: '17702' }
    const mp = [
      { codigo: 'MP1', descripcion: 'Agua', cantidad: 900 },
      { codigo: 'MP2', descripcion: 'Tensioactivo', cantidad: 100 },
    ]
    const id = ((await db.rpc('crear_fabricacion_formula', { p_fab: fab, p_mp: mp } as never)).data as { id: string }).id
    const filas = (await db.from('fabricacion_mp').select('*').eq('fabricacion_id', id).order('orden')).data as { id: string }[]

    // en cola todavía no se carga
    const antes = await db.rpc('cargar_mp', { p_mp_id: filas[0].id, p_lote: 'A1', p_pesado: true, p_empleado_id: 'do1', p_pin: '1234' } as never)
    expect(antes.data).toMatchObject({ ok: false, codigo: 'TRANSICION_INVALIDA' })
    await db.rpc('accion', { p_entidad: 'fabricacion', p_id: id, p_accion: 'iniciar' } as never)

    const tarea = async () => ((await db.from('v_tareas').select('*')).data ?? []).find((t) => t.id === id)
    expect(await tarea()).toMatchObject({ entidad: 'fabricacion', estado: 'fabricando', lote: '17702', mp_total: 2, mp_completas: 0 })

    const ok = await db.rpc('cargar_mp', { p_mp_id: filas[0].id, p_lote: ' A1 ', p_pesado: true, p_empleado_id: 'do1', p_pin: '1234' } as never)
    expect(ok.data).toEqual({ ok: true })
    const fila = (await db.from('fabricacion_mp').select('*').eq('id', filas[0].id)).data?.[0]
    expect(fila).toMatchObject({ lote: 'A1', pesado: true, cargado_por: 'do1', cargado_at: expect.any(String) })
    expect(await tarea()).toMatchObject({ mp_total: 2, mp_completas: 1 })
    const noExiste = await db.rpc('cargar_mp', { p_mp_id: 'nada', p_lote: 'x', p_pesado: true } as never)
    expect(noExiste.data).toMatchObject({ ok: false, codigo: 'NO_ENCONTRADO' })

    const fin = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: id, p_accion: 'finalizar' } as never)
    expect(fin.data).toMatchObject({ ok: false, codigo: 'MP_INCOMPLETA', detalle: '1' })

    // lote en blanco no cuenta como completa
    await db.rpc('cargar_mp', { p_mp_id: filas[1].id, p_lote: '  ', p_pesado: true } as never)
    expect(await tarea()).toMatchObject({ mp_completas: 1 })
    await db.rpc('cargar_mp', { p_mp_id: filas[1].id, p_lote: 'B2', p_pesado: true } as never)
    expect(await tarea()).toMatchObject({ mp_completas: 2 })
    const listo = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: id, p_accion: 'finalizar' } as never)
    expect(listo.data).toMatchObject({ ok: true })
  })

  it('v_tareas: envasado y fraccionado van con 0/0 MP; una fabricación sin fórmula también', async () => {
    const { db, sim } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
    const fab = sim.consultar('v_flujo')[0].id as string
    sim.insertar('envasados', { fabricacion_id: fab, presentacion_id: 'dr2', cantidad: 50 })
    const tareas = (await db.from('v_tareas').select('*').order('created_at')).data ?? []
    expect(tareas.map((t) => [t.entidad, t.mp_total, t.mp_completas])).toEqual([
      ['fabricacion', 0, 0],
      ['envasado', 0, 0],
    ])
  })

  it('rutas nuevas: etiquetas, participaciones, corregir_cantidad, set_vencimiento y listar_usuarios', async () => {
    const { db, sim } = cliente()
    const etiquetas = await db.from('etiquetas').select('id, nombre').eq('activo', true).order('nombre')
    expect(etiquetas.data).toEqual([expect.objectContaining({ nombre: 'Etiqueta Demo A' }), expect.objectContaining({ nombre: 'Etiqueta Demo B' })])

    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
    const fab = sim.consultar('v_flujo')[0].id as string
    const venc = await db.rpc('set_vencimiento', { p_fab_id: fab, p_fecha: '2028-05-05' } as never)
    expect(venc.data).toEqual({ ok: true })
    expect((await db.from('fabricaciones').select('*').eq('id', fab)).data?.[0]).toMatchObject({ vencimiento: '2028-05-05' })
    const orden = await db.rpc('set_vencimiento_orden', { p_entidad: 'fabricacion', p_id: fab, p_fecha: '2028-06-06' } as never)
    expect(orden.data).toEqual({ ok: true })
    expect((await db.from('fabricaciones').select('*').eq('id', fab)).data?.[0]).toMatchObject({ vencimiento: '2028-06-06' })

    await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'iniciar', p_empleado_id: 'do1' } as never)
    const ya = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'sumarse', p_empleado_id: 'do1' } as never)
    expect(ya.data).toMatchObject({ ok: false, codigo: 'YA_PARTICIPA' })
    await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'sumarse', p_empleado_id: 'do2' } as never)
    const salir = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'salir', p_empleado_id: 'do2', p_cantidades: [{ empleado_id: 'do2', cantidad: 120, unidad: 'L' }] } as never)
    expect(salir.data).toMatchObject({ ok: true })

    const partes = await db.from('participaciones').select('*').eq('entidad', 'fabricacion').eq('entidad_id', fab).order('desde')
    expect(partes.data).toHaveLength(2)
    const cerrada = partes.data?.find((p) => p.empleado_id === 'do2')
    const corr = await db.rpc('corregir_cantidad', { p_participacion_id: cerrada?.id, p_cantidad: 25, p_unidad: 'L' } as never)
    expect(corr.data).toEqual({ ok: true })
    const dp = await db.from('participaciones').select('*').eq('id', cerrada?.id as string)
    expect(dp.data?.[0]).toMatchObject({ cantidad_corregida: 25, corregida_por: expect.any(String) })

    const usuarios = await db.rpc('listar_usuarios')
    expect(usuarios.data).toEqual([expect.objectContaining({ id: dp.data?.[0].corregida_por, nombre: expect.any(String) })])
  })

  it('materias primas a mano (038): agregar_mp y quitar_mp responden como la base', async () => {
    const { db, sim } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-MP' })
    const fab = sim.consultar('v_flujo')[0].id as string
    const r = await db.rpc('agregar_mp', { p_fab: fab, p_codigo: 'A1', p_descripcion: 'Agua', p_cantidad: 10 } as never)
    expect(r.data).toMatchObject({ ok: true })
    const mp = sim.consultar('fabricacion_mp').find((m) => m.fabricacion_id === fab && m.codigo === 'A1')!
    expect(mp).toMatchObject({ descripcion: 'Agua', cantidad: 10, orden: 1 })
    const q = await db.rpc('quitar_mp', { p_id: mp.id } as never)
    expect(q.data).toEqual({ ok: true })
    expect(sim.consultar('fabricacion_mp').some((m) => m.id === mp.id)).toBe(false)
  })

  it('control para liberación: registrar_control (firma la operaria de la tablet) y la tabla controles', async () => {
    const { db, sim, onCambio } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-1' })
    const fab = sim.consultar('v_flujo')[0].id as string
    sim.accion('fabricacion', fab, 'iniciar', 'do1')
    sim.accion('fabricacion', fab, 'finalizar', 'do1')

    const args = { p_fab_id: fab, p_ph: 7.5, p_densidad: 1.02, p_perfume_ok: true, p_perfume_comentario: '', p_visual_ok: true, p_visual_comentario: '', p_observaciones: '', p_resultado: 'aprobado' }

    const malo = await db.rpc('registrar_control', { ...args, p_ph: 20 } as never)
    expect(malo.data).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
    const ajeno = await db.rpc('registrar_control', { ...args, p_firmante: 'nadie' } as never)
    expect(ajeno.data).toMatchObject({ ok: false, codigo: 'OPERARIA_INACTIVA' })
    onCambio.mockClear()
    const ok = await db.rpc('registrar_control', { ...args, p_firmante: 'do1' } as never)
    expect(ok.data).toEqual({ ok: true, intento: 1 })
    expect(onCambio).toHaveBeenCalled()

    const c = await db.from('controles').select('*').eq('fabricacion_id', fab)
    expect(c.data).toEqual([expect.objectContaining({ intento: 1, ph: 7.5, resultado: 'aprobado', origen: 'tablet' })])
  })

  it('envasado desde el PDF: crear_*_documento, consumibles, cargar_consumible y el update validado de envasados', async () => {
    const { db, sim, onCambio } = cliente()
    const cons = [{ codigo: '900201', descripcion: 'Botella Prueba', cantidad: 600 }]
    const env = { fabricacion_id: null, granel_id: 'dp15', presentacion_id: 'dr7', cantidad: 600, lote: '99001', codigo: '900301', descripcion: 'Limpiador Prueba x 1.5 L', litros_granel: 900, etiqueta_id: null }

    const g = await db.rpc('crear_granel_stock', { p_tanque_id: 'dt1', p_producto_id: 'dp15', p_litros: 900, p_lote: null } as never)
    expect(g.data).toEqual({ ok: true, id: expect.any(String) })
    const fab = (g.data as { id: string }).id
    const ocupado = await db.rpc('crear_granel_stock', { p_tanque_id: 'dt1', p_producto_id: 'dp15', p_litros: 5, p_lote: null } as never)
    expect(mensajeError(ocupado.data).codigo).toBe('TANQUE_OCUPADO')

    const malo = await db.rpc('crear_envasado_documento', { p_env: { ...env, cantidad: 0 }, p_consumibles: cons } as never)
    expect(malo.data).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
    onCambio.mockClear()
    const sin = await db.rpc('crear_envasado_documento', { p_env: env, p_consumibles: cons } as never)
    expect(sin.data).toEqual({ ok: true, id: expect.any(String) })
    expect(onCambio).toHaveBeenCalled()
    const id = (sin.data as { id: string }).id

    // esperando fabricación: está en v_flujo con los litros del documento y no es tarea
    const flujo = await db.from('v_flujo').select('*').eq('id', id)
    expect(flujo.data).toEqual([expect.objectContaining({ fabricacion_id: null, tanque_codigo: null, litros: 900, lote_doc: '99001', granel_id: 'dp15' })])
    expect((await db.from('v_tareas').select('*').eq('id', id)).data).toEqual([])
    const iniciar = await db.rpc('accion', { p_entidad: 'envasado', p_id: id, p_accion: 'iniciar', p_empleado_id: 'do1' } as never)
    expect(mensajeError(iniciar.data).codigo).toBe('SIN_TANQUE')

    // el update de envasados pasa por las reglas del trigger y devuelve el error de PostgREST
    const cantidad = await db.from('envasados').update({ cantidad: 500 } as never).eq('id', id)
    expect(cantidad.error).toBeNull()
    const otro = await db.from('envasados').update({ fabricacion_id: 'nada' } as never).eq('id', id)
    expect(mensajeError(otro.error).codigo).toBe('TRANSICION_INVALIDA')
    const asignar = await db.from('envasados').update({ fabricacion_id: fab } as never).eq('id', id)
    expect(asignar.error).toBeNull()
    const edicion = await db.from('envasados').select('cantidad, presentacion_id, estado, fabricacion_id, granel_id').eq('id', id).maybeSingle()
    expect(edicion.data).toMatchObject({ cantidad: 500, presentacion_id: 'dr7', estado: 'cola', fabricacion_id: fab, granel_id: 'dp15' })

    // consumibles: lectura filtrada, carga con rpc y el avance en v_tareas
    const filas = await db.from('consumibles').select('id, orden, codigo, descripcion, cantidad, lote, cargado_por, cargado_at').eq('entidad', 'envasado').eq('entidad_id', id).order('orden')
    expect(filas.data).toEqual([expect.objectContaining({ codigo: '900201', cantidad: 600, lote: null })])
    const cid = (filas.data as { id: string }[])[0].id
    const antes = await db.rpc('cargar_consumible', { p_id: cid, p_lote: 'B-1', p_empleado_id: 'do1' } as never)
    expect(mensajeError(antes.data).codigo).toBe('TRANSICION_INVALIDA')
    sim.accion('envasado', id, 'iniciar', 'do1')
    const ok = await db.rpc('cargar_consumible', { p_id: cid, p_lote: 'B-1', p_empleado_id: 'do1' } as never)
    expect(ok.data).toEqual({ ok: true })
    expect((await db.from('v_tareas').select('*').eq('id', id)).data).toEqual([expect.objectContaining({ consumibles_total: 1, consumibles_con_lote: 1 })])
    const enUso = await db.from('envasados').update({ fabricacion_id: null } as never).eq('id', id)
    expect(mensajeError(enUso.error).codigo).toBe('TANQUE_EN_USO')

    const fr = await db.rpc('crear_fraccionado_documento', { p_frac: { producto_id: null, presentacion_id: null, cantidad: 40, lote: '55', codigo: 'P1', descripcion: 'Polvo Prueba', etiqueta_id: null }, p_consumibles: [] } as never)
    expect(fr.data).toEqual({ ok: true, id: expect.any(String) })
  })

  it('pausa general: rpc/pausa_general y rpc/arranque_general; pausas_generales y pausa_general_ordenes se leen como el front', async () => {
    const { db, sim, onCambio } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt5', producto_id: 'dp1', litros: 300, lote: 'L-5' })
    const fab = sim.consultar('v_flujo')[0].id as string
    sim.accion('fabricacion', fab, 'iniciar', 'do1')
    const sinPausa = await db.from('pausas_generales').select('id, inicio').is('fin', null).order('inicio', { ascending: false }).limit(1)
    expect(sinPausa.data).toEqual([])

    const r = await db.rpc('pausa_general', { p_cantidades: [] } as never)
    expect(r.data).toEqual({ ok: true, pausa_id: expect.any(String), ordenes: 1 })
    expect(onCambio).toHaveBeenCalled()
    const id = (r.data as { pausa_id: string }).pausa_id
    const abierta = await db.from('pausas_generales').select('id, inicio').is('fin', null).order('inicio', { ascending: false }).limit(1)
    expect(abierta.data).toEqual([expect.objectContaining({ id, inicio: expect.any(String) })])
    const ordenes = await db.from('pausa_general_ordenes').select('*').eq('pausa_id', id)
    expect(ordenes.data).toEqual([{ pausa_id: id, entidad: 'fabricacion', entidad_id: fab, estaba: 'en_curso', operarias: ['do1'] }])
    const otra = await db.rpc('pausa_general', { p_cantidades: [] } as never)
    expect(mensajeError(otra.data).codigo).toBe('PAUSA_GENERAL_ACTIVA')
    const planta = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'reanudar', p_empleado_id: 'do1' } as never)
    expect(mensajeError(planta.data).codigo).toBe('PAUSA_GENERAL')

    const sinOps = await db.rpc('arranque_general', { p_ordenes: [{ entidad: 'fabricacion', entidad_id: fab, empleados: [] }] } as never)
    expect(mensajeError(sinOps.data).codigo).toBe('SIN_OPERARIAS')
    const ok = await db.rpc('arranque_general', { p_ordenes: [{ entidad: 'fabricacion', entidad_id: fab, empleados: ['do2'] }] } as never)
    expect(ok.data).toEqual({ ok: true, reanudadas: 1 })
    expect((await db.from('pausas_generales').select('id, inicio').is('fin', null)).data).toEqual([])
    expect(sim.consultar('v_flujo')[0]).toMatchObject({ estado: 'fabricando', operarias: [expect.objectContaining({ empleado_id: 'do2' })] })
  })

  it('accion y cargar_consumible aceptan p_registra y el historial lo muestra', async () => {
    const { db, sim } = cliente()
    sim.insertar('fabricaciones', { tanque_id: 'dt1', producto_id: 'dp1', litros: 100, lote: 'L-5' })
    const fab = sim.consultar('v_flujo')[0].id as string
    const r = await db.rpc('accion', { p_entidad: 'fabricacion', p_id: fab, p_accion: 'iniciar', p_empleado_id: 'do1', p_registra: 'do14' } as never)
    expect(r.data).toMatchObject({ ok: true })
    expect((await db.from('v_historial').select('registro').eq('id', fab)).data).toEqual([expect.objectContaining({ registro: 'Jimena Vega' })])
    const alta = await db.rpc('crear_envasado_documento', {
      p_env: { fabricacion_id: null, granel_id: 'dp15', presentacion_id: 'dr7', cantidad: 600, lote: '99002', codigo: '900302', descripcion: 'X', litros_granel: 900, etiqueta_id: null },
      p_consumibles: [{ codigo: '900202', descripcion: 'Botella', cantidad: 600 }],
    } as never)
    const env = (alta.data as { id: string }).id
    const g = await db.rpc('crear_granel_stock', { p_tanque_id: 'dt2', p_producto_id: 'dp15', p_litros: 900, p_lote: null } as never)
    await db.from('envasados').update({ fabricacion_id: (g.data as { id: string }).id } as never).eq('id', env)
    expect(sim.accion('envasado', env, 'iniciar', 'do5').ok).toBe(true)
    const cid = ((await db.from('consumibles').select('id').eq('entidad_id', env)).data as { id: string }[])[0].id
    const ok = await db.rpc('cargar_consumible', { p_id: cid, p_lote: 'B-2', p_empleado_id: 'do5', p_registra: 'do14' } as never)
    expect(ok.data).toEqual({ ok: true })
    expect((await db.from('v_historial').select('registro').eq('id', env)).data).toEqual([expect.objectContaining({ registro: 'Jimena Vega' })])
  })
})

describe('fetch de la demo: sobrante y merma (042)', () => {
  it('las RPC nuevas responden ok y las tablas vacías', async () => {
    const { db } = cliente()
    for (const [rpc, extra] of [
      ['registrar_sobrante_merma', { ids: [] }],
      ['editar_sobrante_merma', {}],
      ['borrar_sobrante_merma', {}],
      ['guardar_articulo', {}],
      ['guardar_consumibles', { completados: 0 }],
    ] as const) {
      const { data, error } = await db.rpc(rpc as never, {} as never)
      expect(error).toBeNull()
      expect(data).toEqual({ ok: true, ...extra })
    }
    for (const tabla of ['articulos', 'articulo_consumibles', 'sobrantes_mermas'] as const) {
      const { data, error } = await db.from(tabla).select('*')
      expect(error).toBeNull()
      expect(data).toEqual([])
    }
  })
})
