import { useEffect, useMemo, useState } from 'react'
import { mensajeError } from '../../lib/errores'
import { modoDemo } from '../../lib/modoDemo'
import { useCambios } from '../../lib/useRealtime'
import { armarComprobante, urlDePdf } from '../comprobante/armarComprobante'
import { listarComprobantes, nombreArchivo, type FilaComprobante } from '../comprobante/datosComprobante'
import { claveFinal, estadosDrive, reintentar, type EstadoDrive } from '../drive/datosDrive'
import { VistaComprobante } from './VistaComprobante'

const fecha = (ymd: string) => ymd.split('-').reverse().join('/')

// En la tablet no hay hover: el error va corto a la vista y entero en el title.
const corto = (t: string) => (t.length > 60 ? `${t.slice(0, 60)}…` : t)

function celdaDrive(
  f: FilaComprobante,
  e: EstadoDrive | undefined,
  k: string,
  reintentarEnvio: (e: EstadoDrive, k: string) => Promise<void>,
) {
  if (!e) return '—'
  if (e.pendiente && e.ultimo_error) {
    return (
      <>
        <span className="drive-estado error" title={e.ultimo_error}>
          Error: {corto(e.ultimo_error)}
        </span>{' '}
        <button
          type="button"
          className="boton-mini"
          aria-label={`Reintentar subida a Drive de ${f.tipo} ${f.lote ?? ''}`.trim()}
          onClick={() => void reintentarEnvio(e, k)}
        >
          Reintentar
        </button>
      </>
    )
  }
  if (e.pendiente) return <span className="drive-estado">Pendiente</span>
  // Solo links https (la url viene de la cola; nunca un javascript: u otro esquema).
  if (e.drive_url?.startsWith('https://')) {
    return (
      <a className="drive-estado subido" href={e.drive_url} target="_blank" rel="noopener noreferrer">
        En Drive
      </a>
    )
  }
  return '—'
}

// Historial → «Comprobante de Producción» (034): un renglón por PDF cargado (o por orden sin PDF).
export function Comprobantes({ rango, texto }: { rango: { desde: string; hasta: string }; texto: string }) {
  const [filas, setFilas] = useState<FilaComprobante[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [viendo, setViendo] = useState<FilaComprobante | null>(null)
  const [bajando, setBajando] = useState<string | null>(null)
  const [estados, setEstados] = useState<Map<string, EstadoDrive>>(new Map())
  const [tic, setTic] = useState(0)

  useCambios(['drive_envios'], () => setTic((n) => n + 1))

  // Estado en Drive de cada comprobante final; si falla, la columna queda en «—» sin romper la tabla.
  useEffect(() => {
    if (modoDemo || !filas?.length) return
    let vigente = true
    estadosDrive(filas.map((f) => claveFinal(f.ref))).then(
      (e) => vigente && setEstados(e),
      () => vigente && setEstados(new Map()),
    )
    return () => {
      vigente = false
    }
  }, [filas, tic])

  const reintentarEnvio = async (e: EstadoDrive, k: string) => {
    try {
      await reintentar(e.id)
      setEstados((prev) => new Map(prev).set(k, { ...e, pendiente: true, ultimo_error: null }))
    } catch (err) {
      setError(mensajeError(err).texto)
    }
  }

  useEffect(() => {
    let vigente = true
    setFilas(null)
    listarComprobantes(rango.desde, rango.hasta).then(
      (f) => {
        if (!vigente) return
        setFilas(f)
        setError(null)
      },
      (e: unknown) => vigente && setError(mensajeError(e).texto),
    )
    return () => {
      vigente = false
    }
  }, [rango.desde, rango.hasta])

  const visibles = useMemo(() => {
    const q = texto.trim().toLowerCase()
    return (filas ?? []).filter((f) => !q || `${f.lote ?? ''} ${f.productos}`.toLowerCase().includes(q))
  }, [filas, texto])

  const clave = (f: FilaComprobante) => JSON.stringify(f.ref)
  const descargar = async (f: FilaComprobante) => {
    setBajando(clave(f))
    try {
      const { bytes } = await armarComprobante(f.ref)
      const url = urlDePdf(bytes)
      const a = document.createElement('a')
      a.href = url
      a.download = nombreArchivo(f)
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(mensajeError(e).texto)
    } finally {
      setBajando(null)
    }
  }

  return (
    <div className="tabla-scroll">
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <table className="tabla tabla-densa">
        <thead>
          <tr>
            {['Fecha', 'Tipo', 'Lote', 'Productos', 'Estado', 'Drive', 'Cargado por'].map((t) => (
              <th key={t} scope="col" className="th-plano">
                {t}
              </th>
            ))}
            <th scope="col" className="th-plano">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visibles.map((f) => (
            <tr key={clave(f)}>
              <td>{fecha(f.fecha)}</td>
              <td>{f.tipo}</td>
              <td className="mono">{f.lote ?? '—'}</td>
              <td>{f.productos || '—'}</td>
              <td>
                <span className={`comprobante-estado${f.terminadas === f.total ? ' completo' : ''}`}>
                  {f.terminadas === f.total ? 'Completo' : `En curso · ${f.terminadas} de ${f.total}`}
                </span>
              </td>
              <td data-testid="drive-estado">{celdaDrive(f, estados.get(claveFinal(f.ref)), claveFinal(f.ref), reintentarEnvio)}</td>
              <td>{f.cargadoPor ?? (f.ref && 'documentoId' in f.ref ? '—' : 'A mano')}</td>
              <td className="comprobante-acciones">
                <button type="button" className="boton-mini" onClick={() => setViendo(f)}>
                  Ver
                </button>
                <button type="button" className="boton-mini" disabled={bajando === clave(f)} onClick={() => void descargar(f)}>
                  Descargar
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {filas !== null && visibles.length === 0 && <p className="vacio">No hay comprobantes en este rango.</p>}
      {viendo && <VistaComprobante refComprobante={viendo.ref} nombre={nombreArchivo(viendo)} onCerrar={() => setViendo(null)} />}
    </div>
  )
}
