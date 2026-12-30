import { useCallback, useEffect, useRef, useState } from 'react'
import { datosEtiqueta, tipoPallet } from '../domain/etiquetaPallet'
import type { FilaFlujo } from '../domain/flujo'
import { totalAbierto, type PalletAbierto } from '../domain/palletAbierto'
import { opcionesDuena, type TramoNombre } from '../domain/quienesPallet'
import { cargarAporte, cerrarPalletAbierto, declararPallet } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { useCambios } from '../lib/useRealtime'
import { BotonPallet } from '../ui/BotonPallet'
import { AccionesPallet } from './AccionesPallet'
import { AportesPallet } from './AportesPallet'
import { DuenaPallet } from './DuenaPallet'
import { FormPallet } from './FormPallet'
import { YAhora } from './YAhora'
import { abiertosDe, palletsDe, tramosDe, type Pallet } from './datosPallets'
import { cargarDeclarado } from './datosTanque'
import { guardarEtiquetaPallet } from './etiquetaPallet'
import { useModoPanel } from './modo'

const DECLARABLE = ['activo', 'pausado', 'finalizado']
const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const u = (n: number) => `${n.toLocaleString('es-UY')} u`

type Paso =
  // `preguntar`: hay pallets abiertos y se tocó «Pallet cerrado»: ¿es uno de esos?
  { tipo: 'cerrado' } | { tipo: 'preguntar' } | { tipo: 'agregar' | 'cerrar'; abierto: PalletAbierto | null }

