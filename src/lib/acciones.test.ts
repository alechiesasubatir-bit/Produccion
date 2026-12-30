import { describe, expect, it, vi } from 'vitest'
import { borrarAporte, cargarAporte, cerrarPalletAbierto, editarAporte, accionPanel, borrarSobranteMerma, declararMacrosoft, editarSobranteMerma, guardarArticulo, guardarConsumibles, registrarSobranteMerma, agregarMp, declararPallet, editarPallet, borrarPallet, retirarPallet, borrarEnvasadosExcedidos, enviarParametros, quitarMp, accionPorOperaria, arranqueGeneral, corregirCantidad, ejecutarAccion, guardarMp, pausaGeneral, registrarControl, setVencimientoOrden, asignarEnEspera, quitarAsignacion } from './acciones'

const rpc = vi.fn()
vi.mock('./supabase', () => ({ db: { rpc: (...args: unknown[]) => rpc(...args) } }))

const base = { entidad: 'fabricacion' as const, id: 'f1', accion: 'finalizar' as const, empleadoId: 'E1' }

describe('ejecutarAccion', () => {
  it('llama a la RPC con los nombres de parámetro exactos', async () => {
    rpc.mockResolvedValue({ data: { ok: true, fabricacion_cerrada: false }, error: null })
    await ejecutarAccion(base)
    expect(rpc).toHaveBeenLastCalledWith('accion', {
      p_entidad: 'fabricacion',
      p_id: 'f1',
      p_accion: 'finalizar',
      p_empleado_id: 'E1',
    })
  })

  it('manda p_registra solo cuando hay registra', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await ejecutarAccion({ ...base, registra: 'e4' })
    expect(rpc).toHaveBeenLastCalledWith('accion', {
      p_entidad: 'fabricacion',
      p_id: 'f1',
      p_accion: 'finalizar',
      p_empleado_id: 'E1',
      p_registra: 'e4',
    })
    await ejecutarAccion(base)
    expect(Object.keys(rpc.mock.lastCall![1] as object)).not.toContain('p_registra')
  })

  it('éxito con cierre de fabricación', async () => {
    rpc.mockResolvedValue({ data: { ok: true, fabricacion_cerrada: true }, error: null })
    expect(await ejecutarAccion(base)).toEqual({ ok: true, fabricacionCerrada: true })
  })

  it('rechazo de negocio con detalle', async () => {
    rpc.mockResolvedValue({
      data: { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: 'ya la finalizó Laura Paz a las 14:02' },
      error: null,
    })
    expect(await ejecutarAccion(base)).toEqual({
      ok: false,
      codigo: 'TRANSICION_INVALIDA',
      texto: 'Esta tarea ya la finalizó Laura Paz a las 14:02.',
      detalle: 'ya la finalizó Laura Paz a las 14:02',
    })
  })

  it('sin red', async () => {
    // Sin beforeEach(mockClear/mockReset): en Vitest 5 eso hace que el rechazo del mock se reporte como fallo.
    rpc.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await ejecutarAccion(base)).toMatchObject({ ok: false, codigo: 'RED' })
  })

  it('falla de red como la devuelve postgrest-js (resuelve con error, no rechaza)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } })
    expect(await ejecutarAccion(base)).toMatchObject({ ok: false, codigo: 'RED' })
  })

  it('falla de red en Safari', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Load failed', code: '' } })
    expect(await ejecutarAccion(base)).toMatchObject({ ok: false, codigo: 'RED' })
  })

  it('error de PostgREST', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'NO_AUTORIZADO' } })
    expect(await ejecutarAccion(base)).toMatchObject({ ok: false, codigo: 'NO_AUTORIZADO' })
  })
})

describe('accionPanel', () => {
  it('acciona sin operaria', async () => {
    rpc.mockResolvedValue({ data: { ok: true, fabricacion_cerrada: true }, error: null })
    expect(await accionPanel({ entidad: 'envasado', id: 'v1', accion: 'cancelar' })).toEqual({ ok: true, fabricacionCerrada: true })
    expect(rpc).toHaveBeenLastCalledWith('accion', { p_entidad: 'envasado', p_id: 'v1', p_accion: 'cancelar' })
  })
})

