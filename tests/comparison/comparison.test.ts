import { describe, it, expect } from 'vitest'
import {
  DISCLOSURE, STEP_S, annotatedProgram, formatTable, instructorPhase, phaseErrorSeconds,
  runAdaptive, runAll, runFixed, scenarios, userAt,
} from './model'

const byName = (name: string) => {
  const found = scenarios.find(s => s.name === name)
  if (!found) throw new Error(`missing scenario ${name}`)
  return found
}
const matched = byName('matched 3 s / 3 s')
const slower = byName('slower user 3 s / 4 s')
const muchSlower = byName('much slower user 3 s / 6 s')
const matchedAway = byName('matched with 4 s interruption')

describe('comparison model: synthetic timing', () => {
  it('annotates each instructor repetition with start, bottom at the midpoint, and end', () => {
    const program = annotatedProgram(matched)
    const [segment] = program.segments
    expect(program.duration).toBe(18)
    expect(segment).toMatchObject({ kind: 'exercise', start: 0, end: 18, target: 6 })
    expect(segment.reps[1]).toEqual({ start: 3, bottom: 4.5, end: 6 })
    expect(segment.reps).toHaveLength(6)
  })

  it('counts the scripted user repetitions from elapsed time and stops at the target', () => {
    expect(userAt(slower, 7.9).repsDone).toBe(1)
    expect(userAt(slower, 8).repsDone).toBe(2)
    expect(userAt(slower, 8).phase).toBeCloseTo(0, 9)
    expect(userAt(slower, 6).phase).toBeCloseTo(0.5, 9)
    const done = userAt(slower, 100)
    expect(done).toMatchObject({ repsDone: 6, finished: true, phase: null })
  })

  it('freezes the user clock while out of view', () => {
    const away = userAt(matchedAway, 8)
    expect(away.inView).toBe(false)
    expect(away.activeT).toBeCloseTo(6.5, 9)
    expect(userAt(matchedAway, 10.5).activeT).toBeCloseTo(6.5, 9)
    expect(userAt(matchedAway, 11).inView).toBe(true)
  })

  it('computes the instructor phase with 0 at start, 0.5 at bottom and wrap at the end', () => {
    expect(instructorPhase(matched, 0)).toBeCloseTo(0, 9)
    expect(instructorPhase(matched, 1.5)).toBeCloseTo(0.5, 9)
    expect(instructorPhase(matched, 3)).toBeCloseTo(0, 9)
  })

  it('measures phase error in seconds across the wraparound', () => {
    // User at 0.98 cycle, instructor at 0.02 cycle: 0.04 cycle apart, which is 0.12 s of a 3 s rep.
    expect(phaseErrorSeconds(matched, 0.98, 3.06)).toBeCloseTo(0.12, 9)
    expect(phaseErrorSeconds(matched, 0.5, 0)).toBeCloseTo(1.5, 9)
  })

  it('uses a fixed step so runs are reproducible', () => {
    expect(STEP_S).toBe(0.1)
  })
})

describe('fixed-speed player', () => {
  it('matches the set exactly when the user keeps the instructor tempo', () => {
    const r = runFixed(matched, false)
    expect(r).toMatchObject({ completed: true, credited: 6, missedReps: 0, interventions: 0, target: 6 })
    expect(r.wallSeconds).toBeCloseTo(18, 0)
    expect(r.meanPhaseErrorSeconds).toBeLessThan(1e-9)
  })

  it('misses repetitions when the user is slower, because the video ends at its own pace', () => {
    expect(runFixed(slower, false)).toMatchObject({ credited: 4, missedReps: 2, interventions: 0 })
    expect(runFixed(muchSlower, false)).toMatchObject({ credited: 3, missedReps: 3, interventions: 0 })
  })

  it('spends one pause and one resume around an interruption', () => {
    const r = runFixed(matchedAway, false)
    expect(r).toMatchObject({ completed: true, credited: 6, missedReps: 0, interventions: 2 })
  })

  it('with manual catch-up, keeps reps at the cost of paired pause and resume presses', () => {
    const r = runFixed(slower, true)
    expect(r.completed).toBe(true)
    expect(r.missedReps).toBe(0)
    expect(r.interventions).toBeGreaterThan(0)
    expect(r.interventions % 2).toBe(0)
    expect(r.wallSeconds).toBeGreaterThan(18)
    expect(runFixed(matched, true).interventions).toBe(0)
  })
})

