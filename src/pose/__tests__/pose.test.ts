import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PoseFrame } from '../../types'

const mockDetectForVideo = vi.fn()
const mockClose = vi.fn()
const mockCreateFromOptions = vi.fn()
const mockForVisionTasks = vi.fn()

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: {
    forVisionTasks: (...args: unknown[]) => mockForVisionTasks(...args),
  },
  PoseLandmarker: {
    createFromOptions: (...args: unknown[]) => mockCreateFromOptions(...args),
  },
}))

import { createPoseDetector } from '../index'
import { resolveLocalAssets } from '../mediapipe'
import { clearSkeleton, drawSkeleton } from '../skeleton'

function mockVideo(overrides: Partial<HTMLVideoElement> = {}): HTMLVideoElement {
  return {
    videoWidth: 1280,
    videoHeight: 720,
    readyState: 4,
    ...overrides,
  } as unknown as HTMLVideoElement
}

function makeLandmarks(visibility = 0.9) {
  return Array.from({ length: 33 }, (_, i) => ({
    x: i / 33,
    y: 0.5,
    z: 0,
    visibility,
  }))
}

describe('pose detector and skeleton canvas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    mockForVisionTasks.mockResolvedValue({ wasm: true })
    mockCreateFromOptions.mockResolvedValue({
      detectForVideo: mockDetectForVideo,
      close: mockClose,
    })
    mockDetectForVideo.mockReturnValue({
      landmarks: [makeLandmarks(0.9)],
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('resolves local wasm and model URLs from BASE_URL', () => {
    const assets = resolveLocalAssets()
    expect(assets.wasmBaseUrl).toMatch(/\/wasm$/)
    expect(assets.modelUrl).toMatch(/\/models\/pose_landmarker_lite\.task$/)
  })

  it('enforces monotonic timestamps internally while preserving original time and aspectRatio', async () => {
    const detector = await createPoseDetector()
    const video = mockVideo({ videoWidth: 1920, videoHeight: 1080 })

    const f1 = await detector.detect(video, 1.0)
    const f2 = await detector.detect(video, 1.0)
    const f3 = await detector.detect(video, 0.5)
    const f4 = await detector.detect(video, 2.25)

    expect(mockDetectForVideo.mock.calls.map((c) => c[1])).toEqual([1000, 1001, 1002, 2250])
    expect(f1.time).toBe(1.0)
    expect(f2.time).toBe(1.0)
    expect(f3.time).toBe(0.5)
    expect(f4.time).toBe(2.25)
    expect(f1.aspectRatio).toBeCloseTo(16 / 9)
    expect(f1.landmarks).toHaveLength(33)

    detector.close()
    expect(mockClose).toHaveBeenCalledTimes(1)
    await expect(detector.detect(video, 3)).rejects.toThrow('Pose detector closed')
  })

  it('returns empty frame when video has no decoded frame yet', async () => {
    const detector = await createPoseDetector()
    const unready = mockVideo({ readyState: 1, videoWidth: 0, videoHeight: 0 })
    const frame = await detector.detect(unready, 0.4)
    expect(frame).toEqual({ time: 0.4, landmarks: [], aspectRatio: 1 })
    expect(mockDetectForVideo).not.toHaveBeenCalled()
    detector.close()
  })

  it('uses the local CPU model without requiring a GPU', async () => {
    const detector = await createPoseDetector()
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(1)
    expect(mockCreateFromOptions.mock.calls[0][1].baseOptions.delegate).toBe('CPU')

    const frame = await detector.detect(mockVideo(), 0.2)
    expect(frame.landmarks).toHaveLength(33)
    detector.close()
  })

  it('uses Worker + transferred ImageBitmap when supported and cancels cleanly on close', async () => {
    const closeBitmap = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ close: closeBitmap }))

    const posted: Array<{ message: Record<string, unknown>; transfer?: unknown[] }> = []
    const workers: FakeWorker[] = []

    class FakeWorker {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror: ((event: ErrorEvent) => void) | null = null
      onmessageerror: (() => void) | null = null
      terminated = false

      constructor() {
        workers.push(this)
      }

      postMessage(message: Record<string, unknown>, transfer?: unknown[]) {
        posted.push({ message, transfer })
        if (message.type === 'init') {
          queueMicrotask(() => {
            this.onmessage?.({ data: { type: 'ready', id: message.id } } as MessageEvent)
          })
        } else if (message.type === 'detect' && message.time === 0.5) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: {
                type: 'result',
                id: message.id,
                frame: {
                  time: message.time,
                  landmarks: makeLandmarks(0.8),
                  aspectRatio: message.aspectRatio,
                },
              },
            } as MessageEvent)
          })
        }
      }

      terminate() {
        this.terminated = true
      }
    }

    vi.stubGlobal('Worker', FakeWorker)

    const detector = await createPoseDetector()
    expect(mockCreateFromOptions).not.toHaveBeenCalled()

    const frame = await detector.detect(mockVideo({ videoWidth: 640, videoHeight: 480 }), 0.5)
    expect(frame.time).toBe(0.5)
    expect(frame.aspectRatio).toBeCloseTo(640 / 480)
    expect(frame.landmarks).toHaveLength(33)
    expect(posted[1].transfer).toHaveLength(1)

    const pendingDetect = detector.detect(mockVideo(), 1.0)
    await Promise.resolve()
    detector.close()

    await expect(pendingDetect).rejects.toThrow('Pose detector closed')
    expect(workers[0]?.terminated).toBe(true)
  })

  it('falls back to main thread when worker fails to initialize', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn())
    class FailingWorker {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror: ((event: ErrorEvent) => void) | null = null
      onmessageerror: (() => void) | null = null
      postMessage() {
        queueMicrotask(() => {
          this.onerror?.({ message: 'Worker load failed' } as ErrorEvent)
        })
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', FailingWorker)

    const detector = await createPoseDetector()
    const frame = await detector.detect(mockVideo(), 0.1)
    expect(mockCreateFromOptions).toHaveBeenCalled()
    expect(frame.landmarks).toHaveLength(33)
    detector.close()
  })

  it.each([
    { videoAdvanced: false, expectedLandmarks: 33 },
    { videoAdvanced: true, expectedLandmarks: 0 },
  ])('falls back from a stalled worker (video advanced: $videoAdvanced)', async ({ videoAdvanced, expectedLandmarks }) => {
    vi.useFakeTimers()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ close: vi.fn() }))
    class UnresponsiveWorker {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror: ((event: ErrorEvent) => void) | null = null
      onmessageerror: (() => void) | null = null

      postMessage(message: Record<string, unknown>) {
        if (message.type === 'init') {
          queueMicrotask(() => {
            this.onmessage?.({ data: { type: 'ready', id: message.id } } as MessageEvent)
          })
        }
      }

      terminate() {}
    }
    vi.stubGlobal('Worker', UnresponsiveWorker)

    const detector = await createPoseDetector()
    const video = mockVideo({ currentTime: 0.25 })
    const result = detector.detect(video, 0.25)
    await vi.advanceTimersByTimeAsync(14_999)
    if (videoAdvanced) video.currentTime = 1
    await vi.advanceTimersByTimeAsync(1)

    const frame = await result
    expect(frame.time).toBe(0.25)
    expect(frame.landmarks).toHaveLength(expectedLandmarks)
    expect((await detector.detect(video, video.currentTime)).landmarks).toHaveLength(33)
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(1)
    detector.close()
  })

  it('draws visible skeleton connections and clears on empty pose', () => {
    const ops: string[] = []
    const ctx = {
      clearRect: vi.fn((...args: unknown[]) => ops.push(`clear:${args.join(',')}`)),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(() => ops.push('stroke')),
      arc: vi.fn(() => ops.push('arc')),
      fill: vi.fn(),
      lineCap: 'butt',
      lineJoin: 'miter',
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
    }
    const canvas = {
      width: 0,
      height: 0,
      clientWidth: 640,
      clientHeight: 360,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement

    const frame: PoseFrame = {
      time: 1,
      aspectRatio: 16 / 9,
      landmarks: makeLandmarks(0.85),
    }

    drawSkeleton(canvas, frame)
    expect(canvas.width).toBe(640)
    expect(canvas.height).toBe(360)
    expect(ctx.moveTo).toHaveBeenCalled()
    expect(ctx.arc).toHaveBeenCalledTimes(33)

    ops.length = 0
    ctx.arc.mockClear()
    drawSkeleton(canvas, { time: 2, aspectRatio: 16 / 9, landmarks: [] })
    expect(ops).toEqual(['clear:0,0,640,360'])
    expect(ctx.arc).not.toHaveBeenCalled()

    clearSkeleton(canvas)
    expect(ctx.clearRect).toHaveBeenCalledTimes(3)
  })

  it.each([
    { width: 120, height: 240, aspectRatio: 2, x: 30, y: 105 },
    { width: 240, height: 120, aspectRatio: 0.5, x: 105, y: 30 },
  ])('lines up with contained video in a $width × $height pane', ({ width, height, aspectRatio, x, y }) => {
    const ctx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
    }
    const canvas = {
      width: 0,
      height: 0,
      clientWidth: width,
      clientHeight: height,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement

    drawSkeleton(canvas, { time: 1, aspectRatio, landmarks: [{ x: 0.25, y: 0.25, z: 0, visibility: 1 }] })

    expect(ctx.arc).toHaveBeenCalledWith(x, y, 3, 0, Math.PI * 2)
  })
})
