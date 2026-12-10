import type { Movement, Program, Repetition, Segment } from './types'

export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`

export const demoVideo = 'demo-workouts/squat.mp4'
export const demoPoster = 'demo-workouts/squat.webp'

const sampleReps: Repetition[] = [
  { start: 0.35, bottom: 1.57, end: 3.13 },
  { start: 5.16, bottom: 7.31, end: 9.22 },
  { start: 12, bottom: 14.38, end: 16.41 },
]

export function demoProgram(duration: number): Program {
  const reps = sampleReps.filter(rep => rep.end <= duration)
  const cut = reps[1] ? 9.5 : duration
  const segments: Segment[] = [
    { id: 'demo-squat-1', kind: 'exercise', exercise: 'squat', start: 0, end: cut, target: 2, confidence: 1, reps: reps.slice(0, 2) },
  ]
  if (duration > cut + 1 && reps[2]) {
    segments.push(
      { id: 'demo-recovery', kind: 'rest', start: cut, end: 11.9, target: 8, confidence: 1, reps: [] },
      { id: 'demo-squat-2', kind: 'exercise', exercise: 'squat', start: 11.9, end: duration, target: 2, confidence: 1, reps: reps.slice(2) },
    )
  }
  return { title: 'Squat Tempo', duration, segments }
}

export function demoMovement(time: number): Movement {
  const pace = [4.4, 3.4, 3, 4.1]
  let start = 0
  let reps = 0
  let lastRep: Repetition | undefined
  while (time >= start + pace[reps % pace.length]) {
    const end = start + pace[reps % pace.length]
    lastRep = { start, bottom: (start + end) / 2, end }
    start = end
    reps++
  }
  const phase = (time - start) / pace[reps % pace.length]
  return { tracked: true, confidence: 1, reps, phase, lastRep, hold: true }
}

export function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
