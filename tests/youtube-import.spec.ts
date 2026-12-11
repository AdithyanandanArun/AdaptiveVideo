import { expect, test, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Synthetic 11-character id; the download endpoint is always mocked, so no YouTube request is made.
const VIDEO_ID = 'AdaptiveVe1'
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`
const SQUAT_CLIP = readFileSync(resolve('public/demo-workouts/squat.mp4'))

type ImportCall = { method: string; contentType: string | undefined; body: unknown }

async function mockYouTubeImport(page: Page, respond: (route: Route, attempt: number) => Promise<void>) {
  const calls: ImportCall[] = []
  await page.route('**/api/youtube-import', async route => {
    const request = route.request()
    calls.push({ method: request.method(), contentType: request.headers()['content-type'], body: request.postDataJSON() })
    await respond(route, calls.length)
  })
  return calls
}

function serveClip(route: Route) {
  return route.fulfill({ status: 200, contentType: 'video/mp4', body: SQUAT_CLIP })
}

function refuseDownload(route: Route, error: string, status = 502) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error }) })
}

async function openYouTubeWorkout(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open YouTube workout' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'YouTube workout', exact: true })).toBeVisible()
  const main = page.getByRole('main')
  await expect(main).toBeFocused()
  await expect(main).toHaveCSS('outline-style', 'solid')
}

function linkField(page: Page) {
  return page.getByLabel('YouTube video link', { exact: true })
}

function downloadButton(page: Page) {
  return page.getByRole('button', { name: 'Download and analyze', exact: true })
}

async function reviewImportedWorkout(page: Page) {
  await expect(page.getByRole('heading', { name: 'Workout analyzer' })).toBeVisible({ timeout: 90_000 })
  // Imported files are named "YouTube - <id>.mp4"; the review title is the name without its extension.
  await expect(page.getByLabel('Workout title')).toHaveValue(`YouTube - ${VIDEO_ID}`)
  await expect(page.locator('.review-segments li').first()).toBeVisible()

  const segmentType = page.getByLabel('Segment type')
  if (!(await segmentType.inputValue()).startsWith('exercise:')) {
    await segmentType.selectOption('exercise:squat')
  }
  await page.getByRole('button', { name: /^Continue/ }).click()
  await expect(page.getByRole('heading', { name: 'Calibration' })).toBeVisible()
}

async function useSquatClipAsCamera(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        const fixture = document.createElement('video')
        fixture.muted = true
        fixture.loop = true
        fixture.playsInline = true
        fixture.preload = 'auto'
        const loaded = new Promise<void>((resolve, reject) => {
          fixture.addEventListener('loadeddata', () => resolve(), { once: true })
          fixture.addEventListener('error', () => reject(new Error('Could not load camera fixture video.')), { once: true })
        })
        fixture.src = `${location.origin}/demo-workouts/squat.mp4`
        fixture.load()
        await loaded
        await fixture.play()
        return (fixture as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream()
      },
    })
  })
}

test('download and analyze shows progress, then runs one manual squat workout to its report', async ({ page }) => {
  test.setTimeout(180_000)
  const external: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') external.push(request.url())
  })

  let releaseDownload!: () => void
  const downloadGate = new Promise<void>(resolve => { releaseDownload = resolve })
  const calls = await mockYouTubeImport(page, async route => {
    await downloadGate
    await serveClip(route)
  })

  await openYouTubeWorkout(page)
  // A start time must not reach the server: the import is always the whole clip.
  await linkField(page).fill(`https://youtu.be/${VIDEO_ID}?t=45`)
  await downloadButton(page).click()

  await expect(page.getByRole('dialog', { name: 'Downloading from YouTube' })).toBeVisible()
  releaseDownload()
  await expect(page.getByRole('dialog', { name: 'Analyzing your video' })).toBeVisible()
  await reviewImportedWorkout(page)

  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()
  await page.getByRole('button', { name: 'Count rep', exact: true }).click()
  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your exercises' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Run it again/ })).toBeVisible()

  expect(calls.map(call => ({ method: call.method, body: call.body }))).toEqual([{ method: 'POST', body: { url: WATCH_URL } }])
  expect(calls[0].contentType).toContain('application/json')
  expect(external).toEqual([])
})

