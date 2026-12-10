// Deterministic comparison of AdaptiveVideo's public session engine against a fixed-speed player.
//
// No human participants. Every user movement is a scripted synthetic signal with known timing,
// and every instructor repetition is an annotated synthetic time. The results describe what this
// model does; they are not measurements of people and do not show real-world benefit.

import { createSession } from '../../src/session'
import type { Movement, Program, Repetition, Segment } from '../../src/types'

export const DISCLOSURE =
  'No human participants. All user movement is scripted synthetic input with annotated timing; results describe the model only.'

export const STEP_S = 0.1 // simulation step, seconds
const BASE_MS = 1_000_000
const EPS = 1e-9

export interface Scenario {
  name: string
  instructorPeriod: number // annotated seconds per instructor repetition
  reps: number // target repetitions in the single set
  userPeriod: number // scripted seconds per user repetition while in view
  extraReps?: number // retry repetitions after a tracking interruption
  // Optional interruption: the user is out of view from `start` for `seconds` (wall clock).
  // The user's repetition clock freezes while away.
  interruption?: { start: number; seconds: number }
}

export type Condition = 'adaptive' | 'fixed' | 'fixed-manual'

export interface RunResult {
  scenario: string
  condition: Condition
  completed: boolean
  wallSeconds: number
  target: number
  credited: number // repetitions counted by the session, or performed by the user for fixed players
  missedReps: number
  interventions: number // user-initiated control presses
  phaseSamples: number
  meanPhaseErrorSeconds: number
  maxPhaseErrorSeconds: number
  shareWithinHalfSecond: number
  averagePlaybackRate: number | null
  adaptations: number | null
}

export const scenarios: Scenario[] = [
  { name: 'matched 3 s / 3 s', instructorPeriod: 3, reps: 6, userPeriod: 3 },
  { name: 'slower user 3 s / 4 s', instructorPeriod: 3, reps: 6, userPeriod: 4 },
  { name: 'faster user 3 s / 2 s', instructorPeriod: 3, reps: 6, userPeriod: 2 },
  { name: 'much slower user 3 s / 6 s', instructorPeriod: 3, reps: 6, userPeriod: 6 },
  { name: 'matched with 4 s interruption', instructorPeriod: 3, reps: 6, userPeriod: 3, interruption: { start: 6.5, seconds: 4 } },
  { name: 'slower with 3 s interruption', instructorPeriod: 3, reps: 6, userPeriod: 4, interruption: { start: 5, seconds: 3 } },
]

// The annotated workout: one squat set, each repetition 0 at start, 0.5 at bottom, 1 at end.
export function annotatedProgram(s: Scenario): Program {
  const P = s.instructorPeriod
  const reps: Repetition[] = Array.from({ length: s.reps }, (_, i) => ({ start: i * P, bottom: i * P + P / 2, end: (i + 1) * P }))
  const segment: Segment = {
    id: 'set', kind: 'exercise', exercise: 'squat', start: 0, end: s.reps * P, reps, target: s.reps, confidence: 1,
  }
  return { title: `Synthetic ${s.name}`, duration: s.reps * P, segments: [segment] }
}

// Scripted user at wall-clock second t.
export function userAt(s: Scenario, t: number) {
  const away = s.interruption ? Math.max(0, Math.min(t, s.interruption.start + s.interruption.seconds) - s.interruption.start) : 0
  const inView = !(s.interruption && t >= s.interruption.start && t < s.interruption.start + s.interruption.seconds)
  const activeT = t - away
  const cycles = activeT / s.userPeriod
  // After the target is performed the user stands still, so sampling stops with the set.
  const performedTarget = s.reps + (s.extraReps ?? 0)
  const repsDone = Math.min(performedTarget, Math.floor(cycles + EPS))
  const finished = repsDone >= performedTarget
  const phase = finished ? null : Math.max(0, cycles - repsDone)
  return { inView, activeT, repsDone, phase, finished }
}

function movementAt(s: Scenario, t: number): Movement {
  const u = userAt(s, t)
  if (!u.inView) return { tracked: false, confidence: 0, reps: u.repsDone, phase: null, hold: false }
  if (u.finished) return { tracked: true, confidence: 1, reps: u.repsDone, phase: null, hold: false }
  const P = s.userPeriod
  const k = u.repsDone
  return {
    tracked: true,
    confidence: 1,
    reps: k,
    phase: u.phase,
    hold: false,
    lastRep: k > 0 ? { start: (k - 1) * P, bottom: (k - 1) * P + P / 2, end: k * P } : undefined,
  }
}

// Instructor phase at a video time: 0 at repetition start, 0.5 at bottom, 1 at end.
export function instructorPhase(s: Scenario, videoTime: number): number {
  const P = s.instructorPeriod
  const cycles = videoTime / P
  return cycles - Math.floor(cycles + EPS)
}

// Phase error in seconds: wrapped cycle difference times the instructor's repetition period.
export function phaseErrorSeconds(s: Scenario, userPhase: number, videoTime: number): number {
  let d = userPhase - instructorPhase(s, videoTime)
  d -= Math.round(d)
  return Math.abs(d) * s.instructorPeriod
}

interface Accumulator {
  errors: number[]
}

