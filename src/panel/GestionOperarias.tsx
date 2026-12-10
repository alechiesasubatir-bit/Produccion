import { useState, type ReactNode } from 'react'
import type { FilaFlujo } from '../domain/flujo'
import type { OperariaEnOrden, Cantidad } from '../domain/participaciones'
import { preguntaCantidad } from '../domain/tareas'
import { accionPorOperaria } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { leerDiferencia, textoDiferencia, type Diferencia } from '../domain/sobranteMerma'
import { DeclararCantidad } from '../planta/DeclararCantidad'
import { AsignarOperarias } from './AsignarOperarias'
import { asignar, type Candidata } from './asignar'
import { cargarCandidatas } from './datosFlujo'
import { Modal } from './Modal'
import { SobranteAlFinalizar } from './SobranteAlFinalizar'
import { useModoPanel } from './modo'
import { usePreguntarSobrante } from './preguntaSobranteContexto'
import '../planta/planta.css'

export type OrdenEnvasable = {
  entidad: 'envasado' | 'fraccionado'
  id: string
  estado: string
  producto_tipo: FilaFlujo['producto_tipo']
  /** Producto y lote, para la pregunta de sobrante o merma al finalizar (042). */
  titulo?: string
}

export type AccionOperarias = 'asignar' | 'sumar' | 'sacar' | 'pausar' | 'reanudar' | 'finalizar'

type Paso =
  | { tipo: 'elegir'; que: 'asignar' | 'sumar' | 'sacar' | 'reanudar'; candidatas: Candidata[] }
  | { tipo: 'cantidad'; que: 'sacar' | 'finalizar'; personas: OperariaEnOrden[] }
  | { tipo: 'sobrante' }
  // (045) lo declarado no coincide con el PDF: falta cargar la diferencia antes de finalizar
  | { tipo: 'diferencia'; dif: Diferencia; empleadoId: string; cantidades: Cantidad[] }

const TITULO = { asignar: 'Asignar operarias', sumar: 'Sumar operaria', sacar: 'Sacar operaria', reanudar: '¿Quién reanuda?' }

