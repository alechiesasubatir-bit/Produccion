import { useEffect, useRef, useState } from 'react'
import { varianteEstado } from './estados'
import { useCambio } from './useCambio'

// `clave` (entidad-id de la orden): recuerda el estado aunque la tarjeta cambie de columna y se vuelva a montar.
export function Chip({ estado, clave }: { estado: string; clave?: string }) {
  const v = varianteEstado(estado)
  // al cambiar de estado en vivo el chip se vuelve a montar con `salto` (en la primera carga no salta)
  const cambios = useCambio(estado, clave)
  // cuando termina el salto se saca la clase: así no se repite si el chip se vuelve a pintar
  const [saltoHecho, setSaltoHecho] = useState(0)
  const salta = cambios > 0 && saltoHecho !== cambios
  const chip = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = chip.current
    if (!el || !salta) return
    // el barrido del chip en curso es infinito: lo único que termina sobre el chip es el salto
    const fin = (e: Event) => e.target === el && setSaltoHecho(cambios)
    el.addEventListener('animationend', fin)
    return () => el.removeEventListener('animationend', fin)
  }, [salta, cambios])
  const clases = ['chip', `chip-${v.clase}`, v.enCurso ? 'en-curso' : '', salta ? 'salto' : ''].filter(Boolean).join(' ')
  return (
    <span
      key={cambios}
      className={clases}
      data-estado={estado}
      ref={chip}
    >
      {v.clase === 'libre' ? null : <i aria-hidden="true" />}
      {v.texto}
    </span>
  )
}
