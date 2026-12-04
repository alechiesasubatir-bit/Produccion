import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { simularSupabase } from './mocks'

// Comprobante de Producción (034): el PDF que se subió vuelve completado con los datos de la orden.
test('subir la fórmula → crearla → Historial → Comprobante de Producción → el PDF bajado trae lote de MP, tanque y pH', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await simularSupabase(page, 'panel')
  await page.goto('panel')
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByRole('button', { name: 'Subir PDF de fórmula' }).click()
  await d.getByLabel('PDF de la fórmula').setInputFiles('e2e/fixtures/BACTIPRO.pdf')
  const tarjeta = d.getByRole('region', { name: /Lote 17702/ })
  await tarjeta.getByLabel('Tanque').selectOption('t1')
  await tarjeta.getByLabel('Vencimiento').fill('2028-10-21')
  await tarjeta.getByRole('button', { name: 'Crear', exact: true }).click()
  await expect(tarjeta.getByText('Creada')).toBeVisible()
  await d.getByRole('button', { name: 'Cerrar' }).click()

  await page.getByRole('link', { name: 'Historial' }).click()
  await page.getByRole('button', { name: 'Comprobante de Producción' }).click()
  const fila = page.getByRole('row').filter({ hasText: '17702' })
  await expect(fila.getByText('Completo')).toBeVisible()

  // la vista previa
  await fila.getByRole('button', { name: 'Ver' }).click()
  const vista = page.getByRole('dialog', { name: 'Comprobante de Producción' })
  await expect(vista.getByTitle('Comprobante')).toBeVisible()
  // el original se leyó (textos y casillas) en el navegador: no cae al formato armado
  await expect(vista.getByText('No se pudo abrir el PDF original')).toHaveCount(0)
  // a pantalla completa: la ventana y el PDF ocupan casi todo el alto
  const alto = page.viewportSize()!.height
  expect((await vista.boundingBox())!.height).toBeGreaterThan(alto - 24)
  expect((await vista.getByTitle('Comprobante').boundingBox())!.height).toBeGreaterThan(alto * 0.75)
  await page.screenshot({ path: process.env.CAPTURA ?? 'test-results/comprobante-completo.png' })
  await page.screenshot({ path: 'test-results/comprobante-1440.png' })
  await page.keyboard.press('Escape')

  // la descarga
  const [descarga] = await Promise.all([page.waitForEvent('download'), fila.getByRole('button', { name: 'Descargar' }).click()])
  expect(descarga.suggestedFilename()).toBe('Comprobante-Fabricacion-17702.pdf')
  await descarga.saveAs('test-results/comprobante-descargado.pdf')
  const pdf = await getDocument({ data: new Uint8Array(await readFile((await descarga.path())!)) }).promise
  const textos = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => ('str' in i ? i.str : ''))
  for (const t of ['L-PRUEBA-1', 'T-01', '7,2', 'Marta Sol', 'Datos del Comprobante']) expect(textos).toContain(t)
})
