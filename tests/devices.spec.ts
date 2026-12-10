import { expect, test, type Page } from '@playwright/test'
import type { SavedWorkout } from '../src/types'

type CameraFixtureWindow = Window & {
  __cameraFixtures?: HTMLVideoElement[]
  __cameraStreams?: MediaStream[]
}

type MockRecognitionInstance = {
  continuous: boolean
  interimResults: boolean
  lang: string
  starts: number
  stops: number
  aborts: number
  active: boolean
  onstart: (() => void) | null
  onresult: ((event: {
    resultIndex: number
    results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>
  }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}

type MockSpeechWindow = Window & {
  SpeechRecognition?: new () => MockRecognitionInstance
  webkitSpeechRecognition?: new () => MockRecognitionInstance
  __mockSpeech?: {
    instances: MockRecognitionInstance[]
  }
}

type MockBluetoothWindow = Window & {
  __mockBle?: {
    requests: unknown[]
    disconnectCalls: number
    stopNotificationsCalls: number
    nextError: { name: string; message: string } | null
    emitMeasurement: (bytes: number[]) => void
    dropConnection: () => void
  }
}

async function openCalibration(
  page: Page,
  segments: SavedWorkout['program']['segments'] = [{
    id: 'first-exercise',
    kind: 'exercise',
    exercise: 'squat',
    start: 0,
    end: 16,
    reps: [{ start: 0, bottom: 1.3, end: 3 }],
    target: 20,
    confidence: 1,
  }],
) {
  await page.goto('/')
  await expect(page.getByText('Add your own video')).toBeVisible()
  await page.evaluate(async segments => {
    const file = await (await fetch('/demo-workouts/squat.mp4')).blob()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('adaptivevideo')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const workout: SavedWorkout = {
        id: 'devices-fixture',
        file,
        updatedAt: Date.now(),
        program: {
          title: 'Device test workout',
          duration: 32,
          segments,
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
  }, segments)
  await page.reload()
  await page.getByRole('button', { name: /Device test workout.*exercises/ }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Calibration' })).toBeVisible()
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

async function installSpeechMock(page: Page) {
  await page.addInitScript(() => {
    const speechWindow = window as MockSpeechWindow
    const instances: MockRecognitionInstance[] = []
    speechWindow.__mockSpeech = { instances }

    class MockSpeechRecognition implements MockRecognitionInstance {
      continuous = false
      interimResults = false
      lang = ''
      starts = 0
      stops = 0
      aborts = 0
      active = false
      onstart: (() => void) | null = null
      onresult: MockRecognitionInstance['onresult'] = null
      onerror: MockRecognitionInstance['onerror'] = null
      onend: (() => void) | null = null

      constructor() {
        instances.push(this)
      }

      start() {
        this.starts++
        this.active = true
        queueMicrotask(() => {
          if (this.active) this.onstart?.()
        })
      }

      stop() {
        this.stops++
        this.active = false
        queueMicrotask(() => {
          this.onend?.()
        })
      }

      abort() {
        this.aborts++
        this.active = false
        queueMicrotask(() => {
          this.onend?.()
        })
      }
    }

    speechWindow.SpeechRecognition = MockSpeechRecognition
    speechWindow.webkitSpeechRecognition = MockSpeechRecognition
  })
}

async function installBluetoothMock(page: Page) {
  await page.addInitScript(() => {
    const bleWindow = window as MockBluetoothWindow
    const state = {
      requests: [] as unknown[],
      disconnectCalls: 0,
      stopNotificationsCalls: 0,
      nextError: null as { name: string; message: string } | null,
      emitMeasurement(bytes: number[]) {
        if (!currentCharacteristic) throw new Error('No active heart-rate characteristic.')
        currentCharacteristic.value = new DataView(Uint8Array.from(bytes).buffer)
        currentCharacteristic.dispatchEvent(new Event('characteristicvaluechanged'))
      },
      dropConnection() {
        if (!currentDevice) throw new Error('No active Bluetooth device.')
        currentDevice.gatt.connected = false
        currentDevice.dispatchEvent(new Event('gattserverdisconnected'))
      },
    }

    let currentDevice: (EventTarget & {
      name: string
      gatt: {
        connected: boolean
        connect: () => Promise<unknown>
        getPrimaryService: (uuid: string) => Promise<unknown>
        disconnect: () => void
      }
    }) | null = null

    let currentCharacteristic: (EventTarget & {
      value: DataView | null
      startNotifications: () => Promise<unknown>
      stopNotifications: () => Promise<unknown>
    }) | null = null

    bleWindow.__mockBle = state

    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: {
        async requestDevice(options: unknown) {
          state.requests.push(options)
          if (state.nextError) {
            const pending = state.nextError
            state.nextError = null
            throw new DOMException(pending.message, pending.name)
          }

          const characteristic = Object.assign(new EventTarget(), {
            value: null as DataView | null,
            async startNotifications() {
              return characteristic
            },
            async stopNotifications() {
              state.stopNotificationsCalls++
              return characteristic
            },
          })
          currentCharacteristic = characteristic

          const service = {
            async getCharacteristic(uuid: string) {
              if (uuid !== 'heart_rate_measurement') throw new Error(`Unexpected characteristic: ${uuid}`)
              return characteristic
            },
          }

          const gatt = {
            connected: false,
            async connect() {
              gatt.connected = true
              return gatt
            },
            async getPrimaryService(uuid: string) {
              if (uuid !== 'heart_rate') throw new Error(`Unexpected service: ${uuid}`)
              return service
            },
            disconnect() {
              if (!gatt.connected) return
              gatt.connected = false
              state.disconnectCalls++
            },
          }

          const device = Object.assign(new EventTarget(), {
            name: 'Polar H10',
            gatt,
          })
          currentDevice = device
          return device
        },
      },
    })
  })
}

test('two-context QR phone pairing relays real camera pose and handles disconnect', async ({ browser, page }) => {
  test.setTimeout(180_000)
  await openCalibration(page)

  await page.getByRole('button', { name: 'Pair a phone camera' }).click()
  const pairingCard = page.getByRole('region', { name: 'Use your phone camera' })
  await expect(pairingCard).toBeVisible()

  const qr = pairingCard.getByRole('img', { name: 'QR code that opens the phone camera page' })
  await expect(qr).toBeVisible({ timeout: 15_000 })
  await expect(qr).toHaveAttribute('src', /^data:image\/png;base64,/)

  const phoneLink = pairingCard.locator('a[href*="#camera="]')
  await expect(phoneLink).toBeVisible()
  const href = await phoneLink.getAttribute('href')
  expect(href).toBeTruthy()
  const phoneUrl = new URL(href!, page.url()).toString()
  expect(phoneUrl).toMatch(/#camera=[A-Za-z0-9_-]{22}$/)

  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    const phonePage = await phoneContext.newPage()
    await useImportedClipAsCamera(phonePage)
    await phonePage.goto(phoneUrl)

    await expect(phonePage.getByRole('heading', { name: 'Phone camera' })).toBeVisible()
    await expect(pairingCard.getByText(/Phone connected/i)).toBeVisible({ timeout: 15_000 })
    expect(await phonePage.evaluate(() => (window as CameraFixtureWindow).__cameraStreams?.length)).toBe(0)
    await phonePage.getByRole('button', { name: 'Enable phone camera' }).click()
    await expect(phonePage.locator('.pairing-status')).toContainText(/Tracking Bodyweight squat/i, { timeout: 15_000 })

    const startWithPhone = page.getByRole('button', { name: 'Start with phone camera' })
    await expect(startWithPhone).toBeVisible({ timeout: 45_000 })
    await expect(startWithPhone).toBeEnabled()
    await startWithPhone.click()

    await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()
    await expect(page.locator('.studio-chip')).toHaveText('Phone camera')

    const reps = page.locator('.studio-stat').filter({ hasText: 'Reps' }).locator('.stat-number')
    await expect.poll(async () => Number(await reps.textContent()), { timeout: 45_000 }).toBeGreaterThanOrEqual(1)

    await phonePage.getByRole('button', { name: 'Disconnect phone camera' }).click()
    await expect.poll(() => phonePage.evaluate(() =>
      (window as CameraFixtureWindow).__cameraStreams?.[0]?.getTracks().every(track => track.readyState === 'ended'),
    )).toBe(true)
    await expect(pairingCard.getByText(/phone disconnected|connection ended/i)).toBeVisible({ timeout: 15_000 })
    await expect(pairingCard.getByRole('button', { name: 'New code' })).toBeVisible()
    await expect(page.locator('.studio-chip')).toHaveText('Tracking lost', { timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeDisabled()

    // Single-use token: reconnecting with the consumed link fails cleanly on the phone route.
    const reusePage = await phoneContext.newPage()
    await useImportedClipAsCamera(reusePage)
    await reusePage.goto(phoneUrl)
    await expect(reusePage.getByRole('heading', { name: 'Phone camera' })).toBeVisible()
    await expect(reusePage.locator('.pairing-status')).toContainText(/expired or was already used/i, { timeout: 15_000 })
    expect(await reusePage.evaluate(() => (window as CameraFixtureWindow).__cameraStreams?.length)).toBe(0)
  } finally {
    await phoneContext.close()
  }
})

test('voice browser recognition controls workout state and handles errors with explicit mocks', async ({ page }) => {
  await installSpeechMock(page)
  await openCalibration(page, [
    {
      id: 'seg-squat',
      kind: 'exercise',
      exercise: 'squat',
      start: 0,
      end: 8,
      reps: [{ start: 0, bottom: 1.3, end: 3 }],
      target: 20,
      confidence: 1,
    },
    {
      id: 'seg-pushup',
      kind: 'exercise',
      exercise: 'pushup',
      start: 8,
      end: 15,
      reps: [{ start: 8, bottom: 9.5, end: 11 }],
      target: 10,
      confidence: 1,
    },
  ])

  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()

  const voiceSection = page.getByRole('region', { name: 'Voice commands' })
  const toggle = voiceSection.getByRole('button', { name: /voice commands/i })
  const status = page.locator('#voice-status')
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toContainText('Voice commands are off')
  expect(await page.evaluate(() => (window as MockSpeechWindow).__mockSpeech?.instances.length)).toBe(0)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(status).toContainText('Listening.')
  expect(await page.evaluate(() => {
    const inst = (window as MockSpeechWindow).__mockSpeech?.instances.at(-1)
    return { count: (window as MockSpeechWindow).__mockSpeech?.instances.length, continuous: inst?.continuous, interimResults: inst?.interimResults, starts: inst?.starts }
  })).toEqual({ count: 1, continuous: true, interimResults: false, starts: 1 })

  // Interim and unrecognized phrases never trigger workout actions.
  await page.evaluate(() => {
    const inst = (window as MockSpeechWindow).__mockSpeech?.instances.at(-1)
    inst?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: 'pause' } }] })
    inst?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'pause 2 minutes' } }] })
  })
  await expect(status).toContainText('Try one of these commands')
  await expect(page.locator('.studio-chip')).toHaveText('Manual')

  const emitFinal = (transcript: string) => page.evaluate(text => {
    const inst = (window as MockSpeechWindow).__mockSpeech?.instances.at(-1)
    inst?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] })
  }, transcript)

  await emitFinal('pause')
  await expect(status).toContainText('Heard “pause”.')
  await expect(page.locator('.studio-chip')).toHaveText('Paused')

  await emitFinal('ready')
  await expect(status).toContainText('Heard “ready”.')
  await expect(page.locator('.studio-chip')).toHaveText('Manual')

  await emitFinal('slow down')
  await expect(status).toContainText('Heard “slow down”.')
  await expect(page.locator('.studio-stat').filter({ hasText: 'Playback' }).locator('.stat-number')).toHaveText('0.85×')

  await emitFinal('show me again')
  await expect(status).toContainText('Heard “show me again”.')
  await expect(page.getByText('Watching the demonstration', { exact: true })).toBeVisible()
  await expect(page.locator('.studio-stat').filter({ hasText: 'Playback' }).locator('.stat-number')).toHaveText('0.65×')

  await emitFinal('more rest')
  await expect(status).toContainText('Heard “more rest”.')
  await expect(page.getByRole('heading', { name: 'Recovery' })).toBeVisible()
  await expect(page.locator('.studio-chip')).toHaveText('Recovery')

  await emitFinal('more rest')
  const recoveryClock = page.locator('.studio-stat').filter({ hasText: 'Recovery left' }).locator('.stat-number')
  await expect.poll(async () => {
    const text = (await recoveryClock.textContent()) ?? '0:00'
    const [m, s] = text.split(':').map(Number)
    return m * 60 + s
  }).toBeGreaterThan(25)

  await emitFinal('ready')
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()

  await emitFinal('skip this')
  await expect(status).toContainText('Heard “skip this”.')
  await expect(page.getByRole('heading', { name: 'Push-up' })).toBeVisible()

  // Turning off aborts listening so later results are ignored.
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toContainText('Voice commands are off')
  await emitFinal('pause')
  await expect(page.locator('.studio-chip')).toHaveText('Manual')

  // Fatal permission error stops listening and exposes a clear error message.
  await toggle.click()
  await expect(status).toContainText('Listening.')
  await page.evaluate(() => {
    const inst = (window as MockSpeechWindow).__mockSpeech?.instances.at(-1)
    if (!inst) return
    inst.onerror?.({ error: 'not-allowed' })
    inst.active = false
    inst.onend?.()
  })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toContainText('Microphone access was blocked')
})

