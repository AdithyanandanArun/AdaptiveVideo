import { describe, it, expect } from 'vitest'
import type { Program } from '../../types'
import {
  canStartCamera,
  cameraBlockReason,
  describeStatus,
  exercisePosition,
  formatClock,
  keyAction,
  segmentDetail,
  segmentLabel,
  trackingLabel,
  upNext,
} from '../logic'

const program: Program = {
  title: 'Test',
  duration: 60,
  segments: [
    { id: 'ex-1', kind: 'exercise', exercise: 'squat', start: 0, end: 10, reps: [], target: 3, confidence: 1 },
    { id: 'tr-1', kind: 'transition', start: 10, end: 11, reps: [], target: 0, confidence: 1 },
    { id: 'rest-1', kind: 'rest', start: 11, end: 20, reps: [], target: 30, confidence: 1 },
    { id: 'plank-1', kind: 'exercise', exercise: 'plank', start: 20, end: 40, reps: [], target: 20, confidence: 1 },
  ],
}

describe('studio camera gating', () => {
  it('allows camera counting only when the camera is ready and the body is visible', () => {
    expect(canStartCamera('ready', true)).toBe(true)
    expect(canStartCamera('ready', false)).toBe(false)
    expect(canStartCamera('off', true)).toBe(false)
    expect(canStartCamera('starting', true)).toBe(false)
    expect(canStartCamera('error', true)).toBe(false)
  })

  it('explains why camera counting is blocked', () => {
    expect(cameraBlockReason('ready', true)).toBeNull()
    expect(cameraBlockReason('off', true)).toContain('Turn on the camera')
    expect(cameraBlockReason('starting', true)).toContain('Waiting')
    expect(cameraBlockReason('error', true)).toContain('Camera unavailable')
    expect(cameraBlockReason('ready', false)).toContain('full body')
  })
})

describe('studio labels', () => {
  it('formats clocks without negative or fractional seconds', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65.9)).toBe('1:05')
    expect(formatClock(-3)).toBe('0:00')
    expect(formatClock(Number.NaN)).toBe('0:00')
  })

  it('names segments from their kind and exercise', () => {
    expect(segmentLabel(program.segments[0])).toBe('Bodyweight squat')
    expect(segmentLabel(program.segments[2])).toBe('Recovery')
    expect(segmentLabel(program.segments[3])).toBe('Plank')
    expect(segmentLabel(undefined)).toBe('Workout complete')
    expect(segmentDetail(program.segments[0])).toBe('3 reps')
    expect(segmentDetail(program.segments[2])).toBe('30 seconds')
    expect(segmentDetail(program.segments[3])).toBe('20 second hold')
  })

  it('shows the exercise position and skips transitions as the next item', () => {
    expect(exercisePosition(program, 2)).toEqual({ current: 1, total: 2 })
    expect(exercisePosition(program, 4)).toEqual({ current: 2, total: 2 })
    expect(upNext(program, 2)?.id).toBe('plank-1')
    expect(upNext(program, 3)).toBeUndefined()
  })
})

describe('studio status copy', () => {
  it('reports tracking from mode and camera state without inventing pose metrics', () => {
    expect(trackingLabel('camera', 'ready', 'active')).toEqual({ label: 'Camera live', tone: 'accent' })
    expect(trackingLabel('camera', 'ready', 'tracking-lost').label).toBe('Tracking lost')
    expect(trackingLabel('camera', 'off', 'active').label).toBe('Camera off')
    expect(trackingLabel('manual', 'off', 'active').label).toBe('Manual')
    expect(trackingLabel('demo', 'off', 'active').label).toBe('Simulated')
  })

  it('makes pause, recovery and rest explicit and prefers pause over rest', () => {
    const base = { isRest: false, restLeft: 0, elapsed: 0, mode: 'camera' as const, cameraStatus: 'ready' as const, adaptive: true }
    expect(describeStatus({ ...base, status: 'paused' }).title).toBe('Paused')
    expect(describeStatus({ ...base, status: 'recovery' }).title).toBe('Rest, 0:00 left')
    expect(describeStatus({ ...base, status: 'tracking-lost' }).tone).toBe('danger')
    expect(describeStatus({ ...base, status: 'active', isRest: true, restLeft: 75 }).title).toBe('Rest, 1:15 left')
    expect(describeStatus({ ...base, status: 'paused', isRest: true, restLeft: 5 }).title).toBe('Paused')
    expect(describeStatus({ ...base, status: 'complete', elapsed: 125 }).body).toBe('Finished in 2:05.')
  })
})

describe('studio keyboard map', () => {
  it('maps session shortcuts and gates manual and rest-only keys', () => {
    expect(keyAction(' ', { mode: 'camera', isRest: false })).toBe('toggle')
    expect(keyAction('ArrowRight', { mode: 'camera', isRest: false })).toBe('skip')
    expect(keyAction('p', { mode: 'camera', isRest: false })).toBe('previous')
    expect(keyAction('Escape', { mode: 'demo', isRest: true })).toBe('exit')
    expect(keyAction('r', { mode: 'manual', isRest: false })).toBe('count')
    expect(keyAction('r', { mode: 'manual', isRest: true })).toBeNull()
    expect(keyAction('r', { mode: 'camera', isRest: false })).toBeNull()
    expect(keyAction('e', { mode: 'camera', isRest: true })).toBe('extend')
    expect(keyAction('e', { mode: 'camera', isRest: false })).toBeNull()
    expect(keyAction('x', { mode: 'camera', isRest: false })).toBeNull()
  })
})
