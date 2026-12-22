import { useState } from 'react'
import type { Accion } from '../domain/acciones'
import type { Cantidad, OperariaEnOrden } from '../domain/participaciones'
import { clasificarTareas, pideCantidad, pideVencimiento, preguntaCantidad, tituloTarea, unidadDeclarada, type Tarea } from '../domain/tareas'
import { datosControl, formDeParametros, type FormControl, type ParametrosEnviados } from '../domain/control'
import { enviarParametros, setVencimientoOrden, verificarTanqueLimpio } from '../lib/acciones'
import { FormularioControl } from '../ui/FormularioControl'
import { mensajeError } from '../lib/errores'
import type { OperariaFila } from './QuienTrabaja'
import { ChecklistMp } from './ChecklistMp'
import { DeclararCantidad } from './DeclararCantidad'
import { PedirMotivo } from './PedirMotivo'
import { ElegirTanque } from './ElegirTanque'
import { TarjetaTarea } from './TarjetaTarea'

// Fabricación propia en curso con fórmula: lleva checklist de materias primas.
const llevaChecklist = (t: Tarea) =>
  t.entidad === 'fabricacion' && (t.estado === 'fabricando' || t.estado === 'pausada') && t.mp_total > 0

// Paso intermedio antes de mandar la acción: confirmar, declarar cantidades o el motivo (064).
type Paso =
  | { tipo: 'motivo'; t: Tarea; accion: 'pausar' | 'salir' }
  | { tipo: 'confirmar'; t: Tarea; accion: Accion; texto: string }
  | { tipo: 'cantidad'; t: Tarea; accion: Accion }
  | { tipo: 'control'; t: Tarea; firmante: string }
  | { tipo: 'vencimiento'; t: Tarea }
  | { tipo: 'tanque'; t: Tarea }

// Antes de iniciar una fabricación: la fabricante verifica que el tanque está limpio (034, obligatorio) y,
// si la orden no tiene vencimiento ni el producto plazo, carga la fecha (accion() no la deja iniciar sin ellos).
function AntesDeIniciar({
  t,
  empleadoId,
  onListo,
  onCancelar,
}: {
  t: Tarea
  empleadoId: string
  onListo: () => void
  onCancelar: () => void
}) {
  const conFecha = pideVencimiento(t)
  const conTanque = t.entidad === 'fabricacion'
  const [fecha, setFecha] = useState('')
  const [limpio, setLimpio] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const listo = (!conTanque || limpio) && (!conFecha || !!fecha)
  const guardar = async () => {
    if (!listo || guardando) return
    setGuardando(true)
    if (conFecha) {
      const v = await setVencimientoOrden({ entidad: t.entidad, id: t.id, fecha, empleadoId })
      if (!v.ok) {
        setGuardando(false)
        return setError(v.texto)
      }
    }
    const r = conTanque ? await verificarTanqueLimpio(t.id, empleadoId) : { ok: true as const }
    setGuardando(false)
    if (!r.ok) return setError(r.texto)
    onListo()
  }
  return (
    <div className="declarar" role="dialog" aria-label="Antes de iniciar">
      <p className="declarar-titulo">Antes de iniciar {tituloTarea(t)}</p>
      {conTanque && (
        <label className="casilla-planta">
          <input type="checkbox" checked={limpio} onChange={(e) => setLimpio(e.target.checked)} />
          Verifiqué que el tanque {t.tanque_codigo} está limpio
        </label>
      )}
      {conFecha && (
        <label className="campo-planta">
          Fecha de vencimiento
          <input type="date" aria-label="Fecha de vencimiento" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
      )}
      {error && <p className="aviso-planta" role="alert">{error}</p>}
      <button type="button" className="boton" disabled={!listo || guardando} onClick={() => void guardar()}>
        Iniciar
      </button>
      <button type="button" className="boton boton-sec" onClick={onCancelar}>
        Volver
      </button>
    </div>
  )
}

export type { ParametrosEnviados }

