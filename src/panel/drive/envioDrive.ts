import type { Envio } from './datosDrive'

const TOPE = 50

export type DepsDrive = {
  tomar: () => Promise<Envio | null>
  bytesDe: (e: Envio) => Promise<Uint8Array>
  subir: (e: Envio, pdf: Uint8Array) => Promise<{ drive_id: string; url: string }>
  listo: (e: Envio, r: { drive_id: string; url: string }) => Promise<void>
  fallo: (id: string, error: string) => Promise<void>
}

// Toma pendientes de la cola de a uno y los sube a Drive; devuelve cuántos subió. Un error en uno no frena a los demás.
export async function procesarPendientes(dep: DepsDrive, sigue: () => boolean): Promise<number> {
  let subidos = 0
  for (let i = 0; i < TOPE && sigue(); i++) {
    const e = await dep.tomar()
    if (!e) break
    try {
      await dep.listo(e, await dep.subir(e, await dep.bytesDe(e)))
      subidos++
    } catch (err) {
      await dep.fallo(e.id, err instanceof Error ? err.message : String(err))
    }
  }
  return subidos
}
