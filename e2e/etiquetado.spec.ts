import { expect, test } from '@playwright/test'

// El etiquetado es una orden propia: nace con el renglón del envasado que pide etiqueta y se acciona aparte.
// La DEMO no usa mocks: el simulador vive en la página.
test.use({ viewport: { width: 1440, height: 900 } })

test('demo: un envasado con etiqueta crea su etiquetado; se asigna, se inicia y se termina declarando unidades', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('demo')
  // en pausa: el piloto no arranca ni termina etiquetados mientras se prueba
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()

  // cargar a mano un envasado con «Etiquetado: Sí»
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByRole('button', { name: 'Envasado', exact: true }).click()
  await d.getByLabel('Fabricación a envasar').selectOption({ index: 1 })
  await d.getByLabel('Presentación').selectOption({ index: 1 })
  await d.getByLabel('Cantidad').fill('37')
  await d.getByRole('radio', { name: 'Sí' }).check()
  await d.getByLabel('Etiqueta', { exact: true }).selectOption({ index: 1 })
  await d.getByRole('button', { name: 'Crear orden' }).click()
  await expect(d).toHaveCount(0)

  // el etiquetado nació en cola, con la cantidad del envasado: se abre el detalle del envasado
  await page.getByRole('button', { name: /^Ver detalle de .* · 37 × 1\.5L$/ }).click()
  const detalle = page.getByRole('dialog', { name: /^Detalle de / })
  const seccion = detalle.getByRole('region', { name: 'Etiquetado' })
  await expect(seccion.getByRole('heading', { name: 'Etiquetado · 0 / 37' })).toBeVisible()
  await expect(seccion).toContainText('En cola')

  // asignar una operaria y empezar
  await seccion.getByRole('button', { name: 'Iniciar' }).click()
  const asignar = page.getByRole('dialog', { name: /Asignar operarias|Iniciar/ })
  await asignar.getByRole('checkbox', { disabled: false }).first().check()
  await asignar.getByRole('button', { name: 'Confirmar' }).click()
  await expect(seccion).toContainText('Sacar operaria')

  // terminar declarando la cantidad en unidades
  await seccion.getByRole('button', { name: 'Terminar' }).click()
  const cuanto = page.getByRole('dialog').filter({ has: page.locator('.declarar-input') })
  await expect(cuanto.getByText('u', { exact: true })).toBeVisible()
  await cuanto.locator('.declarar-input').fill('37')
  await cuanto.getByRole('button', { name: 'Confirmar' }).click()
  await expect(seccion).toContainText('Terminada')
  await expect(seccion.getByRole('heading', { name: 'Etiquetado · 37 / 37' })).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-etiquetado-terminado-1440.png' })
  await page.keyboard.press('Escape')

  // el cajón «Etiquetas»: la fila queda en «Terminadas hoy»
  await page.getByRole('button', { name: /^Etiquetas:/ }).click()
  const cajon = page.getByRole('complementary', { name: 'Etiquetas' })
  const terminadas = cajon.getByRole('region', { name: 'Etiquetas: Terminadas hoy' })
  await expect(terminadas.getByRole('listitem').filter({ hasText: '37 u' })).toHaveCount(1)
  await page.screenshot({ path: 'test-results/demo-etiquetas-cajon-1440.png' })

  // Historial no existe en la DEMO (no tiene pestaña): su fila «Etiquetado» se prueba en SQL y vitest
})
