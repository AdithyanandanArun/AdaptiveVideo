import { describe, it, expect } from 'vitest'
import { createSession, type SessionEvent } from '../index'
import type { Movement, Program, Repetition } from '../../types'

const base = 1_000_000

function reps(start: number, count: number, period: number): Repetition[] {
  return Array.from({ length: count }, (_, i) => {
    const s = start + i * period
    return { start: s, bottom: s + period / 2, end: s + period }
  })
}

const mv = (repCount: number, extra: Partial<Movement> = {}): Movement => ({
  tracked: true, confidence: 1, reps: repCount, phase: null, hold: false, ...extra,
})
const lostMv = (): Movement => ({ tracked: false, confidence: 0, reps: 0, phase: null, hold: false })

// ex-1 squat 0-6 (2 reps of 3s, target 2), rest 6-8 (4s), ex-2 pushup 8-14 (2 reps, target 2)
const workout: Program = {
  title: 'Test',
  duration: 14,
  segments: [
    { id: 'ex-1', kind: 'exercise', exercise: 'squat', start: 0, end: 6, reps: reps(0, 2, 3), target: 2, confidence: 1 },
    { id: 'rest-1', kind: 'rest', start: 6, end: 8, reps: [], target: 4, confidence: 1 },
    { id: 'ex-2', kind: 'exercise', exercise: 'pushup', start: 8, end: 14, reps: reps(8, 2, 3), target: 2, confidence: 1 },
  ],
}

const fast: Program = {
  title: 'Fast',
  duration: 10,
  segments: [{ id: 'ex', kind: 'exercise', exercise: 'squat', start: 0, end: 10, reps: reps(0, 5, 2), target: 5, confidence: 1 }],
}

const long: Program = {
  title: 'Long',
  duration: 12,
  segments: [{ id: 'ex', kind: 'exercise', exercise: 'squat', start: 0, end: 12, reps: reps(0, 4, 3), target: 4, confidence: 1 }],
}

const plank: Program = {
  title: 'Plank',
  duration: 12,
  segments: [
    { id: 'plank', kind: 'exercise', exercise: 'plank', start: 0, end: 10, reps: [], target: 3, confidence: 1 },
    { id: 'rest', kind: 'rest', start: 10, end: 12, reps: [], target: 2, confidence: 1 },
  ],
}