test('download and analyze can start the fake camera and finish a counted workout', async ({ page }) => {
  test.setTimeout(180_000)
  await useSquatClipAsCamera(page)
  const calls = await mockYouTubeImport(page, route => serveClip(route))

  await openYouTubeWorkout(page)
  await linkField(page).fill(WATCH_URL)
  await downloadButton(page).click()
  await reviewImportedWorkout(page)

  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByText('Camera ready', { exact: true })).toBeVisible({ timeout: 45_000 })
  await expect(page.getByRole('button', { name: /Count with camera/ })).toBeEnabled({ timeout: 45_000 })
  await page.getByRole('button', { name: /Count with camera/ }).click()
  await expect(page.locator('.studio-chip')).toHaveText('Camera live')
  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your exercises' })).toBeVisible()
  expect(calls).toHaveLength(1)
})

test('a non-YouTube link is rejected before any import request or analysis', async ({ page }) => {
  const calls = await mockYouTubeImport(page, route => serveClip(route))
  await openYouTubeWorkout(page)

  const rejected = [
    `https://example.com/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com.example.net/watch?v=${VIDEO_ID}`,
    `http://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com@example.net/watch?v=${VIDEO_ID}`,
  ]
  for (const link of rejected) {
    await linkField(page).fill(link)
    await downloadButton(page).click()
    await expect(page.getByRole('alert')).toContainText('YouTube')
    await expect(page.getByRole('dialog', { name: 'Downloading from YouTube' })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Analyzing your video' })).toHaveCount(0)
  }

  expect(calls).toEqual([])
  await expect(page.getByRole('heading', { name: 'Workout analyzer' })).toHaveCount(0)
})

test('pressing Enter downloads and analyzes by default on localhost', async ({ page }) => {
  const calls = await mockYouTubeImport(page, route => refuseDownload(route, 'Import request received.'))
  await openYouTubeWorkout(page)
  await linkField(page).fill(WATCH_URL)
  await linkField(page).press('Enter')

  await expect(page.getByRole('alert')).toContainText('Import request received.')
  expect(calls.map(call => call.body)).toEqual([{ url: WATCH_URL }])
  await expect(page.getByRole('button', { name: 'Load video', exact: true })).toBeVisible()
})

test('a missing FFmpeg error keeps the link and retry completes one analysis', async ({ page }) => {
  test.setTimeout(180_000)
  const refusal = 'Install FFmpeg and add it to PATH to combine this video’s separate audio and video streams.'
  const calls = await mockYouTubeImport(page, (route, attempt) => (
    attempt === 1 ? refuseDownload(route, refusal, 503) : serveClip(route)
  ))

  await openYouTubeWorkout(page)
  await expect(downloadButton(page)).toHaveAccessibleDescription(/requires yt-dlp.*FFmpeg to merge separate streams/)
  await expect(page.getByRole('link', { name: 'YouTube download setup' })).toHaveAttribute('href', /#youtube-workouts-optional$/)
  const link = `https://youtu.be/${VIDEO_ID}?t=30`
  await linkField(page).fill(link)
  await downloadButton(page).click()

  await expect(page.getByRole('alert')).toContainText(refusal)
  await expect(page.getByRole('dialog', { name: 'Downloading from YouTube' })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Analyzing your video' })).toHaveCount(0)
  await expect(linkField(page)).toHaveValue(link)
  await expect(downloadButton(page)).toBeEnabled()

  await downloadButton(page).click()
  await reviewImportedWorkout(page)
  expect(calls.map(call => call.body)).toEqual([{ url: WATCH_URL }, { url: WATCH_URL }])
})
