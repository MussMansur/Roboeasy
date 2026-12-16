// Run against a local production server. Each sample starts in an isolated
// browser context. The second visit reuses the HTTP cache of the first visit.
import { chromium } from '@playwright/test'

const port = Number(process.argv[2] || 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
const baseURL = 'http://localhost:' + port
const browser = await chromium.launch({ channel: 'chrome' })
const viewport = { width: 1366, height: 768 }
const routes = ['/ru', '/ru/learn', '/ru/electronics/lab', '/ru/electronics/lab?build=3d', '/ru/arena?robot=uno']
if (!process.argv.includes('--classic')) routes.push('/ru/electronics/lab?workshop=example', '4WD')

async function frameTimes(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const intervals = []
        const start = performance.now()
        let last = start
        function record(now) {
          intervals.push(now - last)
          last = now
          if (now - start < 30000) requestAnimationFrame(record)
          else {
            intervals.sort((a, b) => a - b)
            resolve({
              fps: (intervals.length * 1000) / (now - start),
              p95: intervals[Math.floor(intervals.length * 0.95)],
            })
          }
        }
        requestAnimationFrame(record)
      }),
  )
}

async function sample(route, attempt) {
  const page = await browser.newPage({ baseURL, viewport, deviceScaleFactor: 1 })
  try {
    let url = route
    if (route === '4WD') {
      await page.goto('/ru/electronics/lab?workshop=example')
      await page.getByRole('button', { name: /Испытать в Робоарене/ }).click()
      await page.waitForURL(/arena\?workshop=/)
      url = page.url()
    }
    for (const repeat of [false, true]) {
      const response = await page.goto(url)
      if (!response?.ok()) throw Error(route + ' HTTP ' + response?.status())
      const trial = url.includes('/arena?')
      if (trial) await page.getByTestId('robot-run').click({ timeout: 60000 })
      await page.waitForTimeout(1800)
      const stats = await page.evaluate(() => {
        const resources = performance.getEntriesByType('resource')
        const bytes = (pattern) =>
          resources.filter((r) => pattern.test(r.name)).reduce((sum, r) => sum + r.transferSize, 0)
        return {
          loadMs: performance.getEntriesByType('navigation')[0].loadEventEnd,
          jsBytes: bytes(/\.js/),
          imageBytes: bytes(/\.(webp|png|svg|jpe?g)|_next\/image/),
          modelBytes: bytes(/\.(glb|gltf|obj)/),
          jsHeap: performance.memory?.usedJSHeapSize,
          dpr: devicePixelRatio,
        }
      })
      const frames = repeat && trial ? await frameTimes(page) : {}
      console.log(
        JSON.stringify({ browser: browser.version(), viewport, route, attempt, repeat, ...stats, ...frames }),
      )
    }
  } finally {
    await page.close()
  }
}

try {
  for (const route of routes) for (let attempt = 1; attempt <= 3; attempt++) await sample(route, attempt)
} finally {
  await browser.close()
}
