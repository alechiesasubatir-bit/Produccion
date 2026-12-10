import { expect, test } from '@playwright/test'
import { simularSupabase } from './mocks'

test.use({ viewport: { width: 1440, height: 900 } })

test('historial, KPIs y alertas', async ({ page }) => {
  await simularSupabase(page, 'panel')
  await page.goto('panel/historial')

  // el Historial agrupa por lote: la fabricación y el envasado de L-1 van en una fila (más la cabecera)
  await expect(page.getByRole('row')).toHaveCount(2)
  await expect(page.getByRole('row', { name: 'Abrir la ficha: lote L-1 de Lavandina' })).toContainText('Laura Paz, Rosa Díaz')
  await page.screenshot({ path: 'test-results/historial-1440.png', fullPage: true })
  const descarga = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar Excel' }).click()
  expect((await descarga).suggestedFilename()).toMatch(/^prodcontrol-historial-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.xlsx$/)

  await page.getByRole('link', { name: 'KPIs' }).click()
  await page.getByRole('button', { name: 'Ranking' }).click()
  await expect(page.getByRole('row', { name: /Rosa Díaz/ })).toContainText('🥇')
  await page.screenshot({ path: 'test-results/kpis-1440.png', fullPage: true })

  await expect(page.getByRole('link', { name: /Alertas/ })).toContainText('1')
  await page.getByRole('link', { name: /Alertas/ }).click()
  await page.getByRole('region', { name: 'Activas' }).getByRole('button', { name: 'Posponer 1 hora' }).click()
  await expect(page.getByRole('region', { name: 'Pospuestas y leídas' })).toContainText('más de 9 horas')
  await page.screenshot({ path: 'test-results/alertas-1440.png', fullPage: true })
})

test('historial: tocar una fila abre la ficha con todo el detalle de la orden', async ({ page }) => {
  await simularSupabase(page, 'panel')
  const hoy = new Date().toISOString().slice(0, 10)
  const t = (hm: string) => `${hoy}T${hm}:00Z`
  const tramo = (empleado_id: string, nombre: string, desde: string, hasta: string, cantidad: number, minutos: number) => ({
    empleado_id, nombre, desde: t(desde), hasta: t(hasta), cantidad, unidad: 'L', cantidad_corregida: null, minutos,
  })
  const ficha = {
    entidad: 'fabricacion', id: 'H9', estado: 'finalizada', producto: 'Detergente Clásico', color: '#0d9488', tanque_codigo: 'T-04',
    presentacion: null, cantidad: null, litros: 1400, litros_equiv: null, lote: 'L-2611', descripcion: null,
    operaria_1: 'E1', operaria_1_nombre: 'Laura Paz', operaria_2: 'E2', operaria_2_nombre: 'Rosa Díaz',
    inicio: t('11:00'), fin: t('14:10'), created_at: t('10:30'), min_brutos: 190, min_pausa: 25, min_efectivos: 165, dia: hoy,
    participaciones: [tramo('E1', 'Laura Paz', '11:00', '14:10', 900, 165), tramo('E2', 'Rosa Díaz', '12:15', '14:10', 500, 90)],
    etiqueta: null, origen: 'formula', lote_doc: null, consumibles: [], registro: null, producto_tipo: 'liquido',
    controles: [
      { intento: 1, resultado: 'rechazado', con_parametros: true, ph: 9.4, densidad: 1.02, viscosidad: 620, perfume_ok: true, perfume_comentario: null,
        visual_ok: false, visual_comentario: 'turbio', observaciones: 'Se agrega espesante', firmado_nombre: 'Marta Sol', origen: 'tablet', created_at: t('13:35') },
      { intento: 2, resultado: 'aprobado', con_parametros: true, ph: 8.1, densidad: 1.03, viscosidad: 850, perfume_ok: true, perfume_comentario: null,
        visual_ok: true, visual_comentario: null, observaciones: null, firmado_nombre: 'Marta Sol', origen: 'tablet', created_at: t('14:20') },
    ],
  }
  const ev = (hm: string, accion: string, empleado_id: string | null, datos: object | null = null) => ({
    at: t(hm), accion, empleado_id, usuario_id: null, entidad: 'fabricacion', datos,
  })
  await page.route('**/rest/v1/v_historial**', (r) => r.fulfill({ json: [ficha] }))
  await page.route('**/rest/v1/v_nombres_operarias**', (r) =>
    r.fulfill({ json: [{ empleado_id: 'E1', nombre: 'Laura Paz' }, { empleado_id: 'E2', nombre: 'Rosa Díaz' }, { empleado_id: 'E4', nombre: 'Marta Sol' }] }),
  )
  await page.route('**/rest/v1/eventos**', (r) =>
    r.fulfill({
      json: [
        ev('10:30', 'crear', null), ev('11:00', 'iniciar', 'E1'), ev('12:15', 'sumarse', 'E2'), ev('12:40', 'pausar', 'E1'),
        ev('13:05', 'reanudar', 'E1'), ev('13:30', 'finalizar', 'E1'), ev('13:35', 'rechazar', 'E4', { motivo: 'visual No OK (turbio); Se agrega espesante' }),
        ev('14:10', 'finalizar', 'E1'), ev('14:20', 'aprobar', 'E4', { motivo: '' }),
      ],
    }),
  )
  // una fórmula de verdad trae una docena de MP
  const mps = Array.from({ length: 12 }, (_, i) => ({
    id: `M${i}`, fabricacion_id: 'H9', orden: i + 1, codigo: `9001${String(i).padStart(2, '0')}`,
    descripcion: ['Agua desionizada', 'Lauril éter sulfato', 'Cocamida', 'Sal', 'Perfume limón', 'Colorante verde'][i % 6],
    cantidad: 100 - i * 7, lote: `LT-${300 + i}`, pesado: true, cargado_por: 'E1', cargado_at: t('11:20'),
  }))
  await page.route('**/rest/v1/fabricacion_mp**', (r) => r.fulfill({ json: mps }))
  await page.goto('panel/historial')
  await page.getByRole('row', { name: /Detergente Clásico/ }).click()
  const dialogo = page.getByRole('dialog', { name: 'Detergente Clásico' })
  await expect(dialogo).toBeVisible()
  await expect(dialogo.getByRole('region', { name: 'Quién trabajó y cuándo' })).toContainText('Rosa Díaz')
  await expect(dialogo.getByText('Marta Sol aprobó los parámetros de liberación')).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/historial-ficha-1440.png' })
  // en 1440×900 todo entra sin scroll: ni la ventana ni sus columnas desbordan
  const desborda = await dialogo.evaluate((el) =>
    [el, ...el.querySelectorAll('.ficha-col')].some((x) => x.scrollHeight > x.clientHeight + 1),
  )
  expect(desborda).toBe(false)
  await page.keyboard.press('Escape')
  await expect(dialogo).toHaveCount(0)

  // en un teléfono la ficha ocupa todo el ancho
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('row', { name: /Detergente Clásico/ }).click()
  await expect(dialogo).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/historial-ficha-390.png' })
})
