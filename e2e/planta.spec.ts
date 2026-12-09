import { expect, test } from '@playwright/test'
import { MP_BACTIPRO, simularSupabase } from './mocks'

test('operaria (sin PIN) → tomar → finalizar', async ({ page }) => {
  await simularSupabase(page)
  await page.goto('planta?tanque=T-01')

  await expect(page.getByRole('heading', { name: '¿Quién trabaja?' })).toBeVisible()
  await page.getByRole('button', { name: /Laura Paz/ }).click()

  await expect(page.getByRole('heading', { name: 'Hola, Laura Paz' })).toBeVisible()
  await page.screenshot({ path: 'test-results/planta-1180.png', fullPage: true })

  await page.getByRole('button', { name: 'Tomar' }).click()
  // antes de iniciar: tanque limpio verificado (034)
  const antes = page.getByRole('dialog', { name: 'Antes de iniciar' })
  await antes.getByRole('checkbox', { name: /Verifiqué que el tanque T-01 está limpio/ }).check()
  await antes.getByRole('button', { name: 'Iniciar' }).click()
  await expect(page.getByText('Listo: empezaste Lavandina · 1200 L')).toBeVisible()

  const finalizar = page.getByRole('region', { name: 'Mis tareas' }).getByRole('button', { name: 'Finalizar' })
  await expect(finalizar).toBeVisible()
  const alto = (await finalizar.boundingBox())?.height ?? 0
  expect(alto).toBeGreaterThanOrEqual(64)

  await finalizar.click()
  await expect(page.getByText('Listo: finalizaste Lavandina · 1200 L')).toBeVisible()
  await expect(page.getByText('No tenés tareas en curso.')).toBeVisible()
})

