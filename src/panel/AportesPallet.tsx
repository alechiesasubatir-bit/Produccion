import type { PalletAbierto } from '../domain/palletAbierto'
import { borrarAporte, editarAporte, type Resultado } from '../lib/acciones'
import { EditarBorrar } from '../ui/EditarBorrar'
import { useModoPanel } from './modo'

// Lo que agregó cada operaria a un pallet abierto, o a uno cerrado que viene de uno abierto (078), con su
// corrección. Lo usan el detalle de la orden (PalletsOrden) y la ficha del Historial (PalletsFicha).
export function AportesPallet({
  pallet,
  nombres,
  habilitado,
  onCambio,
  onError,
}: {
  pallet: PalletAbierto
  nombres: ReadonlyMap<string, string>
  habilitado: boolean
  onCambio: () => void
  onError: (texto: string | null) => void
}) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const resultado = (r: Resultado) => {
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') modo.olvidar()
    else onError(r.ok ? null : r.texto)
    onCambio()
    return r.ok
  }
  return (
    <span className="pallets-aportes">
      {pallet.aportes.map((a) => {
        const quien = nombres.get(a.empleado_id) ?? 'Operaria'
        return (
          <span key={a.id} className="pallets-aporte">
            <span>{`${quien} ${a.unidades.toLocaleString('es-UY')} u`}</span>
            <EditarBorrar
              unidades={a.unidades}
              campo={`Unidades que agregó ${quien}`}
              pregunta={`¿Borrar lo que agregó ${quien}?`}
              sufijo={`de ${quien}`}
              habilitado={habilitado}
              onEditar={async (n) => resultado(await editarAporte({ id: a.id, unidades: n, ...(registra && { registra }) }))}
              onBorrar={async () => void resultado(await borrarAporte({ id: a.id, ...(registra && { registra }) }))}
              onError={onError}
            />
          </span>
        )
      })}
    </span>
  )
}
