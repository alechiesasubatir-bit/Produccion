import { useCallback, useEffect, useState } from 'react'
import type { FilaFlujo } from '../domain/flujo'
import type { RenglonSM } from '../domain/sobranteMerma'
import { borrarSobranteMerma, editarSobranteMerma } from '../lib/acciones'
import { mensajeError } from '../lib/errores'
import { renglonesDe } from './datosArticulos'
import { useModoPanel } from './modo'

const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const dia = (iso: string) => new Date(iso).toLocaleDateString('es-UY', { timeZone: 'America/Montevideo', day: '2-digit', month: '2-digit' })
const entero = (t: string): number | null => (/^\d+$/.test(t.trim()) && Number(t) > 0 && Number(t) <= 2_147_483_647 ? Number(t) : null)

// Sobrante y merma ya cargados en un envasado o fraccionado (042), al lado de Pallets; solo el admin corrige o
// borra renglones. No hay botón para cargar: confundía con la orden en marcha. Se cargan al finalizar, cuando la
// base pide la diferencia con el PDF (045, SobranteAlFinalizar).
export function SobranteMermaOrden({ fila, habilitado }: { fila: FilaFlujo; habilitado: boolean }) {
  const modo = useModoPanel()
  const esAdmin = modo.modo === 'admin'
  const entidad = fila.entidad === 'fraccionado' ? 'fraccionado' : 'envasado'
  const [renglones, setRenglones] = useState<RenglonSM[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [nuevas, setNuevas] = useState('')
  const [borrando, setBorrando] = useState<string | null>(null)

  const cargar = useCallback(() => {
    renglonesDe(entidad, fila.id).then(setRenglones, (e: unknown) => setError(mensajeError(e).texto))
  }, [entidad, fila.id])
  useEffect(cargar, [cargar])

  async function guardarEdicion(s: RenglonSM) {
    const n = entero(nuevas)
    if (!n) return setError('Escribí las unidades (un número entero mayor que 0).')
    const r = await editarSobranteMerma({ id: s.id, unidades: n })
    if (!r.ok) return setError(r.texto)
    setError(null)
    setEditando(null)
    cargar()
  }

  async function borrar(s: RenglonSM) {
    const r = await borrarSobranteMerma(s.id)
    setBorrando(null)
    if (!r.ok) return setError(r.texto)
    setError(null)
    cargar()
  }

  // en cola o cancelada no puede haber renglones: ahí un error de lectura no aporta nada
  const puedeTener = ['activo', 'pausado', 'finalizado'].includes(fila.estado)
  if (renglones.length === 0 && !(error && puedeTener)) return null

  return (
    <section className="detalle-seccion sm-orden" aria-label="Sobrante y merma">
      <h3>Sobrante y merma</h3>
      {error && (
        <p className="aviso-panel" role="alert">
          {error}
        </p>
      )}
      <ul className="pallets-lista sm-lista">
        {renglones.map((s) => (
          <li key={s.id}>
            <span className="pallets-dato">
              <span className={`sm-tipo sm-${s.tipo}`}>{s.tipo === 'sobrante' ? 'Sobrante' : 'Merma'}</span>
              {` ${s.articulo_codigo} · ${s.descripcion} · ${s.unidades.toLocaleString('es-UY')} u`}
            </span>
            <span className="apagado">{hora(s.cargado_at)}</span>
            {s.consumibles === null && <span className="sm-falta">Falta consumible</span>}
            {s.declaracion_id ? (
              <span className="sm-declarado">
                {s.declarado_at ? `Declarado a Macrosoft el ${dia(s.declarado_at)}` : 'Declarado a Macrosoft'}
              </span>
            ) : esAdmin && (
              <span className="pallets-acciones">
                {editando === s.id ? (
                  <>
                    <input
                      className="pallets-editar"
                      aria-label={`Unidades del renglón ${s.articulo_codigo}`}
                      inputMode="numeric"
                      value={nuevas}
                      onChange={(e) => setNuevas(e.target.value)}
                    />
                    <button type="button" className="boton-mini principal" disabled={!habilitado} onClick={() => void guardarEdicion(s)}>
                      Guardar corrección
                    </button>
                  </>
                ) : (
                  <button type="button" className="boton-mini" onClick={() => (setEditando(s.id), setNuevas(String(s.unidades)))}>
                    Corregir
                  </button>
                )}
                {borrando === s.id ? (
                  <button type="button" className="boton-mini" disabled={!habilitado} onClick={() => void borrar(s)}>
                    Sí, borrar
                  </button>
                ) : (
                  <button type="button" className="boton-mini" onClick={() => setBorrando(s.id)}>
                    Borrar
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