describe('Session', () => {
  it('starts at the first playable segment with a commanded seek', () => {
    const s = createSession(workout, { mode: 'camera', adaptive: true, now: base }).getState()
    expect(s).toMatchObject({
      status: 'active', index: 0, count: 0, remaining: 2, rate: 1, playing: true,
      seekTo: 0, seekId: 1, adaptive: true, elapsed: 0, tempo: null,
    })
  })

  it('counts rep deltas in camera and demo modes and ignores movement in manual mode', () => {
    for (const mode of ['camera', 'demo'] as const) {
      const session = createSession(workout, { mode, adaptive: false, now: base })
      session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
      const s = session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 1.5, end: 3 } }) })
      expect(s.count).toBe(1)
    }

    const manual = createSession(workout, { mode: 'manual', adaptive: false, now: base })
    manual.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    expect(manual.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(3) }).count).toBe(0)
    expect(manual.dispatch({ type: 'count', now: base + 1100 }).count).toBe(1)
    expect(manual.dispatch({ type: 'count', now: base + 1200 }).count).toBe(2)
  })

  it('keeps reps across a pause and credits only reps made while playing', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    const lastRep = { start: 0, bottom: 1.5, end: 3 }
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep }) })
    session.dispatch({ type: 'pause', now: base + 1500 })
    let s = session.dispatch({ type: 'tick', now: base + 2000, videoTime: 1, movement: mv(2, { lastRep }) })
    expect(s).toMatchObject({ status: 'paused', playing: false, count: 1 })

    session.dispatch({ type: 'resume', now: base + 2500 })
    s = session.dispatch({ type: 'tick', now: base + 3000, videoTime: 1, movement: mv(3, { lastRep }) })
    expect(s).toMatchObject({ status: 'active', playing: true, count: 2 })
  })

  it('stops playback on tracking loss, credits nothing until an explicit resume', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    const lastRep = { start: 0, bottom: 1.5, end: 3 }
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep }) })

    let s = session.getState()
    for (let i = 0; i < 12; i++) {
      s = session.dispatch({ type: 'tick', now: base + 1100 + i * 100, videoTime: 1, movement: lostMv() })
    }
    expect(s).toMatchObject({ status: 'tracking-lost', playing: false, count: 1 })

    s = session.dispatch({ type: 'tick', now: base + 2300, videoTime: 1, movement: mv(2, { lastRep }) })
    expect(s).toMatchObject({ status: 'tracking-lost', count: 1 })

    s = session.dispatch({ type: 'resume', now: base + 2400 })
    expect(s).toMatchObject({ status: 'active', playing: true, count: 1 })
    s = session.dispatch({ type: 'tick', now: base + 2500, videoTime: 1, movement: mv(3, { lastRep }) })
    expect(s.count).toBe(2)
  })

  it('stays lost when resumed while the camera still cannot see the user', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 0.2, movement: lostMv() })
    session.dispatch({ type: 'tick', now: base + 1300, videoTime: 0.2, movement: lostMv() })
    expect(session.getState().status).toBe('tracking-lost')
    expect(session.dispatch({ type: 'resume', now: base + 1400 }).status).toBe('tracking-lost')
  })

  it('treats a wraparound phase near the instructor phase as in-phase', () => {
    const session = createSession(fast, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 0.2, movement: mv(1, { lastRep: { start: 0, bottom: 1, end: 2 } }) })
    // Instructor at 0.02 of rep 3; user at 0.98 is 0.04 behind across the wrap.
    const s = session.dispatch({ type: 'tick', now: base + 1000, videoTime: 4.04, movement: mv(1, { phase: 0.98, lastRep: { start: 0, bottom: 1, end: 2 } }) })
    expect(s.rate).toBe(1)
  })

  it('speeds playback when the user is ahead in phase outside the deadband', () => {
    const session = createSession(fast, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 0.2, movement: mv(1, { lastRep: { start: 0, bottom: 1, end: 2 } }) })
    const s = session.dispatch({ type: 'tick', now: base + 1000, videoTime: 4.04, movement: mv(1, { phase: 0.3, lastRep: { start: 0, bottom: 1, end: 2 } }) })
    expect(s.rate).toBeGreaterThan(1)
  })

  it('matches tempo: user rep period 4s against instructor 3s settles near 0.75x and reports reps per minute', () => {
    const session = createSession(long, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 0.2, movement: mv(1, { lastRep: { start: 0, bottom: 2, end: 4 } }) })
    let s = session.getState()
    for (let i = 0; i < 25; i++) {
      s = session.dispatch({ type: 'tick', now: base + 300 + i * 100, videoTime: 0.3 + i * 0.1, movement: mv(1, { lastRep: { start: 0, bottom: 2, end: 4 } }) })
    }
    expect(s.rate).toBeGreaterThan(0.73)
    expect(s.rate).toBeLessThan(0.77)
    expect(s.tempo).toBeCloseTo(15)
  })

  it('parks at a rep boundary when the rate limit is reached and resumes on the next rep', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    const slow = { start: 0, bottom: 4, end: 8 }
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: slow }) })
    let s = session.dispatch({ type: 'tick', now: base + 2000, videoTime: 3.2, movement: mv(1, { lastRep: slow }) })
    expect(s).toMatchObject({ status: 'active', playing: false, message: 'Waiting for your rep' })

    s = session.dispatch({ type: 'tick', now: base + 2500, videoTime: 3.2, movement: mv(2, { lastRep: slow }) })
    expect(s).toMatchObject({ playing: true, count: 2 })
  })

  it('parks at the next boundary when the user stops for too long', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    const s = session.dispatch({ type: 'tick', now: base + 7000, videoTime: 3.2, movement: mv(0) })
    expect(s).toMatchObject({ playing: false, message: 'Waiting for your rep' })
  })

  it('advances at the next rep boundary once the target is reached', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 1.5, end: 3 } }) })
    let s = session.dispatch({ type: 'tick', now: base + 1500, videoTime: 1.5, movement: mv(2, { lastRep: { start: 3, bottom: 4.5, end: 6 } }) })
    expect(s).toMatchObject({ index: 0, count: 2, seekId: 1 })

    s = session.dispatch({ type: 'tick', now: base + 2500, videoTime: 3.2, movement: mv(2) })
    expect(s).toMatchObject({ index: 1, seekTo: 6, seekId: 2, status: 'recovery' })
  })

  it('replays the last rep when the instructor finishes before the user', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 1.5, end: 3 } }) })
    session.dispatch({ type: 'tick', now: base + 2000, videoTime: 4, movement: mv(1) })
    const s = session.dispatch({ type: 'tick', now: base + 3000, videoTime: 6, movement: mv(1) })
    expect(s).toMatchObject({ index: 0, seekTo: 3, seekId: 2, status: 'active', count: 1 })
  })

  it('loops a rest clip until its duration is used, then moves on', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    let s = session.dispatch({ type: 'skip', now: base })
    expect(s).toMatchObject({ index: 1, seekTo: 6, status: 'recovery', message: '4 s left' })

    session.dispatch({ type: 'tick', now: base + 100, videoTime: 6 })
    s = session.dispatch({ type: 'tick', now: base + 1000, videoTime: 8 })
    expect(s).toMatchObject({ index: 1, seekTo: 6, seekId: 3 })

    session.dispatch({ type: 'tick', now: base + 2000, videoTime: 6 })
    s = session.dispatch({ type: 'tick', now: base + 3000, videoTime: 8 })
    expect(s).toMatchObject({ index: 2, status: 'active' })
  })

  it('extends rest by 15 seconds and ends rest early on ready', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'skip', now: base })
    session.dispatch({ type: 'tick', now: base + 500, videoTime: 6 })
    session.dispatch({ type: 'extend', now: base + 1000 })
    let s = session.dispatch({ type: 'tick', now: base + 1500, videoTime: 7 })
    expect(s.message).toBe('18 s left')

    s = session.dispatch({ type: 'ready', now: base + 2000 })
    expect(s).toMatchObject({ index: 2, seekTo: 8, status: 'active' })
  })

  it('takes a manual recovery break without skipping the active exercise', () => {
    const session = createSession(workout, { mode: 'manual', adaptive: false, now: base })
    session.dispatch({ type: 'count', now: base + 100 })
    expect(session.dispatch({ type: 'rest', now: base + 500 })).toMatchObject({
      status: 'recovery', index: 0, remaining: 20, playing: false, count: 1,
    })
    expect(session.dispatch({ type: 'count', now: base + 700 }).count).toBe(1)
    expect(session.dispatch({ type: 'extend', now: base + 800 }).remaining).toBe(35)
    expect(session.dispatch({ type: 'ready', now: base + 1000 })).toMatchObject({
      status: 'active', index: 0, playing: true, count: 1,
    })
  })

  it('seeks over an edited gap instead of treating it as the next exercise', () => {
    const session = createSession({ ...workout, segments: [workout.segments[0], workout.segments[2]] },
      { mode: 'manual', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 50, videoTime: 0 })
    session.dispatch({ type: 'count', now: base + 100 })
    session.dispatch({ type: 'count', now: base + 200 })
    expect(session.dispatch({ type: 'tick', now: base + 1000, videoTime: 3.1 })).toMatchObject({
      index: 1, seekTo: 8, seekId: 2,
    })
  })

  it('pauses on a failed seek and retries the same segment on resume', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'skip', now: base })
    const failed = session.dispatch({ type: 'tick', now: base + 1100, videoTime: 9 })
    expect(failed).toMatchObject({ index: 1, status: 'paused', playing: false, seekId: 2 })
    expect(session.dispatch({ type: 'resume', now: base + 1200 })).toMatchObject({ index: 1, seekTo: 6, seekId: 3 })
  })

  it('waits at a boundary for the matching exercise without counting the wrong movement', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    const waiting = session.dispatch({ type: 'tick', now: base + 3000, videoTime: 3.05,
      movement: mv(1, { matching: false, phase: 0.9 }) })
    expect(waiting).toMatchObject({ count: 0, playing: false, message: 'Match the instructor’s exercise' })
    expect(session.dispatch({ type: 'tick', now: base + 4000, videoTime: 3.05, movement: mv(2) }))
      .toMatchObject({ count: 1, playing: true })
  })
  it('skips and goes back with seeks, and ignores stale video times right after a seek', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    let s = session.dispatch({ type: 'skip', now: base })
    expect(s).toMatchObject({ index: 1, seekTo: 6, seekId: 2 })

    s = session.dispatch({ type: 'tick', now: base + 100, videoTime: 2.9 })
    expect(s).toMatchObject({ index: 1, seekId: 2 })

    s = session.dispatch({ type: 'previous', now: base + 200 })
    expect(s).toMatchObject({ index: 0, seekTo: 0, seekId: 3 })
  })

  it('increments seekId on every commanded seek, even to the same time', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'skip', now: base })
    session.dispatch({ type: 'previous', now: base })
    const s = session.dispatch({ type: 'skip', now: base })
    expect(s.seekId).toBe(4)
  })

  it('counts plank hold seconds only while the hold is valid and advances at the target', () => {
    const session = createSession(plank, { mode: 'camera', adaptive: false, now: base })
    const hold = (ok: boolean) => mv(0, { hold: ok })
    expect(session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: hold(true) }).count).toBe(0)
    expect(session.dispatch({ type: 'tick', now: base + 1100, videoTime: 1.1, movement: hold(true) }).count).toBe(1)
    expect(session.dispatch({ type: 'tick', now: base + 1200, videoTime: 1.2, movement: hold(false) }).count).toBe(1)
    expect(session.dispatch({ type: 'tick', now: base + 2200, videoTime: 2.2, movement: hold(true) }).count).toBe(2)
    const s = session.dispatch({ type: 'tick', now: base + 3200, videoTime: 3.2, movement: hold(true) })
    expect(s).toMatchObject({ index: 1, seekTo: 10, playing: true })
  })

  it('finishes into a complete state and reports rep counts, skips and rate', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 1.5, end: 3 } }) })
    session.dispatch({ type: 'tick', now: base + 2000, videoTime: 2, movement: mv(2, { lastRep: { start: 3, bottom: 4.5, end: 6 } }) })
    const s = session.dispatch({ type: 'finish', now: base + 4000 })
    expect(s).toMatchObject({ status: 'complete', playing: false, index: 3 })

    const report = session.report(base + 4000)
    expect(report).toMatchObject({
      id: `session-${base}`, title: 'Test', mode: 'camera', startedAt: base, duration: 4, adaptations: 0,
    })
    expect(report.results).toEqual([
      { segmentId: 'ex-1', exercise: 'squat', count: 2, target: 2, skipped: false },
      { segmentId: 'ex-2', exercise: 'pushup', count: 0, target: 2, skipped: true },
    ])
    expect(report.averageRate).toBeCloseTo(30)
  })

  it('excludes manual pause time from elapsed and report duration', () => {
    const session = createSession(workout, { mode: 'demo', adaptive: false, now: base })
    session.dispatch({ type: 'pause', now: base + 1000 })
    session.dispatch({ type: 'resume', now: base + 4000 })
    const s = session.dispatch({ type: 'tick', now: base + 5000, videoTime: 1 })
    expect(s.elapsed).toBeCloseTo(2)
    expect(session.report(base + 5000).duration).toBeCloseTo(2)
  })

  it('turns adaptive playback off to a fixed rate immediately', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    let s = session.dispatch({ type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 4, end: 8 } }) })
    expect(s.rate).toBeLessThan(1)

    s = session.dispatch({ type: 'adaptive', enabled: false, now: base + 1100 })
    expect(s).toMatchObject({ adaptive: false, rate: 1 })
  })

  it('is deterministic for identical event scripts', () => {
    const script: SessionEvent[] = [
      { type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) },
      { type: 'tick', now: base + 1000, videoTime: 1, movement: mv(1, { lastRep: { start: 0, bottom: 1.5, end: 3 } }) },
      { type: 'tick', now: base + 2000, videoTime: 6, movement: mv(1) },
      { type: 'rest', now: base + 2500 },
    ]
    const run = () => {
      const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
      const states = script.map(event => session.dispatch(event))
      return { states, report: session.report(base + 3000) }
    }
    expect(run()).toEqual(run())
  })
})

