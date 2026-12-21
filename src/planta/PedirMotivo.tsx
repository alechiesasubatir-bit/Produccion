import { useState } from 'react'

/** Los motivos de todos los días; «Otro» abre el campo para escribirlo (064). */
export const MOTIVOS_RAPIDOS = ['Fin de turno', 'Falta MP', 'Problema de equipo', 'Otra tarea'] as const
const OTRO = 'Otro'

// Pausar o dejar sin terminar una fabricación pide un motivo (064): queda en el Historial.
// Botones grandes para la tablet; el mismo diálogo en el panel.
export function PedirMotivo({
  titulo,
  onConfirmar,
  onCancelar,
}: {
  titulo: string
  onConfirmar: (motivo: string) => void
  onCancelar: () => void
}) {
  const [elegido, setElegido] = useState<string | null>(null)
  const [texto, setTexto] = useState('')
  const motivo = elegido === OTRO ? texto.trim() : (elegido ?? '')

  return (
    <div className="declarar" role="dialog" aria-label={titulo}>
      <h2 className="declarar-titulo">{titulo}</h2>
      <div className="motivo-opciones">
        {[...MOTIVOS_RAPIDOS, OTRO].map((m) => (
          <button
            key={m}
            type="button"
            className="declarar-unidad-boton"
            aria-pressed={elegido === m}
            onClick={() => setElegido(m)}
          >
            {m}
          </button>
        ))}
      </div>
      {elegido === OTRO && (
        <label className="declarar-campo">
          <span className="declarar-nombre">Motivo</span>
          <textarea
            className="motivo-texto"
            aria-label="Motivo"
            rows={2}
            maxLength={200}
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>
      )}
      <div className="declarar-acciones">
        <button type="button" className="boton" disabled={!motivo} onClick={() => motivo && onConfirmar(motivo)}>
          Confirmar
        </button>
        <button type="button" className="boton boton-sec" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
