import { test, expect } from '@playwright/test'

test('ESP32 picks up and releases a cube on an edited field', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop')
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/ru/electronics/lab?board=esp32')
  await page.getByTestId('robot-build').click()
  await page.getByTestId('robot-builder').getByText('Погрузчик с захватом').click()
  await click('Поле')
  await click('Изменить поле')
  await click('＋ Стена')
  await expect(page.getByLabel('Объект поля')).toHaveValue(/^walls:/)
  await page.screenshot({ path: info.outputPath('Погрузчик-field.png') })
  await click('Готово')
  await page.locator('main canvas').last().waitFor()
  await page.screenshot({ path: info.outputPath('Погрузчик-built.png'), fullPage: true })
  const download = page.waitForEvent('download')
  await click('↓ JSON')
  await (await download).saveAs(info.outputPath('Погрузчик.json'))
  await page.getByRole('button', { name: /Испытать в Робоарене/ }).click()
  await click('За роботом')
  const data = page.getByTestId('robot-data')
  // The first lift lasts less than a camera transition on slow devices.
  await data.evaluate(el => {
    const observer = new MutationObserver(() => {
      const sample = el.textContent ?? ''
      if (/Grip ✓[\s\S]*Y 6\./.test(sample)) {
        el.setAttribute('data-lift-sample', sample)
        observer.disconnect()
      }
    })
    observer.observe(el, { childList: true, subtree: true, characterData: true })
  })
  await page.getByTestId('robot-run').click({ timeout: 60000 })
  await expect(data).toHaveAttribute('data-lift-sample', /Grip ✓[\s\S]*Y 6\./, { timeout: 25000 })
  console.log(await data.getAttribute('data-lift-sample'))
  await page.screenshot({ path: info.outputPath('Погрузчик-run.png'), fullPage: true })
  await expect(data).toContainText(/Grip —[\s\S]*Y 1\.5 cm/, { timeout: 15000 })
  console.log(await data.innerText())
  expect(errors).toEqual([])
})