describe('guardarMp', () => {
  it('llama a cargar_mp con los nombres de parámetro exactos', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await guardarMp({ id: 'mp1', lote: 'L123', pesado: true, empleadoId: 'E1' })
    expect(rpc).toHaveBeenLastCalledWith('cargar_mp', {
      p_mp_id: 'mp1',
      p_lote: 'L123',
      p_pesado: true,
      p_empleado_id: 'E1',
    })
  })

  it('éxito', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await guardarMp({ id: 'mp1', lote: 'L123', pesado: true })).toEqual({ ok: true })
  })

  it('rechazo de negocio', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'TRANSICION_INVALIDA' }, error: null })
    expect(await guardarMp({ id: 'mp1', lote: 'L123', pesado: false })).toEqual({
      ok: false,
      codigo: 'TRANSICION_INVALIDA',
      texto: 'Esta tarea ya cambió de estado.',
    })
  })
})

describe('cantidades por operaria', () => {
  it('ejecutarAccion manda p_cantidades con empleado_id', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await ejecutarAccion({ ...base, cantidades: [{ empleadoId: 'e1', cantidad: 12.5, unidad: 'L' }] })
    expect(rpc).toHaveBeenLastCalledWith('accion', {
      p_entidad: 'fabricacion',
      p_id: 'f1',
      p_accion: 'finalizar',
      p_empleado_id: 'E1',
      p_cantidades: [{ empleado_id: 'e1', cantidad: 12.5, unidad: 'L' }],
    })
  })

  it('sin cantidades no manda p_cantidades', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await ejecutarAccion(base)
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_cantidades')
  })

  it('corregirCantidad llama a la RPC', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await corregirCantidad({ participacionId: 'p1', cantidad: 10, unidad: 'kg' })).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('corregir_cantidad', {
      p_participacion_id: 'p1',
      p_cantidad: 10,
      p_unidad: 'kg',
    })
  })

  it('corregirCantidad devuelve el rechazo de negocio', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'NO_AUTORIZADO' }, error: null })
    expect(await corregirCantidad({ participacionId: 'p1', cantidad: 10 })).toMatchObject({
      ok: false,
      codigo: 'NO_AUTORIZADO',
    })
  })
})

describe('registrarControl', () => {
  const c = {
    fabricacionId: 'f1',
    conParametros: true,
    viscosidad: 850,
    ph: 7.5,
    densidad: 1.02,
    perfumeOk: false,
    perfumeComentario: 'muy suave',
    visualOk: true,
    visualComentario: '',
    observaciones: '',
    resultado: 'rechazado' as const,
  }

  it('llama a registrar_control con los nombres de parámetro exactos, sin firmante en el panel', async () => {
    rpc.mockResolvedValue({ data: { ok: true, intento: 2 }, error: null })
    expect(await registrarControl(c)).toEqual({ ok: true, intento: 2 })
    expect(rpc).toHaveBeenLastCalledWith('registrar_control', {
      p_fab_id: 'f1',
      p_ph: 7.5,
      p_densidad: 1.02,
      p_perfume_ok: false,
      p_perfume_comentario: 'muy suave',
      p_visual_ok: true,
      p_visual_comentario: '',
      p_observaciones: '',
      p_resultado: 'rechazado',
      p_viscosidad: 850,
      p_con_parametros: true,
    })
  })

  it('manda p_registra cuando firma la encargada y valores nulos sin el tilde', async () => {
    rpc.mockResolvedValue({ data: { ok: true, intento: 1 }, error: null })
    await registrarControl({ ...c, conParametros: false, ph: null, densidad: null, viscosidad: null, registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith(
      'registrar_control',
      expect.objectContaining({ p_ph: null, p_densidad: null, p_viscosidad: null, p_con_parametros: false, p_registra: 'E4' }),
    )
  })

  it('rechazo de negocio', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'DATOS_INVALIDOS', detalle: 'falta pH' }, error: null })
    expect(await registrarControl(c)).toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' })
  })
})

