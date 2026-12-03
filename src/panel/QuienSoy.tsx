import { Avatar, type OperariaFila } from '../planta/QuienTrabaja'

// «¿Quién sos?» de la tablet de encargadas: el usuario es compartido, así que cada una toca su nombre.
// Reusa el estilo de «¿Quién trabaja?» de la tablet de planta.
export function QuienSoy({
  encargadas,
  error,
  onElegir,
  onSalir,
}: {
  encargadas: OperariaFila[]
  error?: string | null
  onElegir: (e: OperariaFila) => void
  onSalir: () => void
}) {
  const ordenadas = [...encargadas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  return (
    <div className="app panel">
      <main className="contenido quien-encargada">
        <section className="quien">
          <h1 className="titulo-planta">¿Quién sos?</h1>
          {error && (
            <p className="aviso-panel" role="alert">
              {error}
            </p>
          )}
          {ordenadas.length === 0 ? (
            <p className="vacio">No hay encargadas habilitadas. Avisá a un administrador.</p>
          ) : (
            <div className="quien-grilla">
              {ordenadas.map((o) => (
                <button key={o.empleado_id} type="button" className="quien-boton" onClick={() => onElegir(o)}>
                  <span className="quien-avatar">
                    <Avatar operaria={o} />
                  </span>
                  <span className="quien-nombre">{o.nombre}</span>
                </button>
              ))}
            </div>
          )}
        </section>
        <button type="button" className="boton boton-sec" onClick={onSalir}>
          Salir
        </button>
      </main>
    </div>
  )
}
