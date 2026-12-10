import { describe, expect, it } from 'vitest'
import type { Program } from '../types'
import { defaultPreferences, personalizeProgram } from '.'

const program: Program = {
  title: 'Mixed session',
  duration: 16,
  segments: [
    { id: 'jacks', kind: 'exercise', exercise: 'jumping-jack', start: 0, end: 6, target: 8, confidence: 1,
      reps: [{ start: 0, bottom: 1, end: 2 }] },
    { id: 'rest', kind: 'rest', start: 6, end: 10, target: 8, confidence: 1, reps: [] },
    { id: 'plank', kind: 'exercise', exercise: 'plank', start: 10, end: 16, target: 12, confidence: 1, reps: [] },
  ],
}

describe('Workout settings', () => {
  it('keeps the reviewed program in Sync Mode with the default settings', () => {
    expect(personalizeProgram(program, defaultPreferences)).toBe(program)
    expect(personalizeProgram(program, { ...defaultPreferences, difficulty: 'higher' })).toBe(program)
  })

  it('changes rep targets, holds and recovery independently of the video timeline', () => {
    const lighter = personalizeProgram(program, { ...defaultPreferences, style: 'personalized', difficulty: 'lighter' })
    expect(lighter.segments.map(segment => segment.target)).toEqual([6, 10, 9])
    const higher = personalizeProgram(program, { ...defaultPreferences, style: 'personalized', difficulty: 'higher' })
    expect(higher.segments.map(segment => segment.target)).toEqual([10, 6, 15])
    expect(lighter.segments.map(({ start, end }) => [start, end])).toEqual([[0, 6], [6, 10], [10, 16]])
    expect(program.segments.map(segment => segment.target)).toEqual([8, 8, 12])
  })

  it('replaces jacks while preserving instructor landmarks and other exercise types', () => {
    const result = personalizeProgram(program, { ...defaultPreferences, substituteJacks: true })
    expect(result.segments[0]).toMatchObject({ exercise: 'squat', sourceExercise: 'jumping-jack', target: 8 })
    expect(result.segments[0].reps).toBe(program.segments[0].reps)
    expect(result.segments[2].exercise).toBe('plank')
  })
})
