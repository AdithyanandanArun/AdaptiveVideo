import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'

const demoButton = 'Try the demo'

test('desktop demo changes instructor playback and saves a report locally', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Train at your pace.' })).toBeVisible()
  await page.getByRole('button', { name: demoButton }).click()
  const instructor = page.locator('video').first()
  await expect(instructor).toBeVisible()
  await expect.poll(() => instructor.evaluate(video => (video as HTMLVideoElement).currentTime), { timeout: 12_000 }).toBeGreaterThan(0.15)
  await expect.poll(() => instructor.evaluate(video => (video as HTMLVideoElement).playbackRate), { timeout: 12_000 }).toBeLessThan(0.97)
  await page.getByRole('button', { name: /^Pause( workout)?$/i }).click()
  await expect.poll(() => instructor.evaluate(video => (video as HTMLVideoElement).paused)).toBe(true)
  await page.getByRole('button', { name: /^Resume( workout)?$/i }).click()
  await expect.poll(() => instructor.evaluate(video => (video as HTMLVideoElement).paused)).toBe(false)
  await page.getByRole('button', { name: 'Start rest' }).click()
  await expect(page.getByRole('heading', { name: 'Recovery' })).toBeVisible()
  await page.getByRole('button', { name: 'Add 15 seconds to rest' }).click()
  await page.getByRole('button', { name: 'End rest and continue' }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()
  await page.getByRole('button', { name: /end (workout|session)|finish (workout|session)/i }).click()
  await expect(page.getByRole('heading', { name: 'Your exercises' })).toBeVisible()
  await page.getByRole('button', { name: /Run it again/ }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('button', { name: /Squat Tempo/ })).toBeVisible()
  await page.getByRole('button', { name: 'Clear history' }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Completed workouts will appear here.')).toBeVisible()
})

test('narrow screens and offline reload keep the demo reachable', async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('button', { name: demoButton })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: demoButton }).click()
  await expect(page.locator('video').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await context.setOffline(false)
})

test('a malformed local video gives a recoverable error', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose workout video').setInputFiles({
    name: 'broken.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('This is not video media.'),
  })
  await expect(page.getByRole('alert')).toContainText('could not read the video')
  await expect(page.getByRole('button', { name: demoButton })).toBeVisible()
})

test('cancelling an import returns to the dashboard', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose workout video').setInputFiles(resolve('public/demo-workouts/squat.mp4'))
  const dialog = page.getByRole('dialog', { name: 'Analyzing your video' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Train at your pace.' })).toBeVisible()
})

test('import analyzes real footage and keeps edits and video on-device', async ({ page }) => {
  test.setTimeout(120_000)
  const external: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') external.push(request.url())
  })
  await page.goto('/')
  await page.getByLabel('Choose workout video').setInputFiles(resolve('public/demo-workouts/squat.mp4'))
  await expect(page.getByRole('heading', { name: 'Workout analyzer' })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText(/automatic analysis could not finish/i)).toHaveCount(0)
  await page.getByRole('button', { name: /Bodyweight squat/ }).first().click()
  await expect(page.getByLabel('Target repetitions')).toHaveValue('3')
  await page.getByLabel('Workout title').fill('')
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await page.getByLabel('Workout title').fill('Local validation workout')
  await page.getByRole('button', { name: 'Save workout' }).click()
  await expect(page.getByText('Workout saved to this device.')).toBeVisible()
  await page.reload()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Library', exact: true }).click()
  await page.locator('.saved-workout-open').filter({ hasText: 'Local validation workout' }).click()
  await expect(page.getByLabel('Workout title')).toHaveValue('Local validation workout')
  await expect.poll(() => page.locator('video').first().evaluate(video => (video as HTMLVideoElement).readyState)).toBeGreaterThan(0)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Library', exact: true }).click()
  await page.getByRole('button', { name: 'Clear saved workouts' }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.locator('.saved-workout-open')).toHaveCount(0)
  expect(external).toEqual([])
})
