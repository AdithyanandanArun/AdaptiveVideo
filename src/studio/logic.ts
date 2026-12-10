import { exercises, type Program, type Segment, type SessionReport } from '../types'
import type { SessionState } from '../session'

export type CameraStatus = 'off' | 'starting' | 'ready' | 'error'
export type Mode = SessionReport['mode']
export type Tone = 'accent' | 'danger' | 'info' | 'success' | 'muted'
export type KeyAction = 'toggle' | 'skip' | 'previous' | 'count' | 'extend' | 'exit'

export function formatClock(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function isTimed(segment?: Segment): boolean {
  return segment?.exercise === 'plank'
}

export function segmentLabel(segment?: Segment): string {
  switch (segment?.kind) {
    case 'exercise': return segment.exercise ? exercises[segment.exercise] : 'Exercise'
    case 'rest': return 'Recovery'
    case 'demonstration': return 'Demonstration'
    case 'transition': return 'Transition'
    case 'unknown': return 'Unidentified segment'
    default: return 'Workout complete'
  }
}

export function segmentDetail(segment?: Segment): string {
  if (segment?.kind === 'rest') return `${segment.target} seconds`
  if (segment?.kind === 'exercise') return isTimed(segment) ? `${segment.target} second hold` : `${segment.target} reps`
  return ''
}

/** Exercise position for the eyebrow, e.g. "Exercise 02 / 05". Rest and other segments show the preceding exercise. */
export function exercisePosition(program: Program, index: number): { current: number; total: number } {
  const total = program.segments.filter(s => s.kind === 'exercise').length
  const current = program.segments.slice(0, Math.max(0, index + 1)).filter(s => s.kind === 'exercise').length
  return { current: Math.max(1, current), total }
}

/** The next playable segment after `index`; transitions are not shown to the user. */
export function upNext(program: Program, index: number): Segment | undefined {
  return program.segments.slice(index + 1).find(s => s.kind !== 'transition')
}

export function canStartCamera(cameraStatus: CameraStatus, visible: boolean): boolean {
  return cameraStatus === 'ready' && visible
}

/** Why camera-counted mode cannot start yet, or null when it can. */
export function cameraBlockReason(cameraStatus: CameraStatus, visible: boolean): string | null {
  if (cameraStatus === 'off') return 'Turn on the camera to use this mode.'
  if (cameraStatus === 'starting') return 'Waiting for camera access.'
  if (cameraStatus === 'error') return 'Camera unavailable. Try again or choose manual count.'
  if (!visible) return 'Step into frame so your full body is visible.'
  return null
}

export function trackingLabel(mode: Mode, cameraStatus: CameraStatus, status?: SessionState['status']): { label: string; tone: Tone } {
  if (mode !== 'camera') return { label: mode === 'demo' ? 'Simulated' : 'Manual', tone: 'muted' }
  if (cameraStatus === 'error') return { label: 'Camera unavailable', tone: 'danger' }
  if (cameraStatus === 'starting') return { label: 'Starting camera', tone: 'muted' }
  if (cameraStatus === 'off') return { label: 'Camera off', tone: 'muted' }
  if (status === 'tracking-lost') return { label: 'Tracking lost', tone: 'danger' }
  return { label: 'Camera live', tone: 'accent' }
}

export function describeStatus(input: {
  status?: SessionState['status']
  isRest: boolean
  restLeft: number
  elapsed: number
  mode: Mode
  cameraStatus: CameraStatus
  adaptive: boolean
  waiting?: boolean
}): { tone: Tone; title: string; body: string } {
  const { status, isRest, restLeft, elapsed, mode, cameraStatus, adaptive, waiting } = input
  if (status === 'complete') return { tone: 'success', title: 'Workout complete', body: `Finished in ${formatClock(elapsed)}.` }
  if (status === 'paused') return { tone: 'accent', title: 'Paused', body: 'Playback and rep counting are on hold. Resume when you are ready.' }
  if (status === 'tracking-lost') return { tone: 'danger', title: 'Tracking lost', body: 'Reps are not counted until you are back in frame and resume.' }
  if (isRest || status === 'recovery') return { tone: 'info', title: `Rest, ${formatClock(restLeft)} left`, body: 'Add 15 seconds or end rest when you are ready.' }
  if (waiting) return { tone: 'info', title: 'Waiting for your rep', body: 'The instructor will continue after your next repetition.' }
  if (mode === 'camera' && cameraStatus === 'error') return { tone: 'danger', title: 'Camera unavailable', body: 'Reps are not being counted. Try the camera again.' }
  if (mode === 'camera' && cameraStatus !== 'ready') return { tone: 'muted', title: cameraStatus === 'starting' ? 'Starting camera' : 'Camera off', body: 'Reps are not being counted until the camera is live.' }
  if (mode === 'camera') {
    return adaptive
      ? { tone: 'accent', title: 'Adaptive sync on', body: 'Playback follows your tempo.' }
      : { tone: 'muted', title: 'Adaptive sync off', body: 'Playback does not adjust to your tempo.' }
  }
  if (mode === 'manual') return { tone: 'muted', title: 'Manual count', body: 'Press Count rep after each rep.' }
  return { tone: 'muted', title: 'Demo mode', body: 'Simulated movement drives the counts. No camera is used.' }
}

/** Maps a keypress to a session action. Space is handled by the caller when a button has focus. */
export function keyAction(key: string, context: { mode: Mode; isRest: boolean }): KeyAction | null {
  switch (key) {
    case ' ': return 'toggle'
    case 'ArrowRight':
    case 'n': return 'skip'
    case 'ArrowLeft':
    case 'p': return 'previous'
    case 'r': return context.mode === 'manual' && !context.isRest ? 'count' : null
    case 'e': return context.isRest ? 'extend' : null
    case 'Escape': return 'exit'
    default: return null
  }
}
