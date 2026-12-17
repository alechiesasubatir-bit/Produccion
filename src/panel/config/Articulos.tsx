import { useCallback, useEffect, useMemo, useState } from 'react'
import { normalizar } from '../../domain/historial'
import type { Articulo, Consumible } from '../../domain/sobranteMerma'
import { guardarArticulo } from '../../lib/acciones'
import { mensajeError } from '../../lib/errores'
import { presentacionDe } from '../../domain/envasadoPdf'
import { codigosConConsumibles, consumiblesDe, listarArticulos, listarPresentaciones, type PresentacionCargada } from '../datosArticulos'
import { FormConsumibles } from '../FormConsumibles'
import { useModoPanel } from '../modo'

type Ficha = { codigo: string; descripcion: string; productoBase: string; presentacion: string; contenido: string; activo: boolean }
const LIMITE = 200
const aTexto = (n: number | null) => (n == null ? '' : String(n).replace('.', ','))
const clave = (s: string) => s.toLowerCase().replace(/\s+/g, '')

// Las presentaciones cargadas, con la que se deduce de la descripción primero (si hay una que coincida).
function opcionesPara(descripcion: string, presentaciones: PresentacionCargada[]) {
  const deducida = presentacionDe(descripcion)
  const sugerida = deducida ? presentaciones.find((p) => clave(p.nombre) === clave(deducida)) : undefined
  return { sugerida, resto: presentaciones.filter((p) => p !== sugerida) }
}

