import type { PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import type { Landmark, PoseFrame } from '../types'

export type WorkerRequest =
  | { type: 'init'; id: number; wasmBaseUrl: string; modelUrl: string }
  | { type: 'detect'; id: number; bitmap: ImageBitmap; timestampMs: number; time: number; aspectRatio: number }
  | { type: 'close' }

export type WorkerResponse =
  | { type: 'ready'; id: number }
  | { type: 'result'; id: number; frame: PoseFrame }
  | { type: 'error'; id: number; message: string }

export interface LandmarkerRuntime {
  detect(source: ImageBitmap | HTMLVideoElement, timestampMs: number): Promise<Landmark[]>
  close(): void
}

export function resolveLocalAssets(): { wasmBaseUrl: string; modelUrl: string } {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
  const originBase = new URL(base, globalThis.location?.href ?? 'http://localhost/').href
  return {
    wasmBaseUrl: new URL('wasm', originBase).href.replace(/\/$/, ''),
    modelUrl: new URL('models/pose_landmarker_lite.task', originBase).href,
  }
}

function toLandmarks(result: PoseLandmarkerResult): Landmark[] {
  const pose = result.landmarks?.[0]
  if (!pose) return []
  return pose.map((lm) => ({
    x: lm.x,
    y: lm.y,
    z: lm.z,
    visibility: typeof lm.visibility === 'number' ? Math.max(0, Math.min(1, lm.visibility)) : 0,
  }))
}

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i

/** True when WebGL2 runs on a real GPU. Software rasterizers make the GPU delegate several times slower than CPU. */
export function hasHardwareWebGL(): boolean {
  try {
    const canvas: HTMLCanvasElement | OffscreenCanvas | null =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, 1)
        : typeof document !== 'undefined'
          ? document.createElement('canvas')
          : null
    const gl = canvas?.getContext('webgl2') as WebGL2RenderingContext | null | undefined
    if (!gl) return false
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
      return !SOFTWARE_RENDERER.test(renderer)
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch {
    return false
  }
}

export async function createLocalLandmarker(wasmBaseUrl: string, modelUrl: string): Promise<LandmarkerRuntime> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const fileset = await FilesetResolver.forVisionTasks(wasmBaseUrl)
  const create = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
  // A hardware GPU roughly halves inference time. Software WebGL is far slower than the CPU delegate.
  let landmarker: Awaited<ReturnType<typeof create>>
  if (hasHardwareWebGL()) {
    try {
      landmarker = await create('GPU')
    } catch {
      landmarker = await create('CPU')
    }
  } else {
    landmarker = await create('CPU')
  }
  let closed = false

  return {
    async detect(source, timestampMs) {
      if (closed) throw new Error('Pose landmarker closed')
      return toLandmarks(landmarker.detectForVideo(source, timestampMs))
    },
    close() {
      if (closed) return
      closed = true
      landmarker.close()
    },
  }
}
