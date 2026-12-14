import { expect, test } from '@playwright/test'

test('robo-arena: open from the practice tabs, a code error, then a level passed on three stars', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())

  await page.goto('/ru/controller')
  await page.getByRole('link', { name: 'Робо-арена' }).first().click()
  await expect(page).toHaveURL(/\/ru\/arena$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Робо-арена' })).toBeVisible()
  await expect(page.getByTestId('arena-canvas')).toBeVisible({ timeout: 60_000 })

  // A syntax error shows its line and stops nothing else.
  await page.locator('[data-level="drive"]').click()
  const editor = page.getByTestId('arena-editor').locator('.cm-content')
  await editor.click()
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText('void setup() {\n  int x = ;\n}\nvoid loop() {}\n')
  await page.getByTestId('arena-run').click()
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-phase', 'error')
  await expect(page.getByTestId('arena-status')).toContainText('Строка 2')

  // The reference solution drives into the finish.
  await page.getByTestId('arena-solution').click()
  await page.getByRole('button', { name: '4×' }).click()
  await page.getByTestId('arena-run').click()
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  await expect(page.getByTestId('arena-stars')).toHaveAttribute('aria-label', '3/3')
  await expect(page.locator('[data-level="drive"]').getByLabel('3/3')).toBeVisible()

  // The record survives a reload.
  await page.reload()
  await expect(page.locator('[data-level="drive"]').getByLabel('3/3')).toBeVisible()
  expect(errors).toEqual([])
})

test('robo-arena: the example robot opens with ready code and drives without building first', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())

  await page.goto('/ru/arena')
  await page.getByRole('button', { name: 'Пример робота · ESP32 DevKit' }).click()
  await expect(page).toHaveURL(/\/ru\/arena\?robot=esp32$/)
  await expect(page.getByText('Загружен пример робота с готовым кодом')).toBeVisible()
  await expect(page.getByTestId('robot-test').locator('.cm-content')).toContainText('const int TRIG = 18')
  await page.getByTestId('robot-run').click()
  await expect(page.getByTestId('robot-serial')).toContainText('IR=', { timeout: 30_000 })

  // The example is saved, so the arena now offers it as "my robot".
  await page.goto('/ru/arena')
  await expect(page.getByRole('button', { name: 'Мой робот · ESP32 DevKit' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Пример робота · Arduino Uno' })).toBeVisible()
  expect(errors).toEqual([])
})
