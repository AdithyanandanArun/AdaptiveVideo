import { expect, test, type Locator, type Page } from '@playwright/test'
import { resolve } from 'node:path'

type CameraFixtureWindow = Window & {
  __cameraFixtures?: HTMLVideoElement[]
  __cameraStreams?: MediaStream[]
}

async function useImportedClipAsCamera(page: Page) {
  await page.addInitScript(() => {
    const fixtureWindow = window as CameraFixtureWindow
    fixtureWindow.__cameraFixtures = []
    fixtureWindow.__cameraStreams = []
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

async function importSquat(page: Page, exercise = 'squat') {
  await page.goto('/')
  await page.getByLabel('Choose workout video').setInputFiles(resolve('public/demo-workouts/squat.mp4'))
  await expect(page.getByRole('heading', { name: /workout analyzer/i })).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('.review-segments li').first()).toBeVisible()
  const segmentType = page.getByLabel('Segment type')
  if (await segmentType.inputValue() !== `exercise:${exercise}`) {
    await segmentType.selectOption(`exercise:${exercise}`)
  }
  await page.getByRole('button', { name: /^Continue/ }).click()
  await expect(page.getByRole('heading', { name: 'Calibration' })).toBeVisible()
}

async function expectSeparateMediaAndAlignedMirroring(page: Page, active: boolean) {
  const instructor = page.locator('.studio-instructor')
  const camera = page.locator('.studio-camera')
  await expect(instructor).toHaveAttribute('data-orientation', 'portrait')
  await expect(camera).toHaveAttribute('data-orientation', 'portrait')
  const geometry = await page.evaluate(() => {
    const instructor = document.querySelector<HTMLElement>('.studio-instructor')!
    const camera = document.querySelector<HTMLElement>('.studio-camera')!
    const video = document.querySelector<HTMLVideoElement>('.studio-camera-video')!
    const canvas = document.querySelector<HTMLCanvasElement>('.studio-camera-canvas')!
    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return { x, y, width, height, right: x + width, bottom: y + height }
    }
    return {
      viewportWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      instructor: rect(instructor),
      camera: rect(camera),
      video: rect(video),
      canvas: rect(canvas),
      instructorRatio: instructor.getBoundingClientRect().width / instructor.getBoundingClientRect().height,
      nativeRatio: (instructor.querySelector('video')?.videoWidth ?? 0) / (instructor.querySelector('video')?.videoHeight ?? 1),
      videoTransform: getComputedStyle(video).transform,
      canvasTransform: getComputedStyle(canvas).transform,
      cameraVisible: camera.getBoundingClientRect().width > 1 && getComputedStyle(camera).opacity !== '0',
    }
  })
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewportWidth)
  expect(geometry.instructorRatio).toBeCloseTo(geometry.nativeRatio, 2)
  if (active) expect(geometry.cameraVisible).toBe(true)
  const overlapWidth = Math.max(0, Math.min(geometry.instructor.right, geometry.camera.right) - Math.max(geometry.instructor.x, geometry.camera.x))
  const overlapHeight = Math.max(0, Math.min(geometry.instructor.bottom, geometry.camera.bottom) - Math.max(geometry.instructor.y, geometry.camera.y))
  expect(overlapWidth * overlapHeight).toBe(0)
  expect(geometry.video.x).toBeCloseTo(geometry.canvas.x, 0)
  expect(geometry.video.y).toBeCloseTo(geometry.canvas.y, 0)
  expect(geometry.video.width).toBeCloseTo(geometry.canvas.width, 0)
  expect(geometry.video.height).toBeCloseTo(geometry.canvas.height, 0)
  expect(geometry.videoTransform).toBe(geometry.canvasTransform)
  expect(geometry.instructor.y).toBeCloseTo(geometry.camera.y, 0)
}

async function expectMediaMounted(page: Page, instructor: Locator) {
  await expect(instructor).toHaveCount(1)
  await expect(page.locator('.studio-camera-video')).toHaveCount(1)
  await expect(page.locator('.studio-camera-canvas')).toHaveCount(1)
  const state = await page.evaluate(() => {
    const fixture = (window as CameraFixtureWindow).__cameraFixtures?.[0]
    const stream = (window as CameraFixtureWindow).__cameraStreams?.[0]
    return {
      instructorSrc: document.querySelector<HTMLVideoElement>('.studio-video')?.currentSrc,
      cameraSrcObject: document.querySelector<HTMLVideoElement>('.studio-camera-video')?.srcObject === stream,
      streamTracks: stream?.getVideoTracks().map(track => track.readyState),
      fixtureDimensions: [fixture?.videoWidth ?? 0, fixture?.videoHeight ?? 0],
    }
  })
  expect(state.instructorSrc).toMatch(/^blob:/)
  expect(state.cameraSrcObject).toBe(true)
  expect(state.streamTracks).toEqual(['live'])
  expect(state.fixtureDimensions[1]).toBeGreaterThan(state.fixtureDimensions[0])
}

test('portrait studio keeps instructor and camera framed without overlap on desktop and 320px', async ({ page }) => {
  test.setTimeout(180_000)
  await useImportedClipAsCamera(page)
  await importSquat(page)

  const instructor = page.locator('.studio-video')
  await expect(instructor).toHaveJSProperty('videoWidth', 338)
  await expect(instructor).toHaveJSProperty('videoHeight', 640)
  await page.getByRole('button', { name: 'Enable camera' }).click()
  await expect(page.getByText('Camera ready', { exact: true })).toBeVisible({ timeout: 45_000 })
  await expect(page.locator('.studio-camera-video')).toHaveJSProperty('videoWidth', 338)
  await expectMediaMounted(page, instructor)
  const mountedInstructor = await instructor.elementHandle()
  const camera = page.locator('.studio-camera-video')
  const mountedCamera = await camera.elementHandle()

  await page.setViewportSize({ width: 1200, height: 850 })
  await expectSeparateMediaAndAlignedMirroring(page, false)
  await page.getByRole('button', { name: /Count with camera/ }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeFocused()
  await expectMediaMounted(page, instructor)
  await expectSeparateMediaAndAlignedMirroring(page, true)

  await page.setViewportSize({ width: 320, height: 640 })
  await expectSeparateMediaAndAlignedMirroring(page, true)
  await expectMediaMounted(page, instructor)
  expect(await instructor.evaluate((current, original) => current === original, mountedInstructor)).toBe(true)
  expect(await camera.evaluate((current, original) => current === original, mountedCamera)).toBe(true)
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeVisible()
})

test('a floor exercise opens a wide camera pane beside portrait footage', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 850 })
  await importSquat(page, 'plank')
  const instructor = page.locator('.studio-instructor')
  const camera = page.locator('.studio-camera')
  await expect(instructor).toHaveAttribute('data-orientation', 'portrait')
  await expect(camera).toHaveAttribute('data-orientation', 'landscape')
  const [videoBox, cameraBox] = await Promise.all([instructor.boundingBox(), camera.boundingBox()])
  expect(videoBox!.height).toBeGreaterThan(videoBox!.width)
  expect(cameraBox!.width).toBeGreaterThan(cameraBox!.height)
  expect(cameraBox!.y).toBeCloseTo(videoBox!.y, 0)
  expect(videoBox!.x + videoBox!.width).toBeLessThan(cameraBox!.x)

  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(page.getByRole('heading', { name: 'Plank', exact: true })).toBeVisible()
  await expect(camera).toBeHidden()
  await expect(instructor).toHaveAttribute('data-orientation', 'portrait')
})
