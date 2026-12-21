import { useEffect, useState } from 'react'
import type { FilaFlujo } from '../domain/flujo'
import { tanqueOcupado } from '../domain/tanque'
import { unidadDeProducto } from '../domain/unidades'
import { asignarTanque } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { cargarTanques, type TanqueElegible } from './datosAsignarTanque'
import { Modal } from './Modal'

const SACAR = 'sacar'

// Elegir (o cambiar, o sacar) el tanque de una fabricación en cola. Solo el administrador (029).
// Se ven todos los tanques. Los ocupados también se eligen, marcados: la orden espera en cola y se
// inicia cuando el tanque se libere (061). Los chicos aparecen deshabilitados con el motivo.
export function AsignarTanque({ fila, onCerrar, onHecho }: { fila: FilaFlujo; onCerrar: () => void; onHecho: () => void }) {
  const [tanques, setTanques] = useState<TanqueElegible[] | null>(null)
  const [elegido, setElegido] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const unidad = unidadDeProducto(fila.producto_tipo)
  const litros = fila.litros ?? 0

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

  const motivo = (t: TanqueElegible) => (t.capacidad_l < litros ? 'no entra' : null)
  const nota = (t: TanqueElegible) => motivo(t) ?? (tanqueOcupado(t.estado) ? 'ocupado' : null)
  // los que se pueden elegir primero (libres antes que ocupados), en el orden de la planta
  const rango = (t: TanqueElegible) => (motivo(t) ? 2 : tanqueOcupado(t.estado) ? 1 : 0)
  const lista = [...(tanques ?? [])].sort((a, b) => rango(a) - rango(b))
  const hayLugar = lista.some((t) => motivo(t) === null)
  const elegidoOcupado = lista.some((t) => t.tanque_id === elegido && tanqueOcupado(t.estado))
  const elegidoCodigo = lista.find((t) => t.tanque_id === elegido)?.codigo

  const confirmar = async () => {
    if (!elegido || enviando) return
    setEnviando(true)
    setAviso(null)
    const r = await asignarTanque(fila.id, elegido === SACAR ? null : elegido)
    setEnviando(false)
    if (!r.ok) {
      setAviso(r.texto)
      return
    }
    onHecho()
  }

  return (
    <Modal titulo={fila.tanque_codigo ? 'Cambiar tanque' : 'Asignar tanque'} clase="modal-asignar-tanque" onCerrar={onCerrar}>
      <p className="at-orden">
        {fila.producto ?? 'Fabricación'} · {litros} {unidad}
        {fila.lote ? ` · Lote ${fila.lote}` : ''}
        {fila.tanque_codigo && <span className="at-actual"> · hoy en {fila.tanque_codigo}</span>}
      </p>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      {tanques === null ? (
        <p className="operarias-vacio">Cargando tanques…</p>
      ) : (
        <>
          {!hayLugar && <p className="at-nota">Ningún tanque tiene lugar para esta orden: puede seguir en cola sin tanque.</p>}
          <div className="at-tanques" role="radiogroup" aria-label="Tanques">
            {lista.map((t) => {
              const no = motivo(t)
              const n = nota(t)
              return (
                <button
                  key={t.tanque_id}
                  type="button"
                  role="radio"
                  aria-checked={elegido === t.tanque_id}
                  className="at-tanque"
                  disabled={no !== null}
                  onClick={() => setElegido(t.tanque_id)}
                >
                  <span className="at-codigo">{t.codigo}</span>
                  <span className="at-capacidad">{n ? `${t.capacidad_l} L · ${n}` : `${t.capacidad_l} L`}</span>
                </button>
              )
            })}
            {fila.tanque_codigo && (
              <button
                type="button"
                role="radio"
                aria-checked={elegido === SACAR}
                className="at-tanque at-sacar"
                onClick={() => setElegido(SACAR)}
              >
                <span className="at-codigo">Sin tanque</span>
                <span className="at-capacidad">vuelve a la cola sin tanque</span>
              </button>
            )}
          </div>
        </>
      )}
      {elegidoOcupado && <p className="at-nota">Ese tanque está ocupado: la orden queda en cola y se inicia cuando se libere.</p>}
      <div className="at-pie">
        <button type="button" className="boton" disabled={!elegido || enviando} onClick={() => void confirmar()}>
          {elegido === SACAR ? 'Dejar sin tanque' : elegidoCodigo ? `Asignar ${elegidoCodigo}` : 'Asignar'}
        </button>
        <button type="button" className="boton boton-sec" onClick={onCerrar}>
          Cancelar
        </button>
      </div>
    </Modal>
  )
}
