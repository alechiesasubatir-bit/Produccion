import { expect, test } from '@playwright/test'

// La DEMO no usa mocks: el simulador vive en la página. Se verifica que nada salga a la red.
test.use({ viewport: { width: 1440, height: 900 } })

test('demo pública: sin usuario, en vivo, se puede tocar y no sale a la red', async ({ page }) => {
  const externas: string[] = []
  page.on('request', (r) => {
    const host = new URL(r.url()).hostname
    if (!['localhost', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(host)) externas.push(r.url())
  })

  await page.goto('demo')
  await expect(page.getByText('DEMO · datos de prueba')).toBeVisible()
  await expect(page.locator('.linea-estaciones > li')).toHaveCount(4)
  expect(await page.getByRole('article').count()).toBeGreaterThan(8)

  // el tiempo simulado corre
  const hora = page.getByRole('timer', { name: 'Hora simulada' })
  const antes = await hora.textContent()
  await page.getByRole('button', { name: '300×' }).click()
  await expect(hora).not.toHaveText(antes ?? '', { timeout: 5000 })
  await page.screenshot({ path: 'test-results/demo-flujo-1440.png' })

  // en pausa, iniciar una orden de la cola la pasa a Fabricando
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  const cola = page.getByRole('region', { name: 'Cola' })
  const tarjeta = cola.getByRole('article').first()
  const nombre = (await tarjeta.getAttribute('aria-label'))!
  // la tarjeta es compacta: las acciones están en el detalle que abre al tocarla
  await tarjeta.getByRole('button', { name: /^Ver detalle de / }).click()
  await page.getByRole('dialog', { name: /^Detalle de / }).getByRole('button', { name: 'Iniciar' }).click()
  // sin fabricante no se inicia (031): el panel pregunta quién la fabrica
  const quien = page.getByRole('dialog', { name: '¿Quién la fabrica?' })
  await quien.getByRole('radio', { disabled: false }).first().check()
  await quien.getByRole('checkbox', { name: /está limpio/ }).check()
  await quien.getByRole('button', { name: 'Confirmar' }).click()
  await expect(quien).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Tanques' }).getByRole('article', { name: nombre })).toBeVisible()

  await page.getByRole('link', { name: 'Planta' }).click()
  await expect(page.getByRole('button', { name: 'Tanque T-16' })).toBeVisible()

  await page.getByRole('link', { name: 'Monitor' }).click()
  await expect(page.getByRole('region', { name: 'Tanques' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Tanques' })).toHaveCount(0)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/demo-monitor-1920.png' })
  await page.getByRole('link', { name: 'Salir del monitor' }).click()
  await expect(page).toHaveURL(/\/demo$/)

  expect(externas).toEqual([])
})

test('demo: la pestaña Tablet muestra la app de planta y una acción se ve en el flujo', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('link', { name: 'Tablet' }).click()
  const tablet = page.getByRole('region', { name: 'Vista de la tablet' })
  await expect(tablet.getByText('Control de Producción')).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-tablet-1440.png' })
  // elegir una operaria: entra directo, sin PIN
  await tablet.locator('.quien-boton').first().click()
  await expect(tablet.getByRole('button', { name: 'No soy yo' })).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-tablet-tareas-1440.png' })

  // tomar una fabricación en cola y verla en Fabricando (mismo simulador que el panel)
  const tarea = tablet.getByRole('region', { name: 'Disponibles para tomar' }).getByRole('article').filter({ hasText: 'En cola' }).filter({ has: page.getByRole('img') }).first()
  const nombre = (await tarea.getAttribute('aria-label'))!
  await tarea.getByRole('button', { name: 'Tomar' }).click()
  // antes de iniciar: tanque limpio (034) y, si el producto no tiene plazo, la fecha de vencimiento
  const antes = tablet.getByRole('dialog', { name: 'Antes de iniciar' })
  await antes.getByRole('checkbox').check()
  const fecha = antes.getByLabel('Fecha de vencimiento')
  if (await fecha.isVisible()) await fecha.fill('2030-01-31')
  await antes.getByRole('button', { name: 'Iniciar' }).click()
  await page.getByRole('link', { name: 'Flujo' }).click()
  await expect(page.getByRole('region', { name: 'Tanques' }).getByRole('article', { name: nombre })).toBeVisible()
})

test('demo: una operaria se suma a una orden en curso y el flujo muestra a las dos', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('link', { name: 'Tablet' }).click()
  const tablet = page.getByRole('region', { name: 'Vista de la tablet' })
  await tablet.locator('.quien-boton').first().click()
  const quien = ((await tablet.getByRole('heading', { level: 1 }).textContent()) ?? '').replace('Hola, ', '')

  // sumarse a una fabricación que está en marcha (siempre hay varias en la demo)
  const enCurso = tablet.getByRole('region', { name: 'En curso para sumarme' })
  const orden = enCurso.getByRole('article').filter({ hasText: 'Fabricando' }).filter({ has: page.locator('.tarea-con') }).first()
  const tanque = (await orden.locator('.tarea-tanque').textContent())!
  const otra = ((await orden.locator('.tarea-con').textContent()) ?? '').replace('Con: ', '')
  await orden.getByRole('button', { name: 'Sumarme' }).click()
  await tablet.getByRole('dialog', { name: 'Confirmar' }).getByRole('button', { name: 'Confirmar' }).click()
  await expect(tablet.getByRole('region', { name: 'Mis tareas' }).getByRole('article').filter({ hasText: tanque })).toBeVisible()

  // en el flujo la tarjeta de esa fabricación lista a las dos operarias
  await page.getByRole('link', { name: 'Flujo' }).click()
  const tarjeta = page.getByRole('region', { name: 'Tanques' }).getByRole('article').filter({ hasText: tanque })
  const operarias = tarjeta.locator('.tf-operarias')
  await expect(operarias).toContainText(quien)
  await expect(operarias).toContainText(otra.split(' · ')[0])
  await page.screenshot({ path: 'test-results/demo-dos-operarias-1440.png' })
})