test('fabricación con fórmula: Finalizar bloqueado hasta completar lote y pesado de las 4 MP', async ({ page }) => {
  await simularSupabase(page, 'planta', { mp: MP_BACTIPRO })
  await page.goto('planta?tanque=T-01')
  await page.getByRole('button', { name: /Laura Paz/ }).click()
  await page.getByRole('button', { name: 'Tomar' }).click()
  // antes de iniciar: tanque limpio verificado (034)
  const antes = page.getByRole('dialog', { name: 'Antes de iniciar' })
  await antes.getByRole('checkbox', { name: /Verifiqué que el tanque T-01 está limpio/ }).check()
  await antes.getByRole('button', { name: 'Iniciar' }).click()
  await expect(page.getByText('Listo: empezaste Lavandina · 1200 L')).toBeVisible()

  const mias = page.getByRole('region', { name: 'Mis tareas' })
  const finalizar = mias.getByRole('button', { name: 'Finalizar' })
  await expect(mias.getByText('0 de 4 MP')).toBeVisible()
  await expect(finalizar).toBeDisabled()
  await expect(mias.getByText('Faltan 4 MP por completar.')).toBeVisible()
  await page.screenshot({ path: 'test-results/planta-mp-1180.png', fullPage: true })
  // el título va al lado del tanque, entero en una línea (no apretado contra la derecha)
  const tarjeta = mias.getByRole('article').first()
  const caja = (await tarjeta.boundingBox())!
  const titulo = (await tarjeta.locator('.tarea-titulo').boundingBox())!
  expect(titulo.x - caja.x).toBeLessThan(160)
  expect(titulo.height).toBeLessThan(40)
  // en vertical también
  await page.setViewportSize({ width: 820, height: 1180 })
  const caja2 = (await tarjeta.boundingBox())!
  const titulo2 = (await tarjeta.locator('.tarea-titulo').boundingBox())!
  expect(titulo2.x - caja2.x).toBeLessThan(160)
  expect(titulo2.height).toBeLessThan(40)
  // los nombres de las MP se leen enteros (sin «…»)
  const desc = mias.locator('.mp-descripcion').first()
  expect(await desc.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  expect(await desc.evaluate((e) => getComputedStyle(e).textOverflow)).not.toBe('ellipsis')
  await page.screenshot({ path: 'test-results/planta-mp-820.png', fullPage: true })
  await page.setViewportSize({ width: 1180, height: 820 })

  for (const [i, mp] of MP_BACTIPRO.entries()) {
    await mias.getByLabel(`Lote de ${mp.codigo}`).fill(`L${i + 1}-2026`)
    await mias.getByLabel(`Pesado ${mp.codigo}`).check()
    await expect(mias.getByText(`${i + 1} de 4 MP`)).toBeVisible()
  }
  await expect(mias.getByText(/Faltan \d+ MP/)).toHaveCount(0)
  await expect(finalizar).toBeEnabled()
  await page.screenshot({ path: 'test-results/planta-mp-completa-1180.png', fullPage: true })

  await finalizar.click()
  await expect(page.getByText('Listo: finalizaste Lavandina · 1200 L')).toBeVisible()
  await expect(page.getByText('No tenés tareas en curso.')).toBeVisible()
})

test('equipo: sumarme a una fabricación en curso y salir de la orden', async ({ page }) => {
  const { llamadas } = await simularSupabase(page, 'planta', { equipo: true })
  await page.goto('planta?tanque=T-01')
  await page.getByRole('button', { name: /Laura Paz/ }).click()

  // la tablet es de las fabricantes: no ofrece envasados ni fraccionados
  await expect(page.getByRole('article', { name: /× / })).toHaveCount(0)

  const enCurso = page.getByRole('region', { name: 'En curso para sumarme' })
  await expect(enCurso.getByText('Con: Rosa Díaz')).toBeVisible()
  await enCurso.getByRole('button', { name: 'Sumarme' }).click()
  await page.getByRole('dialog', { name: 'Confirmar' }).getByRole('button', { name: 'Confirmar' }).click()

  const mias = page.getByRole('region', { name: 'Mis tareas' })
  const tarjeta = mias.getByRole('article', { name: /Lavandina · 800 L/ })
  await expect(tarjeta.getByText('Con: Rosa Díaz')).toBeVisible()
  expect(llamadas.at(-1)).toMatchObject({ p_id: 'F2', p_accion: 'sumarse', p_empleado_id: 'E1' })

  // dejar una fabricación a medias pide los litros que fabricó (032)
  await tarjeta.getByRole('button', { name: 'Salir de la orden' }).click()
  const cuanto = page.getByRole('dialog', { name: '¿Cuántos litros fabricaste?' })
  await cuanto.getByRole('textbox').fill('120')
  await page.screenshot({ path: 'test-results/planta-salir-1180.png', fullPage: true })
  await cuanto.getByRole('button', { name: 'Confirmar' }).click()

  await expect(mias.getByRole('article', { name: /Lavandina · 800 L/ })).toHaveCount(0)
  expect(llamadas.at(-1)).toMatchObject({
    p_id: 'F2', p_accion: 'salir', p_empleado_id: 'E1', p_cantidades: [{ empleado_id: 'E1', cantidad: 120, unidad: 'L' }],
  })
  // sigue en curso para sumarse (Rosa continúa)
  await expect(enCurso.getByText('Con: Rosa Díaz')).toBeVisible()
})

test('parámetros de liberación: la fabricante carga y envía a liberación (aprueban admin o encargada, 037)', async ({ page }) => {
  const { controlesRegistrados, parametrosEnviados } = await simularSupabase(page, 'planta', { enControl: true })
  await page.goto('planta?tanque=T-01')
  await page.getByRole('button', { name: /Laura Paz/ }).click()

  const grupo = page.getByRole('region', { name: 'Parámetros de liberación' })
  await expect(grupo.getByText('Intento 1')).toBeVisible()
  // la tarjeta en liberación también tiene el título al lado del tanque
  const tarjeta = grupo.getByRole('article').first()
  const caja = (await tarjeta.boundingBox())!
  expect((await tarjeta.locator('.tarea-titulo').boundingBox())!.x - caja.x).toBeLessThan(160)
  await page.screenshot({ path: 'test-results/planta-en-control-1180.png', fullPage: true })
  await grupo.getByRole('button', { name: 'Parámetros de liberación' }).click()

  await expect(page.getByText(/Parámetros de liberación — Intento 1/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Aprobar' })).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Lleva parámetros' }).check()
  await page.getByLabel('pH').fill('7,5')
  await page.getByLabel('Densidad').fill('1,02')
  await page.getByLabel('Viscosidad').fill('850')
  await page.getByRole('group', { name: 'Perfume' }).getByRole('button', { name: 'OK', exact: true }).click()
  await page.getByRole('group', { name: 'Visual' }).getByRole('button', { name: 'OK', exact: true }).click()
  await page.screenshot({ path: 'test-results/planta-control-1180.png', fullPage: true })
  await page.getByRole('button', { name: 'Enviar a liberación' }).click()
  await page.getByRole('button', { name: 'Sí, enviar' }).click()

  await expect(page.getByText(/Parámetros de liberación — Intento/)).toHaveCount(0)
  expect(controlesRegistrados).toHaveLength(0)
  expect(parametrosEnviados).toHaveLength(1)
  expect(parametrosEnviados[0]).toMatchObject({
    p_fab_id: 'F1',
    p_ph: 7.5,
    p_densidad: 1.02,
    p_viscosidad: 850,
    p_con_parametros: true,
    p_perfume_ok: true,
    p_visual_ok: true,
    p_empleado: 'E1',
  })
})
