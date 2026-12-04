// «Alta»: fabricación marcada prioritaria al crearla (030). Solo mientras espera en la cola.
export function ChipPrioridad({ fila }: { fila: { estado: string; prioritaria: boolean } }) {
  if (!fila.prioritaria || fila.estado !== 'cola') return null
  return (
    <span className="chip-prioridad" title="Prioridad alta">
      Alta
    </span>
  )
}
