import { describe, expect, it } from 'vitest'
import type { Landmark, PoseFrame } from '../../types'
import { CameraOrientationTracker, classifyCameraOrientation, defaultCameraOrientation } from '../framing'

function frame(time: number, shape: 'upright' | 'floor', aspectRatio = 16 / 9): PoseFrame {
  const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }))
  const points = shape === 'upright'
    ? [[0.44, 0.2], [0.56, 0.2], [0.45, 0.42], [0.55, 0.42], [0.43, 0.65], [0.57, 0.65], [0.42, 0.88], [0.58, 0.88]]
    : [[0.18, 0.48], [0.2, 0.52], [0.43, 0.47], [0.45, 0.53], [0.66, 0.47], [0.68, 0.53], [0.88, 0.46], [0.9, 0.54]]
  ;[11, 12, 23, 24, 25, 26, 27, 28].forEach((index, i) => {
    landmarks[index] = { x: points[i][0], y: points[i][1], z: 0, visibility: 0.9 }
  })
  return { time, landmarks, aspectRatio }
}

describe('camera framing', () => {
  it('classifies upright and horizontal poses after correcting for video aspect', () => {
    expect(classifyCameraOrientation(frame(0, 'upright'))).toBe('portrait')
    expect(classifyCameraOrientation(frame(0, 'floor'))).toBe('landscape')
  })

  it('keeps ambiguous or incomplete poses unclassified', () => {
    const incomplete = frame(0, 'upright')
    incomplete.landmarks[27].visibility = 0.1
    incomplete.landmarks[28].visibility = 0.1
    incomplete.landmarks[25].visibility = 0.1
    expect(classifyCameraOrientation(incomplete)).toBeNull()
    expect(classifyCameraOrientation(frame(0, 'floor', 0))).toBeNull()
  })

  it('does not mistake a wide squat stance for a horizontal body', () => {
    const wide = frame(0, 'upright')
    wide.landmarks[27].x = 0.15
    wide.landmarks[28].x = 0.85
    expect(classifyCameraOrientation(wide)).not.toBe('landscape')
  })

  it('debounces changes and keeps the last orientation during tracking loss', () => {
    const tracker = new CameraOrientationTracker('portrait')
    expect(tracker.update(frame(0, 'floor'))).toBe('portrait')
    expect(tracker.update(frame(0.2, 'floor'))).toBe('portrait')
    expect(tracker.update(frame(0.45, 'floor'))).toBe('landscape')
    expect(tracker.update({ time: 0.5, landmarks: [], aspectRatio: 16 / 9 })).toBe('landscape')
    tracker.reset('portrait')
    expect(tracker.value).toBe('portrait')
  })

  it('uses exercise defaults when pose evidence is unavailable', () => {
    expect(defaultCameraOrientation('plank')).toBe('landscape')
    expect(defaultCameraOrientation('pushup')).toBe('landscape')
    expect(defaultCameraOrientation('squat')).toBe('portrait')
    expect(defaultCameraOrientation()).toBe('portrait')
  })
})
