import { createLocalLandmarker, resolveLocalAssets } from './mediapipe'
import type { LandmarkerRuntime, WorkerResponse } from './mediapipe'
import type { PoseFrame } from '../types'

const WORKER_DETECT_TIMEOUT_MS = 15_000
const FALLBACK_FRAME_TOLERANCE_SECONDS = 0.05

export interface PoseDetector {
  detect(source: HTMLVideoElement, time: number): Promise<PoseFrame>
  close(): void
}

function nextMonotonicTimestampMs(timeSeconds: number, lastTimestampMs: number): number {
  const safeSeconds = Number.isFinite(timeSeconds) && timeSeconds > 0 ? timeSeconds : 0
  const candidate = Math.round(safeSeconds * 1000)
  return candidate > lastTimestampMs ? candidate : lastTimestampMs + 1
}

function getSourceDimensions(source: HTMLVideoElement): { ready: boolean; aspectRatio: number } {
  const width = source.videoWidth
  const height = source.videoHeight
  const hasDimensions = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
  const readyState = (source as { readyState?: number }).readyState
  const readyStateOk = readyState === undefined || readyState >= 2
  return {
    ready: hasDimensions && readyStateOk,
    aspectRatio: hasDimensions ? width / height : 1,
  }
}

export async function createPoseDetector(): Promise<PoseDetector> {
  const { wasmBaseUrl, modelUrl } = resolveLocalAssets()

  let worker: Worker | null = null
  let fallback: LandmarkerRuntime | null = null
  let fallbackPromise: Promise<LandmarkerRuntime> | null = null
  let closed = false
  let nextId = 1
  let lastTimestampMs = -1
  let queue: Promise<void> = Promise.resolve()

  const pending = new Map<
    number,
    { resolve: (frame: PoseFrame) => void; reject: (err: Error) => void }
  >()

  const rejectAllPending = (reason: string) => {
    const error = new Error(reason)
    for (const entry of pending.values()) {
      entry.reject(error)
    }
    pending.clear()
  }

  const teardownWorker = () => {
    if (!worker) return
    const target = worker
    worker = null
    target.onmessage = null
    target.onerror = null
    target.onmessageerror = null
    try {
      target.postMessage({ type: 'close' })
    } catch {
      // Ignore postMessage failures when terminating an errored worker.
    }
    target.terminate()
  }

  const ensureFallback = async (): Promise<LandmarkerRuntime> => {
    if (closed) throw new Error('Pose detector closed')
    if (fallback) return fallback
    if (!fallbackPromise) {
      fallbackPromise = createLocalLandmarker(wasmBaseUrl, modelUrl).then(
        (runtime) => {
          if (closed) {
            runtime.close()
            throw new Error('Pose detector closed')
          }
          fallback = runtime
          return runtime
        },
        (err) => {
          fallbackPromise = null
          throw err
        },
      )
    }
    return fallbackPromise
  }

  const initWorker = (): Promise<Worker> =>
    new Promise((resolve, reject) => {
      const created = new Worker(new URL('./worker.ts', import.meta.url), { type: 'classic' })
      const initId = nextId++
      let settled = false

      const fail = (err: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        created.onmessage = null
        created.onerror = null
        created.onmessageerror = null
        created.terminate()
        reject(err instanceof Error ? err : new Error('Worker initialization failed'))
      }

      created.onerror = (event) => {
        fail(new Error(event.message || 'Pose worker error'))
      }
      created.onmessageerror = () => {
        fail(new Error('Pose worker message deserialization failed'))
      }
      created.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data
        if (msg.id !== initId) return
        if (msg.type === 'ready') {
          settled = true
          clearTimeout(timeout)
          resolve(created)
        } else if (msg.type === 'error') {
          fail(new Error(msg.message))
        }
      }

      const timeout = setTimeout(() => fail(new Error('Pose worker initialization timed out')), 10_000)
      try {
        created.postMessage({ type: 'init', id: initId, wasmBaseUrl, modelUrl })
      } catch (error) {
        fail(error)
      }
    })

  // MediaPipe loads its classic WASM runtime through importScripts. Vite bundles that worker for production.
  const canUseWorker = import.meta.env.MODE !== 'development' &&
    typeof Worker !== 'undefined' && typeof createImageBitmap === 'function'
  if (canUseWorker) {
    try {
      worker = await initWorker()
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data
        const entry = pending.get(msg.id)
        if (!entry || msg.type === 'ready') return
        pending.delete(msg.id)
        if (msg.type === 'result') {
          entry.resolve(msg.frame)
        } else if (msg.type === 'error') {
          entry.reject(new Error(msg.message))
        }
      }
      worker.onerror = (event) => {
        teardownWorker()
        rejectAllPending(event.message || 'Pose worker terminated unexpectedly')
      }
      worker.onmessageerror = () => {
        teardownWorker()
        rejectAllPending('Pose worker message error')
      }
    } catch {
      teardownWorker()
    }
  }

  if (!worker) {
    await ensureFallback()
  }

  const runSerialized = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  const detectViaWorker = async (
    activeWorker: Worker,
    source: HTMLVideoElement,
    time: number,
    aspectRatio: number,
  ): Promise<PoseFrame> => {
    const bitmap = await createImageBitmap(source)
    if (closed || worker !== activeWorker) {
      bitmap.close()
      throw new Error(closed ? 'Pose detector closed' : 'Pose worker replaced')
    }

    const id = nextId++
    const timestampMs = nextMonotonicTimestampMs(time, lastTimestampMs)
    lastTimestampMs = timestampMs

    return new Promise<PoseFrame>((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (!pending.has(id)) return
        pending.delete(id)
        reject(new Error('Pose worker detection timed out'))
      }, WORKER_DETECT_TIMEOUT_MS)
      pending.set(id, {
        resolve: (frame) => {
          clearTimeout(timeout)
          resolve(frame)
        },
        reject: (error) => {
          clearTimeout(timeout)
          reject(error)
        },
      })
      try {
        activeWorker.postMessage(
          { type: 'detect', id, bitmap, timestampMs, time, aspectRatio },
          [bitmap],
        )
      } catch (err) {
        pending.delete(id)
        bitmap.close()
        clearTimeout(timeout)
        reject(err instanceof Error ? err : new Error('Failed to transfer frame to worker'))
      }
    })
  }

  const detectViaFallback = async (
    source: HTMLVideoElement,
    time: number,
    aspectRatio: number,
    mediaTime: number,
  ): Promise<PoseFrame> => {
    const runtime = await ensureFallback()
    if (closed) throw new Error('Pose detector closed')
    // The video may keep playing while the worker stalls or the fallback is loading.
    // Skip this sample rather than label a later image with the old frame's time.
    if (Math.abs(source.currentTime - mediaTime) > FALLBACK_FRAME_TOLERANCE_SECONDS) {
      return { time, landmarks: [], aspectRatio }
    }
    const timestampMs = nextMonotonicTimestampMs(time, lastTimestampMs)
    lastTimestampMs = timestampMs
    const landmarks = await runtime.detect(source, timestampMs)
    if (closed) throw new Error('Pose detector closed')
    return { time, landmarks, aspectRatio }
  }

  return {
    detect(source: HTMLVideoElement, time: number): Promise<PoseFrame> {
      if (closed) {
        return Promise.reject(new Error('Pose detector closed'))
      }

      const { ready, aspectRatio } = getSourceDimensions(source)
      if (!ready) {
        return Promise.resolve({ time, landmarks: [], aspectRatio })
      }
      const mediaTime = source.currentTime

      return runSerialized(async () => {
        if (closed) throw new Error('Pose detector closed')

        if (worker) {
          try {
            return await detectViaWorker(worker, source, time, aspectRatio)
          } catch (err) {
            if (closed) throw err
            // Fall back to main-thread MediaPipe if ImageBitmap transfer or worker inference fails.
            teardownWorker()
            return detectViaFallback(source, time, aspectRatio, mediaTime)
          }
        }

        return detectViaFallback(source, time, aspectRatio, mediaTime)
      })
    },

    close() {
      if (closed) return
      closed = true
      rejectAllPending('Pose detector closed')
      teardownWorker()
      fallback?.close()
      fallback = null
    },
  }
}
