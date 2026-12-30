import { useState } from 'react'
import type { opcionesDuena } from '../domain/quienesPallet'
import { unidadesPallet } from '../domain/unidadesPallet'
import { ElegirDuena } from './ElegirDuena'

const u = (n: number) => `${n.toLocaleString('es-UY')} u`

const CAMPO = { cerrado: 'Unidades del pallet', agregar: '¿Cuántas agregó?', cerrar: '¿Se agregó algo más antes de cerrarlo? (vacío = no)' }
const BOTON = { cerrado: 'Declarar', agregar: 'Guardar', cerrar: 'Cerrar pallet' }

// Las unidades de un pallet cerrado, lo que se agrega a uno abierto, o lo último antes de cerrarlo (078).
// Antes de confirmar muestra cómo queda el pallet, para contarlo.
export function FormPallet({
  tipo,
  tiene = 0,
  mayorCerrado = 0,
  totalOrden,
  cantidadOrden,
  opciones,
  habilitado,
  onEnviar,
  onError,
  onCancelar,
}: {
  tipo: 'cerrado' | 'agregar' | 'cerrar'
  /** Unidades que ya tiene el pallet abierto. */
  tiene?: number
  /** El pallet cerrado más grande de la orden: pasarlo suele ser haber escrito el total. */
  mayorCerrado?: number
  totalOrden: number
  cantidadOrden: number | null
  opciones: ReturnType<typeof opcionesDuena>
  habilitado: boolean
  /** `empleado`: la que se ve en pantalla, aunque desde otra tablet cambien quién trabaja. true si se guardó. */
  onEnviar: (unidades: number | null, empleado?: string) => Promise<boolean>
  onError: (texto: string | null) => void
  onCancelar: () => void
}) {
  const [texto, setTexto] = useState('')
  const [duena, setDuena] = useState('')
  const [exceso, setExceso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const n = unidadesPallet(texto)
  const vacio = tipo === 'cerrar' && texto.trim() === ''

  const enviar = async (aunqueSePase: boolean) => {
    if (!n && !vacio) return onError('Escribí las unidades del pallet (un número entero mayor que 0).')
    if (n && !opciones.porDefecto && !duena && opciones.trabajando.length + opciones.otras.length > 0)
      return onError('Elegí de qué operaria es el pallet.')
    const suma = totalOrden + (n ?? 0)
    if (n && !aunqueSePase && cantidadOrden && suma > cantidadOrden)
      return setExceso(`Suman ${u(suma)} y la orden es de ${u(cantidadOrden)}.`)
    setEnviando(true)
    const ok = await onEnviar(vacio ? null : n, (n && (duena || opciones.porDefecto)) || undefined)
    setEnviando(false)
    if (!ok) setExceso(null)
  }

  const queda = tiene + (n ?? 0)
  return (
    <div className="pallets-declarar">
      <label>
        {CAMPO[tipo]}
        <input inputMode="numeric" value={texto} onChange={(e) => (setTexto(e.target.value), setExceso(null))} />
      </label>
      {!vacio && <ElegirDuena opciones={opciones} valor={duena || (opciones.porDefecto ?? '')} onCambio={setDuena} />}
      {tipo !== 'cerrado' && (n || vacio) && (
        <p className="pallets-queda" role="status">
          {tiene > 0 && n ? `Ya tiene ${u(tiene)}. ` : ''}
          Con esto queda en <strong>{u(queda)}</strong>: contalo y verificá.
        </p>
      )}
      {tipo !== 'cerrado' && n && mayorCerrado > 0 && queda > mayorCerrado && (
        <p className="pallets-exceso">{`Es más que el pallet cerrado más grande de esta orden (${u(mayorCerrado)}). Poné solo lo que agregó, no el total.`}</p>
      )}
      {exceso && <p className="pallets-exceso">{exceso}</p>}
      <div className="pallets-botones">
        <button type="button" className="boton-mini principal" disabled={!habilitado || enviando} onClick={() => void enviar(exceso !== null)}>
          {exceso ? `${BOTON[tipo]} igual` : BOTON[tipo]}
        </button>
        <button type="button" className="boton-mini" disabled={enviando} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
