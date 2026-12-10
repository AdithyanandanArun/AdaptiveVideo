import { expect, test, type Page } from '@playwright/test'
import type { SavedWorkout } from '../src/types'

async function openWorkout(page: Page, exercise: 'squat' | 'jumping-jack') {
  await page.goto('/')
  await expect(page.getByText('Add your own video')).toBeVisible()
  await page.evaluate(async exercise => {
    const file = await (await fetch('/demo-workouts/squat.mp4')).blob()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('adaptivevideo')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const workout: SavedWorkout = {
        id: 'settings-fixture', file, updatedAt: Date.now(),
        program: {
          title: 'Workout settings fixture', duration: 16,
          segments: [{
            id: 'first-exercise', kind: 'exercise', exercise,
            start: 0, end: 16, reps: [{ start: 0, bottom: 1.3, end: 3 }],
            target: 8, confidence: 1,
          }],
        },
      }
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('workouts', 'readwrite')
        transaction.objectStore('workouts').put(workout)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
      })
    } finally {
      database.close()
    }
  }, exercise)
  await page.reload()
  await page.getByRole('button', { name: /Workout settings fixture.*exercises/ }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Calibration' })).toBeVisible()
}

test('technique, preferred tempo and substitutions reach playback, report and history', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openWorkout(page, 'jumping-jack')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByLabel('Workout mode').selectOption('personalized')
  await page.getByLabel('Difficulty').selectOption('lighter')
  await page.getByLabel('Preferred tempo').selectOption('5')
  await page.getByLabel(/Replace jumping jacks/).check()
  await page.getByRole('button', { name: /Manual count/ }).click()

  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()
  await expect(page.getByText(/instructor shows jumping jack/i)).toBeVisible()
  const instructor = page.getByLabel('Instructor video')
  await expect(instructor).toHaveJSProperty('playbackRate', 0.6)
  await expect(page.locator('.studio-stat').filter({ hasText: 'Reps' })).toContainText('of 6')
  await page.getByRole('button', { name: 'Count rep', exact: true }).click()
  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your exercises' })).toBeVisible()
  await expect(page.getByText('Bodyweight squat', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: /Run it again/ }).click()
  await expect(page.getByLabel('Preferred tempo')).toHaveValue('5')
  await page.getByLabel('Workout mode').selectOption('technique')
  await page.getByLabel('Preferred tempo').selectOption('')
  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(instructor).toHaveJSProperty('playbackRate', 0.8)
  await page.getByRole('button', { name: 'Replay demonstration', exact: true }).click()
  await expect(page.getByText('Watching the demonstration', { exact: true })).toBeVisible()
  await expect(instructor).toHaveJSProperty('playbackRate', 0.65)
  await expect(page.getByRole('button', { name: 'Count rep', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Return to workout', exact: true }).click()
  await expect(instructor).toHaveJSProperty('playbackRate', 0.8)
  await expect(page.getByRole('button', { name: 'Count rep', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'History' }).click()
  await expect(page.getByText('Workout settings fixture', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: /progress/i }).first()).toBeVisible()
})

test('YouTube rejects other origins and saves manual tracking with a standard embed', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Test embed' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Open YouTube workout', exact: true }).click()
  const input = page.getByLabel('YouTube video link')
  await input.fill('https://youtube.com.invalid/watch?v=dQw4w9WgXcQ')
  await page.getByRole('button', { name: 'Load video', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('YouTube')
  await expect(page.locator('iframe')).toHaveCount(0)

  await input.fill('https://youtu.be/dQw4w9WgXcQ?t=7')
  await page.getByRole('button', { name: 'Load video', exact: true }).click()
  await expect(page.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ.*start=7/)
  await page.getByRole('button', { name: 'Add rep', exact: true }).click()
  await page.getByRole('button', { name: /Finish.*save session/i }).click()
  await expect(page.getByRole('heading', { name: 'Your exercises' })).toBeVisible()
  await expect(page.getByText('Bodyweight squat', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('button', { name: /YouTube manual workout/i })).toBeVisible()
})
