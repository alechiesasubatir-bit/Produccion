import { useState, type ReactNode } from 'react'
import type { Asignada, FilaFlujo } from '../domain/flujo'
import type { OperariaEnOrden, Cantidad } from '../domain/participaciones'
import { preguntaCantidad } from '../domain/tareas'
import { accionPorOperaria, asignarEnEspera, quitarAsignacion } from '../lib/acciones'
import { modoDemo } from '../lib/modoDemo'
import { mensajeError } from '../lib/errores'
import { leerDiferencia, textoDiferencia, type Diferencia } from '../domain/sobranteMerma'
import { DeclararCantidad } from '../planta/DeclararCantidad'
import { AsignarOperarias } from './AsignarOperarias'
import { asignar, unirNombres, type Candidata } from './asignar'
import { cargarCandidatas } from './datosFlujo'
import { cargarDeclarado } from './datosTanque'
import { palletsDe } from './datosPallets'
import { enPalletsPorOperaria } from '../domain/quienesPallet'
import { Modal } from './Modal'
import { SobranteAlFinalizar } from './SobranteAlFinalizar'
import { useModoPanel } from './modo'
import '../planta/planta.css'

export type OrdenEnvasable = {
  entidad: 'envasado' | 'fraccionado' | 'etiquetado'
  id: string
  estado: string
  producto_tipo: FilaFlujo['producto_tipo']
  /** Producto y lote, para la pregunta de sobrante o merma al finalizar (042). */
  titulo?: string
  /** Etiquetado: lo pedido y lo ya declarado, para avisar (sin bloquear) si al terminar no coincide. */
  esperado?: { cantidad: number; hecho: number }
}

// Lo que quedaría etiquetado al terminar, si no coincide con lo pedido. Avisa; no hay merma de etiquetas.
const avisoEsperado = (e: { cantidad: number; hecho: number }) => (declarado: number) => {
  const total = e.hecho + declarado
  if (total === e.cantidad) return null
  return `${total > e.cantidad ? 'Serían' : 'Quedan'} ${total} de ${e.cantidad} etiquetadas. Podés confirmar igual.`
}

export type AccionOperarias = 'asignar' | 'sumar' | 'sacar' | 'pausar' | 'reanudar' | 'finalizar' | 'cambiarEspera' | 'quitarEspera'

type Paso =
  | {
      tipo: 'elegir'
      que: 'asignar' | 'sumar' | 'sacar' | 'reanudar' | 'iniciar' | 'cambiar'
      candidatas: Candidata[]
      inicial?: string[]
      soloEstas?: string[]
      /** Las ocupadas se pueden elegir y la orden queda en espera de ellas. */
      ocupadas?: boolean
    }
  | { tipo: 'cantidad'; que: 'sacar' | 'finalizar' | 'pausar'; personas: OperariaEnOrden[] }
  // (045) lo declarado no coincide con el PDF: falta cargar la diferencia antes de finalizar
  | { tipo: 'diferencia'; dif: Diferencia; empleadoId: string; cantidades: Cantidad[]; motivo?: string }
  // etiquetado: al finalizar no llega a la cantidad: ¿sacar solo a las operarias (queda en pausa) o cerrarlo?
  | { tipo: 'faltan'; personas: OperariaEnOrden[]; cantidades: Cantidad[]; total: number; cantidad: number; motivo?: string }

const TITULO = { asignar: 'Asignar operarias', sumar: 'Sumar operaria', sacar: 'Sacar operaria', reanudar: '¿Quién reanuda?', iniciar: 'Iniciar con las asignadas', cambiar: 'Cambiar asignación' }

