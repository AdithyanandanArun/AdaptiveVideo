export const exercises = {
  squat: 'Bodyweight squat',
  pushup: 'Push-up',
  'jumping-jack': 'Jumping jack',
  lunge: 'Lunge',
  plank: 'Plank',
} as const

export type Exercise = keyof typeof exercises
export type SegmentKind = 'exercise' | 'rest' | 'demonstration' | 'transition' | 'unknown'

export interface Landmark {
  x: number
  y: number
  z: number
  visibility: number
}

export interface PoseFrame {
  time: number
  landmarks: Landmark[]
  aspectRatio: number
}

export interface Repetition {
  start: number
  bottom: number
  end: number
}

export interface Segment {
  id: string
  kind: SegmentKind
  exercise?: Exercise
  sourceExercise?: Exercise
  start: number
  end: number
  reps: Repetition[]
  target: number
  confidence: number
}

export interface Program {
  title: string
  duration: number
  segments: Segment[]
}

export interface Movement {
  tracked: boolean
  matching?: boolean
  confidence: number
  reps: number
  phase: number | null
  lastRep?: Repetition
  hold: boolean
  feedback?: string
}

export interface ExerciseResult {
  segmentId: string
  exercise: Exercise
  count: number
  target: number
  skipped: boolean
}

export interface SessionReport {
  id: string
  workoutId?: string
  youtubeUrl?: string
  title: string
  startedAt: number
  duration: number
  mode: 'camera' | 'manual' | 'demo'
  results: ExerciseResult[]
  averageRate: number
  averagePlaybackRate?: number
  adaptations: number
}

export interface SavedWorkout {
  id: string
  program: Program
  file: Blob
  updatedAt: number
}