test('demo: una fabricación «En liberación» aparece en el flujo', async ({ page }) => {
  await page.goto('demo')
  // en pausa: el estado inicial de la demo ya trae una fabricación esperando control
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  const enControl = page.getByRole('region', { name: 'Tanques' }).getByRole('article').filter({ hasText: 'En liberación' })
  await expect(enControl.first()).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-en-control-1440.png' })
})

// PDF de envasado inventado (e2e/fixtures/ENVASADO-PRUEBA.pdf, hecho con scripts/pdf-desde-fragmentos.mjs): 600 × 1.5 L
// es todo el granel de stock de la demo (900 L en T-16), así que al finalizar el envasado la fabricación se cierra.
test('demo: envasado desde el PDF → tanque sugerido → crear → panel: asignar, ver consumibles, finalizar → se cierra la fabricación', async ({ page }) => {
  test.setTimeout(60_000) // leer el PDF con pdf.js y recorrer el panel puede pasar de los 30 s en una máquina cargada
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByRole('button', { name: 'Envasado', exact: true }).click()
  await d.getByRole('button', { name: 'Subir PDF', exact: true }).click()
  await d.getByLabel('PDF de envasado').setInputFiles('e2e/fixtures/ENVASADO-PRUEBA.pdf')

  const tarjeta = d.getByRole('region', { name: /x 1\.5 L/ })
  // leer el PDF (pdf.js en el navegador) puede pasar de los 5 s por defecto en una máquina cargada
  await expect(tarjeta.getByRole('heading')).toHaveText('Lote 99001 · Limpiador Prueba x 1.5 L · 600', { timeout: 20_000 })
  await expect(tarjeta.getByLabel('Producto del granel')).toHaveText(/Limpiador Prueba \(Granel\)/)
  await expect(tarjeta.getByLabel('Presentación')).toHaveValue('dr7')
  // el tanque con ese granel aparece sugerido, con los litros sin asignar
  await expect(tarjeta.getByLabel('Tanque', { exact: true }).locator('option:checked')).toHaveText('T-16 · lote G-9001 · quedan 900 L sin asignar')
  await page.screenshot({ path: 'test-results/demo-envasado-pdf-1440.png', fullPage: true })
  await tarjeta.getByRole('button', { name: 'Crear', exact: true }).click()
  await expect(tarjeta.getByText('Creada')).toBeVisible()
  await d.getByRole('button', { name: 'Cerrar' }).click()

  // la demo es aleatoria: si todas las operarias están ocupadas, se pausa una orden en marcha para liberarlas
  // (en Envasado los envasados van dentro de su tanque: se toca la fila del que está envasando)
  const enMarcha = page
    .getByRole('region', { name: /^(Envasado|Fraccionado)$/ })
    .getByRole('button', { name: /^Ver detalle de / })
    .filter({ hasText: /envasando|fraccionado/i })
    .first()
  await enMarcha.click()
  await page.getByRole('dialog', { name: /^Detalle de / }).getByRole('region', { name: 'Acciones' }).getByRole('button', { name: 'Pausar' }).click()
  // pausar pide lo hecho hasta ahora (072)
  const hecho = page.getByRole('dialog').filter({ has: page.locator('.declarar-input') })
  await hecho.locator('.declarar-input').first().fill('10')
  await hecho.getByRole('button', { name: 'Confirmar' }).click()
  await expect(hecho).toHaveCount(0)
  await page.keyboard.press('Escape')

  // el envasado lo maneja la encargada desde el panel (la tablet es solo de fabricaciones):
  // asigna una operaria, ve los consumibles (no llevan lote) y finaliza declarando lo envasado
  // va dentro del tanque T-16, que ya está en Envasado
  const nuevo = page.getByRole('button', { name: /^Ver detalle de Limpiador Prueba x 1\.5 L/ })
  await nuevo.click()
  const detalle = page.getByRole('dialog', { name: /^Detalle de / })
  await detalle.getByRole('button', { name: 'Asignar operarias' }).click()
  const asignar = page.getByRole('dialog', { name: 'Asignar operarias' })
  await asignar.getByRole('checkbox', { disabled: false }).first().check()
  await asignar.getByRole('button', { name: 'Confirmar' }).click()
  // al empezar sigue dentro de su tanque: el detalle queda abierto
  await expect(detalle.getByRole('button', { name: 'Finalizar' })).toBeVisible()

  const consumibles = detalle.getByRole('region', { name: 'Consumibles' })
  await expect(consumibles.getByRole('listitem')).toHaveCount(3)
  await expect(consumibles.getByText('900201')).toBeVisible()
  await expect(consumibles.getByRole('textbox')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/demo-envasado-consumibles-1440.png', fullPage: true })
  await detalle.getByRole('button', { name: 'Finalizar' }).click()
  const cuanto = page.getByRole('dialog').filter({ has: page.locator('.declarar-input') })
  await cuanto.locator('.declarar-input').fill('900')
  await cuanto.getByRole('button', { name: 'Confirmar' }).click()
  // al finalizar ya no pregunta si sobró o faltó: la diferencia la pide la base (045)
  await expect(page.getByRole('dialog', { name: '¿Sobró o faltó producto?' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // terminado, sigue a la vista solo porque le falta el etiquetado (062/063)
  await expect(page.getByRole('article').filter({ hasText: 'Limpiador Prueba x 1.5 L' })).toContainText('Falta etiquetado')

  // la fabricación quedó cerrada: el tanque vuelve a estar libre
  await page.getByRole('link', { name: 'Planta' }).click()
  await expect(page.getByRole('button', { name: 'Tanque T-16' })).toContainText(/libre/i)
})

test('demo: Pausa General → la planta queda en pausa → Arranque la levanta', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  const franja = page.getByRole('status').filter({ hasText: 'Planta en pausa general desde' })
  await expect(franja).toHaveCount(0)

  // la demo siempre arranca con órdenes en marcha: cargar la cantidad de cada operaria y confirmar
  await page.getByRole('button', { name: 'Pausa General' }).click()
  const pausa = page.getByRole('dialog', { name: 'Pausa General' })
  await expect(pausa.locator('.pg-orden').first()).toBeVisible()
  for (const campo of await pausa.getByLabel(/^Cantidad de /).all()) await campo.fill('10')
  await pausa.getByRole('button', { name: 'Confirmar pausa' }).click()
  await expect(pausa).toHaveCount(0)
  await expect(franja).toBeVisible()
  await expect(page.getByRole('button', { name: /Arranque/ })).toContainText('en pausa desde')
  await page.screenshot({ path: 'test-results/demo-pausa-general-1440.png' })

  // la tablet de la demo queda bloqueada igual
  await page.getByRole('link', { name: 'Tablet' }).click()
  await expect(page.getByText('— la encargada la levanta con Arranque', { exact: false })).toBeVisible()
  await page.getByRole('link', { name: 'Flujo' }).click()

  // Arranque: se reanuda lo que estaba en curso con sus operarias; una orden sin operarias no se reanuda
  await page.getByRole('button', { name: /Arranque/ }).click()
  const arranque = page.getByRole('dialog', { name: 'Arranque' })
  await expect(arranque.locator('.pg-orden').first()).toBeVisible()
  for (const orden of await arranque.locator('.pg-orden').filter({ has: page.locator('.campo-error') }).all()) {
    await orden.getByRole('checkbox', { name: 'Reanudar' }).uncheck()
  }
  await arranque.getByRole('button', { name: 'Confirmar arranque' }).click()
  await expect(arranque).toHaveCount(0)
  await expect(franja).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Pausa General' })).toBeVisible()
})

test('demo: Planta entra entera en una pantalla de 1440×900, sin scroll', async ({ page }) => {
  await page.goto('demo/tanques')
  await expect(page.getByRole('region', { name: 'Planta' })).toBeVisible()
  const alto = await page.evaluate(() => document.documentElement.scrollHeight)
  expect(alto).toBeLessThanOrEqual(900)
})

test('demo: con la planta en pausa, el detalle de un tanque no tapa la franja', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: 'Pausa General' }).click()
  const pausa = page.getByRole('dialog', { name: 'Pausa General' })
  await expect(pausa.locator('.pg-orden').first()).toBeVisible()
  for (const campo of await pausa.getByLabel(/^Cantidad de /).all()) await campo.fill('10')
  await pausa.getByRole('button', { name: 'Confirmar pausa' }).click()
  await page.getByRole('link', { name: 'Planta' }).click()
  await page.getByRole('button', { name: /^Tanque T-/ }).first().click()
  const franja = await page.locator('.franja-pausa').boundingBox()
  const detalle = await page.locator('.tanques > .detalle-tanque').boundingBox()
  expect(detalle!.y).toBeGreaterThanOrEqual(franja!.y + franja!.height)
})

