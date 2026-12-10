// Separate tester's view: these checks use only the public createSession surface and their own
// scripted inputs. They do not import the comparison model, so they test behavior that should hold
// for any script, not the numbers the experiment happens to produce.
import { describe, it, expect } from 'vitest'
import { createSession, type SessionEvent, type SessionState } from '../../src/session'
import type { Movement, Program, Repetition } from '../../src/types'

// Small deterministic generator (LCG) so every run replays the same script.
function lcg(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 0x100000000
  }
}

function repsOf(start: number, count: number, period: number): Repetition[] {
  return Array.from({ length: count }, (_, i) => ({
    start: start + i * period, bottom: start + i * period + period / 2, end: start + (i + 1) * period,
  }))
}

// Two squat sets with a rest between them, then a push-up set.
const program: Program = {
  title: 'Invariant program',
  duration: 22,
  segments: [
    { id: 'squat-a', kind: 'exercise', exercise: 'squat', start: 0, end: 12, reps: repsOf(0, 4, 3), target: 4, confidence: 1 },
    { id: 'rest-a', kind: 'rest', start: 12, end: 14, reps: [], target: 2, confidence: 1 },
    { id: 'push-b', kind: 'exercise', exercise: 'pushup', start: 14, end: 20, reps: repsOf(14, 3, 2), target: 3, confidence: 1 },
    { id: 'tail', kind: 'transition', start: 20, end: 22, reps: [], target: 0, confidence: 1 },
  ],
}

const exerciseSegments = program.segments.filter(s => s.kind === 'exercise')

interface Script {
  seed: number
  userPeriod: number // seconds per user repetition while in view
  adaptive: boolean
  events: boolean // inject pause, resume, rest and skip
}

// Produces ticks and occasional user events, deterministically from the seed.
function run(script: Script) {
  const rand = lcg(script.seed)
  const base = 2_000_000
  const session = createSession(program, { mode: 'camera', adaptive: script.adaptive, now: base })
  const states: SessionState[] = [session.getState()]
  const dispatch = (event: SessionEvent) => {
    const s = session.dispatch(event)
    states.push(s)
    return s
  }

  let video = 0
  let applied = states[0].seekId
  let lastIndex = states[0].index
  let segmentClock = 0 // user's in-view seconds since the current segment began
  let lossUntil = -1
  let state = states[0]

  for (let k = 1; k <= 6000; k++) {
    const t = k * 0.1 // wall seconds
    const now = base + Math.round(t * 1000)

    // A simulated player: advances at the engine's rate while the engine says it plays.
    if (state.playing) video += 0.1 * state.rate
    if (state.seekId !== applied) {
      video = state.seekTo ?? video
      applied = state.seekId
    }

    if (script.events && rand() < 0.01 && lossUntil < t) lossUntil = t + 1.5 + rand() * 2
    if (script.events && rand() < 0.004) state = dispatch({ type: 'pause', now })
    if (script.events && rand() < 0.02) state = dispatch({ type: 'resume', now })
    if (script.events && rand() < 0.002) state = dispatch({ type: 'rest', now })
    if (script.events && rand() < 0.002) state = dispatch({ type: 'skip', now })

    if (state.index !== lastIndex) {
      lastIndex = state.index
      segmentClock = 0
    }

    const inView = t >= lossUntil
    if (inView) segmentClock += 0.1
    const reps = Math.floor(segmentClock / script.userPeriod + 1e-9)
    const movement: Movement = inView
      ? { tracked: true, confidence: 1, reps, phase: Math.max(0, segmentClock / script.userPeriod - reps), hold: false,
          lastRep: reps > 0 ? { start: (reps - 1) * script.userPeriod, bottom: (reps - 0.5) * script.userPeriod, end: reps * script.userPeriod } : undefined }
      : { tracked: false, confidence: 0, reps, phase: null, hold: false }

    state = dispatch({ type: 'tick', now, videoTime: video, movement })

    // A user who returns to view must press resume, as the engine asks.
    if (state.status === 'tracking-lost' && inView) state = dispatch({ type: 'resume', now })
    if (state.status === 'complete') break
  }

  return { states, report: session.report(base + 60_000) }
}

const userPeriods = [1.5, 2, 3, 4, 6, 9]
const seeds = [1, 7, 42]

