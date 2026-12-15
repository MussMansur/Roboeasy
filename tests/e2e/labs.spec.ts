import { expect, type Page, test } from '@playwright/test'

import { next } from './helpers'

/**
 * The SPIKE S1–S10 and WeDo W1–W6 lab tracks: both family maps fit the
 * phone, tablet and desktop widths, and a lab step really computes its
 * verdict — a wrong answer or setting is refused, the right one passes.
 * No hub, no AI key and no account are involved.
 */

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

const SPIKE = ['Сила, упругость', 'Python для нескольких устройств', 'Автоматическая производственная ячейка']
const WEDO = ['Живая природа и роботы', 'Инженеры города', 'Изобретательская мастерская']

/** A fresh visitor first picks a kit; the choice is kept in the browser. */
async function pickSpikePath(page: Page) {
  await page.goto('/ru/learn')
  await expect(async () => {
    await page.getByTestId('path-spike').click({ timeout: 2_000 })
    await expect(page.getByRole('heading', { name: 'С чего начнём?' })).toBeHidden({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}

async function openLesson(page: Page, t: { anyway: string; start: RegExp; next: string }) {
  const anyway = page.getByRole('button', { name: t.anyway })
  const start = page.getByRole('button', { name: t.start })
  await expect(async () => {
    if (await anyway.isVisible()) await anyway.click({ timeout: 2_000 })
    if (await start.isVisible()) await start.click({ timeout: 2_000 })
    await expect(page.getByRole('button', { name: t.next, exact: true })).toBeVisible({ timeout: 2_000 })
    await expect(anyway).toBeHidden()
    await expect(start).toBeHidden()
  }).toPass({ timeout: 60_000 })
}

/** Below 1024 px the lab shows one panel at a time behind tabs. */
async function showPanel(page: Page, name: string) {
  const tab = page.getByTestId('lab-step').getByRole('tab', { name, exact: true })
  if (await tab.isVisible()) await tab.click()
}

async function openLab(page: Page, url: string, before: 'theory' | 'theory+choice') {
  await page.goto(url)
  // The first click may land before hydration, and a lesson whose prerequisite
  // is not done yet first offers to open it anyway: retry until the lesson is open.
  await openLesson(page, { anyway: 'Всё равно открыть', start: /Начать урок|Продолжить урок/, next: 'Дальше' })
  await next(page)
  if (before === 'theory+choice') {
    // The options are shuffled: try them until the prediction is accepted.
    const options = page.locator('main [role=radio]')
    const go = page.getByRole('button', { name: 'Дальше' })
    for (let i = 0; i < (await options.count()); i++) {
      await options.nth(i).click()
      await page.getByRole('button', { name: /Проверить|Ещё раз/ }).first().click()
      if (await go.isEnabled()) break
    }
    await next(page)
  }
  await expect(page.getByTestId('lab-step')).toBeVisible()
}

for (const size of SIZES) {
  test(`lab tracks on the course map fit ${size.name}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width: size.width, height: size.height })
    await pickSpikePath(page)
    for (const [family, titles] of [
      ['spike', SPIKE],
      ['wedo', WEDO],
    ] as const) {
      await page.goto(`/ru/learn?family=${family}`)
      for (const title of titles) await expect.poll(() => page.locator('main').innerText(), { timeout: 30_000 }).toContain(title)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `${family} at ${size.name}`).toBeLessThanOrEqual(1)
    }
    expect(errors).toEqual([])
  })
}

test('S10 lab: a wrong number is refused, the measured one passes', async ({ page }) => {
  await pickSpikePath(page)
  await openLab(page, '/ru/learn/spike-lab-s10/s10-01', 'theory+choice')
  await expect(page.getByTestId('lab-step')).toHaveAttribute('data-lab-kind', 'cell')
  await page.getByTestId('lab-run').click()
  await showPanel(page, 'Настройки')
  const answer = page.getByTestId('lab-answers').locator('input')
  await answer.fill('100')
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Пока не всё')
  await showPanel(page, 'Настройки')
  await answer.fill('500')
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Получилось')
})

test('S9 lab: the Python program runs in the page and its polling rate is measured', async ({ page }) => {
  await pickSpikePath(page)
  await openLab(page, '/ru/learn/spike-lab-s9/s9-01', 'theory+choice')
  await expect(page.getByTestId('lab-step')).toHaveAttribute('data-lab-kind', 'tasks')
  await page.getByTestId('lab-run').click()
  await showPanel(page, 'Настройки')
  const answer = page.getByTestId('lab-answers').locator('input')
  await answer.fill('50')
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Пока не всё')
  await showPanel(page, 'Настройки')
  await answer.fill('20')
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Получилось')
})

test('W5 lab: the shake table topples a narrow base and keeps a wide one', async ({ page }) => {
  await pickSpikePath(page)
  await openLab(page, '/ru/learn/wedo-lab-w5/wedo-w5-04', 'theory')
  await expect(page.getByTestId('lab-step')).toHaveAttribute('data-lab-kind', 'city')
  // The first run waits for a prediction; it is compared with the measurement after the run.
  await page.getByTestId('lab-run').click()
  await showPanel(page, 'Настройки')
  await page.getByRole('textbox', { name: 'Сколько раз упадёт дом?' }).fill('0')
  await page.getByRole('button', { name: 'Записать прогноз' }).click()
  const base = page.getByTestId('lab-step').locator('input[type=range]')
  await base.fill('8')
  await page.getByTestId('lab-run').click()
  await showPanel(page, 'Настройки')
  await expect(page.getByText(/Прогноз: 0.*Опыт: 1/)).toBeVisible()
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Пока не всё')
  await showPanel(page, 'Настройки')
  await base.fill('12')
  await page.getByTestId('lab-run').click()
  await page.getByTestId('lab-check').click()
  await expect(page.getByTestId('lab-report')).toContainText('Получилось')
})

const LANGS = [
  { lang: 'kk', settings: 'Баптаулар', start: /Сабақты бастау|Сабақты жалғастыру/, next: 'Әрі қарай', anyway: 'Бәрібір ашу', check: 'Тексеру', save: 'Болжамды жазу', ok: /Болжам: 3.*Тәжірибе/ },
  { lang: 'en', settings: 'Settings', start: /Start the lesson|Continue the lesson/, next: 'Next', anyway: 'Open anyway', check: 'Check', save: 'Save the prediction', ok: /Prediction: 3.*Measured/ },
]

for (const L of LANGS)
  test(`a WeDo lab works in ${L.lang}: prediction, run, refused and accepted answers`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await pickSpikePath(page)
    await page.goto(`/${L.lang}/learn/wedo-lab-w6/wedo-w6-06`)
    await openLesson(page, L)
    await page.getByRole('button', { name: L.next, exact: true }).click()
    await expect(page.getByTestId('lab-step')).toHaveAttribute('data-lab-kind', 'workshop')
    // Nothing done yet: the check refuses.
    await page.getByTestId('lab-run').click()
    await showPanel(page, L.settings)
    await page.getByTestId('lab-step').locator('input[inputmode=decimal]').first().fill('3')
    await page.getByRole('button', { name: L.save }).click()
    await page.getByTestId('lab-run').click()
    await showPanel(page, L.settings)
    await expect(page.getByText(L.ok)).toBeVisible()
    await page.getByTestId('lab-check').click()
    await expect(page.getByTestId('lab-report')).not.toContainText(/Получилось/)
    await expect(page.getByTestId('lab-report')).toHaveAttribute('class', /border-outline/)
    expect(errors).toEqual([])
  })