describe('pausaGeneral', () => {
  it('manda p_cantidades con entidad, entidad_id, empleado_id, cantidad y unidad', async () => {
    rpc.mockResolvedValue({ data: { ok: true, pausa_id: 'P1', ordenes: 2 }, error: null })
    const r = await pausaGeneral([{ entidad: 'envasado', id: 'e1', empleadoId: 'E1', cantidad: 12, unidad: 'kg' }])
    expect(r).toEqual({ ok: true, pausaId: 'P1' })
    expect(rpc).toHaveBeenLastCalledWith('pausa_general', {
      p_cantidades: [{ entidad: 'envasado', entidad_id: 'e1', empleado_id: 'E1', cantidad: 12, unidad: 'kg' }],
    })
  })

  it('rechazo PAUSA_GENERAL_ACTIVA', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'PAUSA_GENERAL_ACTIVA' }, error: null })
    expect(await pausaGeneral([])).toMatchObject({ ok: false, codigo: 'PAUSA_GENERAL_ACTIVA' })
  })
})

describe('arranqueGeneral', () => {
  it('manda p_ordenes con entidad, entidad_id y empleados', async () => {
    rpc.mockResolvedValue({ data: { ok: true, reanudadas: 1 }, error: null })
    expect(await arranqueGeneral([{ entidad: 'envasado', id: 'e1', empleados: ['E1', 'E2'] }])).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('arranque_general', {
      p_ordenes: [{ entidad: 'envasado', entidad_id: 'e1', empleados: ['E1', 'E2'] }],
    })
  })

  it('TRANSICION_INVALIDA con detalle dice que se cerró durante la noche', async () => {
    rpc.mockResolvedValue({
      data: { ok: false, codigo: 'TRANSICION_INVALIDA', detalle: 'Lavandina 5 L' },
      error: null,
    })
    expect(await arranqueGeneral([])).toEqual({
      ok: false,
      codigo: 'TRANSICION_INVALIDA',
      texto: 'Lavandina 5 L se cerró durante la noche.',
    })
  })

  it('OPERARIA_INACTIVA y OPERARIA_OCUPADA con texto para la encargada', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'OPERARIA_INACTIVA', detalle: null }, error: null })
    expect(await arranqueGeneral([])).toEqual({
      ok: false,
      codigo: 'OPERARIA_INACTIVA',
      texto: 'Una de las operarias elegidas ya no está activa.',
    })
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'OPERARIA_OCUPADA', detalle: 'Lavandina 5 L' }, error: null })
    expect(await arranqueGeneral([])).toEqual({
      ok: false,
      codigo: 'OPERARIA_OCUPADA',
      texto: 'Una operaria elegida ya está en otro envasado (Lavandina 5 L).',
    })
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'OPERARIA_OCUPADA', detalle: null }, error: null })
    expect(await arranqueGeneral([])).toMatchObject({ texto: 'Una operaria elegida ya está en otro envasado.' })
  })

  it('otros rechazos usan el texto genérico', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'SIN_PAUSA_GENERAL' }, error: null })
    expect(await arranqueGeneral([])).toMatchObject({ ok: false, codigo: 'SIN_PAUSA_GENERAL', texto: 'No hay ninguna pausa general en curso.' })
  })
})

describe('setVencimientoOrden', () => {
  it('manda entidad, id, fecha y empleado', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await setVencimientoOrden({ entidad: 'fraccionado', id: 'x1', fecha: '2027-06-01', empleadoId: 'E1' })).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('set_vencimiento_orden', {
      p_entidad: 'fraccionado',
      p_id: 'x1',
      p_fecha: '2027-06-01',
      p_empleado_id: 'E1',
    })
  })

  it('rechazo de negocio', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'NO_EDITABLE', detalle: null }, error: null })
    expect(await setVencimientoOrden({ entidad: 'envasado', id: 'v1', fecha: '2027-06-01' })).toMatchObject({ ok: false, codigo: 'NO_EDITABLE' })
  })
})

describe('accionPorOperaria', () => {
  it('llama a accion con la operaria y quien registra', async () => {
    rpc.mockResolvedValue({ data: { ok: true, fabricacion_cerrada: false }, error: null })
    const r = await accionPorOperaria({ entidad: 'envasado', id: 'v1', accion: 'iniciar', empleadoId: 'E1', registra: 'e4' })
    expect(r).toEqual({ ok: true, fabricacionCerrada: false })
    expect(rpc).toHaveBeenLastCalledWith('accion', {
      p_entidad: 'envasado',
      p_id: 'v1',
      p_accion: 'iniciar',
      p_empleado_id: 'E1',
      p_registra: 'e4',
    })
  })
})