describe('session invariants under scripted input', () => {
  for (const adaptive of [true, false]) {
    for (const userPeriod of userPeriods) {
      for (const seed of seeds) {
        const label = `adaptive=${adaptive} period=${userPeriod}s seed=${seed}`

        it(`keeps every state within its bounds: ${label}`, () => {
          const { states } = run({ seed, userPeriod, adaptive, events: true })
          for (const s of states) {
            expect(Number.isFinite(s.rate)).toBe(true)
            if (adaptive) {
              expect(s.rate).toBeGreaterThanOrEqual(0.5)
              expect(s.rate).toBeLessThanOrEqual(1.5)
            } else {
              expect(s.rate).toBe(1)
            }
            expect(s.count).toBeGreaterThanOrEqual(0)
            if (s.index < program.segments.length) {
              const seg = program.segments[s.index]
              if (seg.kind === 'exercise' && seg.exercise !== 'plank') expect(s.count).toBeLessThanOrEqual(seg.target)
            }
            if (s.status === 'tracking-lost' || s.status === 'paused') expect(s.playing).toBe(false)
            expect(s.elapsed).toBeGreaterThanOrEqual(0)
          }
        })

        it(`never loses progress or moves backwards through the program: ${label}`, () => {
          const { states } = run({ seed, userPeriod, adaptive, events: true })
          for (let i = 1; i < states.length; i++) {
            const prev = states[i - 1]
            const cur = states[i]
            expect(cur.index).toBeGreaterThanOrEqual(prev.index)
            expect(cur.seekId).toBeGreaterThanOrEqual(prev.seekId)
            expect(cur.elapsed).toBeGreaterThanOrEqual(prev.elapsed - 1e-9)
            if (cur.index === prev.index && cur.status !== 'complete') {
              expect(cur.count).toBeGreaterThanOrEqual(prev.count)
            }
            if (cur.seekId !== prev.seekId) {
              expect(cur.seekTo).not.toBeNull()
              expect(cur.seekTo!).toBeGreaterThanOrEqual(0)
              expect(cur.seekTo!).toBeLessThanOrEqual(program.duration)
            }
          }
        })

        it(`credits no repetitions while paused, lost or recovering: ${label}`, () => {
          const { states } = run({ seed, userPeriod, adaptive, events: true })
          for (let i = 1; i < states.length; i++) {
            const prev = states[i - 1]
            const cur = states[i]
            const frozen = prev.status === 'paused' || prev.status === 'tracking-lost' || prev.status === 'recovery'
            if (frozen && cur.index === prev.index && prev.index < program.segments.length) {
              expect(cur.count).toBeLessThanOrEqual(prev.count)
            }
          }
        })

        it(`ends complete and reports consistent results: ${label}`, () => {
          const { states, report } = run({ seed, userPeriod, adaptive, events: true })
          const last = states[states.length - 1]
          expect(last.status).toBe('complete')
          const firstComplete = states.findIndex(s => s.status === 'complete')
          for (const s of states.slice(firstComplete)) expect(s.status).toBe('complete')

          expect(report.results).toHaveLength(exerciseSegments.length)
          for (const r of report.results) {
            expect(r.count).toBeGreaterThanOrEqual(0)
            expect(r.count).toBeLessThanOrEqual(r.target)
            expect(r.skipped).toBe(r.count < r.target)
          }
          expect(report.adaptations).toBeGreaterThanOrEqual(0)
          expect(Number.isFinite(report.averageRate)).toBe(true)
          expect(report.duration).toBeGreaterThanOrEqual(0)
        })
      }
    }
  }

  it('gives identical state sequences for identical scripts', () => {
    const script: Script = { seed: 9, userPeriod: 4, adaptive: true, events: true }
    expect(run(script).states).toEqual(run(script).states)
  })

  it('keeps playback stopped while the user has paused, whatever the movement says', () => {
    const rand = lcg(5)
    const session = createSession(program, { mode: 'camera', adaptive: true, now: 0 })
    session.dispatch({ type: 'pause', now: 100 })
    for (let k = 1; k <= 50; k++) {
      const state = session.dispatch({
        type: 'tick', now: 100 + k * 100, videoTime: 0.5 + k * 0.01,
        movement: { tracked: true, confidence: 1, reps: Math.floor(rand() * 4), phase: rand(), hold: false },
      })
      expect(state.playing).toBe(false)
      expect(state.status).toBe('paused')
      expect(state.rate).toBe(1)
    }
  })
})
