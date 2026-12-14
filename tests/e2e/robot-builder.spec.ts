import { test, expect } from '@playwright/test'

test('mobile builder, undo and board switch', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const lang of ['ru', 'kk', 'en']) {
    await page.goto('/' + lang + '/electronics/lab?build=3d')
    const dialog = page.getByTestId('robot-builder')
    const board = dialog.getByRole('combobox')
    await expect(board).toHaveValue('uno')
    await board.selectOption('esp32')
    await expect(board).toHaveValue('esp32')
    await expect(dialog.locator('[data-piece="@board"]')).toContainText('ESP32')
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (lang === 'ru') {
      await page.getByTestId('mount').click()
      await dialog.getByRole('button', { name: 'Отменить', exact: true }).click()
      await expect(page.getByTestId('mount')).toHaveText('Установить')
    }
  }
})

test('3D assembly → Arena → laboratory with both boards', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop')
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Rover-' + new URL(page.url()).searchParams.get('board') : undefined))
  const byId = (id: string) => page.getByTestId(id)
  const piece = (id: string) => page.locator('[data-piece="' + id + '"]')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const builder = byId('robot-builder')
  for (const board of ['uno', 'esp32']) {
    await page.goto('/ru/electronics/lab?board=' + board)
    await expect(page.locator('[data-board="' + board + '"]')).toHaveAttribute('aria-pressed', 'true')
    if (board === 'esp32') await byId('robot-example').click()
    await byId('robot-build').click()
    await expect(builder).toBeVisible()
    if (board === 'uno') {
      await expect(byId('to-arena')).toBeDisabled()
      for (const id of ['@frame', '@board', '@caster']) {
        await piece(id).click()
        await byId('mount').click()
      }
      for (const kind of ['motor', 'motor', 'ultrasonic', 'ir']) await page.locator('[data-module="' + kind + '"]').click()
      await piece('@wheels').click()
      await byId('mount').click()
      await click('Загрузить код примера')
    }
    await piece('@wheels').click()
    await click('80 мм')
    await click('4 см')
    await piece('@board').click()
    await byId('mount').click()
    await expect(byId('to-arena')).toBeDisabled()
    await byId('mount').click()
    await expect(byId('to-arena')).toBeEnabled()
    for (const id of ['@gps', '@gyro']) {
      await piece(id).click()
      await byId('mount').click()
    }
    await click('Сохранить робота')
    await byId('to-arena').click()
    await expect(page).toHaveURL(new RegExp('/ru/arena\\?robot=' + board))
    await expect(byId('robot-data')).toContainText('62.5', { timeout: 60000 })
    await expect(page.getByLabel('Оба колеса')).toHaveValue('80')
    await byId('robot-run').click()
    await expect(byId('robot-serial')).toContainText('IR=0', { timeout: 30000 })
    await click('Сброс')
    await click('Вручную')
    await expect(page.getByRole('button', { name: 'Пауза' })).toBeEnabled()
    await page.keyboard.down('ArrowUp')
    await expect(byId('robot-data')).toContainText('200 rpm')
    await page.keyboard.up('ArrowUp')
    await click('К конструктору')
    await expect(builder).toBeVisible()
    await page.reload()
    await piece('@wheels').click()
    await expect(builder.getByRole('button', { name: '4 см' })).toHaveAttribute('aria-pressed', 'true')
    await page.goto('/ru/arena')
    await expect(page.getByRole('button', { name: /Мой робот/ }).first()).toBeVisible()
  }
  const picker = page.getByLabel('Загрузить из лаборатории')
  await expect(picker.locator('option')).toHaveCount(3)
  await picker.selectOption({ index: 2 })
  await expect(page).toHaveURL(/arena\?robot=uno/)
  await expect(byId('robot-data')).toContainText('GPS X')
  await expect(byId('robot-data')).toContainText('Гироскоп')
  expect(errors).toEqual([])
})
