import { expect, test } from '@playwright/test'
import { simularSupabase } from './mocks'

// El panel en el celular (admin desde el teléfono): ninguna sección se sale de la pantalla de costado
// y las secciones se cambian desde la barra de abajo.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const SECCIONES = [
  { ruta: 'panel', nombre: 'flujo' },
  { ruta: 'panel/tanques', nombre: 'planta' },
  { ruta: 'panel/historial', nombre: 'historial' },
  { ruta: 'panel/kpis', nombre: 'kpis' },
  { ruta: 'panel/alertas', nombre: 'alertas' },
  { ruta: 'panel/config', nombre: 'config' },
]

for (const s of SECCIONES) {
  test(`celular: ${s.nombre} entra en el ancho de la pantalla`, async ({ page }) => {
    await simularSupabase(page, 'panel')
    await page.goto(s.ruta)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    await page.screenshot({ path: `test-results/movil-${s.nombre}.png`, fullPage: true })
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(ancho).toBeLessThanOrEqual(390)
  })
}

test('celular: la barra de abajo lleva a cada sección y «Más» abre el resto', async ({ page }) => {
  await simularSupabase(page, 'panel')
  await page.goto('panel')
  const barra = page.getByRole('navigation', { name: 'Secciones', exact: true })
  await expect(barra).toBeVisible()
  // las pestañas de arriba no se ven en el celular
  await expect(page.getByRole('navigation', { name: 'Secciones del panel' })).toBeHidden()

  await barra.getByRole('link', { name: 'Planta' }).click()
  await expect(page).toHaveURL(/\/panel\/tanques$/)

  await barra.getByRole('button', { name: 'Más' }).click()
  const mas = page.getByRole('dialog', { name: 'Más secciones' })
  await expect(mas.getByRole('button', { name: 'Salir' })).toBeVisible()
  await mas.getByRole('link', { name: 'Historial' }).click()
  await expect(page).toHaveURL(/\/panel\/historial$/)
  await expect(mas).toBeHidden()
  await expect(barra.getByRole('button', { name: 'Más' })).toHaveClass(/activa/)
})

test('en la PC no aparece la barra de abajo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await simularSupabase(page, 'panel')
  await page.goto('panel')
  await expect(page.getByRole('navigation', { name: 'Secciones del panel' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Secciones', exact: true })).toBeHidden()
})
