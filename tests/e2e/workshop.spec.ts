import { test, expect } from '@playwright/test'
test('two Uno builds and ESP32 survive arena reloads', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop')
  test.setTimeout(540000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const urls: string[] = []
  for (const [i, name] of ['Разведчик', 'Вектор', 'Орбита'].entries()) {
    await page.goto('/ru/electronics/lab' + (i === 2 ? '?board=esp32' : ''))
    await page.getByTestId('robot-build').click()
    await page.getByTestId('robot-builder').getByText('Собрать по шагам').click()
    await page.getByLabel('Имя', { exact: true }).fill(name)
    for (let s = 1; s <= 9; s++) {
      if (s === 1 || s === 2) {
        for (const el of await page.locator('[data-kind]').all()) {
          while (await el.isEnabled()) await el.click()
        }
      } else await click('Собрать этот узел')
      if (s === 6) {
        await page.locator('input[type=range]').first().fill('130')
        await page.waitForTimeout(500)
        await page.screenshot({ path: info.outputPath(name + '-servo.png'), fullPage: true })
      }
      if (s === 8) {
        const pin = page.getByLabel('servo1.sig', { exact: true })
        const old = await pin.inputValue()
        await pin.selectOption('')
        await expect(page.getByRole('status').filter({ hasText: 'pin' })).toBeVisible()
        await pin.selectOption(old)
        await page.screenshot({ path: info.outputPath(name + '-pins.png'), fullPage: true })
      }
      if (s === 9) {
        if (i === 1) await click('Движение по линии')
        await page.screenshot({ path: info.outputPath(name + '-code.png'), fullPage: true })
      }
      await click('Далее →')
    }
    if (i === 1) await page.getByLabel('Колёса', { exact: false }).selectOption('80')
    const download = page.waitForEvent('download')
    await click('↓ JSON')
    await (await download).saveAs(info.outputPath(name + '.json'))
    await page.screenshot({ path: info.outputPath(name + '-built.png'), fullPage: true })
    await page.getByRole('button', { name: /Испытать в Робоарене/ }).click()
    await expect(page).toHaveURL(/arena\?workshop=/)
    urls.push(page.url())
    await page.reload()
    await page.getByTestId('robot-run').click({ timeout: 90000 })
    await expect(page.getByTestId('robot-data')).toContainText(/Σ [1-9]/, { timeout: 45000 })
    await expect(page.getByTestId('robot-serial')).toContainText(/[1-9]/, { timeout: 30000 })
    console.log(name, await page.getByTestId('robot-data').innerText())
    await page.screenshot({ path: info.outputPath(name + '-run.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('robot-data').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: info.outputPath(name + '-mobile.png') })
    await click('К конструктору')
    await expect(page.getByLabel('Имя', { exact: true })).toHaveValue(name)
    await page.setViewportSize({ width: 1366, height: 768 })
  }
  expect(new Set(urls).size).toBe(3)
  await page.goto('/ru/arena')
  await page.getByRole('link', { name: 'Мои роботы' }).click()
  await expect(page.locator('article')).toHaveCount(3)
  expect(errors).toEqual([])
})
