import Dexie, { type Table } from 'dexie'
import type { SavedWorkout, SessionReport } from '../types'

class WorkoutDatabase extends Dexie {
  workouts!: Table<SavedWorkout, string>
  reports!: Table<SessionReport, string>

  constructor() {
    super('adaptivevideo')
    this.version(1).stores({
      workouts: '&id, updatedAt',
      reports: '&id, startedAt',
    })
  }
}

const db = new WorkoutDatabase()

export function listWorkouts() {
  return db.workouts.orderBy('updatedAt').reverse().toArray()
}

export function saveWorkout(workout: SavedWorkout) {
  return db.workouts.put(workout)
}

export function deleteWorkout(id: string) {
  return db.workouts.delete(id)
}

export function listReports() {
  return db.reports.orderBy('startedAt').reverse().toArray()
}

export function saveReport(report: SessionReport) {
  return db.reports.put(report)
}

export function clearHistory() {
  return db.reports.clear()
}

export function clearLibrary() {
  return db.workouts.clear()
}