test('demo: una fabricación queda en cola sin tanque y después se le asigna uno', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByLabel('Tanque').selectOption('sin-tanque')
  await d.getByLabel('Producto').selectOption({ index: 1 })
  await d.getByLabel('Litros').fill('600')
  await d.getByLabel('Lote').fill('L-SIN-TANQUE')
  // sin materias primas no se crea (038)
  await d.getByLabel('Código de MP 1').fill('A1')
  await d.getByLabel('Descripción de MP 1').fill('Agua')
  await d.getByLabel('Cantidad de MP 1').fill('100')
  await d.getByRole('button', { name: 'Crear orden' }).click()
  await d.getByRole('button', { name: 'Listo' }).click()
  await expect(d).toHaveCount(0)

  const tarjeta = page.getByRole('article').filter({ hasText: 'Sin tanque' }).first()
  await expect(tarjeta).toBeVisible()
  await tarjeta.getByRole('button', { name: /^Ver detalle de / }).click()
  const detalle = page.getByRole('dialog', { name: /^Detalle de / })
  await expect(detalle.getByRole('button', { name: 'Iniciar' })).toHaveCount(0)
  await detalle.getByRole('button', { name: 'Asignar tanque' }).click()
  let asignar = page.getByRole('dialog', { name: 'Asignar tanque' })
  await expect(asignar.getByRole('radio').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-asignar-tanque-1440.png' })
  const libres = asignar.getByRole('radio', { disabled: false })
  if ((await libres.count()) === 0) {
    // la demo arranca con la planta llena: se cancela una fabricación en cola para liberar su tanque
    await asignar.getByRole('button', { name: 'Cancelar' }).click()
    const enCola = page.getByRole('article').filter({ hasNotText: 'Sin tanque' }).filter({ has: page.getByText('En cola', { exact: true }) })
    await enCola.first().getByRole('button', { name: /^Ver detalle de / }).click()
    const otra = page.getByRole('dialog', { name: /^Detalle de / })
    await otra.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await otra.getByRole('button', { name: '¿Seguro?' }).click()
    await tarjeta.getByRole('button', { name: /^Ver detalle de / }).click()
    await page.getByRole('dialog', { name: /^Detalle de / }).getByRole('button', { name: 'Asignar tanque' }).click()
    asignar = page.getByRole('dialog', { name: 'Asignar tanque' })
  }
  const primero = asignar.getByRole('radio', { disabled: false }).first()
  await primero.click()
  const codigo = (await primero.locator('.at-codigo').textContent())!.trim()
  await asignar.getByRole('button', { name: `Asignar ${codigo}` }).click()
  await expect(asignar).toHaveCount(0)
  await expect(page.getByRole('article').filter({ hasText: codigo }).filter({ hasText: /En cola/i }).first()).toBeVisible()
})