// Lo que la encargada (o el administrador) hace con las operarias de un envasado o fraccionado desde el
// panel: asignar, sumar, sacar, pausar, reanudar y finalizar. Cada acción va por una operaria concreta
// (la base lo exige a la encargada) y, en modo encargada, firmada con `registra`.
// `activas`: las operarias que están trabajando ahora en la orden (o cómo leerlas).
export function useGestionOperarias({
  orden,
  activas,
  onCambio,
  sinOperarias,
  asignadas = [],
  permitirEspera = true,
  pausarSinNadie,
}: {
  orden: OrdenEnvasable
  activas: OperariaEnOrden[] | (() => Promise<OperariaEnOrden[]>)
  onCambio: () => void
  /** Finalizar una orden sin operarias registradas (órdenes anteriores): el administrador la cierra por el panel. */
  sinOperarias?: () => void
  /** Las que esperan a que se inicie esta orden (047): solo con ellas se inicia. */
  asignadas?: Asignada[]
  /** false: sin asignar en espera (el detalle del tanque no conoce las asignadas de la orden). */
  permitirEspera?: boolean
  /** Pausar un envasado/fraccionado sin nadie trabajando: no hay qué declarar, el administrador lo pausa por el panel. */
  pausarSinNadie?: () => void
}): { ejecutar: (a: AccionOperarias) => Promise<void>; sumarA: (empleadoId: string) => Promise<void>; aviso: string | null; abierto: boolean; dialogos: ReactNode } {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [paso, setPaso] = useState<Paso | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // Lo ya declarado por cada una (072): se muestra al pedir la cantidad del tramo y avisa si se repite el total.
  const [previo, setPrevio] = useState<Record<string, number> | undefined>(undefined)
  // 075: lo que fue a pallets a nombre de cada una (ya está dentro de lo declarado)
  const [enPallets, setEnPallets] = useState<Record<string, number> | undefined>(undefined)

  const pedirCantidad = (que: 'sacar' | 'finalizar' | 'pausar', personas: OperariaEnOrden[]) => {
    setPrevio(undefined)
    setEnPallets(undefined)
    setPaso({ tipo: 'cantidad', que, personas })
    if (orden.entidad === 'etiquetado') return
    cargarDeclarado(orden.entidad, orden.id).then(setPrevio, () => {})
    if (orden.entidad === 'envasado' || orden.entidad === 'fraccionado')
      palletsDe(orden.entidad, orden.id).then((ps) => setEnPallets(enPalletsPorOperaria(ps)), () => {})
  }

  const leerActivas = async () => (typeof activas === 'function' ? activas() : activas)

  // Termina una acción: sin firma válida la encargada vuelve a elegir quién es; si no, avisa y recarga.
  const terminar = (r: { ok: true; enEspera?: string[] } | { ok: false; texto: string; codigo?: string }) => {
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    setAviso(!r.ok ? r.texto : r.enEspera ? `Quedó en espera de ${unirNombres(r.enEspera)}.` : null)
    onCambio()
  }

  const llamar = async (accion: 'salir' | 'pausar' | 'reanudar' | 'finalizar', empleadoId: string, cantidades?: Cantidad[], motivo?: string) =>
    accionPorOperaria({
      entidad: orden.entidad,
      id: orden.id,
      accion,
      empleadoId,
      ...(registra && { registra }),
      ...(cantidades && { cantidades }),
      ...(motivo && { motivo }),
    })

  const ejecutar = async (a: AccionOperarias) => {
    setAviso(null)
    try {
      const quienes = await leerActivas()
      if (a === 'pausar') {
        if (quienes.length === 0 && orden.entidad !== 'etiquetado' && pausarSinNadie) return pausarSinNadie()
        if (quienes.length === 0) return setAviso('No hay operarias trabajando en esta orden.')
        // envasado/fraccionado: cada una declara lo hecho antes de pausar (072); el etiquetado no
        if (orden.entidad !== 'etiquetado') return pedirCantidad('pausar', quienes)
        return terminar(await llamar('pausar', quienes[0].empleado_id))
      }
      if (a === 'finalizar') {
        // La encargada no cierra por el panel sin una operaria (la base le diría NO_AUTORIZADO).
        if (quienes.length === 0 && modo.modo === 'encargada') return setAviso('Asigná operarias primero.')
        if (quienes.length === 0 && sinOperarias) return sinOperarias()
        if (quienes.length === 0) return setAviso('No hay operarias trabajando en esta orden.')
        return pedirCantidad('finalizar', quienes)
      }
      if (a === 'sacar') {
        const candidatas = quienes.map((o) => ({ empleado_id: o.empleado_id, nombre: o.nombre, ocupadaEn: null, asignadaEn: null }))
        return setPaso({ tipo: 'elegir', que: 'sacar', candidatas })
      }
      if (a === 'reanudar' && quienes.length > 0) return terminar(await llamar('reanudar', quienes[0].empleado_id))
      if (a === 'quitarEspera') {
        for (const x of asignadas) {
          const r = await quitarAsignacion({ empleadoId: x.empleado_id, entidad: orden.entidad, ...(registra && { registra }) })
          if (!r.ok) return terminar(r)
        }
        return terminar({ ok: true })
      }
      // asignar, sumar y reanudar (sin nadie activa) eligen entre las que no están ya en la orden; las ocupadas
      // también se pueden elegir (quedan en espera), salvo en la DEMO y al reanudar
      const yaEstan = quienes.map((o) => o.empleado_id)
      // Etiquetar se puede a la vez que se envasa (o en otro etiquetado): para el etiquetado nadie está ocupada.
      // Su espera tampoco mueve la de un envasado/fraccionado (057), que es la única que trae v_flujo.
      const candidatas = (await cargarCandidatas(orden.id))
        .filter((c) => !yaEstan.includes(c.empleado_id))
        .map((c) => (orden.entidad === 'etiquetado' ? { ...c, ocupadaEn: null, asignadaEn: null } : c))
      const esperan = asignadas.map((x) => x.empleado_id)
      if (a === 'asignar' && orden.estado === 'cola' && asignadas.length > 0 && !modoDemo) {
        // iniciar con las asignadas: solo ellas, las libres marcadas y las ocupadas en gris
        const libresAsignadas = asignadas.filter((x) => !x.ocupada_en).map((x) => x.empleado_id)
        return setPaso({ tipo: 'elegir', que: 'iniciar', candidatas, inicial: libresAsignadas, soloEstas: esperan })
      }
      const ocupadas = permitirEspera && !modoDemo && a !== 'reanudar'
      if (a === 'cambiarEspera') return setPaso({ tipo: 'elegir', que: 'cambiar', candidatas, inicial: esperan, ocupadas })
      setPaso({ tipo: 'elegir', que: a, candidatas, ocupadas, ...(a === 'asignar' && orden.estado === 'cola' && { inicial: esperan }) })
    } catch (e) {
      setAviso(mensajeError(e).texto)
    }
  }

  const confirmarElegidas = async (p: Extract<Paso, { tipo: 'elegir' }>, ids: string[]) => {
    setPaso(null)
    if (p.que === 'sacar') {
      try {
        const quienes = await leerActivas()
        return pedirCantidad('sacar', quienes.filter((o) => o.empleado_id === ids[0]))
      } catch (e) {
        return setAviso(mensajeError(e).texto)
      }
    }
    if (p.que === 'reanudar') return terminar(await llamar('reanudar', ids[0]))
    const nombres = new Map(p.candidatas.map((c) => [c.empleado_id, c.nombre]))
    if (p.que === 'cambiar') {
      // reemplaza el conjunto de asignadas por las elegidas: no inicia la orden
      const r = await asignarEnEspera({ entidad: orden.entidad, id: orden.id, empleados: ids, ...(registra && { registra }) })
      return terminar(r.ok ? { ok: true, enEspera: ids.map((id) => nombres.get(id) ?? 'la operaria') } : r)
    }
    if (p.que === 'asignar' && orden.estado === 'cola' && orden.entidad !== 'etiquetado' && permitirEspera && !modoDemo) {
      // En cola, «Asignar operarias» solo las asigna: la orden arranca después con «Iniciar» (iniciar con las
      // asignadas). El «Iniciar» del etiquetado también pasa por 'asignar' y sí arranca.
      const r = await asignarEnEspera({ entidad: orden.entidad, id: orden.id, empleados: ids, ...(registra && { registra }) })
      return terminar(r.ok ? { ok: true, enEspera: ids.map((id) => nombres.get(id) ?? 'la operaria') } : r)
    }
    const ocupadas = new Set(p.ocupadas ? p.candidatas.filter((c) => c.ocupadaEn).map((c) => c.empleado_id) : [])
    terminar(await asignar({ ...orden, esperando: asignadas.map((x) => x.empleado_id) }, ids, nombres, registra, ocupadas))
  }

  // «Sumar a Rosa»: una asignada que ya quedó libre se suma a la orden iniciada.
  const sumarA = async (empleadoId: string) => {
    setAviso(null)
    const nombres = new Map(asignadas.map((x) => [x.empleado_id, x.nombre]))
    terminar(await asignar(orden, [empleadoId], nombres, registra))
  }

  // finalizar: si la base pide la diferencia (045), se carga y se vuelve a finalizar con las mismas cantidades
  const finalizarCon = async (empleadoId: string, cantidades: Cantidad[], motivo?: string) => {
    const r = await llamar('finalizar', empleadoId, cantidades, motivo)
    const dif = !r.ok && r.codigo === 'DIFERENCIA_SIN_DECLARAR' && orden.entidad !== 'etiquetado' ? leerDiferencia(r.detalle) : null
    if (dif) return setPaso({ tipo: 'diferencia', dif, empleadoId, cantidades, motivo })
    terminar(r)
    // ya no se pregunta «¿Sobró o faltó?»: si lo declarado no coincide con el PDF, la base pide la diferencia
  }

  const confirmarCantidades = async (p: Extract<Paso, { tipo: 'cantidad' }>, cantidades: Cantidad[], motivo?: string) => {
    setPaso(null)
    // pausar (072): la base cierra el tramo de cada una con lo declarado y las deja en la orden
    if (p.que === 'pausar') return terminar(await llamar('pausar', p.personas[0].empleado_id, cantidades, motivo))
    if (p.que === 'finalizar') {
      // etiquetado que no llega a su cantidad: antes de cerrarlo, preguntar (puede ser que solo se vaya ella)
      const total = (orden.esperado?.hecho ?? 0) + cantidades.reduce((a, c) => a + c.cantidad, 0)
      if (orden.entidad === 'etiquetado' && orden.esperado && total < orden.esperado.cantidad) {
        return setPaso({ tipo: 'faltan', personas: p.personas, cantidades, total, cantidad: orden.esperado.cantidad, motivo })
      }
      return finalizarCon(p.personas[0].empleado_id, cantidades, motivo)
    }
    // sacar: 0 u con motivo si no llegó a hacer nada (070)
    terminar(await llamar('salir', p.personas[0].empleado_id, cantidades, motivo))
  }

  // «Sacar solo a …»: cada una sale con lo que declaró; al salir la última, la base deja la orden en pausa (033)
  const sacarTodas = async (p: Extract<Paso, { tipo: 'faltan' }>) => {
    setPaso(null)
    for (const c of p.cantidades) {
      const r = await llamar('salir', c.empleadoId, [c], c.cantidad === 0 ? p.motivo : undefined)
      if (!r.ok) return terminar(r)
    }
    terminar({ ok: true })
  }

  const cerrarDiferencia = (p: Extract<Paso, { tipo: 'diferencia' }>, guardado: boolean) => {
    setPaso(null)
    if (guardado) return void finalizarCon(p.empleadoId, p.cantidades, p.motivo)
    setAviso(textoDiferencia(p.dif))
  }

  const dialogos = paso && (
    <>
      {paso.tipo === 'elegir' && (
        <AsignarOperarias
          titulo={paso.que === 'cambiar' && !paso.inicial?.length ? TITULO.asignar : TITULO[paso.que]}
          operarias={paso.candidatas}
          multiple={paso.que === 'asignar' || paso.que === 'iniciar' || paso.que === 'cambiar'}
          inicial={paso.inicial}
          soloEstas={paso.soloEstas}
          permitirOcupadas={paso.ocupadas}
          onConfirmar={(ids) => void confirmarElegidas(paso, ids)}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso.tipo === 'cantidad' && (
        <Modal clase="modal-declarar" onCerrar={() => setPaso(null)}>
          <DeclararCantidad
            personas={paso.personas}
            unidad="u"
            titulo={
              (paso.que === 'pausar' ? 'Antes de pausar: ' : '') +
              preguntaCantidad(orden.entidad, 'u', paso.que === 'sacar' || (paso.que === 'pausar' && paso.personas.length === 1) ? paso.personas[0].nombre : 'cada una')
            }
            aviso={paso.que === 'finalizar' && orden.esperado ? avisoEsperado(orden.esperado) : undefined}
            // 0 con motivo al sacar (070), pausar (072) y finalizar (074: la orden ya estaba completa)
            permitirCero
            porTramo={orden.entidad !== 'etiquetado'}
            previo={orden.entidad !== 'etiquetado' ? previo : undefined}
            enPallets={enPallets}
            onConfirmar={(c, motivo) => void confirmarCantidades(paso, c, motivo)}
            onCancelar={() => setPaso(null)}
          />
        </Modal>
      )}
      {paso.tipo === 'faltan' && (
        <Modal clase="modal-declarar" onCerrar={() => setPaso(null)}>
          <div className="declarar" role="dialog" aria-label="Faltan unidades">
            <h2 className="declarar-titulo">{`Faltan ${paso.cantidad - paso.total} u (${paso.total} de ${paso.cantidad})`}</h2>
            <p className="declarar-ayuda">
              Si otra operaria va a seguir, sacá {paso.personas.length === 1 ? 'solo a ' + paso.personas[0].nombre : 'a las operarias'}: el etiquetado
              queda en pausa con lo declarado. Finalizalo solo si las que faltan no se van a etiquetar.
            </p>
            <div className="declarar-acciones">
              <button type="button" className="boton" onClick={() => void sacarTodas(paso)}>
                {paso.personas.length === 1 ? `Sacar solo a ${paso.personas[0].nombre}` : 'Sacarlas y dejarlo en pausa'}
              </button>
              <button type="button" className="boton boton-sec" onClick={() => (setPaso(null), void finalizarCon(paso.personas[0].empleado_id, paso.cantidades, paso.motivo))}>
                Finalizar igual
              </button>
              <button type="button" className="boton boton-sec" onClick={() => setPaso(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
      {paso.tipo === 'diferencia' && orden.entidad !== 'etiquetado' && (
        <Modal clase="modal-declarar" onCerrar={() => cerrarDiferencia(paso, false)}>
          <SobranteAlFinalizar
            key={`${paso.dif.tipo}-${paso.dif.litros}`}
            entidad={orden.entidad}
            id={orden.id}
            titulo={orden.titulo ?? ''}
            registra={registra}
            diferencia={paso.dif}
            onNoAutorizado={() => modo.modo === 'encargada' && modo.olvidar()}
            onFin={(guardado) => cerrarDiferencia(paso, guardado)}
          />
        </Modal>
      )}
    </>
  )

  return { ejecutar, sumarA, aviso, abierto: paso !== null, dialogos }
}
