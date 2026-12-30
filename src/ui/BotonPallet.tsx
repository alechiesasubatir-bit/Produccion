import './BotonPallet.css'

// «Pallet cerrado» y «Pallet abierto» (078; antes «Pallet disponible», 039, opción C): el pallet ya armado da un saltito cada tanto, con un globo naranja.
// Bidones para líquidos; cajas para polvo o productos que se cuentan. Con «reducir movimiento», quieto.
function Pallet({ tipo, estatico, abierto }: { tipo: 'bidones' | 'cajas'; estatico: boolean; abierto: boolean }) {
  return (
    <svg className={`bp-svg${estatico ? ' bp-estatico' : ''}`} viewBox="0 0 64 56" aria-hidden="true" data-carga={tipo}>
      <rect x="4" y="46" width="56" height="4" rx="1" className="bp-madera" />
      <rect x="8" y="50" width="6" height="5" className="bp-taco" />
      <rect x="29" y="50" width="6" height="5" className="bp-taco" />
      <rect x="50" y="50" width="6" height="5" className="bp-taco" />
      {tipo === 'bidones' ? (
        <>
          <rect x="7" y="30" width="14" height="16" rx="3" className="bp-bidon" />
          <rect x="25" y="30" width="14" height="16" rx="3" className="bp-bidon" />
          <rect x="43" y="30" width="14" height="16" rx="3" className={abierto ? 'bp-hueco' : 'bp-bidon'} />
          <rect x="16" y="13" width="14" height="16" rx="3" className={abierto ? 'bp-hueco' : 'bp-bidon bp-claro'} />
          <rect x="34" y="13" width="14" height="16" rx="3" className={abierto ? 'bp-hueco' : 'bp-bidon bp-claro'} />
          <rect className="bp-brillo" x="17" y="15" width="3" height="12" rx="1" />
        </>
      ) : (
        <>
          <rect x="6" y="31" width="16" height="15" className="bp-caja" />
          <rect x="24" y="31" width="16" height="15" className="bp-caja" />
          <rect x="42" y="31" width="16" height="15" className={abierto ? 'bp-hueco' : 'bp-caja'} />
          <rect x="15" y="16" width="16" height="15" className={abierto ? 'bp-hueco' : 'bp-caja bp-claro'} />
          <rect x="33" y="16" width="16" height="15" className={abierto ? 'bp-hueco' : 'bp-caja bp-claro'} />
        </>
      )}
      {!estatico && (
        <>
          <circle className="bp-globo" cx="56" cy="8" r="8" />
          <text x="56" y="11" textAnchor="middle" className="bp-globo-texto">
            !
          </text>
        </>
      )}
    </svg>
  )
}

export function BotonPallet({
  tipo,
  titulo,
  unidades,
  onClick,
  chico = false,
  deshabilitado = false,
  estatico = false,
  variante = 'cerrado',
  etiqueta,
}: {
  tipo: 'bidones' | 'cajas'
  /** «Pallet cerrado» o «Pallet abierto» (con lugares vacíos y sin globo). */
  variante?: 'cerrado' | 'abierto'
  /** Debajo del nombre (p. ej. el producto). */
  titulo?: string
  /** Unidades pendientes (indicador en las tarjetas). */
  unidades?: number
  /** Sin onClick es un indicador, no un botón. */
  onClick?: () => void
  chico?: boolean
  deshabilitado?: boolean
  /** Sin globo ni salto: el botón para declarar, que no tiene que parecer un aviso de pendientes. */
  estatico?: boolean
  /** Nombre accesible (p. ej. «Declarar pallet de …»). */
  etiqueta?: string
}) {
  const nombre = variante === 'abierto' ? 'Pallet abierto' : 'Pallet cerrado'
  const cuerpo = (
    <>
      <Pallet tipo={tipo} estatico={estatico || variante === 'abierto'} abierto={variante === 'abierto'} />
      {chico ? (
        unidades !== undefined && (
          <>
            {!onClick && <span className="sr-only">Pallets pendientes: </span>}
            <span className="bp-unidades">{`${unidades.toLocaleString('es-UY')} u`}</span>
          </>
        )
      ) : (
        <span className="bp-texto">
          {nombre}
          {titulo && <small>{titulo}</small>}
        </span>
      )}
    </>
  )
  const clase = `boton-pallet${chico ? ' bp-chico' : ''}`
  return onClick ? (
    <button type="button" className={clase} onClick={onClick} disabled={deshabilitado} aria-label={etiqueta ?? (chico ? nombre : undefined)}>
      {cuerpo}
    </button>
  ) : (
    <span className={clase} title={nombre}>
      {cuerpo}
    </span>
  )
}