test('demo: una fabricación con «Prioridad alta» entra primera en la cola y se reordena arrastrando (030)', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByLabel('Tanque').selectOption('sin-tanque')
  await d.getByLabel('Producto').selectOption({ index: 1 })
  await d.getByLabel('Litros').fill('600')
  await d.getByLabel('Lote').fill('L-ALTA')
  // sin materias primas no se crea (038)
  await d.getByLabel('Código de MP 1').fill('A1')
  await d.getByLabel('Descripción de MP 1').fill('Agua')
  await d.getByLabel('Cantidad de MP 1').fill('100')
  await d.getByRole('checkbox', { name: /Prioridad alta/ }).check()
  await d.getByRole('button', { name: 'Crear orden' }).click()
  await d.getByRole('button', { name: 'Listo' }).click()
  await expect(d).toHaveCount(0)

  const cola = page.getByRole('region', { name: 'Cola' })
  const tarjetas = cola.getByRole('article')
  await expect(tarjetas.first()).toContainText('Alta')
  expect(await tarjetas.count()).toBeGreaterThan(1)
  await page.screenshot({ path: 'test-results/demo-cola-prioridad-1440.png' })

  // arrastrar la primera (la prioritaria) por su asa hasta debajo de la segunda
  const primera = (await tarjetas.nth(0).getAttribute('aria-label'))!
  const segunda = (await tarjetas.nth(1).getAttribute('aria-label'))!
  const asa = cola.getByRole('button', { name: /^Mover / }).first()
  const desde = (await asa.boundingBox())!
  const hasta = (await tarjetas.nth(1).boundingBox())!
  await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) {
    // una tarjeta más abajo: lo que mide la segunda más el espacio entre tarjetas
    await page.mouse.move(desde.x + desde.width / 2, desde.y + desde.height / 2 + ((hasta.height + 8) * i) / 10)
  }
  await page.mouse.up()
  await expect(tarjetas.nth(0)).toHaveAttribute('aria-label', segunda)
  await expect(tarjetas.nth(1)).toHaveAttribute('aria-label', primera)
  // quedó guardado: sigue así después de que el flujo se recarga solo
  await page.getByRole('button', { name: '60×' }).click()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await expect(tarjetas.nth(1)).toHaveAttribute('aria-label', primera)
  await page.screenshot({ path: 'test-results/demo-cola-arrastre-1440.png' })
})