describe('Workout playback preferences', () => {
  it('starts at the preferred tempo and keeps rest at normal speed', () => {
    const session = createSession(workout, { mode: 'manual', adaptive: false, now: base, preferredTempo: 5 })
    expect(session.getState().rate).toBe(0.6)
    expect(session.dispatch({ type: 'skip', now: base + 100 }).rate).toBe(1)
    expect(session.dispatch({ type: 'ready', now: base + 200 }).rate).toBe(0.6)
  })

  it('caps Technique Mode and accepts a further slowdown in fixed playback', () => {
    const session = createSession(workout, { mode: 'manual', adaptive: false, now: base, technique: true })
    expect(session.getState().rate).toBe(0.8)
    expect(session.dispatch({ type: 'slow', now: base + 100 }).rate).toBe(0.65)
  })

  it('replays the current rep at reduced speed, suspends counts and restores a paused position', () => {
    const session = createSession(workout, { mode: 'manual', adaptive: false, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1 })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 1.5 })
    session.dispatch({ type: 'count', now: base + 300 })
    session.dispatch({ type: 'pause', now: base + 400 })
    expect(session.dispatch({ type: 'replay', now: base + 500 })).toMatchObject({
      index: 0, replaying: true, playing: true, rate: 0.65, seekTo: 0, count: 1,
    })
    expect(session.dispatch({ type: 'count', now: base + 600 }).count).toBe(1)
    session.dispatch({ type: 'tick', now: base + 700, videoTime: 0.1 })
    expect(session.dispatch({ type: 'tick', now: base + 800, videoTime: 3.01 })).toMatchObject({
      index: 0, replaying: false, status: 'paused', playing: false, seekTo: 1.5, count: 1,
    })
  })

  it('rebases camera reps when playback returns from a demonstration', () => {
    const session = createSession(workout, { mode: 'camera', adaptive: true, now: base })
    session.dispatch({ type: 'tick', now: base + 100, videoTime: 0.1, movement: mv(0) })
    session.dispatch({ type: 'tick', now: base + 200, videoTime: 1.5, movement: mv(1) })
    session.dispatch({ type: 'replay', now: base + 300 })
    session.dispatch({ type: 'tick', now: base + 400, videoTime: 0.1, movement: mv(2) })
    expect(session.dispatch({ type: 'replay', now: base + 500 }).count).toBe(1)
    expect(session.dispatch({ type: 'tick', now: base + 600, videoTime: 1.5, movement: mv(3) }).count).toBe(1)
    expect(session.dispatch({ type: 'tick', now: base + 700, videoTime: 1.6, movement: mv(4) }).count).toBe(2)
  })
})