describe('borrarEnvasadosExcedidos', () => {
  it('llama a la RPC con p_registra cuando lo hay', async () => {
    rpc.mockResolvedValue({ data: { ok: true, borrados: 3 }, error: null })
    const r = await borrarEnvasadosExcedidos({ entidad: 'fabricacion', id: 'f1', registra: 'e1' })
    expect(rpc).toHaveBeenLastCalledWith('borrar_envasados_excedidos', { p_entidad: 'fabricacion', p_id: 'f1', p_registra: 'e1' })
    expect(r).toEqual({ ok: true, borrados: 3 })
  })
  it('sin registra no manda p_registra', async () => {
    rpc.mockResolvedValue({ data: { ok: true, borrados: 1 }, error: null })
    await borrarEnvasadosExcedidos({ entidad: 'envasado', id: 'v1' })
    expect(rpc).toHaveBeenLastCalledWith('borrar_envasados_excedidos', { p_entidad: 'envasado', p_id: 'v1' })
  })
  it('devuelve el error de la base', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'SIN_EXCESO', detalle: null }, error: null })
    const r = await borrarEnvasadosExcedidos({ entidad: 'fabricacion', id: 'f1' })
    expect(r).toMatchObject({ ok: false, codigo: 'SIN_EXCESO', texto: 'Ya está corregido.' })
  })
  it('un envasado con su etiquetado en curso no se borra (060)', async () => {
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'ETIQUETADO_EN_CURSO', detalle: null }, error: null })
    expect(await borrarEnvasadosExcedidos({ entidad: 'fabricacion', id: 'f1' })).toMatchObject({
      ok: false,
      codigo: 'ETIQUETADO_EN_CURSO',
      texto: 'No se puede borrar: su etiquetado está en curso. Terminalo o cancelalo primero.',
    })
    // si llega como excepción del trigger de borrado (PC001), el mismo texto
    rpc.mockResolvedValue({ data: null, error: { message: 'ETIQUETADO_EN_CURSO', code: 'PC001' } })
    expect(await borrarEnvasadosExcedidos({ entidad: 'fabricacion', id: 'f1' })).toMatchObject({
      ok: false,
      codigo: 'ETIQUETADO_EN_CURSO',
      texto: 'No se puede borrar: su etiquetado está en curso. Terminalo o cancelalo primero.',
    })
  })
})

describe('liberación con firma (037)', () => {
  const datos = { conParametros: true, ph: 7, densidad: 1.02, viscosidad: 800, perfumeOk: true, perfumeComentario: '', visualOk: true, visualComentario: '', observaciones: '' }
  it('enviarParametros llama a enviar_parametros con la fabricante', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await enviarParametros({ fabricacionId: 'F1', empleadoId: 'E1', ...datos })).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('enviar_parametros', {
      p_fab_id: 'F1', p_ph: 7, p_densidad: 1.02, p_perfume_ok: true, p_perfume_comentario: '', p_visual_ok: true,
      p_visual_comentario: '', p_observaciones: '', p_viscosidad: 800, p_con_parametros: true, p_empleado: 'E1',
    })
  })
  it('registrarControl manda p_registra cuando firma la encargada', async () => {
    rpc.mockResolvedValue({ data: { ok: true, intento: 1 }, error: null })
    await registrarControl({ fabricacionId: 'F1', ...datos, resultado: 'aprobado', registra: 'E4' })
    expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_registra: 'E4' })
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('p_firmante')
  })
})

describe('materias primas a mano (038)', () => {
  it('agregarMp y quitarMp llaman a sus RPC', async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: 'M1' }, error: null })
    expect(await agregarMp({ fabricacionId: 'F1', codigo: 'A1', descripcion: 'Agua', cantidad: 10 })).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('agregar_mp', { p_fab: 'F1', p_codigo: 'A1', p_descripcion: 'Agua', p_cantidad: 10 })
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await quitarMp('M1')
    expect(rpc).toHaveBeenLastCalledWith('quitar_mp', { p_id: 'M1' })
  })
})

