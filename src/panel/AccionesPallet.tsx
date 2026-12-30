import { borrarPallet, editarPallet, type Resultado } from '../lib/acciones'
import { EditarBorrar } from '../ui/EditarBorrar'
import { useModoPanel } from './modo'

// Admin o encargada (039, 066, 067): editar las unidades de un pallet declarado o borrarlo (pide confirmar).
// La encargada firma con su nombre. Lo usan la ficha del Flujo (PalletsOrden) y la del Historial (PalletsFicha).
// `deAportes` (078): viene de un pallet abierto; sus unidades se corrigen en lo que agregó cada una.
export function AccionesPallet({
  pallet,
  habilitado,
  deAportes = false,
  onCambio,
  onError,
}: {
  pallet: { id: string; numero: number; unidades: number }
  habilitado: boolean
  deAportes?: boolean
  onCambio: () => void
  onError: (texto: string | null) => void
}) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  // la encargada que ya no es válida (baja, otro rol) vuelve a elegir quién es, como al declarar
  const resultado = (r: Resultado) => {
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') modo.olvidar()
    else onError(r.ok ? null : r.texto)
    onCambio()
    return r.ok
  }

  return (
    <EditarBorrar
      unidades={pallet.unidades}
      campo={`Unidades del pallet ${pallet.numero}`}
      pregunta={`¿Borrar el pallet Nº ${pallet.numero}?`}
      habilitado={habilitado}
      onEditar={deAportes ? undefined : async (n) => resultado(await editarPallet({ id: pallet.id, unidades: n, ...(registra && { registra }) }))}
      onBorrar={async () => void resultado(await borrarPallet({ id: pallet.id, ...(registra && { registra }) }))}
      onError={onError}
    />
  )
}
