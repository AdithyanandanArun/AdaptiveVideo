import type { Exercise, PoseFrame } from '../types'

export type CameraOrientation = 'portrait' | 'landscape'

const CORE = [11, 12, 23, 24, 25, 26, 27, 28]
const MIN_VISIBILITY = 0.55
const SWITCH_SAMPLES = 3
const SWITCH_DWELL_MS = 400

/** Exercise fallback used while camera samples are unavailable or ambiguous. */
export function defaultCameraOrientation(exercise?: Exercise): CameraOrientation {
  return exercise === 'pushup' || exercise === 'plank' ? 'landscape' : 'portrait'
}

/** Classify a confident, sufficiently complete pose using source-video pixel proportions. */
export function classifyCameraOrientation(frame: PoseFrame): CameraOrientation | null {
  const aspect = frame.aspectRatio
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect < 0.25 || aspect > 4) return null
  const visible = CORE.filter(index => {
    const point = frame.landmarks[index]
    return point &&
    Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.visibility) &&
    point.visibility >= MIN_VISIBILITY && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
  })
  if (visible.length < 6 || ![11, 12].some(index => visible.includes(index)) ||
    ![23, 24].some(index => visible.includes(index)) || ![25, 26].some(index => visible.includes(index)) ||
    ![27, 28].some(index => visible.includes(index))) return null
  const points = visible.map(index => frame.landmarks[index])
  const xs = points.map(point => point.x * aspect)
  const ys = points.map(point => point.y)
  const width = Math.max(...xs) - Math.min(...xs)
  const height = Math.max(...ys) - Math.min(...ys)
  if (width < 0.12 || height < 0.05) return null
  const ratio = width / height
  if (ratio <= 0.8) return 'portrait'
  if (ratio < 1.25) return null
  // A wide stance alone does not turn an upright body into a floor pose.
  const mean = (indices: number[]) => {
    const anchors = indices.filter(index => visible.includes(index)).map(index => frame.landmarks[index])
    return {
      x: anchors.reduce((sum, point) => sum + point.x, 0) / anchors.length,
      y: anchors.reduce((sum, point) => sum + point.y, 0) / anchors.length,
    }
  }
  const shoulders = mean([11, 12])
  const ankles = mean([27, 28])
  const axisWidth = Math.abs(shoulders.x - ankles.x) * aspect
  const axisHeight = Math.abs(shoulders.y - ankles.y)
  return axisWidth > axisHeight ? 'landscape' : null
}

/** Stateful debounce with hysteresis; ambiguous or missing frames preserve the last choice. */
export class CameraOrientationTracker {
  private current: CameraOrientation
  private candidate: CameraOrientation | null = null
  private samples = 0
  private since = 0

  constructor(initial: CameraOrientation) { this.current = initial }

  reset(initial: CameraOrientation) {
    this.current = initial
    this.candidate = null
    this.samples = 0
    this.since = 0
  }

  update(frame: PoseFrame): CameraOrientation {
    const detected = classifyCameraOrientation(frame)
    if (!detected || detected === this.current) {
      this.candidate = null
      this.samples = 0
      return this.current
    }
    if (detected !== this.candidate) {
      this.candidate = detected
      this.samples = 1
      this.since = frame.time * 1000
      return this.current
    }
    this.samples++
    if (this.samples >= SWITCH_SAMPLES && frame.time * 1000 - this.since >= SWITCH_DWELL_MS) {
      this.current = detected
      this.candidate = null
      this.samples = 0
    }
    return this.current
  }

  get value() { return this.current }
}