// Artículos del sistema de stock (042): código, descripción, presentación y sus consumibles por unidad.
// Se importaron del Excel; acá se corrigen la presentación o el producto base y se cargan los consumibles.
export function Articulos() {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const [articulos, setArticulos] = useState<Articulo[]>([])
  const [con, setCon] = useState<Set<string>>(new Set())
  const [presentaciones, setPresentaciones] = useState<PresentacionCargada[]>([])
  const [todo, setTodo] = useState(false)
  const [texto, setTexto] = useState('')
  const [sinConsumibles, setSinConsumibles] = useState(false)
  const [sinPresentacion, setSinPresentacion] = useState(false)
  const [elegido, setElegido] = useState<{ ficha: Ficha; consumibles: Consumible[] } | null>(null)
  const [nuevo, setNuevo] = useState<{ codigo: string; descripcion: string } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [nota, setNota] = useState<string | null>(null)

  const cargar = useCallback(() => {
    Promise.all([listarArticulos(), codigosConConsumibles()]).then(
      ([a, c]) => (setArticulos(a), setCon(c)),
      (e: unknown) => setAviso(mensajeError(e).texto),
    )
  }, [])
  useEffect(cargar, [cargar])
  useEffect(() => {
    listarPresentaciones().then(setPresentaciones, (e: unknown) => setAviso(mensajeError(e).texto))
  }, [])

  // Desde el listado: elegir la presentación de un artículo que no la tiene la guarda con su contenido.
  async function elegirPresentacion(a: Articulo, nombre: string) {
    const p = presentaciones.find((x) => x.nombre === nombre)
    if (!p) return
    const r = await guardarArticulo({
      codigo: a.codigo,
      descripcion: a.descripcion,
      presentacion: p.nombre,
      contenido: p.litros_equiv,
      productoBase: a.producto_base,
      activo: a.activo,
      ...(registra && { registra }),
    })
    if (!r.ok) return setAviso(r.texto)
    setAviso(null)
    setNota(`${a.descripcion}: presentación ${p.nombre} guardada.`)
    cargar()
  }

  const visibles = useMemo(() => {
    const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
    return articulos.filter(
      (a) =>
        (!sinConsumibles || !con.has(a.codigo)) &&
        (!sinPresentacion || a.presentacion === null) &&
        palabras.every((p) => `${normalizar(a.codigo)} ${normalizar(a.descripcion)}`.includes(p)),
    )
  }, [articulos, con, texto, sinConsumibles, sinPresentacion])

  async function abrir(a: Articulo) {
    setNuevo(null)
    setAviso(null)
    setNota(null)
    try {
      const consumibles = await consumiblesDe(a.codigo)
      setElegido({
        ficha: {
          codigo: a.codigo,
          descripcion: a.descripcion,
          productoBase: a.producto_base ?? '',
          presentacion: a.presentacion ?? '',
          contenido: aTexto(a.contenido),
          activo: a.activo,
        },
        consumibles,
      })
    } catch (e) {
      setAviso(mensajeError(e).texto)
    }
  }

  async function guardarFicha(f: Ficha) {
    const c = f.contenido.trim().replace(',', '.')
    if (c && !(/^\d+(\.\d+)?$/.test(c) && Number(c) > 0)) return setAviso('Escribí el contenido como un número mayor que 0 (litros o kilos).')
    if (!f.descripcion.trim()) return setAviso('La descripción no puede quedar vacía.')
    const r = await guardarArticulo({
      codigo: f.codigo,
      descripcion: f.descripcion.trim(),
      presentacion: f.presentacion.trim() || null,
      contenido: c ? Number(c) : null,
      productoBase: f.productoBase.trim() || null,
      activo: f.activo,
      ...(registra && { registra }),
    })
    if (!r.ok) return setAviso(r.texto)
    setAviso(null)
    setNota('Artículo guardado.')
    cargar()
  }

  async function crear() {
    if (!nuevo?.codigo.trim() || !nuevo.descripcion.trim()) return setAviso('Escribí el código y la descripción.')
    if (articulos.some((a) => a.codigo === nuevo.codigo.trim())) return setAviso('Ya hay un artículo con ese código.')
    const r = await guardarArticulo({
      codigo: nuevo.codigo.trim(),
      descripcion: nuevo.descripcion.trim(),
      presentacion: null,
      contenido: null,
      productoBase: null,
      activo: true,
      ...(registra && { registra }),
    })
    if (!r.ok) return setAviso(r.texto)
    setAviso(null)
    setNuevo(null)
    setNota('Artículo creado: la presentación y el producto se dedujeron de la descripción.')
    cargar()
  }

  const ficha = elegido?.ficha
  const cambiar = (campo: keyof Ficha, v: string | boolean) => setElegido((e) => (e ? { ...e, ficha: { ...e.ficha, [campo]: v } } : e))

  return (
    <div className="articulos-config">
      <p className="ayuda">
        Artículos del sistema de stock. La presentación y el producto se deducen de la descripción; corregilos si hace falta. Los
        consumibles por unidad se usan para el sobrante y la merma.
      </p>
      <div className="articulos-filtros">
        <input type="search" aria-label="Buscar artículo" placeholder="Código o descripción" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <label>
          <input type="checkbox" checked={sinConsumibles} onChange={(e) => setSinConsumibles(e.target.checked)} /> Sin consumibles
        </label>
        <label>
          <input type="checkbox" checked={sinPresentacion} onChange={(e) => setSinPresentacion(e.target.checked)} /> Sin presentación
        </label>
        <button type="button" className="boton-mini" onClick={() => (setNuevo({ codigo: '', descripcion: '' }), setElegido(null))}>
          Nuevo artículo
        </button>
      </div>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      {nota && <p className="fc-hecho">{nota}</p>}

      {nuevo && (
        <section className="articulo-ficha" aria-label="Nuevo artículo">
          <label>
            Código
            <input value={nuevo.codigo} onChange={(e) => setNuevo({ ...nuevo, codigo: e.target.value })} />
          </label>
          <label>
            Descripción
            <input value={nuevo.descripcion} onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })} />
          </label>
          <div className="csm-acciones">
            <button type="button" className="boton-mini" onClick={() => setNuevo(null)}>
              Cancelar
            </button>
            <button type="button" className="boton-mini principal" onClick={() => void crear()}>
              Crear artículo
            </button>
          </div>
        </section>
      )}

      {ficha && elegido && (
        <section className="articulo-ficha" aria-label={`Artículo ${ficha.codigo}`}>
          <h3>{`${ficha.codigo} · ${ficha.descripcion}`}</h3>
          <label>
            Descripción
            <input value={ficha.descripcion} onChange={(e) => cambiar('descripcion', e.target.value)} />
          </label>
          <label>
            Producto base
            <input value={ficha.productoBase} onChange={(e) => cambiar('productoBase', e.target.value)} />
          </label>
          <label>
            Presentación
            <input value={ficha.presentacion} onChange={(e) => cambiar('presentacion', e.target.value)} />
          </label>
          <label>
            Contenido (L o kg)
            <input inputMode="decimal" value={ficha.contenido} onChange={(e) => cambiar('contenido', e.target.value)} />
          </label>
          <label className="articulo-activo">
            <input type="checkbox" checked={ficha.activo} onChange={(e) => cambiar('activo', e.target.checked)} /> Activo
          </label>
          <div className="csm-acciones">
            <button type="button" className="boton-mini" onClick={() => setElegido(null)}>
              Cerrar
            </button>
            <button type="button" className="boton-mini principal" onClick={() => void guardarFicha(ficha)}>
              Guardar artículo
            </button>
          </div>
          <FormConsumibles
            key={ficha.codigo}
            articulo={{ codigo: ficha.codigo, descripcion: ficha.descripcion, producto_base: null, presentacion: null, contenido: null, activo: true }}
            inicial={elegido.consumibles}
            registra={registra}
            onGuardado={() => cargar()}
            onCancelar={() => setElegido(null)}
          />
        </section>
      )}

      <table className="tabla">
        <thead>
          <tr>
            <th>Código</th>
            <th>Artículo</th>
            <th>Presentación</th>
            <th>Consumibles</th>
          </tr>
        </thead>
        <tbody>
          {(todo ? visibles : visibles.slice(0, LIMITE)).map((a) => (
            <tr key={a.codigo} className={a.activo ? undefined : 'apagado'}>
              <td>{a.codigo}</td>
              <td>
                <button type="button" className="enlace" onClick={() => void abrir(a)}>
                  {a.descripcion}
                </button>
              </td>
              <td>
                {a.presentacion ??
                  (() => {
                    const { sugerida, resto } = opcionesPara(a.descripcion, presentaciones)
                    return (
                      <select
                        className="articulo-elegir-pres"
                        aria-label={`Presentación de ${a.descripcion}`}
                        value=""
                        onChange={(e) => void elegirPresentacion(a, e.target.value)}
                      >
                        <option value="">— Elegir —</option>
                        {sugerida && <option value={sugerida.nombre}>{`${sugerida.nombre} (sugerida)`}</option>}
                        {resto.map((p) => (
                          <option key={p.nombre} value={p.nombre}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                    )
                  })()}
              </td>
              <td>{con.has(a.codigo) ? 'Sí' : <span className="apagado">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {visibles.length > LIMITE && !todo && (
        <p className="apagado">
          {`Mostrando ${LIMITE} de ${visibles.length}: buscá para acotar o `}
          <button type="button" className="enlace" onClick={() => setTodo(true)}>
            mostrar todo
          </button>
          .
        </p>
      )}
    </div>
  )
}