test('wearable BLE integration connects, decodes measurements, and handles disconnects with explicit mocks', async ({ page }) => {
  await installBluetoothMock(page)
  await openCalibration(page)
  await page.getByRole('button', { name: /Manual count/ }).click()
  await expect(page.getByRole('heading', { name: 'Bodyweight squat' })).toBeVisible()

  const wearable = page.getByRole('region', { name: 'Heart-rate wearable' })
  await expect(wearable).toBeVisible()
  await expect(wearable.getByText(/workout reference/i)).toBeVisible()
  await expect(wearable.getByRole('link', { name: /Bluetooth SIG Heart Rate Service/i })).toBeVisible()

  // Cancelled device picker reports cancellation cleanly.
  await page.evaluate(() => {
    (window as MockBluetoothWindow).__mockBle!.nextError = {
      name: 'NotFoundError',
      message: 'User cancelled the requestDevice() chooser.',
    }
  })
  await wearable.getByRole('button', { name: 'Connect wearable' }).click()
  await expect(wearable.locator('.wearable-status')).toContainText('Device selection was cancelled.')

  // Successful connection requests the standard heart_rate service and streams measurements.
  await wearable.getByRole('button', { name: 'Connect wearable' }).click()
  await expect(wearable.locator('.wearable-status')).toContainText('Connected to Polar H10')
  await expect(wearable.getByText('Waiting for the first measurement…')).toBeVisible()
  expect(await page.evaluate(() => (window as MockBluetoothWindow).__mockBle?.requests.at(-1)))
    .toEqual({ filters: [{ services: ['heart_rate'] }] })

  // 8-bit BPM (142) with contact supported + detected (flags = 0x06).
  await page.evaluate(() => (window as MockBluetoothWindow).__mockBle?.emitMeasurement([0x06, 142]))
  await expect(wearable.locator('.wearable-reading')).toContainText('142')
  await expect(wearable.locator('.wearable-reading')).toContainText('bpm')
  await expect(wearable.locator('.wearable-reading')).toContainText('Sensor contact detected')

  // 16-bit BPM (260 = 0x0104 LE) with contact supported and undetected (flags = 0x05).
  await page.evaluate(() => (window as MockBluetoothWindow).__mockBle?.emitMeasurement([0x05, 0x04, 0x01]))
  await expect(wearable.locator('.wearable-reading')).toContainText('260')
  await expect(wearable.locator('.wearable-reading')).toContainText('Sensor contact not detected')

  // Unexpected GATT disconnect clears live readings and updates status.
  await page.evaluate(() => (window as MockBluetoothWindow).__mockBle?.dropConnection())
  await expect(wearable.locator('.wearable-status')).toContainText('The wearable disconnected')
  await expect(wearable.locator('.wearable-reading')).toHaveCount(0)

  // Reconnect and explicit user disconnect stops notifications and closes GATT.
  await wearable.getByRole('button', { name: 'Connect wearable' }).click()
  await expect(wearable.locator('.wearable-status')).toContainText('Connected to Polar H10')
  await page.evaluate(() => (window as MockBluetoothWindow).__mockBle?.emitMeasurement([0x00, 128]))
  await expect(wearable.locator('.wearable-reading')).toContainText('128')

  await wearable.getByRole('button', { name: 'Disconnect' }).click()
  await expect(wearable.locator('.wearable-status')).toContainText('Disconnected. No heart-rate readings are retained.')
  await expect(wearable.locator('.wearable-reading')).toHaveCount(0)
  expect(await page.evaluate(() => ({
    disconnects: (window as MockBluetoothWindow).__mockBle?.disconnectCalls,
    stops: (window as MockBluetoothWindow).__mockBle?.stopNotificationsCalls,
  }))).toEqual({ disconnects: 1, stops: 1 })
})

test('unavailable speech recognition and Web Bluetooth keep controls disabled', async ({ page }) => {
  await page.addInitScript(() => {
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, key, { configurable: true, value: undefined })
    }
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
  })
  await openCalibration(page)
  await page.getByRole('button', { name: /Manual count/ }).click()

  const voiceSection = page.getByRole('region', { name: 'Voice commands' })
  await expect(voiceSection.getByRole('button', { name: /voice commands/i })).toBeDisabled()
  await expect(page.locator('#voice-status')).toContainText('need a browser with speech recognition')

  const wearable = page.getByRole('region', { name: 'Heart-rate wearable' })
  await expect(wearable.getByRole('button', { name: 'Connect wearable' })).toBeDisabled()
  await expect(wearable.getByText(/Web Bluetooth is unavailable in this browser/i)).toBeVisible()
})
