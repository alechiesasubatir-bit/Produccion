import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Resultado } from '../lib/acciones'
import { FormularioControl } from './FormularioControl'

afterEach(cleanup)

const ok = (): Promise<Resultado> => Promise.resolve({ ok: true })

// Por defecto tilda «Lleva parámetros» para ver los campos; `{ tilde: false }` lo deja como abre.
function montar({ tilde = true, ...props }: Partial<Parameters<typeof FormularioControl>[0]> & { tilde?: boolean } = {}) {
  const onAprobar = vi.fn(ok)
  const onRechazar = vi.fn(ok)
  const onCancelar = vi.fn()
  render(<FormularioControl intento={2} onAprobar={onAprobar} onRechazar={onRechazar} onCancelar={onCancelar} {...props} />)
  if (tilde) fireEvent.click(screen.getByRole('checkbox', { name: 'Lleva parámetros' }))
  return { onAprobar, onRechazar, onCancelar }
}

const click = (el: HTMLElement) => fireEvent.click(el)
const escribir = (el: HTMLElement, v: string) => fireEvent.change(el, { target: { value: v } })

const marcar = (grupo: string, opcion: 'OK' | 'No OK') =>
  click(within(screen.getByRole('group', { name: grupo })).getByRole('button', { name: opcion }))

test('muestra el encabezado con el intento y el producto', () => {
  montar({ producto: 'Detergente X' })
  expect(screen.getByText(/Parámetros de liberación — Intento 2/)).toBeInTheDocument()
  expect(screen.getByText(/Detergente X/)).toBeInTheDocument()
})

test('abre sin el tilde y sin campos; tildar muestra pH, densidad, viscosidad, perfume y visual', () => {
  montar({ tilde: false })
  const tilde = screen.getByRole('checkbox', { name: 'Lleva parámetros' })
  expect(tilde).not.toBeChecked()
  expect(screen.queryByLabelText('pH')).toBeNull()
  expect(screen.queryByRole('group', { name: 'Perfume' })).toBeNull()
  click(tilde)
  for (const n of ['pH', 'Densidad', 'Viscosidad']) expect(screen.getByRole('textbox', { name: n })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Perfume' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Visual' })).toBeInTheDocument()
})

test('sin el tilde se aprueba sin valores', async () => {
  const { onAprobar } = montar({ tilde: false })
  click(screen.getByRole('button', { name: 'Aprobar' }))
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  expect(onAprobar).toHaveBeenCalledWith(expect.objectContaining({ conParametros: false }))
})

test('con el tilde y todo vacío no traba: aprueba igual', async () => {
  const { onAprobar } = montar()
  click(screen.getByRole('button', { name: 'Aprobar' }))
  expect(screen.queryByRole('alert')).toBeNull()
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  expect(onAprobar).toHaveBeenCalledWith(expect.objectContaining({ conParametros: true, ph: '', viscosidad: '' }))
})

test('tocar OK ya marcado lo desmarca', () => {
  montar()
  marcar('Perfume', 'OK')
  marcar('Perfume', 'OK')
  expect(within(screen.getByRole('group', { name: 'Perfume' })).getByRole('button', { name: 'OK' })).toHaveAttribute('aria-pressed', 'false')
})

test('No OK muestra el comentario y lo exige', async () => {
  montar()
  marcar('Visual', 'OK')
  marcar('Perfume', 'No OK')
  expect(screen.getByLabelText('¿Qué está mal con el perfume?')).toBeInTheDocument()
  expect(screen.queryByLabelText('¿Qué está mal con lo visual?')).toBeNull()
  click(screen.getByRole('button', { name: 'Rechazar' }))
  expect(screen.getByText('Explicá qué está mal.')).toBeInTheDocument()
})

async function llenarOk() {
  escribir(screen.getByLabelText('pH'), '7,5')
  escribir(screen.getByLabelText('Densidad'), '1,02')
  escribir(screen.getByLabelText('Viscosidad'), '850')
  marcar('Perfume', 'OK')
  marcar('Visual', 'OK')
}

test('aprobar confirma y pasa los valores crudos', async () => {
  const { onAprobar } = montar()
  llenarOk()
  expect(within(screen.getByRole('group', { name: 'Perfume' })).getByRole('button', { name: 'OK' })).toHaveAttribute('aria-pressed', 'true')
  click(screen.getByRole('button', { name: 'Aprobar' }))
  expect(screen.getByText('¿Aprobar la liberación? El tanque queda listo para envasar.')).toBeInTheDocument()
  expect(onAprobar).not.toHaveBeenCalled()
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  expect(onAprobar).toHaveBeenCalledWith(expect.objectContaining({ ph: '7,5', densidad: '1,02', viscosidad: '850', perfumeOk: true, visualOk: true }))
})

test('aprobar con No OK pide confirmación extra', async () => {
  montar()
  escribir(screen.getByLabelText('pH'), '7')
  escribir(screen.getByLabelText('Densidad'), '1')
  marcar('Perfume', 'No OK')
  escribir(screen.getByLabelText('¿Qué está mal con el perfume?'), 'huele raro')
  marcar('Visual', 'OK')
  click(screen.getByRole('button', { name: 'Aprobar' }))
  expect(screen.getByText('Hay puntos No OK. ¿Aprobar igual?')).toBeInTheDocument()
})

