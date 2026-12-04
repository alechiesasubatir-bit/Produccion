import { useCallback, useEffect, useMemo, useState } from 'react'
import { ROLES_PERSONA, type RolPersona } from '../../domain/roles'
import { mensajeError } from '../../lib/errores'
import { useEnLinea } from '../../lib/useEnLinea'
import {
  altaOperaria,
  cambiarActiva,
  cambiarRol,
  editarOperaria,
  listarFuncionarios,
  listarOperarias,
  quitarOperaria,
  type Funcionario,
  type OperariaConfig,
} from './datosPersonas'

const HEX = /^#[0-9a-fA-F]{6}$/
const COLORES = ['#db2777', '#0284c7', '#16a34a', '#ea580c', '#7c3aed', '#0d9488']

export function Operarias() {
  const enLinea = useEnLinea()
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [operarias, setOperarias] = useState<OperariaConfig[]>([])
  const [aviso, setAviso] = useState<string | null>(null)
  const [agregando, setAgregando] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [sector, setSector] = useState('Producción')
  const [elegida, setElegida] = useState<Funcionario | null>(null)
  const [categoria, setCategoria] = useState('')
  const [color, setColor] = useState(COLORES[0])
  const [rol, setRol] = useState<RolPersona>('operaria')
  const [errores, setErrores] = useState<Record<string, string>>({})
  // edición de una fila (categoría y color; rol y activa se cambian directo en la tabla)
  const [editando, setEditando] = useState<string | null>(null)
  const [edCategoria, setEdCategoria] = useState('')
  const [edColor, setEdColor] = useState('')
  const [edError, setEdError] = useState<string | null>(null)
  const [quitando, setQuitando] = useState<string | null>(null)

  const cargar = useCallback(() => {
    Promise.all([listarFuncionarios(), listarOperarias()]).then(
      ([f, o]) => {
        setFuncionarios(f)
        setOperarias(o)
      },
      (e: unknown) => setAviso(mensajeError(e).texto),
    )
  }, [])
  useEffect(cargar, [cargar])

  const porId = useMemo(() => new Map(funcionarios.map((f) => [f.id, f])), [funcionarios])
  const yaSon = useMemo(() => new Set(operarias.map((o) => o.empleado_id)), [operarias])
  const sectores = useMemo(() => [...new Set(funcionarios.map((f) => f.sector))].sort(), [funcionarios])
  const candidatas = funcionarios.filter(
    (f) =>
      !yaSon.has(f.id) &&
      (sector === '' || f.sector === sector) &&
      f.nombre.toLowerCase().includes(busqueda.trim().toLowerCase()),
  )
  const filas = operarias
    .map((o) => ({ ...o, nombre: porId.get(o.empleado_id)?.nombre ?? 'Persona dada de baja' }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))

  const cancelarAlta = () => {
    setAgregando(false)
    setElegida(null)
    setCategoria('')
    setRol('operaria')
    setErrores({})
  }

  const darDeAlta = async () => {
    if (!elegida) return
    const e: Record<string, string> = {}
    if (!HEX.test(color)) e.color = 'Color inválido.'
    setErrores(e)
    if (Object.keys(e).length) return
    const r = await altaOperaria({ empleado_id: elegida.id, categoria: categoria.trim(), color_avatar: color, rol })
    if (r.error) {
      setAviso(mensajeError(r.error).texto)
      cargar()
      return
    }
    setAviso(null)
    cancelarAlta()
    cargar()
  }

  const empezarEdicion = (o: OperariaConfig) => {
    setQuitando(null)
    setEditando(o.empleado_id)
    setEdCategoria(o.categoria ?? '')
    setEdColor(o.color_avatar ?? COLORES[0])
    setEdError(null)
  }

  const guardarEdicion = async (empleadoId: string) => {
    if (!HEX.test(edColor.trim())) {
      setEdError('Color inválido.')
      return
    }
    const r = await editarOperaria(empleadoId, { categoria: edCategoria.trim() || null, color_avatar: edColor.trim() })
    if (r.error) {
      setAviso(mensajeError(r.error).texto)
      return
    }
    setAviso(null)
    setEditando(null)
    cargar()
  }

  const quitar = async (empleadoId: string, nombre: string) => {
    const r = await quitarOperaria(empleadoId)
    setQuitando(null)
    if (r.error) {
      const fk = (r.error as { code?: unknown }).code === '23503'
      setAviso(
        fk
          ? `${nombre} tiene trabajos en el historial: no se puede quitar sin perder su nombre ahí. Desactivala para que no aparezca en la tablet.`
          : mensajeError(r.error).texto,
      )
      cargar()
      return
    }
    setAviso(null)
    cargar()
  }

  return (
    <div className="operarias-config">
      <div className="editor-barra">
        <button type="button" className="boton" onClick={() => setAgregando(true)} disabled={!enLinea || agregando}>
          + Agregar operaria
        </button>
      </div>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}

      {agregando && (
        <section className="alta-operaria" aria-label="Agregar operaria">
          {!elegida ? (
            <>
              <div className="formulario">
                <div className="campo">
                  <label htmlFor="op-buscar">Buscar persona</label>
                  <input id="op-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                </div>
                <div className="campo">
                  <label htmlFor="op-sector">Sector</label>
                  <select id="op-sector" value={sector} onChange={(e) => setSector(e.target.value)}>
                    <option value="">Todos</option>
                    {sectores.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <ul className="candidatas" aria-label="Personas disponibles">
                {candidatas.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="boton-mini" onClick={() => setElegida(f)}>
                      {f.nombre} <span className="apagado">· {f.sector}</span>
                    </button>
                  </li>
                ))}
                {candidatas.length === 0 && <li className="vacio">No hay personas para agregar con ese filtro.</li>}
              </ul>
              <button type="button" className="boton boton-sec" onClick={cancelarAlta}>
                Cancelar
              </button>
            </>
          ) : (
            <form
              className="formulario"
              onSubmit={(e) => {
                e.preventDefault()
                void darDeAlta()
              }}
            >
              <p className="alta-nombre">{elegida.nombre}</p>
              <div className="campo">
                <label htmlFor="op-cat">Categoría</label>
                <input id="op-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)} />
              </div>
              <div className="campo">
                <label htmlFor="op-rol">Rol</label>
                <select id="op-rol" value={rol} onChange={(e) => setRol(e.target.value as RolPersona)}>
                  {ROLES_PERSONA.map((r) => (
                    <option key={r.valor} value={r.valor}>
                      {r.texto}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="op-color">Color</label>
                <input id="op-color" className="mono" value={color} onChange={(e) => setColor(e.target.value)} />
                {errores.color && <span className="campo-error">{errores.color}</span>}
              </div>
              <footer className="modal-pie">
                <button type="button" className="boton boton-sec" onClick={cancelarAlta}>
                  Cancelar
                </button>
                <button type="submit" className="boton" disabled={!enLinea}>
                  Dar de alta
                </button>
              </footer>
            </form>
          )}
        </section>
      )}

      <table className="tabla">
        <thead>
          <tr>
            <th scope="col">Nombre</th>
            <th scope="col">Categoría</th>
            <th scope="col">Rol</th>
            <th scope="col">Color</th>
            <th scope="col">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((o) => {
            const enEdicion = editando === o.empleado_id
            return (
              <tr key={o.empleado_id} className={enEdicion ? 'fila-edicion' : o.activo ? '' : 'inactiva'}>
                <td>{o.nombre}</td>
                <td>
                  {enEdicion ? (
                    <input aria-label={`Categoría de ${o.nombre}`} value={edCategoria} onChange={(e) => setEdCategoria(e.target.value)} />
                  ) : (
                    (o.categoria ?? '—')
                  )}
                </td>
                <td>
                  <select
                    aria-label={`Rol de ${o.nombre}`}
                    value={o.rol}
                    disabled={!enLinea}
                    onChange={async (e) => {
                      const r = await cambiarRol(o.empleado_id, e.target.value as RolPersona)
                      setAviso(r.error ? mensajeError(r.error).texto : null)
                      cargar()
                    }}
                  >
                    {ROLES_PERSONA.map((r) => (
                      <option key={r.valor} value={r.valor}>
                        {r.texto}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {enEdicion ? (
                    <span className="campo-color">
                      <input
                        type="color"
                        aria-label={`Elegir color de ${o.nombre}`}
                        value={HEX.test(edColor.trim()) ? edColor.trim() : '#000000'}
                        onChange={(e) => setEdColor(e.target.value)}
                      />
                      <input
                        aria-label={`Color de ${o.nombre}`}
                        className="mono"
                        size={8}
                        value={edColor}
                        onChange={(e) => setEdColor(e.target.value)}
                      />
                      {edError && <span className="campo-error">{edError}</span>}
                    </span>
                  ) : (
                    <span className="muestra-color">
                      <i style={{ background: o.color_avatar ?? 'transparent' }} aria-hidden="true" />
                      <span className="mono">{o.color_avatar ?? '—'}</span>
                    </span>
                  )}
                </td>
                <td className="celda-acciones">
                  {enEdicion ? (
                    <>
                      <button type="button" className="boton-mini" disabled={!enLinea} onClick={() => void guardarEdicion(o.empleado_id)}>
                        Guardar
                      </button>
                      <button type="button" className="boton-mini" onClick={() => setEditando(null)}>
                        Cancelar
                      </button>
                    </>
                  ) : quitando === o.empleado_id ? (
                    <>
                      <span className="apagado">¿Quitar a {o.nombre}?</span>
                      <button type="button" className="boton-mini" disabled={!enLinea} onClick={() => void quitar(o.empleado_id, o.nombre)}>
                        Sí, quitar
                      </button>
                      <button type="button" className="boton-mini" onClick={() => setQuitando(null)}>
                        No
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="boton-mini" disabled={!enLinea} onClick={() => empezarEdicion(o)}>
                        Editar
                      </button>
                      <button
                        type="button"
                        className="boton-mini"
                        disabled={!enLinea}
                        onClick={async () => {
                          const r = await cambiarActiva(o.empleado_id, !o.activo)
                          setAviso(r.error ? mensajeError(r.error).texto : null)
                          cargar()
                        }}
                      >
                        {o.activo ? 'Desactivar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        className="boton-mini"
                        disabled={!enLinea}
                        onClick={() => {
                          setEditando(null)
                          setQuitando(o.empleado_id)
                        }}
                      >
                        Quitar
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
