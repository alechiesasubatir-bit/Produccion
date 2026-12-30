import { useId, useState } from 'react'
import type { Candidata, opcionesDuena } from '../domain/quienesPallet'

// De qué operaria es lo que se carga (075, 078). Con una sola trabajando es de ella y no se pregunta; igual se
// puede elegir otra que ya salió de la orden («Es de otra operaria»).
export function ElegirDuena({
  opciones,
  valor,
  onCambio,
}: {
  opciones: ReturnType<typeof opcionesDuena>
  valor: string
  onCambio: (empleadoId: string) => void
}) {
  const grupo = useId()
  const [verOtras, setVerOtras] = useState(false)
  const { trabajando, otras, porDefecto } = opciones
  const candidatas = trabajando.length ? trabajando : otras
  const aparte = trabajando.length ? otras : []
  if (candidatas.length === 0) return null
  const sola = porDefecto !== null && !verOtras
  const radio = (c: Candidata) => (
    <label key={c.empleado_id}>
      <input type="radio" name={grupo} checked={valor === c.empleado_id} onChange={() => onCambio(c.empleado_id)} />
      {c.nombre}
    </label>
  )
  return (
    <>
      {sola ? (
        <p className="apagado pallets-nota">{`Suma a lo hecho por ${candidatas[0].nombre}.`}</p>
      ) : (
        <fieldset className="pallets-de-quien">
          <legend>¿De quién es?</legend>
          {candidatas.map(radio)}
          {verOtras && aparte.map(radio)}
        </fieldset>
      )}
      {aparte.length > 0 && !verOtras && (
        <button type="button" className="boton-mini discreto" onClick={() => setVerOtras(true)}>
          Es de otra operaria
        </button>
      )}
    </>
  )
}
