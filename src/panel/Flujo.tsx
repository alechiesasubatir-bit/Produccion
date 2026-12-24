import { LayoutGroup, MotionConfig } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Accion } from '../domain/acciones'
import { excedidos, excesoDeFila, type ExcesoGranel } from '../domain/alertas'
import { claveOrigen, pendiente, porOrigen, resumenEtiquetas, type Etiquetado } from '../domain/etiquetado'
import { agruparFlujo, agruparFlujoPorLote, esperandoFabricacion, kpisFlujo, type FilaFlujo, type Lote } from '../domain/flujo'
import { resumenDia } from '../domain/flujoDia'
import { hoyMontevideo } from '../domain/historial'
import { estacionesDe, tanqueParaEnvasar } from '../domain/linea'
import type { Estandar } from '../domain/kpis'
import { proyeccionEnvasado, proyeccionFabricacion } from '../domain/proyecciones'
import { accionPanel, borrarEnvasadosExcedidos, ordenarCola } from '../lib/acciones'
import { ahoraPlanta } from '../lib/hora'
import { useRealtime } from '../lib/useRealtime'
import { useTanques } from '../pages/ParedTanques'
import { cargarAlertas } from './alertas/datosAlertas'
import { palletsPendientes, pendientesPorOrden, type Pallet } from './datosPallets'
import { cargarEtiquetados } from './datosEtiquetados'
import { cargarFlujo, cargarOperarias } from './datosFlujo'
import { cargarEstandares } from './historial/datosHistorial'
import { EditarEnvasado } from './EditarEnvasado'
import { EsperandoFabricacion } from './EsperandoFabricacion'
import { HoyEnPlanta } from './HoyEnPlanta'
import { KpisFlujo } from './KpisFlujo'
import { BotonEtiquetas, CajonEtiquetas } from './linea/CajonEtiquetas'
import { CajonTerminadas } from './linea/CajonTerminadas'
import { LineaProceso } from './linea/LineaProceso'
import { Modal } from './Modal'
import { useModoPanel } from './modo'
import { NuevaOrden } from './NuevaOrden'
import { DialogoEtiquetado } from './SeccionEtiquetado'
import { TarjetaFlujo } from './TarjetaFlujo'
import { TarjetaLote, type LoteAbierto } from './TarjetaLote'
import { TarjetaTanque } from './TarjetaTanque'
import { PedirMotivo } from '../planta/PedirMotivo'

