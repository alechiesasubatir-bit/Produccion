import { expect, test, type Page } from '@playwright/test'

async function porCuatro(page: Page) {
  await page.route(/\/src\/panel\/datosFlujo\.ts/, async (r) => {
    const q = await r.fetch()
    const base = (await q.text()).replace('export const cargarFlujo', 'const cargarBase')
    const cuatro = `
export async function cargarFlujo(...a) {
  const filas = await cargarBase(...a)
  return [0, 1, 2, 3].flatMap((i) => filas.map((x) => (i ? { ...x, id: x.id + '-' + i, fabricacion_id: x.fabricacion_id && x.fabricacion_id + '-' + i, lote: x.lote && x.lote + '-' + i } : x)))
}`
    await r.fulfill({ response: q, body: base + cuatro })
  })
}

// El tablero del Flujo no hace crecer la página: cada columna se desplaza sola (datos de la demo, por cuatro).
for (const [ancho, alto] of [[1440, 900], [1180, 820]]) {
  test(`Flujo: con muchas órdenes el tablero entra en ${ancho}×${alto} y cada columna llega a su última tarjeta`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    await porCuatro(page)
    await page.goto('demo')
    await page.getByRole('button', { name: 'Pausa', exact: true }).click()
    const cola = page.getByRole('region', { name: 'Cola' })
    await expect(cola.getByRole('article').nth(8)).toBeAttached()
    const abajo = await page.locator('.linea').evaluate((e) => e.getBoundingClientRect().bottom)
    expect(abajo).toBeLessThanOrEqual(alto)

    for (const nombre of ['Cola', 'Tanques', 'Envasado']) {
      const col = page.getByRole('region', { name: nombre })
      await expect(col.getByRole('button', { name: /más abajo$/ })).toBeVisible()
      await col.locator('.linea-scroll').evaluate((e) => e.scrollTo(0, e.scrollHeight))
      await expect(col.getByRole('article').last()).toBeInViewport({ ratio: 0.95 })
    }
    // las columnas se corrieron por su cuenta: la página quedó donde estaba
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })
}

test('Flujo: con la Cola desplazada se arrastra una tarjeta y, contra el borde, la lista sigue bajando', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await porCuatro(page)
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  const cola = page.getByRole('region', { name: 'Cola' })
  const lista = cola.locator('.linea-scroll')
  await expect(cola.getByRole('article').nth(8)).toBeAttached()
  await lista.evaluate((e) => e.scrollTo(0, 170))
  await page.waitForTimeout(300)
  // marca la cuarta tarjeta para seguirla (los nombres se repiten)
  const item = cola.locator('.cola-item').nth(3)
  await item.evaluate((e) => e.setAttribute('data-seguida', ''))
  const puesto = () => cola.locator('.cola-item').evaluateAll((es) => es.findIndex((e) => e.hasAttribute('data-seguida')))
  const asa = (await item.locator('.cola-asa').boundingBox())!
  const x = asa.x + asa.width / 2
  const y = asa.y + asa.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + 10 * i)
  await expect.poll(puesto).toBe(4)
  // contra el borde de abajo
  const caja = (await lista.boundingBox())!
  for (let i = 1; i <= 30; i++) {
    await page.mouse.move(x + (i % 2), Math.min(caja.y + caja.height - 12, y + 100 + 15 * i))
    await page.waitForTimeout(40)
  }
  expect(await lista.evaluate((e) => e.scrollTop)).toBeGreaterThan(200)
  expect(await puesto()).toBeGreaterThan(6)
  await page.mouse.up()
})

test('Flujo: con la planta en Pausa General el tablero también entra en la pantalla', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: 'Pausa General' }).click()
  const pausa = page.getByRole('dialog', { name: 'Pausa General' })
  await expect(pausa.locator('.pg-orden').first()).toBeVisible()
  for (const campo of await pausa.getByLabel(/^Cantidad de /).all()) await campo.fill('10')
  await pausa.getByRole('button', { name: 'Confirmar pausa' }).click()
  await expect(page.locator('.franja-pausa')).toBeVisible()
  const abajo = () => page.locator('.linea').evaluate((e) => Math.round(e.getBoundingClientRect().bottom))
  // llega casi al borde de la pantalla, sin pasarse
  await expect.poll(abajo).toBeLessThanOrEqual(900)
  expect(await abajo()).toBeGreaterThan(870)
  // y con la franja «Sin conexión» debajo (la demo no la muestra: se agrega igual que la dibuja el panel)
  await page.locator('.avisos-fijos').evaluate((e) => e.insertAdjacentHTML('beforeend', '<div class="banda-offline">Sin conexión — no se pueden guardar cambios.</div>'))
  expect(await abajo()).toBeLessThanOrEqual(900)
  expect(await abajo()).toBeGreaterThan(870)
  await page.locator('.franja-pausa').evaluate((e) => e.remove())
  expect(await abajo()).toBeLessThanOrEqual(900)
  expect(await abajo()).toBeGreaterThan(870)
})