test('demo: al crear una fabricación se le carga el envasado desde la misma ventana (PDF o a mano)', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.getByRole('button', { name: '+ Nueva orden' }).click()
  const d = page.getByRole('dialog', { name: 'Nueva orden' })
  await d.getByLabel('Tanque').selectOption('sin-tanque')
  await d.getByLabel('Producto').selectOption({ index: 1 })
  await d.getByLabel('Litros').fill('600')
  await d.getByLabel('Lote').fill('L-CON-ENV')
  // sin materias primas no se crea (038)
  await d.getByLabel('Código de MP 1').fill('A1')
  await d.getByLabel('Descripción de MP 1').fill('Agua')
  await d.getByLabel('Cantidad de MP 1').fill('100')
  await d.getByRole('button', { name: 'Crear orden' }).click()
  await expect(d.getByRole('status')).toContainText('Fabricación creada')
  await page.screenshot({ path: 'test-results/demo-fabricacion-creada-1440.png' })
  await d.getByRole('button', { name: 'Cargar envasado para esta fabricación' }).click()
  await expect(d.getByRole('group', { name: 'Tipo de orden' }).getByRole('button', { name: 'Envasado', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(d.getByLabel('PDF de envasado')).toBeAttached()
  await d.getByRole('button', { name: 'Cargar a mano' }).click()
  await expect(d.getByLabel('Fabricación a envasar').locator('option:checked')).toContainText('L-CON-ENV')
  await page.screenshot({ path: 'test-results/demo-envasado-de-fabricacion-1440.png' })
})

test('demo: la última deja un fraccionado sin terminar (declara en u) y otra lo retoma (032/033)', async ({ page }) => {
  await page.goto('demo')
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  const col = page.getByRole('region', { name: 'Fraccionado' })
  // una tarjeta con nombre único en el tablero (hay fraccionados del mismo producto)
  let nombre = ''
  // una tarjeta en marcha con nombre único entre las que están en marcha (las de la cola no cuentan)
  for (const t of await col.getByRole('article').filter({ hasNotText: /En cola|Sin nadie/i }).all()) {
    const n = (await t.getAttribute('aria-label'))!
    if ((await col.getByRole('article', { name: n, exact: true }).filter({ hasNotText: /En cola/i }).count()) === 1) {
      nombre = n
      break
    }
  }
  test.skip(nombre === '', 'la demo arrancó sin un fraccionado en marcha')
  const laTarjeta = () => col.getByRole('article', { name: nombre, exact: true }).filter({ hasNotText: /En cola/i })

  // se saca a cada operaria (la última incluida) declarando unidades
  for (let i = 0; i < 4; i++) {
    await laTarjeta().getByRole('button', { name: /^Ver detalle de / }).click()
    const detalle = page.getByRole('dialog', { name: /^Detalle de / })
    const sacar = detalle.getByRole('region', { name: 'Acciones' }).getByRole('button', { name: 'Sacar operaria' })
    // sin nadie ya no hay a quién sacar
    if (await sacar.isDisabled()) {
      await page.keyboard.press('Escape')
      break
    }
    await sacar.click()
    const quien = page.getByRole('dialog', { name: 'Sacar operaria' })
    await quien.getByRole('radio').first().check()
    await quien.getByRole('button', { name: 'Confirmar' }).click()
    const cuanto = page.getByRole('dialog', { name: /^¿Cuántas unidades fraccionó / })
    await expect(cuanto.getByText('u', { exact: true })).toBeVisible()
    await cuanto.getByRole('textbox').fill('10')
    await cuanto.getByRole('button', { name: 'Confirmar' }).click()
    await page.keyboard.press('Escape')
  }
  await expect(laTarjeta().getByText('Sin nadie: asigná quién sigue')).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-sin-terminar-1440.png' })

  // otra operaria lo retoma
  await laTarjeta().getByRole('button', { name: /^Ver detalle de / }).click()
  await page.getByRole('dialog', { name: /^Detalle de / }).getByRole('region', { name: 'Acciones' }).getByRole('button', { name: 'Reanudar' }).click()
  const retoma = page.getByRole('dialog', { name: '¿Quién reanuda?' })
  await retoma.getByRole('radio', { disabled: false }).first().check()
  await retoma.getByRole('button', { name: 'Confirmar' }).click()
  await page.keyboard.press('Escape')
  await expect(laTarjeta().getByText('Sin nadie: asigná quién sigue')).toHaveCount(0)
})

test('la lengüeta de Terminadas no tapa «+ Nueva orden»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('demo')
  const boton = (await page.getByRole('button', { name: '+ Nueva orden' }).boundingBox())!
  const leng = (await page.getByRole('button', { name: /Terminadas hoy/ }).boundingBox())!
  const seTocan = boton.x + boton.width > leng.x && boton.y < leng.y + leng.height && boton.y + boton.height > leng.y
  expect(seTocan).toBe(false)
})

test('Planta: el nombre del producto de cada tanque se lee entero', async ({ page }) => {
  await page.goto('demo/tanques')
  const nombre = page.locator('.col-tanque-producto').first()
  await nombre.waitFor()
  expect(await nombre.evaluate((e) => getComputedStyle(e).textOverflow)).not.toBe('ellipsis')
  expect(await nombre.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
})

