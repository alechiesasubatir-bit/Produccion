import { useEffect, useState } from 'react'
import type { Tarea } from '../domain/tareas'
import { tanqueOcupado } from '../domain/tanque'
import { asignarTanque } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { cargarTanques, type TanqueElegible } from '../panel/datosAsignarTanque'

// La fabricante elige (o cambia) el tanque de una fabricación en cola desde la tablet (071). Solo lo
// asigna: la orden sigue en cola y se inicia después. Se ven todos los tanques activos; los que no
// tienen lugar no se eligen y los ocupados sí (la orden espera a que se libere, 061).
export function ElegirTanque({
  tarea,
  empleadoId,
  onListo,
  onCancelar,
}: {
  tarea: Pick<Tarea, 'id' | 'litros' | 'producto' | 'lote' | 'tanque_codigo'>
  empleadoId: string
  onListo: () => void
  onCancelar: () => void
}) {
  const [tanques, setTanques] = useState<TanqueElegible[] | null>(null)
  const [elegido, setElegido] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const litros = tarea.litros ?? 0

  useEffect(() => {
    let vigente = true
    cargarTanques().then(
      (t) => vigente && setTanques(t),
      (e: unknown) => {
        if (!vigente) return
        setTanques([])
        setAviso(mensajeError(e).texto)
      },
    )
    return () => {
      vigente = false
    }
  }, [])

  const noEntra = (t: TanqueElegible) => t.capacidad_l < litros
  const elegidoT = (tanques ?? []).find((t) => t.tanque_id === elegido)

  const confirmar = async () => {
    if (!elegido || enviando) return
    setEnviando(true)
    setAviso(null)
    const r = await asignarTanque(tarea.id, elegido, empleadoId)
    setEnviando(false)
    if (!r.ok) return setAviso(r.texto)
    onListo()
  }

  const titulo = tarea.tanque_codigo ? 'Cambiar tanque' : 'Elegir tanque'
  return (
    <div className="declarar" role="dialog" aria-label={titulo}>
      <h2 className="declarar-titulo">{titulo}</h2>
      <p className="declarar-ayuda">
        {tarea.producto ?? 'Fabricación'} · {litros} L{tarea.lote ? ` · Lote ${tarea.lote}` : ''}
        {tarea.tanque_codigo ? ` · hoy en ${tarea.tanque_codigo}` : ''}
      </p>
      {aviso && (
        <p className="aviso-planta" role="alert">
          {aviso}
        </p>
      )}
      {tanques === null ? (
        <p className="vacio">Cargando tanques…</p>
      ) : (
        <div className="motivo-opciones" role="group" aria-label="Tanques">
          {tanques.map((t) => {
            const nota = noEntra(t) ? 'no entra' : tanqueOcupado(t.estado) ? 'ocupado' : null
            return (
              <button
                key={t.tanque_id}
                type="button"
                className="declarar-unidad-boton"
                aria-pressed={elegido === t.tanque_id}
                disabled={noEntra(t)}
                onClick={() => setElegido(t.tanque_id)}
              >
                {t.codigo} · {t.capacidad_l} L{nota ? ` · ${nota}` : ''}
              </button>
            )
          })}
        </div>
      )}
      {elegidoT && tanqueOcupado(elegidoT.estado) && (
        <p className="declarar-ayuda">Ese tanque está ocupado: la orden queda en cola y se inicia cuando se libere.</p>
      )}
      <div className="declarar-acciones">
        <button type="button" className="boton" disabled={!elegido || enviando} onClick={() => void confirmar()}>
          {elegidoT ? `Asignar ${elegidoT.codigo}` : 'Asignar'}
        </button>
        <button type="button" className="boton boton-sec" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