describe('pallets (039)', () => {
  it('declarar, retirar y editar llaman a sus RPC (registra solo si hay)', async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: 'P1', numero: 2, unidades: 120, empleado_id: 'E2', suma: 240, cantidad_orden: 200, declarado_at: '2026-12-09T13:05:00Z' }, error: null })
    expect(await declararPallet({ pallet: 'P1', entidad: 'envasado', id: 'V1', unidades: 120, registra: 'E4' })).toEqual({
      ok: true, id: 'P1', numero: 2, unidades: 120, empleado: 'E2', suma: 240, cantidadOrden: 200, declaradoAt: '2026-12-09T13:05:00Z',
    })
    expect(rpc).toHaveBeenLastCalledWith('declarar_pallet', { p_pallet: 'P1', p_entidad: 'envasado', p_id: 'V1', p_unidades: 120, p_registra: 'E4' })
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await retirarPallet({ id: 'P1' })
    expect(rpc).toHaveBeenLastCalledWith('retirar_pallet', { p_id: 'P1' })
    await editarPallet({ id: 'P1', unidades: 90 })
    expect(rpc).toHaveBeenLastCalledWith('editar_pallet', { p_id: 'P1', p_unidades: 90 })
    await borrarPallet({ id: 'P1' })
    expect(rpc).toHaveBeenLastCalledWith('borrar_pallet', { p_id: 'P1' })
    await editarPallet({ id: 'P1', unidades: 90, registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('editar_pallet', { p_id: 'P1', p_unidades: 90, p_registra: 'E4' })
    await borrarPallet({ id: 'P1', registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('borrar_pallet', { p_id: 'P1', p_registra: 'E4' })
  })
})


describe('pallet abierto (078)', () => {
  it('cargar, cerrar, editar y borrar con los p_* exactos', async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: 'a1', abierto: 'AB1', empleado_id: 'E2', unidades: 28, total: 103 }, error: null })
    const p = { id: 'a1', abierto: 'AB1', entidad: 'envasado' as const, ordenId: 'V1', unidades: 28 }
    expect(await cargarAporte(p)).toEqual({ ok: true, total: 103, unidades: 28, empleado: 'E2' })
    const args = { p_id: 'a1', p_abierto: 'AB1', p_entidad: 'envasado', p_entidad_id: 'V1', p_unidades: 28 }
    expect(rpc).toHaveBeenLastCalledWith('cargar_aporte', args)
    await cargarAporte({ ...p, empleado: 'E2', registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('cargar_aporte', { ...args, p_empleado: 'E2', p_registra: 'E4' })
    rpc.mockResolvedValue({ data: { ok: true, id: 'P1', numero: 2, unidades: 103 }, error: null })
    expect(await cerrarPalletAbierto({ id: 'AB1', registra: 'E4' })).toEqual({ ok: true, id: 'P1', numero: 2, unidades: 103 })
    expect(rpc).toHaveBeenLastCalledWith('cerrar_pallet_abierto', { p_id: 'AB1', p_registra: 'E4' })
    await editarAporte({ id: 'a1', unidades: 30 })
    expect(rpc).toHaveBeenLastCalledWith('editar_aporte', { p_id: 'a1', p_unidades: 30 })
    await borrarAporte({ id: 'a1' })
    expect(rpc).toHaveBeenLastCalledWith('borrar_aporte', { p_id: 'a1' })
  })
})

