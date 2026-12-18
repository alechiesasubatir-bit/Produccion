import type { Etiquetado } from '../domain/etiquetado'
import { useGestionOperarias } from './GestionOperarias'

/** Acciones de un etiquetado (las comparten la sección del detalle y la franja de la tarjeta). */
export function useGestionEtiquetado(e: Etiquetado, onCambio: () => void) {
  // Etiquetar se puede a la vez que se envasa: «ocupada en» un envasado no frena al etiquetado.
  const asignadas = e.asignadas.map((x) => ({ ...x, ocupada_en: null }))
  const gestion = useGestionOperarias({
    orden: {
      entidad: 'etiquetado',
      id: e.id,
      estado: e.estado,
      producto_tipo: null,
      titulo: e.etiqueta,
      esperado: { cantidad: e.cantidad, hecho: e.hecho },
    },
    activas: e.operarias,
    onCambio,
    asignadas,
  })
  return { gestion, asignadas }
}