export function MisTareas({
  enviados = new Map(),
  nombre,
  tareas,
  empleadoId,
  tanque,
  conectado,
  enPausa = false,
  cargadoEn,
  aviso,
  recargaMp = 0,
  operarias = [],
  onAccion,
  onControlado,
  onSalir,
}: {
  /** Parámetros de liberación ya enviados, por fabricación (037). */
  enviados?: Map<string, ParametrosEnviados>
  nombre: string
  tareas: Tarea[]
  empleadoId: string
  tanque: string | null
  conectado: boolean
  // Planta en pausa general: acciones, MP y consumibles bloqueados (el control sigue).
  enPausa?: boolean
  cargadoEn: number
  aviso: string | null
  recargaMp?: number
  // Todas las operarias (para nombrar a quien marcó cada MP, aunque ya haya salido de la orden).
  operarias?: OperariaFila[]
  onAccion: (t: Tarea, a: Accion, cantidades?: Cantidad[], motivo?: string) => void
  onControlado?: (t: Tarea, resultado: 'enviado') => void
  onSalir: () => void
}) {
  const { mias, enControl, enCurso, disponibles } = clasificarTareas(tareas, empleadoId, tanque)
  // MP completas según el checklist: manda sobre v_tareas hasta que Realtime la actualice.
  const [completasLocal, setCompletasLocal] = useState<Record<string, number>>({})
  const [paso, setPaso] = useState<Paso | null>(null)
  // Al caer la pausa general se cierran el teclado de cantidades y las confirmaciones (la acción
  // ya no se puede mandar); el control para liberación sigue.
  if (enPausa && (paso?.tipo === 'cantidad' || paso?.tipo === 'motivo' || paso?.tipo === 'confirmar' || paso?.tipo === 'vencimiento' || paso?.tipo === 'tanque')) setPaso(null)
  const yo: OperariaEnOrden = { empleado_id: empleadoId, nombre, desde: '' }

  const bloqueo = (t: Tarea) => {
    if (!llevaChecklist(t)) return null
    const faltan = t.mp_total - (completasLocal[t.id] ?? t.mp_completas)
    return faltan > 0 ? mensajeError({ codigo: 'MP_INCOMPLETA', detalle: String(faltan) }).texto : null
  }

  // La fabricante envía los parámetros; aprueban o rechazan admin o encargada (037).
  const enviar = async (p: { t: Tarea; firmante: string }, f: FormControl) => {
    const r = await enviarParametros({ fabricacionId: p.t.id, empleadoId: p.firmante, ...datosControl(f) })
    if (r.ok) {
      setPaso(null)
      onControlado?.(p.t, 'enviado')
    }
    return r
  }

  const accionar = (t: Tarea, a: Accion) => {
    // fabricación: antes de iniciar se verifica el tanque limpio (y la fecha, si falta)
    if (a === 'iniciar' && (t.entidad === 'fabricacion' || pideVencimiento(t))) return setPaso({ tipo: 'vencimiento', t })
    if (a === 'sumarse') return setPaso({ tipo: 'confirmar', t, accion: a, texto: `¿Sumarte a ${tituloTarea(t)}?` })
    // fabricación: pausar o dejarla pide el motivo; las fabricantes no miden lo fabricado (064)
    if (t.entidad === 'fabricacion' && (a === 'pausar' || a === 'salir')) return setPaso({ tipo: 'motivo', t, accion: a })
    if ((a === 'salir' || a === 'finalizar') && pideCantidad(t.entidad, a)) return setPaso({ tipo: 'cantidad', t, accion: a })
    if (a === 'salir') {
      return setPaso({ tipo: 'confirmar', t, accion: a, texto: 'Tus MP cargadas quedan registradas a tu nombre' })
    }
    onAccion(t, a)
  }

  const nombresDe = (t: Tarea) =>
    Object.fromEntries([
      ...operarias.map((o) => [o.empleado_id, o.nombre]),
      ...(t.operarias ?? []).map((o) => [o.empleado_id, o.nombre]),
      [empleadoId, nombre],
    ]) as Record<string, string>

  const personasDe = (t: Tarea, a: Accion): OperariaEnOrden[] => {
    const todas = t.operarias ?? []
    if (a === 'salir') return [todas.find((o) => o.empleado_id === empleadoId) ?? yo]
    return todas.length > 0 ? todas : [yo]
  }

  return (
    <section className="mis-tareas">
      <header className="mis-tareas-cabecera">
        <h1 className="titulo-planta">Hola, {nombre}</h1>
        <button type="button" className="boton boton-sec" onClick={onSalir}>
          No soy yo
        </button>
      </header>
      {aviso && (
        <p className="aviso-planta" role="alert">
          {aviso}
        </p>
      )}
      <section className="lista-tareas" aria-label="Mis tareas">
        <h2>Mías</h2>
        {mias.length === 0 ? (
          <p className="vacio">No tenés tareas en curso.</p>
        ) : (
          mias.map((t) => (
            <TarjetaTarea
              key={t.id}
              tarea={t}
              disponible={false}
              empleadoId={empleadoId}
              habilitado={conectado}
              bloqueadaPorPausa={enPausa}
              cargadoEn={cargadoEn}
              onAccion={(a) => accionar(t, a)}
              onTanque={() => setPaso({ tipo: 'tanque', t })}
              bloqueoFinalizar={bloqueo(t)}
              checklist={
                llevaChecklist(t) && (
                  <ChecklistMp
                    fabricacionId={t.id}
                    empleadoId={empleadoId}
                    habilitado={conectado && !enPausa}
                    recarga={recargaMp}
                    nombres={nombresDe(t)}
                    onCambio={(n) => setCompletasLocal((c) => (c[t.id] === n ? c : { ...c, [t.id]: n }))}
                  />
                )
              }
            />
          ))
        )}
      </section>
      {enControl.length > 0 && (
        <section className="lista-tareas" aria-label="Parámetros de liberación">
          <h2>Parámetros de liberación</h2>
          {enControl.map((t) => (
            <TarjetaTarea
              key={t.id}
              tarea={t}
              disponible={false}
              empleadoId={empleadoId}
              habilitado={conectado}
              cargadoEn={cargadoEn}
              onAccion={() => {}}
              esperandoLiberacion={enviados.has(t.id)}
              onControlar={() => setPaso({ tipo: 'control', t, firmante: empleadoId })}
            />
          ))}
        </section>
      )}
      {enCurso.length > 0 && (
        <section className="lista-tareas" aria-label="En curso para sumarme">
          <h2>En curso — sumarme</h2>
          {enCurso.map((t) => (
            <TarjetaTarea
              key={t.id}
              tarea={t}
              disponible={false}
              enCurso
              empleadoId={empleadoId}
              habilitado={conectado}
              bloqueadaPorPausa={enPausa}
              cargadoEn={cargadoEn}
              onAccion={(a) => accionar(t, a)}
            />
          ))}
        </section>
      )}
      <section className="lista-tareas" aria-label="Disponibles para tomar">
        <h2>Disponibles</h2>
        {disponibles.length === 0 ? (
          <p className="vacio">No hay tareas para tomar.</p>
        ) : (
          disponibles.map((t) => (
            <TarjetaTarea
              key={t.id}
              tarea={t}
              disponible
              asignadaA={t.operaria_1 ? (operarias.find((o) => o.empleado_id === t.operaria_1)?.nombre ?? null) : null}
              habilitado={conectado}
              bloqueadaPorPausa={enPausa}
              cargadoEn={cargadoEn}
              onAccion={(a) => accionar(t, a)}
              onTanque={() => setPaso({ tipo: 'tanque', t })}
            />
          ))
        )}
      </section>
      {paso?.tipo === 'motivo' && (
        <PedirMotivo
          titulo={paso.accion === 'pausar' ? '¿Por qué se pausa la fabricación?' : '¿Por qué dejás la fabricación?'}
          onConfirmar={(motivo) => {
            setPaso(null)
            onAccion(paso.t, paso.accion, undefined, motivo)
          }}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso?.tipo === 'cantidad' && (
        <DeclararCantidad
          personas={personasDe(paso.t, paso.accion)}
          unidad={unidadDeclarada(paso.t)}
          titulo={preguntaCantidad(paso.t.entidad, unidadDeclarada(paso.t), paso.accion === 'salir' ? 'yo' : 'cada una')}
          onConfirmar={(c) => {
            setPaso(null)
            onAccion(paso.t, paso.accion, c)
          }}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso?.tipo === 'control' && (
        <FormularioControl
          intento={paso.t.control_intento ?? 1}
          producto={paso.t.producto ?? undefined}
          inicial={enviados.has(paso.t.id) ? formDeParametros(enviados.get(paso.t.id)!) : undefined}
          onEnviar={(f) => enviar(paso, f)}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso?.tipo === 'tanque' && (
        <ElegirTanque tarea={paso.t} empleadoId={empleadoId} onListo={() => setPaso(null)} onCancelar={() => setPaso(null)} />
      )}
      {paso?.tipo === 'vencimiento' && (
        <AntesDeIniciar
          t={paso.t}
          empleadoId={empleadoId}
          onListo={() => {
            setPaso(null)
            onAccion(paso.t, 'iniciar')
          }}
          onCancelar={() => setPaso(null)}
        />
      )}
      {paso?.tipo === 'confirmar' && (
        <div className="declarar" role="dialog" aria-label="Confirmar">
          <p className="declarar-titulo">{paso.texto}</p>
          <button
            type="button"
            className="boton"
            onClick={() => {
              setPaso(null)
              onAccion(paso.t, paso.accion)
            }}
          >
            Confirmar
          </button>
          <button type="button" className="boton boton-sec" onClick={() => setPaso(null)}>
            Volver
          </button>
        </div>
      )}
    </section>
  )
}