// Lo que la encargada (o el administrador) hace con las operarias de un envasado o fraccionado desde el
// panel: asignar, sumar, sacar, pausar, reanudar y finalizar. Cada acción va por una operaria concreta
// (la base lo exige a la encargada) y, en modo encargada, firmada con `registra`.
// `activas`: las operarias que están trabajando ahora en la orden (o cómo leerlas).
export function useGestionOperarias({
  orden,
  activas,
  onCambio,
  sinOperarias,
}: {
  orden: OrdenEnvasable
  activas: OperariaEnOrden[] | (() => Promise<OperariaEnOrden[]>)
  onCambio: () => void
  /** Finalizar una orden sin operarias registradas (órdenes anteriores): el administrador la cierra por el panel. */
  sinOperarias?: () => void
}): { ejecutar: (a: AccionOperarias) => Promise<void>; aviso: string | null; abierto: boolean; dialogos: ReactNode } {
  const modo = useModoPanel()
  const preguntarSobrante = usePreguntarSobrante()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [paso, setPaso] = useState<Paso | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const leerActivas = async () => (typeof activas === 'function' ? activas() : activas)

  // Termina una acción: sin firma válida la encargada vuelve a elegir quién es; si no, avisa y recarga.
  const terminar = (r: { ok: true } | { ok: false; texto: string; codigo?: string }) => {
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    setAviso(r.ok ? null : r.texto)
    onCambio()
  }

  const llamar = async (accion: 'salir' | 'pausar' | 'reanudar' | 'finalizar', empleadoId: string, cantidades?: Cantidad[]) =>
    accionPorOperaria({
      entidad: orden.entidad,
      id: orden.id,
      accion,
      empleadoId,
      ...(registra && { registra }),
      ...(cantidades && { cantidades }),
    })

  const ejecutar = async (a: AccionOperarias) => {
    setAviso(null)
    try {
      const quienes = await leerActivas()
      if (a === 'pausar') {
        if (quienes.length === 0) return setAviso('No hay operarias trabajando en esta orden.')
        return terminar(await llamar('pausar', quienes[0].empleado_id))
      }
      if (a === 'finalizar') {
        // La encargada no cierra por el panel sin una operaria (la base le diría NO_AUTORIZADO).
        if (quienes.length === 0 && modo.modo === 'encargada') return setAviso('Asigná operarias primero.')
        if (quienes.length === 0 && sinOperarias) return sinOperarias()
        if (quienes.length === 0) return setAviso('No hay operarias trabajando en esta orden.')
        return setPaso({ tipo: 'cantidad', que: 'finalizar', personas: quienes })
      }
      if (a === 'sacar') {
        const candidatas = quienes.map((o) => ({ empleado_id: o.empleado_id, nombre: o.nombre, ocupadaEn: null }))
        return setPaso({ tipo: 'elegir', que: 'sacar', candidatas })
      }
      if (a === 'reanudar' && quienes.length > 0) return terminar(await llamar('reanudar', quienes[0].empleado_id))
      // asignar, sumar y reanudar (sin nadie activa) eligen entre las libres; las que ya están en la orden no se repiten
      const yaEstan = quienes.map((o) => o.empleado_id)
      const libres = (await cargarCandidatas()).filter((c) => !yaEstan.includes(c.empleado_id))
      setPaso({ tipo: 'elegir', que: a, candidatas: libres })
    } catch (e) {
      setAviso(mensajeError(e).texto)
    }
  }

  const confirmarElegidas = async (p: Extract<Paso, { tipo: 'elegir' }>, ids: string[]) => {
    setPaso(null)
    if (p.que === 'sacar') {
      try {
        const quienes = await leerActivas()
        return setPaso({ tipo: 'cantidad', que: 'sacar', personas: quienes.filter((o) => o.empleado_id === ids[0]) })
      } catch (e) {
        return setAviso(mensajeError(e).texto)
      }
    }
    if (p.que === 'reanudar') return terminar(await llamar('reanudar', ids[0]))
    const nombres = new Map(p.candidatas.map((c) => [c.empleado_id, c.nombre]))
    terminar(await asignar(orden, ids, nombres, registra))
  }

  // finalizar: si la base pide la diferencia (045), se carga y se vuelve a finalizar con las mismas cantidades
  const finalizarCon = async (empleadoId: string, cantidades: Cantidad[], trasDiferencia: boolean) => {
    const r = await llamar('finalizar', empleadoId, cantidades)
    const dif = !r.ok && r.codigo === 'DIFERENCIA_SIN_DECLARAR' ? leerDiferencia(r.detalle) : null
    if (dif) return setPaso({ tipo: 'diferencia', dif, empleadoId, cantidades })
    terminar(r)
    // al finalizar, «¿Sobró o faltó producto?» (042); no si ya se cargó la diferencia
    // (en el panel la pregunta va al proveedor: este detalle se desmonta al pasar la orden a Terminadas)
    if (!r.ok || trasDiferencia) return
    if (preguntarSobrante) preguntarSobrante({ entidad: orden.entidad, id: orden.id, titulo: orden.titulo ?? '' })
    else setPaso({ tipo: 'sobrante' })
  }

  const confirmarCantidades = async (p: Extract<Paso, { tipo: 'cantidad' }>, cantidades: Cantidad[]) => {
    setPaso(null)
    if (p.que === 'finalizar') return finalizarCon(p.personas[0].empleado_id, cantidades, false)
    terminar(await llamar('salir', p.personas[0].empleado_id, cantidades))
  }

  const cerrarDiferencia = (p: Extract<Paso, { tipo: 'diferencia' }>, guardado: boolean) => {
    setPaso(null)
    if (guardado) return void finalizarCon(p.empleadoId, p.cantidades, true)
    setAviso(textoDiferencia(p.dif))
  }

  const dialogos = paso && (
    <>
      {paso.tipo === 'elegir' && (
        <AsignarOperarias
          titulo={TITULO[paso.que]}
          operarias={paso.candidatas}
          multiple={paso.que === 'asignar'}
          onConfirmar={(ids) => void confirmarElegidas(paso, ids)}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso.tipo === 'cantidad' && (
        <Modal clase="modal-declarar" onCerrar={() => setPaso(null)}>
          <DeclararCantidad
            personas={paso.personas}
            unidad="u"
            titulo={preguntaCantidad(orden.entidad, 'u', paso.que === 'sacar' ? paso.personas[0].nombre : 'cada una')}
            onConfirmar={(c) => void confirmarCantidades(paso, c)}
            onCancelar={() => setPaso(null)}
          />
        </Modal>
      )}
      {paso.tipo === 'diferencia' && (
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
      {paso.tipo === 'sobrante' && (
        <Modal clase="modal-declarar" onCerrar={() => setPaso(null)}>
          <SobranteAlFinalizar
            entidad={orden.entidad}
            id={orden.id}
            titulo={orden.titulo ?? ''}
            registra={registra}
            onNoAutorizado={() => modo.modo === 'encargada' && modo.olvidar()}
            onFin={() => setPaso(null)}
          />
        </Modal>
      )}
    </>
  )

  return { ejecutar, aviso, abierto: paso !== null, dialogos }
}