test('los dos comentarios tienen nombres accesibles distintos', () => {
  montar()
  marcar('Perfume', 'No OK')
  marcar('Visual', 'No OK')
  expect(screen.getByRole('textbox', { name: '¿Qué está mal con el perfume?' })).toHaveAttribute('id', 'fc-perfume-comentario')
  expect(screen.getByRole('textbox', { name: '¿Qué está mal con lo visual?' })).toHaveAttribute('id', 'fc-visual-comentario')
})

test('rechazar con todo OK y sin observaciones pide un motivo; aprobar no', () => {
  const { onRechazar } = montar()
  llenarOk()
  click(screen.getByRole('button', { name: 'Rechazar' }))
  const obs = screen.getByRole('textbox', { name: 'Observaciones (opcional)' })
  expect(obs).toHaveAccessibleDescription('Para rechazar, marcá qué está mal o escribí una observación.')
  expect(obs).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent('Revisá los campos marcados.')
  expect(screen.queryByText('La fabricación vuelve a fabricando.')).toBeNull()
  expect(onRechazar).not.toHaveBeenCalled()
  // Aprobar no lo exige: el aviso desaparece y pasa a confirmar
  click(screen.getByRole('button', { name: 'Aprobar' }))
  expect(screen.queryByText('Para rechazar, marcá qué está mal o escribí una observación.')).toBeNull()
  expect(screen.getByText('¿Aprobar la liberación? El tanque queda listo para envasar.')).toBeInTheDocument()
})

test('rechazar con una observación alcanza como motivo', () => {
  const { onRechazar } = montar()
  llenarOk()
  escribir(screen.getByLabelText('Observaciones (opcional)'), 'grumoso')
  click(screen.getByRole('button', { name: 'Rechazar' }))
  click(screen.getByRole('button', { name: 'Sí, rechazar' }))
  expect(onRechazar).toHaveBeenCalledWith(expect.objectContaining({ observaciones: 'grumoso' }))
})

test('rechazar confirma con su texto y volver regresa al formulario', async () => {
  const { onRechazar } = montar()
  llenarOk()
  escribir(screen.getByLabelText('Observaciones (opcional)'), 'color raro')
  click(screen.getByRole('button', { name: 'Rechazar' }))
  expect(screen.getByText('La fabricación vuelve a fabricando.')).toBeInTheDocument()
  click(screen.getByRole('button', { name: 'Volver' }))
  expect(screen.getByLabelText('pH')).toBeInTheDocument()
  click(screen.getByRole('button', { name: 'Rechazar' }))
  click(screen.getByRole('button', { name: 'Sí, rechazar' }))
  expect(onRechazar).toHaveBeenCalledTimes(1)
})

test('error del servidor en role=alert y vuelve al formulario', async () => {
  montar({ onAprobar: () => Promise.resolve({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya no está en control.' }) })
  llenarOk()
  click(screen.getByRole('button', { name: 'Aprobar' }))
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ya no está en control.'))
  expect(screen.getByLabelText('pH')).toBeInTheDocument()
})

test('cancelar llama onCancelar', async () => {
  const { onCancelar } = montar()
  click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(onCancelar).toHaveBeenCalled()
})

test('los errores no ensucian el nombre accesible y se anuncian', () => {
  montar()
  escribir(screen.getByLabelText('pH'), '15')
  escribir(screen.getByLabelText('Viscosidad'), '0')
  click(screen.getByRole('button', { name: 'Aprobar' }))
  const ph = screen.getByRole('textbox', { name: 'pH' })
  expect(ph).toHaveAttribute('aria-invalid', 'true')
  expect(ph).toHaveAccessibleDescription('El pH va de 0 a 14.')
  expect(screen.getByRole('textbox', { name: 'Viscosidad' })).toHaveAccessibleDescription('La viscosidad tiene que ser mayor a 0.')
  expect(screen.getByRole('alert')).toHaveTextContent('Revisá los campos marcados.')
})

test('un callback que rechaza muestra el error y vuelve al formulario', async () => {
  montar({ onAprobar: () => Promise.reject(new Error('red')) })
  llenarOk()
  click(screen.getByRole('button', { name: 'Aprobar' }))
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar. Probá de nuevo.'))
  expect(screen.getByLabelText('pH')).toBeInTheDocument()
})

test('doble clic en confirmar llama una sola vez y los valores se conservan tras ok:false', async () => {
  let resolver: (r: Resultado) => void = () => {}
  const onAprobar = vi.fn(() => new Promise<Resultado>((res) => (resolver = res)))
  montar({ onAprobar })
  llenarOk()
  click(screen.getByRole('button', { name: 'Aprobar' }))
  const si = screen.getByRole('button', { name: 'Sí, aprobar' })
  click(si)
  click(si)
  expect(onAprobar).toHaveBeenCalledTimes(1)
  resolver({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya no está en control.' })
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
  expect(screen.getByLabelText('pH')).toHaveValue('7,5')
  expect(screen.getByLabelText('Densidad')).toHaveValue('1,02')
})

test('el foco pasa a la confirmación y vuelve al alert', async () => {
  montar({ onAprobar: () => Promise.resolve({ ok: false, codigo: 'TRANSICION_INVALIDA', texto: 'Ya no está en control.' }) })
  llenarOk()
  click(screen.getByRole('button', { name: 'Aprobar' }))
  await waitFor(() => expect(document.activeElement).toContainElement(screen.getByText('¿Aprobar la liberación? El tanque queda listo para envasar.')))
  click(screen.getByRole('button', { name: 'Sí, aprobar' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus())
})
