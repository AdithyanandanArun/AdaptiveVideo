import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'

type CameraFixtureWindow = Window & {
  __cameraFixtures?: HTMLVideoElement[]
  __cameraStreams?: MediaStream[]
  __poseTimings?: Array<{ at: number; latency: number }>
}

async function importWorkout(page: Page) {
  await page.goto('/')
  await page.getByLabel('Choose workout video').setInputFiles(resolve('public/demo-workouts/squat.mp4'))
  await expect(page.getByRole('heading', { name: /workout analyzer/i })).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('.review-segments li').first()).toBeVisible()

  const segmentType = page.getByLabel('Segment type')
  if (!(await segmentType.inputValue()).startsWith('exercise:')) {
    await segmentType.selectOption('exercise:squat')
  }

  await page.getByRole('button', { name: /^Continue/ }).click()
  await expect(page.getByRole('heading', { name: 'Calibration' })).toBeVisible()
}

async function useImportedClipAsCamera(page: Page) {
  await page.addInitScript(() => {
    const fixtureWindow = window as CameraFixtureWindow
    fixtureWindow.__cameraFixtures = []
    fixtureWindow.__cameraStreams = []
    const observedWorkers = new WeakSet<Worker>()
    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (...args: [unknown, (Transferable[] | StructuredSerializeOptions)?]) {
      if (!observedWorkers.has(this)) {
        observedWorkers.add(this)
        this.addEventListener('message', event => {
          const samples = fixtureWindow.__poseTimings
          const frame = event.data?.type === 'result' ? event.data.frame : null
          if (!samples || !frame) return
          requestAnimationFrame(at => samples.push({ at, latency: at - frame.time * 1000 }))
        })
      }
      Reflect.apply(postMessage, this, args)
    }

    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        const fixture = document.createElement('video')
        fixture.muted = true
        fixture.loop = true
        fixture.playsInline = true
        fixture.preload = 'auto'
        fixtureWindow.__cameraFixtures?.push(fixture)

        const loaded = new Promise<void>((resolve, reject) => {
          fixture.addEventListener('loadeddata', () => resolve(), { once: true })
          fixture.addEventListener('error', () => reject(new Error('Could not load camera fixture video.')), { once: true })
        })
        fixture.src = `${location.origin}/demo-workouts/squat.mp4`
        fixture.load()
        await loaded
        await fixture.play()

        const stream = (fixture as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream()
        fixtureWindow.__cameraStreams?.push(stream)
        return stream
      },
    })
  })
}

test('camera permission denial leaves manual counting available', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => { throw new DOMException('Permission denied', 'NotAllowedError') },
    })
  })
  await importWorkout(page)

  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByText(/Camera permission was denied/i)).toBeVisible()
  await expect(page.getByRole('button', { name: /Count with camera/ })).toBeDisabled()

  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(page.locator('.studio-chip')).toHaveText('Manual')
  const reps = page.locator('.studio-stat').filter({ hasText: 'Reps' }).locator('.stat-number')
  await expect(reps).toHaveText('0')
  await page.getByRole('button', { name: 'Count rep' }).click()
  await expect(reps).toHaveText('1')
})

test('releases a ready pose worker when camera permission is denied late', async ({ page }) => {
  await importWorkout(page)
  await page.evaluate(() => {
    const original = Worker.prototype.postMessage
    let markReady: () => void
    const ready = new Promise<void>(resolve => { markReady = resolve })
    Worker.prototype.postMessage = function (...args: [unknown, (Transferable[] | StructuredSerializeOptions)?]) {
      this.addEventListener('message', event => {
        if (event.data?.type !== 'ready') return
        const terminate = this.terminate
        this.terminate = () => {
          document.documentElement.dataset.cameraWorkerClosed = 'true'
          terminate.call(this)
        }
        // Let the worker initializer finish before the user rejects the permission request.
        window.setTimeout(markReady, 0)
      }, { once: true })
      Reflect.apply(original, this, args)
    }
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        await ready
        throw new DOMException('Permission denied', 'NotAllowedError')
      },
    })
  })
  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByText(/Camera permission was denied/i)).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('html')).toHaveAttribute('data-camera-worker-closed', 'true')
})

