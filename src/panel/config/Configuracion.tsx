import { useState } from 'react'
import { BotonAvisos } from '../../ui/BotonAvisos'
import { Tanque } from '../../ui/Tanque'
import { Articulos } from './Articulos'
import { EditorCatalogo, type Campo } from './EditorCatalogo'
import { Firmas } from './Firmas'
import { Operarias } from './Operarias'
import { Usuarios } from './Usuarios'
import { VidaUtil } from './VidaUtil'

type Seccion = 'productos' | 'vencimientos' | 'presentaciones' | 'articulos' | 'etiquetas' | 'tanques' | 'operarias' | 'usuarios' | 'firmas' | 'avisos'

const SECCIONES: { id: Seccion; texto: string }[] = [
  { id: 'productos', texto: 'Productos' },
  { id: 'vencimientos', texto: 'Vencimientos' },
  { id: 'presentaciones', texto: 'Presentaciones' },
  { id: 'articulos', texto: 'Artículos' },
  { id: 'etiquetas', texto: 'Etiquetas' },
  { id: 'tanques', texto: 'Tanques' },
  { id: 'operarias', texto: 'Operarias' },
  { id: 'usuarios', texto: 'Usuarios' },
  { id: 'firmas', texto: 'Firmas' },
  { id: 'avisos', texto: 'Avisos' },
]

const CAMPOS_PRODUCTO: Campo[] = [
  { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
  { clave: 'color', etiqueta: 'Color', tipo: 'color', requerido: true },
  { clave: 'tipo', etiqueta: 'Tipo', tipo: 'seleccion', opciones: ['liquido', 'denso', 'polvo'], requerido: true },
  { clave: 'litros_hora_std', etiqueta: 'Litros/hora estándar', tipo: 'numero', min: 0 },
]
const CAMPOS_PRESENTACION: Campo[] = [
  { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
  { clave: 'litros_equiv', etiqueta: 'Litros equivalentes', tipo: 'numero', requerido: true, min: 0 },
]
const CAMPOS_ETIQUETA: Campo[] = [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }]
const CAMPOS_TANQUE: Campo[] = [
  { clave: 'codigo', etiqueta: 'Código', tipo: 'texto', requerido: true },
  { clave: 'capacidad_l', etiqueta: 'Capacidad (L)', tipo: 'numero', requerido: true, min: 0 },
  { clave: 'orden', etiqueta: 'Orden', tipo: 'numero', requerido: true },
]

const HEX = /^#[0-9a-fA-F]{6}$/

// Avisos de este dispositivo: notificaciones push (alertas, Pausa General/Arranque, órdenes
// terminadas/liberadas) e instalar la app. Es por dispositivo, no por usuario.
function ConfigAvisos() {
  return (
    <section className="config-avisos" aria-label="Avisos">
      <p>
        Recibí en este dispositivo las alertas, la Pausa General y el Arranque, y las órdenes terminadas o liberadas, aunque
        la app esté cerrada. Se activa por dispositivo: hacelo en cada tablet, celular o PC donde los quieras.
      </p>
      <BotonAvisos />
    </section>
  )
}

// `soloAvisos`: la tablet de las encargadas no edita catálogos; solo ve los avisos del dispositivo.
export function Configuracion({ soloAvisos = false }: { soloAvisos?: boolean }) {
  const [seccion, setSeccion] = useState<Seccion>('productos')

  if (soloAvisos) {
    return (
      <div className="configuracion">
        <h1 className="titulo-panel">Configuración</h1>
        <ConfigAvisos />
      </div>
    )
  }

  return (
    <div className="configuracion">
      <h1 className="titulo-panel">Configuración</h1>
      <nav className="segmentos" aria-label="Secciones de configuración">
        {SECCIONES.map((s) => (
          <button key={s.id} type="button" className="segmento" aria-pressed={seccion === s.id} onClick={() => setSeccion(s.id)}>
            {s.texto}
          </button>
        ))}
      </nav>

      {seccion === 'productos' && (
        <EditorCatalogo
          tabla="productos"
          campos={CAMPOS_PRODUCTO}
          orden="nombre"
          nuevo={{ nombre: '', color: '#0284c7', tipo: 'liquido', litros_hora_std: null }}
          vistaPrevia={(b) => (
            <Tanque
              estado="fabricando"
              nivel={0.6}
              ancho={28}
              color={HEX.test(b.color ?? '') ? b.color : undefined}
              tipo={b.tipo === 'polvo' ? 'polvo' : undefined}
            />
          )}
        />
      )}
      {seccion === 'vencimientos' && <VidaUtil />}
      {seccion === 'presentaciones' && (
        <EditorCatalogo tabla="presentaciones" campos={CAMPOS_PRESENTACION} orden="nombre" nuevo={{ nombre: '', litros_equiv: null }} />
      )}
      {seccion === 'articulos' && <Articulos />}
      {seccion === 'etiquetas' && <EditorCatalogo tabla="etiquetas" campos={CAMPOS_ETIQUETA} orden="nombre" nuevo={{ nombre: '' }} />}
      {seccion === 'tanques' && (
        <EditorCatalogo tabla="tanques" campos={CAMPOS_TANQUE} orden="orden" nuevo={{ codigo: '', capacidad_l: null, orden: 0 }} />
      )}
      {seccion === 'operarias' && <Operarias />}
      {seccion === 'usuarios' && <Usuarios />}
      {seccion === 'firmas' && <Firmas />}
      {seccion === 'avisos' && <ConfigAvisos />}
    </div>
  )
}
