import { useEffect, useState } from 'react'
import { datosControl, formDeParametros, type FormControl } from '../domain/control'
import { registrarControl } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { FormularioControl } from '../ui/FormularioControl'
import { miFirma, parametrosEnviadosDe } from './datosFirmas'
import { Modal } from './Modal'
import { useModoPanel } from './modo'

const SIN_FIRMA = mensajeError({ ok: false, codigo: 'SIN_FIRMA', detalle: null }).texto

// Liberación desde el panel o la tablet de encargadas (037): arranca con lo que envió la fabricante.
// Aprueban o rechazan solo quienes tienen firma cargada (el panel con su usuario; la encargada con
// quien eligió en «¿Quién sos?»); sin firma se ven los parámetros y el aviso.
export function DialogoControl({
  fabricacionId,
  intento,
  producto,
  onCerrar,
}: {
  fabricacionId: string
  intento: number
  producto?: string
  onCerrar: () => void
}) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [datos, setDatos] = useState<{ inicial?: FormControl; firma: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    Promise.all([parametrosEnviadosDe(fabricacionId), miFirma(registra ? { empleado: registra } : {})]).then(
      ([enviados, firma]) => vivo && setDatos({ inicial: enviados ? formDeParametros(enviados) : undefined, firma: firma?.nombre ?? null }),
      (e: unknown) => vivo && setError(mensajeError(e).texto),
    )
    return () => {
      vivo = false
    }
  }, [fabricacionId, registra])

  const controlar = async (f: FormControl, resultado: 'aprobado' | 'rechazado') => {
    const r = await registrarControl({ fabricacionId, ...datosControl(f), resultado, ...(registra && { registra }) })
    if (!r.ok && r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') modo.olvidar()
    if (r.ok) onCerrar()
    return r
  }

  return (
    <Modal etiqueta="Parámetros de liberación" onCerrar={onCerrar}>
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {datos && (
        <>
          {datos.firma && <p className="fc-firma">Firmás como {datos.firma}.</p>}
          <FormularioControl
            intento={intento}
            producto={producto}
            inicial={datos.inicial}
            aviso={datos.firma ? undefined : SIN_FIRMA}
            onAprobar={datos.firma ? (f) => controlar(f, 'aprobado') : undefined}
            onRechazar={datos.firma ? (f) => controlar(f, 'rechazado') : undefined}
            onCancelar={onCerrar}
          />
        </>
      )}
    </Modal>
  )
}