test('counts a recorded squat without video-frame callback support', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', { value: undefined })
  })
  await useImportedClipAsCamera(page)
  await importWorkout(page)

  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByRole('button', { name: /Count with camera/ })).toBeEnabled({ timeout: 45_000 })
  await page.getByRole('button', { name: /Count with camera/ }).click()

  const reps = page.locator('.studio-stat').filter({ hasText: 'Reps' }).locator('.stat-number')
  await expect.poll(async () => Number(await reps.textContent()), { timeout: 30_000 }).toBeGreaterThan(0)
})

test('camera mode analyzes the imported clip, handles stream loss, and stops tracks on exit', async ({ page }) => {
  test.setTimeout(180_000)
  await useImportedClipAsCamera(page)
  await importWorkout(page)

  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByText('Camera ready', { exact: true })).toBeVisible({ timeout: 45_000 })
  // This only appears after MediaPipe returns usable landmarks; a ready stream alone is insufficient.
  await expect(page.getByRole('button', { name: /Count with camera/ })).toBeEnabled({ timeout: 45_000 })
  const fixture = await page.evaluate(() => {
    const browser = window as CameraFixtureWindow
    const video = browser.__cameraFixtures?.[0]
    const track = browser.__cameraStreams?.[0]?.getVideoTracks()[0]
    return { time: video?.currentTime ?? 0, width: video?.videoWidth ?? 0, trackState: track?.readyState }
  })
  expect(fixture.time).toBeGreaterThan(0.1)
  expect(fixture.width).toBeGreaterThan(0)
  expect(fixture.trackState).toBe('live')

  await page.getByRole('button', { name: /Count with camera/ }).click()
  await expect(page.locator('.studio-chip')).toHaveText('Camera live')

  await page.evaluate(() => { (window as CameraFixtureWindow).__poseTimings = [] })
  await expect.poll(() => page.evaluate(() => (window as CameraFixtureWindow).__poseTimings?.length), {
    timeout: 30_000,
  }).toBeGreaterThanOrEqual(60)
  const timings = await page.evaluate(() => (window as CameraFixtureWindow).__poseTimings ?? [])
  const latencies = timings.map(timing => timing.latency).sort((a, b) => a - b)
  const fps = (timings.length - 1) * 1000 / (timings.at(-1)!.at - timings[0].at)
  const p95 = latencies[Math.ceil(latencies.length * 0.95) - 1]
  expect(fps).toBeGreaterThan(0)
  expect(p95).toBeGreaterThan(0)
  await test.info().attach('recorded-camera-metrics', {
    contentType: 'application/json',
    body: JSON.stringify({ frames: timings.length, fps, sampleToNextPaintP95Ms: p95 }),
  })

  await page.evaluate(() => {
    const browser = window as CameraFixtureWindow
    browser.__cameraStreams?.[0]?.getVideoTracks()[0]?.dispatchEvent(new Event('ended'))
  })
  await expect(page.locator('.camera-overlay')).toContainText('Camera stream ended.')
  await expect(page.locator('.studio-chip')).toHaveText('Tracking lost', { timeout: 10_000 })
  await expect(page.locator('.studio-video')).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => page.evaluate(() => {
    const browser = window as CameraFixtureWindow
    const streams = browser.__cameraStreams ?? []
    return streams.length === 2 && streams[1].getVideoTracks()[0]?.readyState === 'live'
  }), { timeout: 45_000 }).toBe(true)
  await expect.poll(() => page.locator('.studio-camera-canvas').evaluate(element => {
    const canvas = element as HTMLCanvasElement
    const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
    return Boolean(pixels?.some((value, index) => index % 4 === 3 && value > 0))
  }), { timeout: 45_000 }).toBe(true)
  await expect(page.locator('.studio-chip')).toHaveText('Tracking lost')
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect(page.locator('.studio-chip')).toHaveText('Camera live')

  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Train at your pace.' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => {
    const browser = window as CameraFixtureWindow
    const streams = browser.__cameraStreams ?? []
    return streams.length === 2 && streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'))
  })).toBe(true)
})