describe('sobrante y merma (042)', () => {
  it('registrar, editar y borrar con los p_* exactos', async () => {
    rpc.mockResolvedValue({ data: { ok: true, ids: ['S1'] }, error: null })
    const renglones = [{ articulo: '212505', unidades: 12 }]
    expect(await registrarSobranteMerma({ entidad: 'envasado', id: 'V1', tipo: 'sobrante', renglones })).toEqual({ ok: true, ids: ['S1'] })
    expect(rpc).toHaveBeenLastCalledWith('registrar_sobrante_merma', { p_entidad: 'envasado', p_id: 'V1', p_tipo: 'sobrante', p_renglones: renglones })
    await registrarSobranteMerma({ entidad: 'fraccionado', id: 'F1', tipo: 'merma', renglones, registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('registrar_sobrante_merma', {
      p_entidad: 'fraccionado', p_id: 'F1', p_tipo: 'merma', p_renglones: renglones, p_registra: 'E4',
    })
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await editarSobranteMerma({ id: 'S1', unidades: 10 })
    expect(rpc).toHaveBeenLastCalledWith('editar_sobrante_merma', { p_id: 'S1', p_unidades: 10 })
    await borrarSobranteMerma('S1')
    expect(rpc).toHaveBeenLastCalledWith('borrar_sobrante_merma', { p_id: 'S1' })
  })

  it('declarar a Macrosoft', async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: 'D1', archivo: 'STOCK_11-12-2026_EGRESO.txt', contenido: '212205,-3' }, error: null })
    expect(await declararMacrosoft({ tipo: 'merma', ids: ['S1', 'S2'] })).toEqual({
      ok: true, id: 'D1', archivo: 'STOCK_11-12-2026_EGRESO.txt', contenido: '212205,-3',
    })
    expect(rpc).toHaveBeenLastCalledWith('declarar_macrosoft', { p_tipo: 'merma', p_ids: ['S1', 'S2'] })
    rpc.mockResolvedValue({ data: { ok: false, codigo: 'NO_DISPONIBLE', detalle: null }, error: null })
    expect(await declararMacrosoft({ tipo: 'sobrante', ids: ['S3'] })).toMatchObject({ ok: false, codigo: 'NO_DISPONIBLE' })
  })

  it('guardar artículo y consumibles', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    await guardarArticulo({ codigo: 'X1', descripcion: 'Cera x 1 L', activo: true })
    expect(rpc).toHaveBeenLastCalledWith('guardar_articulo', {
      p_codigo: 'X1', p_descripcion: 'Cera x 1 L', p_presentacion: null, p_contenido: null, p_producto_base: null, p_activo: true,
    })
    await guardarArticulo({ codigo: 'X1', descripcion: 'Cera', presentacion: '1 L', contenido: 1, productoBase: 'cera', activo: false, registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('guardar_articulo', {
      p_codigo: 'X1', p_descripcion: 'Cera', p_presentacion: '1 L', p_contenido: 1, p_producto_base: 'cera', p_activo: false, p_registra: 'E4',
    })
    rpc.mockResolvedValue({ data: { ok: true, completados: 2 }, error: null })
    const consumibles = [{ codigo: 'E-50', descripcion: 'Bidón', cantidad: 1 }]
    expect(await guardarConsumibles({ articulo: 'X1', consumibles, registra: 'E4' })).toEqual({ ok: true, completados: 2 })
    expect(rpc).toHaveBeenLastCalledWith('guardar_consumibles', { p_articulo: 'X1', p_consumibles: consumibles, p_registra: 'E4' })
  })
})

describe('asignaciones en espera (047)', () => {
  it('asignarEnEspera llama a la RPC y devuelve las movidas', async () => {
    const movidas = [{ empleado_id: 'e1', entidad: 'envasado', entidad_id: 'v0' }]
    rpc.mockResolvedValue({ data: { ok: true, movidas }, error: null })
    expect(await asignarEnEspera({ entidad: 'envasado', id: 'v1', empleados: ['e1', 'e2'] })).toEqual({ ok: true, movidas })
    expect(rpc).toHaveBeenLastCalledWith('asignar_en_espera', { p_entidad: 'envasado', p_id: 'v1', p_empleados: ['e1', 'e2'] })
    await asignarEnEspera({ entidad: 'fraccionado', id: 'v1', empleados: ['e1'], registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('asignar_en_espera', { p_entidad: 'fraccionado', p_id: 'v1', p_empleados: ['e1'], p_registra: 'E4' })
  })

  it('quitarAsignacion llama a la RPC', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await quitarAsignacion({ empleadoId: 'e1' })).toEqual({ ok: true })
    expect(rpc).toHaveBeenLastCalledWith('quitar_asignacion', { p_empleado: 'e1' })
    await quitarAsignacion({ empleadoId: 'e1', registra: 'E4' })
    expect(rpc).toHaveBeenLastCalledWith('quitar_asignacion', { p_empleado: 'e1', p_registra: 'E4' })
    await quitarAsignacion({ empleadoId: 'e1', entidad: 'etiquetado' })
    expect(rpc).toHaveBeenLastCalledWith('quitar_asignacion', { p_empleado: 'e1', p_entidad: 'etiquetado' })
  })
})
