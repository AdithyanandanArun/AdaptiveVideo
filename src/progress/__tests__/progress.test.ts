import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProgressOverview, summarizeProgress, toLocalDayKey } from '../index'
import type { ExerciseResult, SessionReport } from '../../types'

function localMs(year: number, month: number, day: number, hour = 9, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

function makeReport(overrides: Partial<SessionReport> & { startedAt: number }): SessionReport {
  return {
    id: `rep-${overrides.startedAt}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Full Body Workout',
    duration: 600,
    mode: 'camera',
    results: [
      { segmentId: 's1', exercise: 'squat', count: 10, target: 10, skipped: false },
    ],
    averageRate: 12,
    adaptations: 2,
    ...overrides,
  }
}

describe('summarizeProgress', () => {
  it('returns zeroed personal summary for empty history', () => {
    const now = localMs(2026, 12, 10, 12)
    const summary = summarizeProgress([], now)

    expect(summary.totalSessions).toBe(0)
    expect(summary.demoExcludedCount).toBe(0)
    expect(summary.completionRate).toBeNull()
    expect(summary.currentStreak).toBe(0)
    expect(summary.longestStreak).toBe(0)
    expect(summary.calendarDays).toHaveLength(28)
    expect(summary.weeklyBuckets).toHaveLength(4)
    expect(summary.exerciseBreakdown).toEqual([])
  })

  it('excludes demo sessions from personal metrics, completion, and calendar buckets', () => {
    const now = localMs(2026, 12, 10, 12)
    const reports: SessionReport[] = [
      makeReport({
        id: 'demo-1',
        mode: 'demo',
        startedAt: localMs(2026, 12, 10, 8),
        duration: 420,
        results: [{ segmentId: 'd1', exercise: 'squat', count: 20, target: 20, skipped: false }],
      }),
      makeReport({
        id: 'cam-1',
        mode: 'camera',
        startedAt: localMs(2026, 12, 9, 18),
        duration: 900,
        results: [
          { segmentId: 'c1', exercise: 'squat', count: 12, target: 12, skipped: false },
          { segmentId: 'c2', exercise: 'plank', count: 20, target: 30, skipped: true },
        ],
      }),
      makeReport({
        id: 'man-1',
        mode: 'manual',
        startedAt: localMs(2026, 12, 10, 10),
        duration: 300,
        results: [
          { segmentId: 'm1', exercise: 'pushup', count: 8, target: 8, skipped: false },
        ],
      }),
    ]

    const summary = summarizeProgress(reports, now)
    expect(summary.totalSessions).toBe(2)
    expect(summary.cameraSessions).toBe(1)
    expect(summary.manualSessions).toBe(1)
    expect(summary.demoExcludedCount).toBe(1)
    expect(summary.totalDuration).toBe(1200)
    expect(summary.totalReps).toBe(20)
    expect(summary.totalHoldSeconds).toBe(20)
    expect(summary.completedExercises).toBe(2)
    expect(summary.totalExercises).toBe(3)
    expect(summary.completionRate).toBe(67)
    expect(summary.completedSessions).toBe(1)

    const dec10 = summary.calendarDays.find(d => d.dayKey === toLocalDayKey(localMs(2026, 12, 10)))
    expect(dec10?.sessions).toBe(1)
    expect(dec10?.duration).toBe(300)
  })

  it('counts multiple sessions on the same local day as one active day and computes streaks accurately', () => {
    const now = localMs(2026, 12, 10, 20)
    const reports: SessionReport[] = [
      // Earlier 4-day streak: Dec 1..4
      makeReport({ startedAt: localMs(2026, 12, 1, 8) }),
      makeReport({ startedAt: localMs(2026, 12, 2, 8) }),
      makeReport({ startedAt: localMs(2026, 12, 3, 8) }),
      makeReport({ startedAt: localMs(2026, 12, 4, 8) }),
      // Current 2-day streak ending yesterday (Dec 8 & Dec 9), with two sessions on Dec 9
      makeReport({ startedAt: localMs(2026, 12, 8, 7) }),
      makeReport({ startedAt: localMs(2026, 12, 9, 7), duration: 600 }),
      makeReport({ startedAt: localMs(2026, 12, 9, 19), duration: 1200 }),
    ]

    const summary = summarizeProgress(reports, now)
    expect(summary.totalSessions).toBe(7)
    expect(summary.totalActiveDays).toBe(6)
    expect(summary.activeDaysLast7).toBe(3) // Dec 4, Dec 8, Dec 9
    expect(summary.activeDaysLast28).toBe(6)
    expect(summary.currentStreak).toBe(2)
    expect(summary.longestStreak).toBe(4)

    const dec9 = summary.calendarDays.find(d => d.dayKey === '2026-12-09')
    expect(dec9?.sessions).toBe(2)
    expect(dec9?.duration).toBe(1800)
    expect(dec9?.level).toBe(3)
  })

  it('resets current streak to 0 when latest session was two or more days ago', () => {
    const now = localMs(2026, 12, 10, 12)
    const reports = [
      makeReport({ startedAt: localMs(2026, 12, 7, 9) }),
      makeReport({ startedAt: localMs(2026, 12, 8, 9) }),
    ]
    const summary = summarizeProgress(reports, now)
    expect(summary.currentStreak).toBe(0)
    expect(summary.longestStreak).toBe(2)
  })

  it('anchors the 4-week calendar window to the latest historical session when all history is older than 28 days', () => {
    const now = localMs(2026, 12, 10, 12)
    const oldStart = localMs(2026, 1, 15, 10)
    const summary = summarizeProgress([makeReport({ startedAt: oldStart })], now)

    expect(summary.calendarMode).toBe('latest')
    expect(summary.activeDaysLast28).toBe(0)
    expect(summary.totalActiveDays).toBe(1)
    const jan15 = summary.calendarDays.find(d => d.dayKey === '2026-01-15')
    expect(jan15?.sessions).toBe(1)
  })

  it('aggregates exercise breakdown for counted and timed exercises', () => {
    const now = localMs(2026, 12, 10, 12)
    const results: ExerciseResult[] = [
      { segmentId: 'a', exercise: 'squat', count: 15, target: 15, skipped: false },
      { segmentId: 'b', exercise: 'plank', count: 45, target: 45, skipped: false },
      { segmentId: 'c', exercise: 'squat', count: 5, target: 15, skipped: true },
    ]
    const summary = summarizeProgress([makeReport({ startedAt: now, results })], now)
    const squat = summary.exerciseBreakdown.find(e => e.exercise === 'squat')
    const plank = summary.exerciseBreakdown.find(e => e.exercise === 'plank')

    expect(squat).toMatchObject({
      sets: 2,
      completedSets: 1,
      totalAmount: 20,
      completionRate: 50,
      isTimed: false,
    })
    expect(plank).toMatchObject({
      sets: 1,
      completedSets: 1,
      totalAmount: 45,
      completionRate: 100,
      isTimed: true,
    })
  })

  it('produces order-independent summaries and guards against NaN or empty results', () => {
    const now = localMs(2026, 12, 10, 12)
    const r1 = makeReport({
      id: 'older',
      startedAt: localMs(2026, 12, 8, 9),
      duration: 300,
      results: [{ segmentId: 's1', exercise: 'plank', count: 30, target: 30, skipped: false }],
    })
    const r2 = makeReport({
      id: 'newer',
      startedAt: localMs(2026, 12, 10, 9),
      duration: Number.NaN,
      results: [],
    })

    const forward = summarizeProgress([r1, r2], now)
    const reversed = summarizeProgress([r2, r1], now)

    expect(forward).toEqual(reversed)
    expect(forward.totalSessions).toBe(2)
    expect(forward.totalDuration).toBe(300)
    expect(forward.completionRate).toBe(100)
    expect(forward.totalHoldSeconds).toBe(30)
  })
})

describe('ProgressOverview component', () => {
  it('renders a helpful empty state when there are no reports or only demo reports', () => {
    const emptyHtml = renderToStaticMarkup(createElement(ProgressOverview, { reports: [] }))
    expect(emptyHtml).toContain('No personal workouts recorded yet')
    expect(emptyHtml).toContain('role="status"')

    const demoOnlyHtml = renderToStaticMarkup(
      createElement(ProgressOverview, {
        reports: [makeReport({ mode: 'demo', startedAt: localMs(2026, 12, 10) })],
      }),
    )
    expect(demoOnlyHtml).toContain('No personal workouts recorded yet')
    expect(demoOnlyHtml).toContain('1 demo session is saved in history and excluded')
  })

  it('renders accessible stats, calendar grid, weekly buckets, and demo exclusion notice', () => {
    const now = localMs(2026, 12, 10, 14)
    const reports: SessionReport[] = [
      makeReport({
        mode: 'demo',
        startedAt: localMs(2026, 12, 10, 8),
        results: [{ segmentId: 'd', exercise: 'jumping-jack', count: 50, target: 50, skipped: false }],
      }),
      makeReport({
        mode: 'camera',
        startedAt: localMs(2026, 12, 10, 10),
        duration: 600,
        results: [
          { segmentId: 's1', exercise: 'squat', count: 10, target: 10, skipped: false },
          { segmentId: 's2', exercise: 'lunge', count: 6, target: 10, skipped: true },
        ],
      }),
    ]

    const html = renderToStaticMarkup(createElement(ProgressOverview, { reports, now }))
    expect(html).toContain('aria-labelledby="progress-heading"')
    expect(html).toContain('Excluding 1 demo session')
    expect(html).toContain('50%')
    expect(html).toContain('1/28')
    expect(html).toContain('10m')
    expect(html).toContain('aria-label="4-week workout activity calendar"')
    expect(html).toContain('<th scope="col">')
    expect(html).toContain('Bodyweight squat')
    expect(html).toContain('Lunge')
    // Demo-only exercise must not appear in personal exercise breakdown.
    expect(html).not.toContain('Jumping jack')
  })
})
