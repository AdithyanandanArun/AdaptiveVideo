import type { Exercise, Program } from '../types'

export interface WorkoutPreferences {
  style: 'sync' | 'personalized' | 'technique'
  tempo: number | null
  difficulty: 'lighter' | 'standard' | 'higher'
  substituteJacks: boolean
}

export const defaultPreferences: WorkoutPreferences = {
  style: 'sync', tempo: null, difficulty: 'standard', substituteJacks: false,
}

const storageKey = 'adaptivevideo.workout-preferences'

export function readPreferences(): WorkoutPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<WorkoutPreferences> | null
    if (!saved) return defaultPreferences
    return {
      style: saved.style === 'personalized' || saved.style === 'technique' ? saved.style : 'sync',
      tempo: typeof saved.tempo === 'number' && saved.tempo >= 1 && saved.tempo <= 10 ? saved.tempo : null,
      difficulty: saved.difficulty === 'lighter' || saved.difficulty === 'higher' ? saved.difficulty : 'standard',
      substituteJacks: saved.substituteJacks === true,
    }
  } catch {
    return defaultPreferences
  }
}

export function storePreferences(preferences: WorkoutPreferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences))
  } catch {
    // The current workout still uses the selected preferences when storage is unavailable.
  }
}

export function personalizeProgram(program: Program, preferences: WorkoutPreferences): Program {
  const difficulty = preferences.style === 'personalized' ? preferences.difficulty : 'standard'
  const effort = difficulty === 'lighter' ? 0.75 : difficulty === 'higher' ? 1.25 : 1
  const recovery = difficulty === 'lighter' ? 1.25 : difficulty === 'higher' ? 0.75 : 1
  if (effort === 1 && !preferences.substituteJacks) return program

  return {
    ...program,
    segments: program.segments.map(segment => {
      if (segment.kind === 'rest') return { ...segment, target: Math.max(1, Math.round(segment.target * recovery)) }
      if (segment.kind !== 'exercise') return segment
      const exercise: Exercise | undefined = preferences.substituteJacks && segment.exercise === 'jumping-jack'
        ? 'squat'
        : segment.exercise
      return {
        ...segment,
        exercise,
        sourceExercise: exercise !== segment.exercise ? segment.exercise : segment.sourceExercise,
        target: Math.max(1, Math.round(segment.target * effort)),
      }
    }),
  }
}