describe('AdaptiveVideo session engine under the same scripts', () => {
  it('keeps the set and creates no interventions at matched tempo', () => {
    const r = runAdaptive(matched)
    expect(r).toMatchObject({ completed: true, credited: 6, missedReps: 0, interventions: 0 })
    expect(r.meanPhaseErrorSeconds).toBeLessThan(0.05)
  })

  it('completes a slower user with no missed reps by lowering playback rate, and tracks phase better than the fixed player', () => {
    const adaptive = runAdaptive(slower)
    const fixed = runFixed(slower, false)
    expect(adaptive).toMatchObject({ completed: true, credited: 6, missedReps: 0, interventions: 0 })
    expect(adaptive.averagePlaybackRate).toBeLessThan(1)
    expect(adaptive.averagePlaybackRate).toBeGreaterThanOrEqual(0.5)
    expect(adaptive.meanPhaseErrorSeconds).toBeLessThan(fixed.meanPhaseErrorSeconds)
  })

  it('keeps playback rate within the 0.5x floor even for a user far slower than the instructor', () => {
    const r = runAdaptive(muchSlower)
    expect(r.completed).toBe(true)
    expect(r.missedReps).toBe(0)
    expect(r.averagePlaybackRate).toBeGreaterThanOrEqual(0.5)
    expect(r.averagePlaybackRate).toBeLessThan(0.75)
  })

  it('needs one resume after tracking loss, where the fixed player needs a pause and a resume', () => {
    const adaptive = runAdaptive(matchedAway)
    expect(adaptive).toMatchObject({ completed: true, missedReps: 0, interventions: 1 })
    expect(runFixed(matchedAway, false).interventions).toBe(2)
  })

  it('requires another visible repetition when a rep completes as tracking is lost', () => {
    const boundary = { ...matched, interruption: { start: 6, seconds: 4 } }
    expect(runAdaptive(boundary)).toMatchObject({ completed: false, credited: 5, missedReps: 1 })
    expect(runAdaptive({ ...boundary, extraReps: 1 })).toMatchObject({ completed: true, credited: 6, missedReps: 0 })
  })
})

describe('comparison output', () => {
  it('runs deterministically for identical scripts', () => {
    const a = scenarios.flatMap(runAll)
    const b = scenarios.flatMap(runAll)
    expect(b).toEqual(a)
  })

  it('reports every scenario under each condition, with the no-human disclosure first', () => {
    const results = scenarios.flatMap(runAll)
    expect(results).toHaveLength(scenarios.length * 3)
    const table = formatTable(results)
    if (process.env.ADAPTIVEVIDEO_PRINT_COMPARISON === '1') console.log(table)
    expect(table.startsWith(DISCLOSURE)).toBe(true)
    expect(DISCLOSURE).toMatch(/^No human participants\./)
    expect(table.split('\n').filter(line => line.startsWith('| ')).length).toBe(results.length + 1)
  })

  it('keeps every result inside the bounds the metrics imply', () => {
    for (const r of scenarios.flatMap(runAll)) {
      expect(r.credited + r.missedReps).toBe(r.target)
      expect(r.shareWithinHalfSecond).toBeGreaterThanOrEqual(0)
      expect(r.shareWithinHalfSecond).toBeLessThanOrEqual(1)
      expect(r.maxPhaseErrorSeconds).toBeLessThanOrEqual(1.5 + 1e-9)
      expect(r.interventions).toBeGreaterThanOrEqual(0)
    }
  })
})
