// Después de cargar un pallet en una orden en marcha (078): seguir, pausar o finalizar.
export function YAhora({ texto, habilitado, onSeguir, onAccion }: { texto: string; habilitado: boolean; onSeguir: () => void; onAccion: (a: 'pausar' | 'finalizar') => void }) {
  return (
    <div className="pallets-y-ahora" role="group" aria-label="¿Y ahora?">
      <p role="status">
        {texto} <strong>¿Y ahora?</strong>
      </p>
      <div className="pallets-botones">
        <button type="button" className="boton-mini principal" onClick={onSeguir}>
          Seguir
        </button>
        <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => onAccion('pausar')}>
          Pausar
        </button>
        <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => onAccion('finalizar')}>
          Finalizar
        </button>
      </div>
    </div>
  )
}
