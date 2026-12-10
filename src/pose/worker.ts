import { createLocalLandmarker } from './mediapipe'
import type { LandmarkerRuntime, WorkerRequest, WorkerResponse } from './mediapipe'

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
  close(): void
}

const scope = self as unknown as WorkerScope

let landmarker: LandmarkerRuntime | null = null
let closed = false
let queue = Promise.resolve()

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data

  if (msg.type === 'close') {
    closed = true
    landmarker?.close()
    landmarker = null
    scope.close()
    return
  }

  queue = queue.then(async () => {
    if (closed) {
      if (msg.type === 'detect') msg.bitmap.close()
      return
    }

    if (msg.type === 'init') {
      try {
        landmarker?.close()
        const runtime = await createLocalLandmarker(msg.wasmBaseUrl, msg.modelUrl)
        if (closed) {
          runtime.close()
          return
        }
        landmarker = runtime
        scope.postMessage({ type: 'ready', id: msg.id })
      } catch (err) {
        scope.postMessage({
          type: 'error',
          id: msg.id,
          message: err instanceof Error ? err.message : 'Failed to initialize MediaPipe worker',
        })
      }
      return
    }

    if (msg.type === 'detect') {
      try {
        if (!landmarker) {
          throw new Error('Pose worker is not initialized')
        }
        const landmarks = await landmarker.detect(msg.bitmap, msg.timestampMs)
        if (closed) return
        scope.postMessage({
          type: 'result',
          id: msg.id,
          frame: {
            time: msg.time,
            landmarks,
            aspectRatio: msg.aspectRatio,
          },
        })
      } catch (err) {
        if (!closed) {
          scope.postMessage({
            type: 'error',
            id: msg.id,
            message: err instanceof Error ? err.message : 'Pose detection failed',
          })
        }
      } finally {
        msg.bitmap.close()
      }
    }
  })
}
