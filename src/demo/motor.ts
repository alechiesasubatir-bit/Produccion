// Motor de la DEMO: hace avanzar el simulador en el navegador y avisa a las vistas en vivo.
// `velocidad` = cuántas veces más rápido que la realidad (60 = un minuto simulado por segundo).
import { crearSimulador, type Simulador } from './simulador'

export const VELOCIDADES = [0, 1, 10, 60, 300] as const

export type Motor = {
  readonly sim: Simulador
  /** Delega siempre en el simulador vigente (sobrevive a reiniciar). */
  readonly vivo: Simulador
  ahora(): number
  velocidad(): number
  setVelocidad(v: number): void
  reiniciar(): void
  suscribir(fn: () => void): () => void
  notificar(): void
  detener(): void
}

export function crearMotor(opts: { semilla?: number } = {}): Motor {
  const nuevo = () => crearSimulador({ inicio: Date.now(), semilla: opts.semilla ?? Date.now(), mesesHistorico: 6 })
  let sim = nuevo()
  let velocidad = 60
  let acumulado = 0 // minutos simulados pendientes (a velocidades bajas se juntan segundos)
  const oyentes = new Set<() => void>()
  const notificar = () => oyentes.forEach((fn) => fn())

  const reloj = setInterval(() => {
    if (velocidad === 0) return
    acumulado += velocidad / 60
    const minutos = Math.floor(acumulado + 1e-9)
    if (minutos === 0) return
    acumulado -= minutos
    sim.avanzar(minutos)
    notificar()
  }, 1000)

  return {
    get sim() {
      return sim
    },
    vivo: {
      ahora: () => sim.ahora(),
      avanzar: (n) => sim.avanzar(n),
      consultar: (t) => sim.consultar(t),
      accion: (e, id, a, emp, cant, reg) => sim.accion(e, id, a, emp, cant, reg),
      insertar: (t, d) => sim.insertar(t, d),
      crearFormula: (f, mp) => sim.crearFormula(f, mp),
      cargarMp: (id, lote, pesado, emp) => sim.cargarMp(id, lote, pesado, emp),
      agregarMp: (fab, cod, desc, cant) => sim.agregarMp(fab, cod, desc, cant),
      quitarMp: (id) => sim.quitarMp(id),
      corregirCantidad: (id, cant, uni) => sim.corregirCantidad(id, cant, uni),
      setVencimiento: (id, fecha, emp) => sim.setVencimiento(id, fecha, emp),
      setVencimientoOrden: (ent, id, fecha, emp) => sim.setVencimientoOrden(ent, id, fecha, emp),
      usuarios: () => sim.usuarios(),
      registrarControl: (d) => sim.registrarControl(d),
      liberadoras: () => sim.liberadoras(),
      crearGranelStock: (d) => sim.crearGranelStock(d),
      crearEnvasadoDocumento: (env, cons) => sim.crearEnvasadoDocumento(env, cons),
      crearFraccionadoDocumento: (frac, cons) => sim.crearFraccionadoDocumento(frac, cons),
      cargarConsumible: (id, lote, emp, reg) => sim.cargarConsumible(id, lote, emp, reg),
      editarEnvasado: (id, cambios) => sim.editarEnvasado(id, cambios),
      pausaGeneral: (cant) => sim.pausaGeneral(cant),
      arranqueGeneral: (ordenes) => sim.arranqueGeneral(ordenes),
      asignarTanque: (fab, tq) => sim.asignarTanque(fab, tq),
      ordenarCola: (ids) => sim.ordenarCola(ids),
      verificarTanqueLimpio: (fab, emp) => sim.verificarTanqueLimpio(fab, emp),
    },
    ahora: () => sim.ahora(),
    velocidad: () => velocidad,
    setVelocidad(v) {
      velocidad = v
      acumulado = 0
      notificar()
    },
    reiniciar() {
      sim = nuevo()
      acumulado = 0
      notificar()
    },
    suscribir(fn) {
      oyentes.add(fn)
      return () => oyentes.delete(fn)
    },
    notificar,
    detener: () => clearInterval(reloj),
  }
}

let unico: Motor | null = null

// El motor de la página (uno solo, creado al primer uso).
export function motorDemo(): Motor {
  unico ??= crearMotor()
  return unico
}