// El único lugar donde se cargan cantidades de un envasado o fraccionado (078): pallets cerrados (039, 075) y
// abiertos, que suman lo que agrega cada operaria hasta que se cierran. Admin y encargada. Sin seguimiento del
// retiro: al declararlo queda retirado (041). `onAccion`: lo que se elige en «¿Y ahora?».
export function PalletsOrden({ fila, habilitado, onAccion }: { fila: FilaFlujo; habilitado: boolean; onAccion?: (a: 'pausar' | 'finalizar') => void }) {
  const modo = useModoPanel()
  const registra = modo.modo === 'encargada' ? modo.encargada.empleado_id : undefined
  const entidad = fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'
  const [pallets, setPallets] = useState<Pallet[]>([])
  const [todosAbiertos, setAbiertos] = useState<PalletAbierto[]>([])
  const [tramos, setTramos] = useState<TramoNombre[]>([])
  const [declarado, setDeclarado] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [paso, setPaso] = useState<Paso | null>(null)
  const [guardado, setGuardado] = useState<string | null>(null)
  // Los ids del envío en curso: se repiten en cada reintento hasta que sale bien, así no se duplica.
  const envio = useRef({ id: '', abierto: '' })

  const cargar = useCallback(() => {
    const falla = (e: unknown) => setError(mensajeError(e).texto)
    palletsDe(entidad, fila.id).then(setPallets, falla)
    abiertosDe(entidad, [fila.id]).then(setAbiertos, falla)
    // sin los tramos el pallet se muestra igual (la base igual decide de quién es o lo pide)
    tramosDe(entidad, fila.id).then(setTramos, () => setTramos([]))
    cargarDeclarado(entidad, fila.id).then((d) => setDeclarado(Object.values(d).reduce((a, n) => a + n, 0)), () => setDeclarado(0))
  }, [entidad, fila.id])
  useEffect(cargar, [cargar])
  useCambios(['pallets', 'pallets_abiertos', 'pallet_aportes', 'participaciones'], cargar)

  const abiertos = todosAbiertos.filter((a) => a.pallet_id === null)
  const opciones = opcionesDuena(tramos)
  const nombres = new Map(tramos.map((t) => [t.empleado_id, t.nombre]))
  const enPallets = pallets.reduce((a, p) => a + p.unidades, 0) + abiertos.reduce((a, p) => a + totalAbierto(p), 0)
  // lo declarado incluye los pallets y lo que se cargó antes de la 078 sin pallet
  const total = Math.max(declarado, enPallets)

  // «Etiqueta»: la reimprime como archivo PDF (sin abrir la vista de impresión). Al declarar no se baja:
  // va sola a Drive, a ETIQUETAS/<día> (052).
  const etiqueta = (p: { numero: number; unidades: number; declarado_at: string }) =>
    void guardarEtiquetaPallet(datosEtiqueta(fila, p)).catch((e: unknown) => setError(mensajeError(e).texto))

  const abrir = (p: Paso) => {
    setError(null)
    setGuardado(null)
    envio.current = { id: crypto.randomUUID(), abierto: ('abierto' in p && p.abierto?.id) || crypto.randomUUID() }
    setPaso(p)
  }

  const falla = (r: { codigo?: string; texto: string }, antes = '') => {
    if (r.codigo === 'NO_AUTORIZADO' && modo.modo === 'encargada') modo.olvidar()
    else setError(antes + r.texto)
    cargar()
    return false
  }
  const listo = (texto: string) => {
    setError(null)
    setPaso(null)
    if (fila.estado === 'activo' && onAccion) setGuardado(texto)
    cargar()
    return true
  }

  // Un reintento con otro número u otra operaria: el primer envío había llegado y es el que quedó.
  const yaEstaba = (r: { unidades: number; empleado: string }, n: number, empleado?: string) => {
    if (r.unidades === n && (!empleado || r.empleado === empleado)) return false
    setPaso(null)
    falla({ texto: `Ya se había guardado con ${u(r.unidades)} de ${nombres.get(r.empleado) ?? 'otra operaria'}: corregilo en la lista.` })
    return true
  }

  const declararCerrado = async (n: number | null, empleado?: string) => {
    const r = await declararPallet({ pallet: envio.current.id, entidad, id: fila.id, unidades: n!, ...(registra && { registra }), ...(empleado && { empleado }) })
    if (r.ok && yaEstaba(r, n!, empleado)) return false
    return r.ok ? listo(`Pallet cerrado: ${u(n!)}.`) : falla(r)
  }

  const agregar = async (n: number, empleado?: string) => {
    const r = await cargarAporte({ ...envio.current, entidad, ordenId: fila.id, unidades: n, ...(empleado && { empleado }), ...(registra && { registra }) })
    return r.ok && yaEstaba(r, n, empleado) ? null : r
  }

  const enviarAbierto = async (p: Extract<Paso, { abierto: PalletAbierto | null }>, n: number | null, empleado?: string) => {
    if (n) {
      const r = await agregar(n, empleado)
      if (!r) return false
      if (!r.ok) return falla(r)
      if (p.tipo === 'agregar') return listo(`Pallet abierto: ${u(r.total)}.`)
    }
    const c = await cerrarPalletAbierto({ id: envio.current.abierto, ...(registra && { registra }) })
    if (c.ok) return listo(`Pallet Nº ${c.numero} cerrado: ${u(c.unidades)}.`)
    // lo agregado ya quedó: se vuelve a la lista para cerrarlo desde ahí
    if (n) setPaso(null)
    return falla(c, n ? 'Lo que se agregó quedó guardado, pero no se pudo cerrar: ' : '')
  }

  // Lo que tiene ahora, aunque agreguen desde otra tablet con el formulario abierto; sin contar este mismo
  // envío si ya había llegado y se está reintentando.
  const tieneAhora = (abierto: PalletAbierto | null) =>
    (todosAbiertos.find((a) => a.id === abierto?.id) ?? abierto)?.aportes.filter((x) => x.id !== envio.current.id).reduce((a, x) => a + x.unidades, 0) ?? 0

  const puedeDeclarar = DECLARABLE.includes(fila.estado)
  if (!puedeDeclarar && pallets.length === 0 && abiertos.length === 0) return null

  const form = {
    totalOrden: total,
    cantidadOrden: fila.cantidad,
    opciones,
    habilitado,
    mayorCerrado: Math.max(0, ...pallets.map((p) => p.unidades)),
    onError: setError,
    onCancelar: () => (setPaso(null), setError(null)),
  }
  const titulo = fila.descripcion ?? [fila.producto, fila.presentacion].filter(Boolean).join(' ')

  return (
    <section className="detalle-seccion pallets-orden" aria-label="Pallets" tabIndex={-1}>
      <h3>
        Pallets
        <span className="pallets-total">{fila.cantidad ? `${total.toLocaleString('es-UY')} de ${u(fila.cantidad)}` : u(total)}</span>
      </h3>
      {puedeDeclarar && paso === null && guardado === null && (
        <div className="pallets-cuadros">
          <BotonPallet
            tipo={tipoPallet(fila.producto_tipo)}
            titulo={titulo}
            onClick={() => abrir({ tipo: abiertos.length > 0 ? 'preguntar' : 'cerrado' })}
            deshabilitado={!habilitado}
          />
          {/* con la orden terminada ya no queda nada a medias */}
          {fila.estado !== 'finalizado' && (
            <BotonPallet
              tipo={tipoPallet(fila.producto_tipo)}
              variante="abierto"
              titulo={abiertos.length > 0 ? 'Empezar otro' : 'Quedó a medias'}
              onClick={() => abrir({ tipo: 'agregar', abierto: null })}
              deshabilitado={!habilitado}
            />
          )}
        </div>
      )}
      {paso?.tipo === 'preguntar' && (
        <div className="pallets-declarar" role="group" aria-label="¿Es uno que estaba abierto?">
          <p className="pallets-queda">{abiertos.length === 1 ? `¿Es el que estaba abierto con ${u(totalAbierto(abiertos[0]))}?` : '¿Es uno de los que estaban abiertos?'}</p>
          <div className="pallets-botones">
            {abiertos.map((a) => (
              <button key={a.id} type="button" className="boton-mini principal" onClick={() => abrir({ tipo: 'cerrar', abierto: a })}>
                {abiertos.length === 1 ? 'Sí, es ese' : `Sí, el de ${u(totalAbierto(a))}`}
              </button>
            ))}
            <button type="button" className="boton-mini" onClick={() => abrir({ tipo: 'cerrado' })}>
              No, es otro
            </button>
            <button type="button" className="boton-mini" onClick={() => setPaso(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {paso?.tipo === 'cerrado' && <FormPallet key="cerrado" tipo="cerrado" {...form} onEnviar={declararCerrado} />}
      {(paso?.tipo === 'agregar' || paso?.tipo === 'cerrar') && (
        <FormPallet
          key={`${paso.tipo}-${paso.abierto?.id ?? 'nuevo'}`}
          tipo={paso.tipo}
          tiene={tieneAhora(paso.abierto)}
          {...form}
          onEnviar={(n, empleado) => enviarAbierto(paso, n, empleado)}
        />
      )}
      {guardado !== null && onAccion && (
        <YAhora texto={guardado} habilitado={habilitado} onSeguir={() => setGuardado(null)} onAccion={(a) => (setGuardado(null), onAccion(a))} />
      )}
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      {(pallets.length > 0 || abiertos.length > 0) && (
        <ul className="pallets-lista">
          {abiertos.map((a) => (
            <li key={a.id} className="es-abierto">
              <span className="pallets-dato">{`Abierto · ${u(totalAbierto(a))}`}</span>
              <AportesPallet pallet={a} nombres={nombres} habilitado={habilitado} onCambio={cargar} onError={setError} />
              {puedeDeclarar && paso === null && guardado === null && (
                <span className="pallets-acciones">
                  <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => abrir({ tipo: 'agregar', abierto: a })}>
                    Agregar
                  </button>
                  <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => abrir({ tipo: 'cerrar', abierto: a })}>
                    Cerrar pallet
                  </button>
                </span>
              )}
            </li>
          ))}
          {pallets.map((p) => {
            const de = todosAbiertos.find((a) => a.pallet_id === p.id)
            return (
              <li key={p.id}>
                <span className="pallets-dato">{`Nº ${p.numero} · ${u(p.unidades)}`}</span>
                <span className="apagado">{`Declarado ${hora(p.declarado_at)}`}</span>
                {de ? (
                  <AportesPallet pallet={de} nombres={nombres} habilitado={habilitado} onCambio={cargar} onError={setError} />
                ) : (
                  <DuenaPallet pallet={p} tramos={tramos} habilitado={habilitado} onCambio={cargar} onError={setError} />
                )}
                <span className="pallets-acciones">
                  <AccionesPallet pallet={p} deAportes={!!de} habilitado={habilitado} onCambio={cargar} onError={setError} />
                  <button type="button" className="boton-mini" onClick={() => etiqueta(p)}>
                    Etiqueta
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
