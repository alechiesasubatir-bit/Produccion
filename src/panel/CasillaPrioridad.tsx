// «Prioridad alta» al crear una fabricación: entra primera en la cola (030). Después el orden de la
// cola se cambia arrastrando en el Flujo.
export function CasillaPrioridad({ marcada, onCambio }: { marcada: boolean; onCambio: (v: boolean) => void }) {
  return (
    <label className="casilla-prioridad">
      <input type="checkbox" checked={marcada} onChange={(e) => onCambio(e.target.checked)} />
      <span>
        <strong>Prioridad alta</strong>
        <small>Entra primera en la cola.</small>
      </span>
    </label>
  )
}
