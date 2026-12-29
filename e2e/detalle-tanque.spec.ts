import { expect, test } from '@playwright/test'
import { simularSupabase } from './mocks'

// El panel de un tanque se ve entero, sin barra de desplazamiento, también en una laptop.
for (const [ancho, alto] of [[1229, 600], [1366, 768]]) {
  test(`el panel del tanque entra entero en ${ancho}×${alto}`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    await simularSupabase(page, 'panel')
    await page.goto('panel/tanques')
    await page.getByRole('button', { name: 'Tanque T-01' }).click()
    const panel = page.getByRole('complementary', { name: 'Tanque T-01' })
    await expect(panel.getByRole('button', { name: 'Nueva orden en este tanque' })).toBeVisible()
    await page.waitForTimeout(600) // animación de entrada
    const medida = await panel.evaluate((e) => ({ contenido: e.scrollHeight, visible: e.clientHeight, abajo: e.getBoundingClientRect().bottom }))
    expect(medida.contenido).toBeLessThanOrEqual(medida.visible)
    expect(medida.abajo).toBeLessThanOrEqual(alto)
    await expect(panel.locator('.qr svg')).toBeVisible()
  })
}

// Un tanque en uso suma acciones y recorrido: también tiene que entrar (datos de la demo).
for (const [estado, ancho, alto] of [
  ['fabricando', 1229, 600],
  ['fabricando', 1229, 680],
  ['envasando', 1229, 600],
  ['envasando', 1366, 768],
] as const) {
  test(`el panel de un tanque ${estado} entra entero en ${ancho}×${alto}`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    await page.goto('demo/tanques')
    // la demo arranca con semilla al azar: a veces todavía no hay ningún tanque en ese estado; se espera
    // a que la simulación (a 300×: a 60× no siempre alcanzaba) llegue a uno y recién ahí se pausa
    await page.getByRole('button', { name: '300×', exact: true }).click()
    const tanque = page.locator(`.col-tanque:has(.tanque[data-estado="${estado}"]) .col-tanque-abrir`)
    await expect(tanque.first()).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Pausa', exact: true }).click()
    await tanque.first().click()
    const panel = page.locator('.detalle-tanque')
    await expect(panel.getByText('Recorrido')).toBeVisible()
    await page.waitForTimeout(600)
    const medida = await panel.evaluate((e) => ({ contenido: e.scrollHeight, visible: e.clientHeight, abajo: e.getBoundingClientRect().bottom }))
    // el panel arranca debajo del encabezado; el de la demo es más alto que el real (60 px) por sus
    // controles: lo que tiene de más no cuenta contra el panel
    const deMas = await page.evaluate(() => (document.querySelector('.encabezado')?.getBoundingClientRect().height ?? 60) - 60)
    expect(medida.contenido).toBeLessThanOrEqual(medida.visible + Math.max(0, deMas))
    expect(medida.abajo).toBeLessThanOrEqual(alto)
  })
}