function summarize(acc: Accumulator) {
  const n = acc.errors.length
  const sum = acc.errors.reduce((a, b) => a + b, 0)
  return {
    phaseSamples: n,
    meanPhaseErrorSeconds: n ? sum / n : 0,
    maxPhaseErrorSeconds: n ? Math.max(...acc.errors) : 0,
    shareWithinHalfSecond: n ? acc.errors.filter(e => e <= 0.5).length / n : 0,
  }
}

// AdaptiveVideo: the public createSession engine in camera mode, adaptive playback on.
// The simulated player advances by the engine's requested rate while the engine says it plays,
// and applies commanded seeks immediately. A tracking-lost state needs a user resume once the
// user is visible again, which counts as one intervention.
export function runAdaptive(s: Scenario): RunResult {
  const program = annotatedProgram(s)
  const session = createSession(program, { mode: 'camera', adaptive: true, now: BASE_MS })
  const acc: Accumulator = { errors: [] }
  let state = session.getState()
  let video = 0
  let appliedSeek = state.seekId
  let interventions = 0
  let completed = false
  let wall = 0
  const limit = 3 * program.duration + 30

  for (let k = 0; ; k++) {
    const t = k * STEP_S
    wall = t
    if (k > 0 && state.playing) video += STEP_S * state.rate
    if (state.seekId !== appliedSeek) {
      video = state.seekTo ?? video
      appliedSeek = state.seekId
    }
    const movement = movementAt(s, t)
    const now = BASE_MS + Math.round(t * 1000)
    state = session.dispatch({ type: 'tick', now, videoTime: video, movement })
    if (movement.tracked && movement.phase !== null && video < program.duration) {
      acc.errors.push(phaseErrorSeconds(s, movement.phase, video))
    }
    if (state.status === 'tracking-lost' && movement.tracked) {
      state = session.dispatch({ type: 'resume', now })
      interventions++
    }
    if (state.status === 'complete') {
      completed = true
      break
    }
    if (t > limit) break
  }

  const report = session.report(BASE_MS + Math.round(wall * 1000))
  const result = report.results[0]
  return {
    scenario: s.name,
    condition: 'adaptive',
    completed,
    wallSeconds: wall,
    target: s.reps,
    credited: result.count,
    missedReps: result.target - result.count,
    interventions,
    ...summarize(acc),
    averagePlaybackRate: report.averagePlaybackRate ?? null,
    adaptations: report.adaptations,
  }
}

// Fixed-speed player at 1.0x with the scripted user. `manual` adds the user's catch-up behavior:
// pause when a whole instructor repetition is missing, resume once the user has caught up.
// Pauses and resumes are user interventions. The user always pauses before leaving view and
// resumes after returning.
export function runFixed(s: Scenario, manual: boolean): RunResult {
  const P = s.instructorPeriod
  const duration = s.reps * P
  const acc: Accumulator = { errors: [] }
  let video = 0
  let awayPaused = false
  let catching = false
  let interventions = 0
  let completed = false
  let wall = 0
  let repsAtEnd = 0
  let playingPrev = true
  const limit = 3 * duration + 30

  for (let k = 0; ; k++) {
    const t = k * STEP_S
    wall = t
    if (k > 0 && playingPrev) video += STEP_S
    const u = userAt(s, t)

    if (!u.inView) {
      if (!awayPaused) {
        awayPaused = true
        interventions++
      }
    } else if (awayPaused) {
      awayPaused = false
      interventions++
    }

    if (manual && u.inView) {
      const due = Math.floor(Math.min(video, duration) / P + EPS)
      if (!catching && u.repsDone < due) {
        catching = true
        interventions++
      } else if (catching && u.repsDone >= due) {
        catching = false
        interventions++
      }
    }

    if (u.inView && u.phase !== null && video < duration) {
      acc.errors.push(phaseErrorSeconds(s, u.phase, video))
    }

    if (video >= duration && !catching) {
      completed = true
      repsAtEnd = Math.min(s.reps, u.repsDone)
      break
    }
    playingPrev = !awayPaused && !catching
    if (t > limit) {
      repsAtEnd = Math.min(s.reps, u.repsDone)
      break
    }
  }

  return {
    scenario: s.name,
    condition: manual ? 'fixed-manual' : 'fixed',
    completed,
    wallSeconds: wall,
    target: s.reps,
    credited: repsAtEnd,
    missedReps: s.reps - repsAtEnd,
    interventions,
    ...summarize(acc),
    averagePlaybackRate: 1,
    adaptations: null,
  }
}

export function runAll(s: Scenario): RunResult[] {
  return [runAdaptive(s), runFixed(s, false), runFixed(s, true)]
}

export function formatTable(results: RunResult[]): string {
  const head = '| Scenario | Condition | Completed | Wall s | Credited | Missed | Interventions | Mean phase err s | Max phase err s | Within 0.5 s | Avg rate |'
  const rule = '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|'
  const rows = results.map(r => [
    r.scenario,
    r.condition,
    r.completed ? 'yes' : 'no',
    r.wallSeconds.toFixed(1),
    `${r.credited}/${r.target}`,
    String(r.missedReps),
    String(r.interventions),
    r.meanPhaseErrorSeconds.toFixed(2),
    r.maxPhaseErrorSeconds.toFixed(2),
    `${Math.round(r.shareWithinHalfSecond * 100)}%`,
    r.averagePlaybackRate === null ? '—' : r.averagePlaybackRate.toFixed(2),
  ].join(' | '))
  return [DISCLOSURE, '', head, rule, ...rows.map(row => `| ${row} |`)].join('\n')
}
