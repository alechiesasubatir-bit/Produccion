import { useCallback, useEffect, useState } from 'react'
import { datosEtiqueta, tipoPallet } from '../domain/etiquetaPallet'
import type { FilaFlujo } from '../domain/flujo'
import { quienesAl, textoQuienes, type TramoNombre } from '../domain/quienesPallet'
import { unidadesPallet } from '../domain/unidadesPallet'
import { declararPallet } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { BotonPallet } from '../ui/BotonPallet'
import { AccionesPallet } from './AccionesPallet'
import { palletsDe, tramosDe, type Pallet } from './datosPallets'
import { guardarEtiquetaPallet } from './etiquetaPallet'
import { useModoPanel } from './modo'

const DECLARABLE = ['activo', 'pausado', 'finalizado']
const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

// Pallets disponibles de un envasado o fraccionado (039): declarar (admin y encargada), editar unidades
// o borrar (admin y encargada, 066, 067) y la etiqueta de 10 × 10 cm. Sin seguimiento del retiro: al declararlo queda retirado (041).
export function PalletsOrden({ fila, habilitado }: { fila: FilaFlujo; habilitado: boolean }) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const entidad = fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'
  const [pallets, setPallets] = useState<Pallet[]>([])
  const [tramos, setTramos] = useState<TramoNombre[]>([])
  const [error, setError] = useState<string | null>(null)
  const [declarando, setDeclarando] = useState(false)
  const [unidades, setUnidades] = useState('')
  const [exceso, setExceso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const cargar = useCallback(() => {
    palletsDe(entidad, fila.id).then(setPallets, (e: unknown) => setError(mensajeError(e).texto))
    // sin los tramos el pallet se muestra igual, solo sin decir quién estaba
    tramosDe(entidad, fila.id).then(setTramos, () => setTramos([]))
  }, [entidad, fila.id])
  useEffect(cargar, [cargar])

  // «Etiqueta»: la reimprime como archivo PDF (sin abrir la vista de impresión). Al declarar no se baja:
  // va sola a Drive, a ETIQUETAS/<día> (052).
  const etiqueta = (p: { numero: number; unidades: number; declarado_at: string }) =>
    void guardarEtiquetaPallet(datosEtiqueta(fila, p)).catch((e: unknown) => setError(mensajeError(e).texto))

  const declarar = async (aunqueSePase: boolean) => {
    const n = unidadesPallet(unidades)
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
      {pallets.length > 0 && (
        <p className="apagado pallets-nota">
          Las unidades del pallet no suman a lo declarado: corresponden a lo que declaran las operarias que estaban en la orden.
        </p>
      )}
      {pallets.length > 0 && (
        <ul className="pallets-lista">
          {pallets.map((p) => (
            <li key={p.id}>
              <span className="pallets-dato">{`Nº ${p.numero} · ${p.unidades.toLocaleString('es-UY')} u`}</span>
              <span className="apagado">{`Declarado ${hora(p.declarado_at)}`}</span>
              <span className="pallets-quienes">{textoQuienes(entidad, quienesAl(tramos, p.declarado_at))}</span>
              <span className="pallets-acciones">
                <AccionesPallet pallet={p} habilitado={habilitado} onCambio={cargar} onError={setError} />
                <button type="button" className="boton-mini" onClick={() => etiqueta(p)}>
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
