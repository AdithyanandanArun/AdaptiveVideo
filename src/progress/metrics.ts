import { exercises, type Exercise, type SessionReport } from '../types'

export interface CalendarDayBucket {
  dayKey: string
  label: string
  shortLabel: string
  dayNumber: number
  weekdayIndex: number
  sessions: number
  duration: number
  reps: number
  holdSeconds: number
  completedExercises: number
  totalExercises: number
  isToday: boolean
  isFuture: boolean
  level: 0 | 1 | 2 | 3
}

export interface WeeklyBucket {
  weekKey: string
  label: string
  sessions: number
  activeDays: number
  duration: number
  completedExercises: number
  totalExercises: number
}

export interface ExerciseBreakdown {
  exercise: Exercise
  label: string
  sets: number
  completedSets: number
  totalAmount: number
  totalTarget: number
  completionRate: number | null
  isTimed: boolean
}

export interface ProgressSummary {
  totalSessions: number
  cameraSessions: number
  manualSessions: number
  demoExcludedCount: number
  totalDuration: number
  totalReps: number
  totalHoldSeconds: number
  completedExercises: number
  totalExercises: number
  completionRate: number | null
  completedSessions: number
  totalActiveDays: number
  activeDaysLast7: number
  activeDaysLast28: number
  currentStreak: number
  longestStreak: number
  calendarMode: 'recent' | 'latest'
  calendarRangeLabel: string
  calendarDays: CalendarDayBucket[]
  weeklyBuckets: WeeklyBucket[]
  exerciseBreakdown: ExerciseBreakdown[]
}

const MS_PER_DAY = 86_400_000
const EXERCISE_ORDER = Object.keys(exercises) as Exercise[]

const fullDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const shortDateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function toLocalDayKey(timestampMs: number): string {
  const d = new Date(timestampMs)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function parseDayKey(dayKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dayKey.split('-').map(Number)
  return { year: y, month: m, day: d }
}

function dayKeyToDate(dayKey: string): Date {
  const { year, month, day } = parseDayKey(dayKey)
  return new Date(year, month - 1, day)
}

function addDays(dayKey: string, delta: number): string {
  const { year, month, day } = parseDayKey(dayKey)
  const d = new Date(year, month - 1, day + delta)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function dayDiff(fromKey: string, toKey: string): number {
  const a = parseDayKey(fromKey)
  const b = parseDayKey(toKey)
  const utcA = Date.UTC(a.year, a.month - 1, a.day)
  const utcB = Date.UTC(b.year, b.month - 1, b.day)
  return Math.round((utcB - utcA) / MS_PER_DAY)
}

function mondayOfWeek(dayKey: string): string {
  const date = dayKeyToDate(dayKey)
  const weekday = date.getDay() // 0 = Sun, 1 = Mon, ...
  const offset = weekday === 0 ? -6 : 1 - weekday
  return addDays(dayKey, offset)
}

function bucketLevel(sessions: number, durationSec: number): 0 | 1 | 2 | 3 {
  if (sessions <= 0) return 0
  if (sessions >= 3 || durationSec >= 1800) return 3
  if (sessions >= 2 || durationSec >= 900) return 2
  return 1
}

export function summarizeProgress(reports: SessionReport[], now = Date.now()): ProgressSummary {
  const safeNow = Number.isFinite(now) ? now : Date.now()
  const todayKey = toLocalDayKey(safeNow)

  const valid = (Array.isArray(reports) ? reports : []).filter(
    r => r && Number.isFinite(r.startedAt) && r.startedAt > 0,
  )
  const demoExcludedCount = valid.filter(r => r.mode === 'demo').length
  const personal = valid.filter(r => r.mode !== 'demo')

  let cameraSessions = 0
  let manualSessions = 0
  let totalDuration = 0
  let totalReps = 0
  let totalHoldSeconds = 0
  let completedExercises = 0
  let totalExercises = 0
  let completedSessions = 0

  interface DayAcc {
    sessions: number
    duration: number
    reps: number
    holdSeconds: number
    completedExercises: number
    totalExercises: number
  }
  const byDay = new Map<string, DayAcc>()

  interface ExerciseAcc {
    sets: number
    completedSets: number
    totalAmount: number
    totalTarget: number
  }
  const byExercise = new Map<Exercise, ExerciseAcc>()

  for (const report of personal) {
    if (report.mode === 'camera') cameraSessions++
    else manualSessions++

    const duration = Number.isFinite(report.duration) ? Math.max(0, report.duration) : 0
    totalDuration += duration

    const dayKey = toLocalDayKey(report.startedAt)
    const dayEntry = byDay.get(dayKey) ?? {
      sessions: 0,
      duration: 0,
      reps: 0,
      holdSeconds: 0,
      completedExercises: 0,
      totalExercises: 0,
    }
    dayEntry.sessions += 1
    dayEntry.duration += duration

    const results = Array.isArray(report.results) ? report.results : []
    let sessionComplete = results.length > 0

    for (const res of results) {
      if (!res || !(res.exercise in exercises)) continue
      const count = Number.isFinite(res.count) ? Math.max(0, res.count) : 0
      const target = Number.isFinite(res.target) ? Math.max(0, res.target) : 0
      const isComplete = !res.skipped

      totalExercises += 1
      dayEntry.totalExercises += 1
      if (isComplete) {
        completedExercises += 1
        dayEntry.completedExercises += 1
      } else {
        sessionComplete = false
      }

      if (res.exercise === 'plank') {
        totalHoldSeconds += count
        dayEntry.holdSeconds += count
      } else {
        totalReps += count
        dayEntry.reps += count
      }

      const exEntry = byExercise.get(res.exercise) ?? {
        sets: 0,
        completedSets: 0,
        totalAmount: 0,
        totalTarget: 0,
      }
      exEntry.sets += 1
      if (isComplete) exEntry.completedSets += 1
      exEntry.totalAmount += count
      exEntry.totalTarget += target
      byExercise.set(res.exercise, exEntry)
    }

    if (sessionComplete) completedSessions += 1
    byDay.set(dayKey, dayEntry)
  }

  const activeDays = [...byDay.keys()].sort()
  const activeDaysToToday = activeDays.filter(k => dayDiff(k, todayKey) >= 0)

  const activeDaysLast7 = activeDaysToToday.filter(k => {
    const diff = dayDiff(k, todayKey)
    return diff >= 0 && diff < 7
  }).length

  const activeDaysLast28 = activeDaysToToday.filter(k => {
    const diff = dayDiff(k, todayKey)
    return diff >= 0 && diff < 28
  }).length

  let longestStreak = 0
  let run = 0
  for (let i = 0; i < activeDays.length; i++) {
    if (i === 0 || dayDiff(activeDays[i - 1], activeDays[i]) !== 1) {
      run = 1
    } else {
      run += 1
    }
    if (run > longestStreak) longestStreak = run
  }

  let currentStreak = 0
  const latestToToday = activeDaysToToday.at(-1)
  if (latestToToday && dayDiff(latestToToday, todayKey) <= 1) {
    currentStreak = 1
    for (let i = activeDaysToToday.length - 1; i > 0; i--) {
      if (dayDiff(activeDaysToToday[i - 1], activeDaysToToday[i]) === 1) {
        currentStreak += 1
      } else {
        break
      }
    }
  }

  const latestAny = activeDays.at(-1)
  const useLatestWindow = latestAny !== undefined && dayDiff(latestAny, todayKey) > 27
  const calendarMode: 'recent' | 'latest' = useLatestWindow ? 'latest' : 'recent'
  const anchorKey = useLatestWindow ? latestAny! : todayKey
  const anchorMonday = mondayOfWeek(anchorKey)
  const gridStartKey = addDays(anchorMonday, -21)

  const calendarDays: CalendarDayBucket[] = []
  for (let i = 0; i < 28; i++) {
    const dayKey = addDays(gridStartKey, i)
    const date = dayKeyToDate(dayKey)
    const entry = byDay.get(dayKey)
    const sessions = entry?.sessions ?? 0
    const duration = entry?.duration ?? 0
    calendarDays.push({
      dayKey,
      label: fullDateFormat.format(date),
      shortLabel: shortDateFormat.format(date),
      dayNumber: date.getDate(),
      weekdayIndex: i % 7,
      sessions,
      duration,
      reps: entry?.reps ?? 0,
      holdSeconds: entry?.holdSeconds ?? 0,
      completedExercises: entry?.completedExercises ?? 0,
      totalExercises: entry?.totalExercises ?? 0,
      isToday: dayKey === todayKey,
      isFuture: dayDiff(todayKey, dayKey) > 0,
      level: bucketLevel(sessions, duration),
    })
  }

  const gridEndKey = addDays(gridStartKey, 27)
  const calendarRangeLabel = `${shortDateFormat.format(dayKeyToDate(gridStartKey))} – ${fullDateFormat.format(dayKeyToDate(gridEndKey))}`

  const weeklyBuckets: WeeklyBucket[] = []
  for (let w = 0; w < 4; w++) {
    const slice = calendarDays.slice(w * 7, w * 7 + 7)
    const weekKey = slice[0].dayKey
    weeklyBuckets.push({
      weekKey,
      label: slice[0].shortLabel,
      sessions: slice.reduce((sum, d) => sum + d.sessions, 0),
      activeDays: slice.filter(d => d.sessions > 0).length,
      duration: slice.reduce((sum, d) => sum + d.duration, 0),
      completedExercises: slice.reduce((sum, d) => sum + d.completedExercises, 0),
      totalExercises: slice.reduce((sum, d) => sum + d.totalExercises, 0),
    })
  }

  const exerciseBreakdown: ExerciseBreakdown[] = [...byExercise.entries()]
    .map(([exercise, acc]) => ({
      exercise,
      label: exercises[exercise],
      sets: acc.sets,
      completedSets: acc.completedSets,
      totalAmount: acc.totalAmount,
      totalTarget: acc.totalTarget,
      completionRate: acc.sets > 0 ? Math.round((acc.completedSets / acc.sets) * 100) : null,
      isTimed: exercise === 'plank',
    }))
    .sort((a, b) => {
      if (b.sets !== a.sets) return b.sets - a.sets
      return EXERCISE_ORDER.indexOf(a.exercise) - EXERCISE_ORDER.indexOf(b.exercise)
    })

  return {
    totalSessions: personal.length,
    cameraSessions,
    manualSessions,
    demoExcludedCount,
    totalDuration,
    totalReps,
    totalHoldSeconds,
    completedExercises,
    totalExercises,
    completionRate: totalExercises > 0 ? Math.round((completedExercises / totalExercises) * 100) : null,
    completedSessions,
    totalActiveDays: activeDays.length,
    activeDaysLast7,
    activeDaysLast28,
    currentStreak,
    longestStreak,
    calendarMode,
    calendarRangeLabel,
    calendarDays,
    weeklyBuckets,
    exerciseBreakdown,
  }
}
