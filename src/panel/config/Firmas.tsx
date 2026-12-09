import { useCallback, useEffect, useState } from 'react'
import { mensajeError } from '../../lib/errores'
import { listarFirmas, personasHabilitables, quitarFirma, subirFirma, urlFirma, validarImagenFirma, type Firma } from '../datosFirmas'

type Opciones = Awaited<ReturnType<typeof personasHabilitables>>

function Imagen({ firma }: { firma: Firma }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    urlFirma(firma.archivo).then((u) => vivo && setSrc(u), () => vivo && setSrc(null))
    return () => {
      vivo = false
    }
  }, [firma.archivo])
  return src ? <img className="firma-imagen" src={src} alt={`Firma de ${firma.nombre}`} /> : <span className="apagado">—</span>
}

function Fila({ firma, onCambio }: { firma: Firma; onCambio: (aviso: string | null) => void }) {
  const [confirmando, setConfirmando] = useState(false)
  const cambiarImagen = async (f: File | undefined) => {
    if (!f) return
    const r = await subirFirma({
      ...(firma.perfil_id ? { perfil: firma.perfil_id } : { empleado: firma.empleado_id! }),
      nombre: firma.nombre,
      archivo: f,
    })
    onCambio(r.ok ? null : r.texto)
  }
  const quitar = async () => {
    const r = await quitarFirma(firma.id)
    setConfirmando(false)
    onCambio(r.ok ? null : r.texto)
  }
  return (
    <tr>
      <td>{firma.nombre}</td>
      <td>{firma.perfil_id ? 'Usuario del panel' : 'Encargada'}</td>
      <td>
        <Imagen firma={firma} />
      </td>
      <td className="firmas-acciones">
        <label className="boton-mini">
          Cambiar imagen
          <input
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            onChange={(e) => void cambiarImagen(e.target.files?.[0])}
          />
        </label>
        {confirmando ? (
          <>
            <button type="button" className="boton-mini confirmar" onClick={() => void quitar()}>
              Sí, quitar
            </button>
            <button type="button" className="boton-mini" onClick={() => setConfirmando(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" className="boton-mini" onClick={() => setConfirmando(true)}>
            Quitar
          </button>
        )}
      </td>
    </tr>
  )
}

// Configuración → Firmas (solo administrador): quiénes pueden aprobar o rechazar la liberación y la
// imagen de su firma, que va en el Comprobante de Producción.
export function Firmas() {
  const [firmas, setFirmas] = useState<Firma[]>([])
  const [opciones, setOpciones] = useState<Opciones>({ usuarios: [], encargadas: [] })
  const [aviso, setAviso] = useState<string | null>(null)
  const [persona, setPersona] = useState('')
  const [nombre, setNombre] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(() => {
    listarFirmas().then(setFirmas, (e: unknown) => setAviso(mensajeError(e).texto))
  }, [])
  useEffect(() => {
    cargar()
    personasHabilitables().then(setOpciones, (e: unknown) => setAviso(mensajeError(e).texto))
  }, [cargar])

  const elegir = (valor: string) => {
    setPersona(valor)
    const [tipo, id] = valor.split(':')
    const sugerido =
      tipo === 'perfil'
        ? (opciones.usuarios.find((u) => u.id === id)?.nombre ?? '')
        : (opciones.encargadas.find((e) => e.empleado_id === id)?.nombre ?? '')
    setNombre(sugerido)
  }

  const guardar = async () => {
    const [tipo, id] = persona.split(':')
    if (!id) return setAviso('Elegí a quién es la firma.')
    if (!nombre.trim()) return setAviso('Escribí el nombre que va en la firma.')
    if (!archivo) return setAviso('Elegí la imagen de la firma.')
    const invalida = validarImagenFirma(archivo)
    if (invalida) return setAviso(invalida)
    setGuardando(true)
    const r = await subirFirma({ ...(tipo === 'perfil' ? { perfil: id } : { empleado: id }), nombre: nombre.trim(), archivo })
    setGuardando(false)
    if (!r.ok) return setAviso(r.texto)
    setAviso(null)
    setPersona('')
    setNombre('')
    setArchivo(null)
    cargar()
  }

  return (
    <div className="firmas-config">
      <p className="ayuda">
        Solo las personas con firma cargada aprueban o rechazan la liberación. La firma va en el Comprobante de Producción.
      </p>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      <table className="tabla">
        <thead>
          <tr>
            <th scope="col">Nombre</th>
            <th scope="col">Quién</th>
            <th scope="col">Firma</th>
            <th scope="col">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {firmas.map((f) => (
            <Fila
              key={f.id}
              firma={f}
              onCambio={(a) => {
                setAviso(a)
                cargar()
              }}
            />
          ))}
        </tbody>
      </table>

      <section className="firmas-alta" aria-label="Agregar firma">
        <h3>Agregar firma</h3>
        <label>
          Persona
          <select value={persona} onChange={(e) => elegir(e.target.value)}>
            <option value="">Elegí…</option>
            <optgroup label="Usuarios del panel">
              {opciones.usuarios.map((u) => (
                <option key={u.id} value={`perfil:${u.id}`}>
                  {u.nombre ? `${u.nombre} (${u.email ?? ''})` : (u.email ?? u.id)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Encargadas">
              {opciones.encargadas.map((e) => (
                <option key={e.empleado_id} value={`empleado:${e.empleado_id}`}>
                  {e.nombre}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Nombre en la firma
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label>
          Imagen de la firma (JPG o PNG)
          <input type="file" accept="image/jpeg,image/png" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </label>
        <button type="button" className="boton" disabled={guardando} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : 'Guardar firma'}
        </button>
      </section>
    </div>
  )
}