export function Flujo() {
  const modo = useModoPanel()
  const esEncargada = modo.modo === 'encargada'
  const flujo = useRealtime('v_flujo', cargarFlujo, ['fabricaciones', 'envasados', 'fraccionados', 'participaciones', 'controles', 'asignaciones'])
  const operarias = useRealtime('v_operarias', cargarOperarias, ['operarias'])
  const nombres = useMemo(() => new Map(operarias.datos.map((o) => [o.empleado_id, o.nombre])), [operarias.datos])
  // Lotes cuyos envasados se pasan del granel (036): la alerta abierta es la fuente.
  const alertas = useRealtime('alertas', cargarAlertas, ['alertas'])
  const mapaExcesos = useMemo(() => excedidos(alertas.datos), [alertas.datos])
  // Pallets disponibles sin retirar (039): unidades pendientes por orden, para el indicador de la tarjeta.
  const pallets = useRealtime<Pallet>('pallets', palletsPendientes, ['pallets'])
  const palletsPorOrden = useMemo(() => pendientesPorOrden(pallets.datos), [pallets.datos])
  const porLiberar = useMemo(() => new Set(alertas.datos.filter((a) => a.tipo === 'liberar').map((a) => a.entidad_id)), [alertas.datos])
  // Etiquetados (053+): la franja de cada tarjeta, y el envasado terminado sigue en la línea mientras falte etiquetar.
  const etiquetados = useRealtime('v_etiquetados', cargarEtiquetados, ['etiquetados', 'participaciones', 'asignaciones'])
  const etiquetadosDe = useMemo(() => porOrigen(etiquetados.datos), [etiquetados.datos])
  const conEtiquetadoPendiente = useMemo(() => new Set(etiquetados.datos.filter(pendiente).map(claveOrigen)), [etiquetados.datos])
  // Cajón «Etiquetas»: lo en curso, lo pendiente y lo terminado hoy; tocar una fila abre el detalle de su orden.
  const resumenEtq = useMemo(() => resumenEtiquetas(etiquetados.datos, hoyMontevideo(new Date(ahoraPlanta()))), [etiquetados.datos])
  const [etqAbierto, setEtqAbierto] = useState(false)
  const cerrarEtq = useCallback(() => setEtqAbierto(false), [])
  // Contador que remonta la línea y «Terminadas» para que la tarjeta pedida se abra como con ?orden=.
  const [remonta, setRemonta] = useState(0)
  // Una tarjeta por lote (envasados y fraccionados del mismo lote); las estaciones siguen contando órdenes.
  // La fabricación terminada va a Envasado como un tanque con sus envasados adentro (linea.ts).
  const enLinea = flujo.datos
  const { grupos, loteDe } = useMemo(() => agruparFlujoPorLote(enLinea, conEtiquetadoPendiente), [enLinea, conEtiquetadoPendiente])
  const sueltas = useMemo(() => agruparFlujo(enLinea, conEtiquetadoPendiente), [enLinea, conEtiquetadoPendiente])
  const kpis = useMemo(() => kpisFlujo(flujo.datos), [flujo.datos])
  const dia = useMemo(() => resumenDia(flujo.datos), [flujo.datos])
  const estaciones = useMemo(() => estacionesDe(grupos, dia, sueltas), [grupos, dia, sueltas])
  // Un aviso manda acá con ?orden=<entidad>:<id>: se abre el detalle de esa tarjeta y se limpia la URL.
  const [params, setParams] = useSearchParams()
  const [abrirOrden, setAbrirOrden] = useState(() => params.get('orden'))
  // Con el Flujo ya abierto (p. ej. desde una tarjeta de la Pausa General) llega otro ?orden=: se abre igual,
  // remontando la línea para que la tarjeta pedida se monte con su detalle abierto.
  const pedidaEnUrl = params.get('orden')
  const [vistaEnUrl, setVistaEnUrl] = useState(pedidaEnUrl)
  if (pedidaEnUrl !== vistaEnUrl) {
    setVistaEnUrl(pedidaEnUrl)
    if (pedidaEnUrl && pedidaEnUrl !== abrirOrden) {
      setAbrirOrden(pedidaEnUrl)
      setRemonta((n) => n + 1)
    }
  }
  // …y con &liberar=1 (alerta «Falta firma de liberación») se abre directo la liberación.
  const [abrirLiberar] = useState(() => params.get('liberar') === '1')
  // Envasado o fraccionado que ya no está en el flujo: el aviso se resuelve con su etiquetado.
  const porEtiquetado = useCallback(
    (clave: string) => /^(envasado|fraccionado):/.test(clave) && !flujo.datos.some((f) => `${f.entidad}:${f.id}` === clave),
    [flujo.datos],
  )
  useEffect(() => {
    // Tras la primera carga la tarjeta ya se montó (o no existe): el parámetro se descarta en los dos casos.
    // Un etiquetado (etiquetado:<id>, de un aviso) lo resuelve el efecto de abajo, cuando cargan los etiquetados.
    // También una orden que ya no está en el flujo (063: «Falta etiquetado» de un envasado de otro día): se abre su etiquetado.
    if (!abrirOrden || !flujo.cargado || abrirOrden.startsWith('etiquetado:') || porEtiquetado(abrirOrden)) return
    setAbrirOrden(null)
    setParams((p) => (p.delete('orden'), p.delete('liberar'), p), { replace: true })
  }, [abrirOrden, flujo.cargado, porEtiquetado, setParams])
  const tanques = useTanques()
  const estadosTanque = useMemo(() => tanques.datos.map((t) => t.estado), [tanques.datos])
  const tanquesEnUso = estadosTanque.filter((e) => e !== 'libre').length
  const cargadoEn = useMemo(() => Date.now(), [flujo.datos])
  // Envasados de cada fabricación, para el detalle de la tarjeta.
  const envasadosDe = useMemo(() => {
    const m = new Map<string, FilaFlujo[]>()
    for (const f of flujo.datos) {
      if (f.entidad !== 'envasado' || !f.fabricacion_id) continue
      m.set(f.fabricacion_id, [...(m.get(f.fabricacion_id) ?? []), f])
    }
    return m
  }, [flujo.datos])

  const [estandares, setEstandares] = useState<Estandar[]>([])
  useEffect(() => {
    cargarEstandares().then(setEstandares, () => setEstandares([]))
  }, [])
  const proyeccion = (f: FilaFlujo) =>
    f.entidad === 'fabricacion'
      ? proyeccionFabricacion(f.litros ?? 0, estandares.find((e) => e.entidad === 'fabricacion' && e.clave === f.producto))
      : f.entidad === 'envasado'
        ? proyeccionEnvasado(f.cantidad ?? 0, estandares.find((e) => e.entidad === 'envasado' && e.clave === f.presentacion))
        : null

  // "Terminadas hoy" no ocupa lugar en la línea: es una lengüeta a la derecha que despliega un cajón.
  const [terminadasAbierta, setTerminadasAbierta] = useState(false)
  useEffect(() => {
    if (!terminadasAbierta) return
    // con el detalle de una orden abierto, Escape y los toques son de ese diálogo (está en un portal fuera del cajón)
    const hayDialogo = () => document.querySelector('[role="dialog"]') !== null
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !hayDialogo() && setTerminadasAbierta(false)
    // tocar fuera del cajón también lo cierra
    const afuera = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return setTerminadasAbierta(false)
      if (!e.target.closest('.terminadas, [role="dialog"], .modal-fondo')) setTerminadasAbierta(false)
    }
    window.addEventListener('keydown', esc)
    document.addEventListener('pointerdown', afuera)
    return () => {
      window.removeEventListener('keydown', esc)
      document.removeEventListener('pointerdown', afuera)
    }
  }, [terminadasAbierta])
  // «Últimas terminadas» lista órdenes, no tarjetas: las de un lote van cada una.
  const terminadas = sueltas.terminadas
  const estacionTerminadas = estaciones.find((e) => e.id === 'terminadas')

  // Tocar una fila del cajón de etiquetas abre el detalle de su tarjeta (el mismo camino que un clic en ella).
  // Si su orden ya no está en la línea (terminó otro día, se canceló o se borró, o espera fabricación), se abre
  // el etiquetado solo, con los mismos botones: si no, quedaría sin poder pausarse ni terminarse.
  const [etqDialogo, setEtqDialogo] = useState<string | null>(null)
  const etqEnDialogo = etqDialogo ? (etiquetados.datos.find((e) => e.id === etqDialogo) ?? null) : null
  const abrirEtiquetado = (e: Etiquetado) => {
    setEtqAbierto(false)
    const clave = claveOrigen(e)
    const fila = flujo.datos.find((f) => `${f.entidad}:${f.id}` === clave && !esperandoFabricacion(f))
    if (!fila) {
      setAbrirOrden(null)
      setEtqDialogo(e.id)
      return
    }
    // si la tarjeta vive en «Terminadas hoy», el cajón se abre para que se monte
    if (estacionTerminadas?.ordenes.some((o) => o.id === fila.id)) setTerminadasAbierta(true)
    setAbrirOrden(clave)
    setRemonta((n) => n + 1)
  }
  // Un aviso sobre un etiquetado (?orden=etiquetado:<id>): su orden en la línea, o el etiquetado solo.
  const abrirEtiquetadoRef = useRef(abrirEtiquetado)
  useEffect(() => {
    abrirEtiquetadoRef.current = abrirEtiquetado
  })
  useEffect(() => {
    if (!abrirOrden || !flujo.cargado || !etiquetados.cargado) return
    if (!abrirOrden.startsWith('etiquetado:') && !porEtiquetado(abrirOrden)) return
    const e = abrirOrden.startsWith('etiquetado:')
      ? etiquetados.datos.find((x) => `etiquetado:${x.id}` === abrirOrden)
      : etiquetados.datos.find((x) => claveOrigen(x) === abrirOrden && pendiente(x))
    if (e) abrirEtiquetadoRef.current(e)
    else setAbrirOrden(null)
    setParams((p) => (p.delete('orden'), p.delete('liberar'), p), { replace: true })
  }, [abrirOrden, flujo.cargado, porEtiquetado, etiquetados.cargado, etiquetados.datos, setParams])
  const [aviso, setAviso] = useState<string | null>(null)
  const [nuevaAbierta, setNuevaAbierta] = useState(false)
  // "Cargar envasado" de una fabricación lista: Nueva orden → Envasado con ese tanque.
  const [envasarFab, setEnvasarFab] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const cerrarNueva = () => {
    setNuevaAbierta(false)
    setEnvasarFab(null)
  }

  // Pausar una fabricación pide el motivo antes de mandar la acción (064).
  const [pidiendoMotivo, setPidiendoMotivo] = useState<FilaFlujo | null>(null)
  const accionar = async (f: FilaFlujo, a: Accion, motivo?: string) => {
    // Acá llegan las acciones sin operaria (fabricaciones y cancelar del administrador); lo de envasado y
    // fraccionado por una operaria lo resuelve DetalleFlujo con accionPorOperaria.
    if (f.entidad === 'fabricacion' && a === 'pausar' && !motivo) return setPidiendoMotivo(f)
    const r = await accionPanel({
      entidad: f.entidad,
      id: f.id,
      accion: a,
      ...(modo.modo === 'encargada' && { registra: modo.encargada.empleado_id }),
      ...(motivo && { motivo }),
    })
    // Sin firma válida: que vuelva a elegir quién es.
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    setAviso(r.ok ? null : r.texto)
    if (!r.ok) flujo.recargar()
  }

  // Envasados sin iniciar del lote que se pasa: los de la fabricación, o los del grupo de stock.
  const pendientesDe = (e: ExcesoGranel) =>
    (e.entidad === 'fabricacion'
      ? (envasadosDe.get(e.id) ?? [])
      : flujo.datos.filter((f) => f.entidad === 'envasado' && excesoDeFila(f, mapaExcesos, flujo.datos)?.id === e.id)
    ).filter((f) => f.estado === 'cola')

  // Admin o encargada (firma ella). Después el administrador carga el envasado correcto.
  const borrarExcedidos = async (e: ExcesoGranel) => {
    const r = await borrarEnvasadosExcedidos({
      entidad: e.entidad,
      id: e.id,
      ...(modo.modo === 'encargada' && { registra: modo.encargada.empleado_id }),
    })
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    setAviso(
      r.ok
        ? `Se borraron ${r.borrados} envasados. ${esEncargada ? 'Avisá a un administrador para cargar el correcto.' : 'Cargá el envasado correcto.'}`
        : r.texto,
    )
    flujo.recargar()
  }

  // Solo el administrador ordena la cola (030); la encargada la ve en el orden que él dejó.
  const ordenar = async (ids: string[]) => {
    const r = await ordenarCola(ids)
    setAviso(r.ok ? null : r.texto)
    flujo.recargar()
  }

  // Qué lote tiene abierto su detalle (o el de un miembro): vive acá para sobrevivir al cambio de columna.
  const [loteAbierto, setLoteAbierto] = useState<{ clave: string } & LoteAbierto>()
  const tarjetaLote = (l: Lote) => {
    const exceso = excesoDeFila(l.representante, mapaExcesos, flujo.datos)
    return (
      <TarjetaLote
        key={`lote-${l.clave}`}
        lote={l}
        nombres={nombres}
        habilitado={flujo.conectado}
        cargadoEn={cargadoEn}
        abrirAlMontar={!!abrirOrden && l.miembros.some((m) => abrirOrden === `${m.entidad}:${m.id}`)}
        exceso={exceso}
        pendientes={exceso ? pendientesDe(exceso) : []}
        onAccion={(m, a) => void accionar(m, a)}
        onCambio={flujo.recargar}
        onEditar={esEncargada ? undefined : (m) => setEditando(m.id)}
        onBorrarExcedidos={exceso ? () => void borrarExcedidos(exceso) : undefined}
        palletUnidades={l.miembros.reduce((a, m) => a + (palletsPorOrden.get(m.id) ?? 0), 0)}
        etiquetados={l.miembros.flatMap((m) => etiquetadosDe.get(claveOrigen({ origen_entidad: m.entidad, origen_id: m.id })) ?? [])}
        abierto={loteAbierto?.clave === l.clave ? loteAbierto : null}
        onAbierto={(a) => setLoteAbierto(a ? { clave: l.clave, ...a } : undefined)}
      />
    )
  }

  const tarjetaTanque = (f: FilaFlujo) => {
    const suyos = envasadosDe.get(f.id) ?? []
    const exceso = excesoDeFila(f, mapaExcesos, flujo.datos)
    const pedida = [f, ...suyos].find((x) => abrirOrden === `${x.entidad}:${x.id}`)
    return (
      <TarjetaTanque
        key={`tanque-${f.id}`}
        fila={f}
        envasados={suyos}
        etiquetados={suyos.flatMap((m) => etiquetadosDe.get(claveOrigen({ origen_entidad: m.entidad, origen_id: m.id })) ?? [])}
        nombres={nombres}
        habilitado={flujo.conectado}
        cargadoEn={cargadoEn}
        abrirAlMontar={pedida?.id ?? null}
        onAccion={(x, a) => void accionar(x, a)}
        onCambio={flujo.recargar}
        onCargarEnvasado={esEncargada ? undefined : () => setEnvasarFab(f.id)}
        onEditar={esEncargada ? undefined : (m) => setEditando(m.id)}
        exceso={exceso}
        pendientes={exceso ? pendientesDe(exceso) : []}
        onBorrarExcedidos={exceso ? () => void borrarExcedidos(exceso) : undefined}
        palletUnidades={suyos.reduce((a, m) => a + (palletsPorOrden.get(m.id) ?? 0), 0)}
      />
    )
  }

  const tarjeta = (f: FilaFlujo) => {
    if (tanqueParaEnvasar(f)) return tarjetaTanque(f)
    const lote = loteDe.get(f.id)
    if (lote) return tarjetaLote(lote)
    const exceso = excesoDeFila(f, mapaExcesos, flujo.datos)
    return (
      <TarjetaFlujo
        key={`${f.entidad}-${f.id}`}
        fila={f}
        nombres={nombres}
        habilitado={flujo.conectado}
        cargadoEn={cargadoEn}
        envasados={f.entidad === 'fabricacion' ? envasadosDe.get(f.id) : undefined}
        abrirAlMontar={abrirOrden === `${f.entidad}:${f.id}` && !abrirLiberar}
        abrirControlAlMontar={abrirOrden === `${f.entidad}:${f.id}` && abrirLiberar}
        esperandoLiberacion={porLiberar.has(f.id)}
        palletUnidades={palletsPorOrden.get(f.id) ?? 0}
        proyeccionMin={proyeccion(f)}
        onAccion={(a) => void accionar(f, a)}
        onCambio={flujo.recargar}
        onCargarEnvasado={esEncargada ? undefined : () => setEnvasarFab(f.id)}
        onEditar={esEncargada ? undefined : () => setEditando(f.id)}
        exceso={exceso}
        pendientes={exceso ? pendientesDe(exceso) : []}
        onBorrarExcedidos={exceso ? () => void borrarExcedidos(exceso) : undefined}
        etiquetados={f.entidad === 'fabricacion' ? undefined : etiquetadosDe.get(claveOrigen({ origen_entidad: f.entidad, origen_id: f.id }))}
        onCambioEtiquetado={() => {
          etiquetados.recargar()
          flujo.recargar()
        }}
      />
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flujo-barra">
        <h1 className="titulo-panel">Flujo</h1>
        <KpisFlujo
          kpis={kpis}
          extras={[
            [dia.unidades, 'unidades hoy'],
            [dia.trabajando.length, 'operarias ahora'],
            [tanquesEnUso, `tanques en uso de ${estadosTanque.length}`],
          ]}
        />
        <BotonEtiquetas
          pendientes={resumenEtq.pendientes.length}
          enCurso={resumenEtq.enCurso.some((e) => e.corriendo)}
          abierto={etqAbierto}
          onAlternar={() => {
            setTerminadasAbierta(false)
            setEtqAbierto((v) => !v)
          }}
        />
        {!esEncargada && (
          <button type="button" className="boton" onClick={() => setNuevaAbierta(true)} disabled={!flujo.conectado}>
            + Nueva orden
          </button>
        )}
      </div>
      {(aviso ?? flujo.error) && (
        <p className="aviso-panel" role="alert">
          {aviso ?? flujo.error}
        </p>
      )}
      <EsperandoFabricacion filas={flujo.datos} habilitado={flujo.conectado} onCambio={flujo.recargar} />
      <LayoutGroup>
        <LineaProceso
          key={`linea-${remonta}`}
          estaciones={estaciones}
          cargado={flujo.cargado}
          tarjeta={tarjeta}
          onOrdenarCola={esEncargada || !flujo.conectado ? undefined : (ids) => void ordenar(ids)}
        />
        {estacionTerminadas && (
          <CajonTerminadas
            key={`terminadas-${remonta}`}
            estacion={estacionTerminadas}
            tarjeta={tarjeta}
            abierta={terminadasAbierta}
            onAlternar={() => {
              setEtqAbierto(false)
              setTerminadasAbierta((v) => !v)
            }}
          />
        )}
      </LayoutGroup>
      <CajonEtiquetas
        resumen={resumenEtq}
        abierta={etqAbierto}
        onAbrir={abrirEtiquetado}
        onCerrar={cerrarEtq}
      />
      {etqEnDialogo && (
        <DialogoEtiquetado
          e={etqEnDialogo}
          habilitado={flujo.conectado}
          onCambio={() => {
            etiquetados.recargar()
            flujo.recargar()
          }}
          onCerrar={() => setEtqDialogo(null)}
        />
      )}
      <HoyEnPlanta resumen={dia} terminadas={terminadas} tanques={estadosTanque} proyeccion={proyeccion} />
      {pidiendoMotivo && (
        <Modal clase="modal-declarar" etiqueta="Motivo de la pausa" onCerrar={() => setPidiendoMotivo(null)}>
          <PedirMotivo
            titulo="¿Por qué se pausa la fabricación?"
            onConfirmar={(motivo) => {
              const f = pidiendoMotivo
              setPidiendoMotivo(null)
              void accionar(f, 'pausar', motivo)
            }}
            onCancelar={() => setPidiendoMotivo(null)}
          />
        </Modal>
      )}
      {editando && (
        <EditarEnvasado
          id={editando}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null)
            flujo.recargar()
          }}
        />
      )}
      <NuevaOrden
        abierta={nuevaAbierta || envasarFab !== null}
        tipoInicial={envasarFab ? 'envasado' : 'fabricacion'}
        fabricacionInicial={envasarFab ?? undefined}
        onCerrar={cerrarNueva}
        onCreada={() => {
          cerrarNueva()
          flujo.recargar()
        }}
      />
    </MotionConfig>
  )
}
