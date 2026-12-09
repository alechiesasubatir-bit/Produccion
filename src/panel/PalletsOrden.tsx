import { useCallback, useEffect, useState } from 'react'
import { datosEtiqueta, tipoPallet } from '../domain/etiquetaPallet'
import type { FilaFlujo } from '../domain/flujo'
import { declararPallet, editarPallet, retirarPallet } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { BotonPallet } from '../ui/BotonPallet'
import { palletsDe, type Pallet } from './datosPallets'
import { abrirEtiquetaPallet, guardarEtiquetaPallet, ventanaParaEtiqueta } from './etiquetaPallet'
import { useModoPanel } from './modo'

const DECLARABLE = ['activo', 'pausado', 'finalizado']
const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
// entero positivo que entra en la base (int de Postgres)
const entero = (t: string): number | null => (/^\d+$/.test(t.trim()) && Number(t) > 0 && Number(t) <= 2_147_483_647 ? Number(t) : null)

// Pallets disponibles de un envasado o fraccionado (039): declarar (admin y encargada), retirar, editar
// unidades (solo admin) y la etiqueta de 10 × 10 cm.
export function PalletsOrden({ fila, habilitado }: { fila: FilaFlujo; habilitado: boolean }) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const esAdmin = modo.modo === 'admin'
  const entidad = fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'
  const [pallets, setPallets] = useState<Pallet[]>([])
  const [error, setError] = useState<string | null>(null)
  const [declarando, setDeclarando] = useState(false)
  const [unidades, setUnidades] = useState('')
  const [exceso, setExceso] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [nuevas, setNuevas] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [retirando, setRetirando] = useState<string | null>(null)
  // la etiqueta que el navegador no dejó abrir sola: se ofrece «Abrir etiqueta»
  const [pendiente, setPendiente] = useState<{ numero: number; unidades: number; declarado_at: string } | null>(null)

  const cargar = useCallback(() => {
    palletsDe(entidad, fila.id).then(setPallets, (e: unknown) => setError(mensajeError(e).texto))
  }, [entidad, fila.id])
  useEffect(cargar, [cargar])

  // la pestaña se pide en el toque (antes de cualquier espera) para que el navegador no la bloquee
  const etiqueta = async (p: { numero: number; unidades: number; declarado_at: string }, ventana = ventanaParaEtiqueta()) => {
    const ok = await abrirEtiquetaPallet(datosEtiqueta(fila, p), ventana)
    setPendiente(ok ? null : p)
  }

  const declarar = async (aunqueSePase: boolean) => {
    const n = entero(unidades)
    if (!n) return setError('Escribí las unidades del pallet (un número entero mayor que 0).')
    const suma = pallets.reduce((a, p) => a + p.unidades, 0) + n
    if (!aunqueSePase && fila.cantidad && suma > fila.cantidad) {
      return setExceso(`Suman ${suma.toLocaleString('es-UY')} u y la orden es de ${fila.cantidad.toLocaleString('es-UY')} u.`)
    }
    setEnviando(true)
    const r = await declararPallet({ entidad, id: fila.id, unidades: n, ...(registra && { registra }) })
    setEnviando(false)
    if (!r.ok) {
      if (r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
      return setError(r.texto)
    }
    setError(null)
    setExceso(null)
    setDeclarando(false)
    setUnidades('')
    // al declarar, la etiqueta se guarda como archivo (sin abrir la vista de impresión)
    void guardarEtiquetaPallet(datosEtiqueta(fila, { numero: r.numero, unidades: n, declarado_at: r.declaradoAt })).catch(
      (e: unknown) => setError(mensajeError(e).texto),
    )
    cargar()
  }

  const retirar = async (p: Pallet) => {
    if (retirando) return
    setRetirando(p.id)
    const r = await retirarPallet({ id: p.id, ...(registra && { registra }) })
    setRetirando(null)
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') return modo.olvidar()
    setError(r.ok ? null : r.texto)
    cargar()
  }

  const guardarEdicion = async (p: Pallet) => {
    const n = entero(nuevas)
    if (!n) return setError('Escribí las unidades del pallet (un número entero mayor que 0).')
    const r = await editarPallet({ id: p.id, unidades: n })
    setError(r.ok ? null : r.texto)
    if (r.ok) setEditando(null)
    cargar()
  }

  const puedeDeclarar = DECLARABLE.includes(fila.estado)
  if (!puedeDeclarar && pallets.length === 0) return null

  return (
    <section className="detalle-seccion pallets-orden" aria-label="Pallets">
      <h3>Pallets</h3>
      {puedeDeclarar &&
        (declarando ? (
          <div className="pallets-declarar">
            <label>
              Unidades del pallet
              <input inputMode="numeric" value={unidades} onChange={(e) => (setUnidades(e.target.value), setExceso(null))} />
            </label>
            {exceso ? (
              <>
                <p className="pallets-exceso">{exceso}</p>
                <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void declarar(true)}>
                  Declarar igual
                </button>
              </>
            ) : (
              <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void declarar(false)}>
                Declarar
              </button>
            )}
            <button type="button" className="boton-mini" onClick={() => (setDeclarando(false), setExceso(null))}>
              Cancelar
            </button>
          </div>
        ) : (
          <BotonPallet
            tipo={tipoPallet(fila.producto_tipo)}
            titulo={fila.descripcion ?? [fila.producto, fila.presentacion].filter(Boolean).join(' ')}
            onClick={() => setDeclarando(true)}
            deshabilitado={!habilitado}
          />
        ))}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {pendiente && (
        <p className="aviso-panel" role="alert">
          El navegador no dejó abrir la etiqueta sola.{' '}
          <button type="button" className="boton-mini principal" onClick={() => void etiqueta(pendiente)}>
            Abrir etiqueta
          </button>
        </p>
      )}
      {pallets.length > 0 && (
        <ul className="pallets-lista">
          {pallets.map((p) => (
            <li key={p.id}>
              <span className="pallets-dato">{`Nº ${p.numero} · ${p.unidades.toLocaleString('es-UY')} u`}</span>
              <span className="apagado">{`Declarado ${hora(p.declarado_at)}`}</span>
              <span className={p.retirado_at ? 'apagado' : 'pallets-pendiente'}>
                {p.retirado_at ? `Retirado ${hora(p.retirado_at)}` : 'Pendiente'}
              </span>
              <span className="pallets-acciones">
                {!p.retirado_at && (
                  <button type="button" className="boton-mini" disabled={!habilitado || retirando === p.id} onClick={() => void retirar(p)}>
                    Retirado
                  </button>
                )}
                {esAdmin &&
                  (editando === p.id ? (
                    <>
                      <input
                        className="pallets-editar"
                        aria-label={`Unidades del pallet ${p.numero}`}
                        inputMode="numeric"
                        value={nuevas}
                        onChange={(e) => setNuevas(e.target.value)}
                      />
                      <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void guardarEdicion(p)}>
                        Guardar
                      </button>
                    </>
                  ) : (
                    <button type="button" className="boton-mini" onClick={() => (setEditando(p.id), setNuevas(String(p.unidades)))}>
                      Editar unidades
                    </button>
                  ))}
                <button type="button" className="boton-mini" onClick={() => void etiqueta(p)}>
                  Etiqueta
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
