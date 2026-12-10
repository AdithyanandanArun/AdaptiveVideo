import {
  Activity, ArrowRight, ArrowUpRight, Clock3, Film, FolderOpen, Play, ShieldCheck, Trash2, Upload,
} from 'lucide-react'
import { asset, demoPoster, formatTime } from './demo'
import type { SavedWorkout, SessionReport } from './types'

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function Dashboard({ onImport, onDemo, onYouTube, children }: {
  onImport: () => void
  onDemo: () => void
  onYouTube: () => void
  children: React.ReactNode
}) {
  return (
    <>
      <section className="dashboard-hero">
        <div className="hero-copy">
          <span className="hero-label"><Activity aria-hidden="true" size={16} /> Adaptive workout studio</span>
          <h1>Train at <em>your</em> pace.</h1>
          <p>Bring a workout video. AdaptiveVideo matches the instructor’s playback to your reps and tempo in real time.</p>
          <div className="hero-actions">
            <button className="button button-primary" onClick={onImport}><Upload aria-hidden="true" size={17} /> Import video</button>
            <button className="button button-quiet" onClick={onDemo}><Play aria-hidden="true" size={16} /> Try the demo</button>
            <button className="button button-quiet" onClick={onYouTube}><Film aria-hidden="true" size={16} /> Open YouTube workout</button>
          </div>
        </div>
      </section>
      <div className="dashboard-sections">{children}</div>
    </>
  )
}

export function WorkoutLibrary({ workouts, onImport, onDemo, onOpen, onDelete, onClear }: {
  workouts: SavedWorkout[]
  onImport: () => void
  onDemo: () => void
  onOpen: (workout: SavedWorkout) => void
  onDelete: (workout: SavedWorkout) => void
  onClear?: () => void
}) {
  return (
    <section aria-labelledby="library-heading">
      <div className="section-heading">
        <h2 id="library-heading">Workout library</h2>
        <div className="hero-actions library-actions">
          {onClear && workouts.length > 0 && <button className="button button-quiet" onClick={onClear}>Clear saved workouts</button>}
          <button className="button button-quiet" onClick={onImport}><Upload aria-hidden="true" size={16} /> Import video</button>
        </div>
      </div>
      <div className="workout-grid">
        <button className="workout-card demo-card" onClick={onDemo}>
          <img src={asset(demoPoster)} alt="" />
          <span className="demo-label">Sample workout</span>
          <div className="workout-card-body">
            <div><strong>Squat Tempo</strong><span>Try adaptive playback with simulated movement</span></div>
            <span className="card-action"><Play size={18} aria-hidden="true" /></span>
          </div>
        </button>
        {workouts.map(workout => (
          <article className="workout-card saved-card" key={workout.id}>
            <button className="saved-workout-open" type="button" onClick={() => onOpen(workout)}>
              <Film aria-hidden="true" size={25} />
              <span><strong>{workout.program.title}</strong><span>{formatTime(workout.program.duration)} · {workout.program.segments.filter(segment => segment.kind === 'exercise').length} exercises</span></span>
              <ArrowUpRight aria-hidden="true" size={19} />
            </button>
            <button className="button button-quiet icon-button" type="button" onClick={() => onDelete(workout)} aria-label={`Delete ${workout.program.title}`} title={`Delete ${workout.program.title}`}><Trash2 size={17} aria-hidden="true" /></button>
          </article>
        ))}
        {!workouts.length && (
          <button className="workout-card upload-card" onClick={onImport}>
            <span className="upload-card-icon"><FolderOpen aria-hidden="true" size={24} /></span>
            <strong>Add your own video</strong>
            <span>Choose a workout from your device</span>
            <span className="upload-card-action">Select a file <ArrowRight aria-hidden="true" size={15} /></span>
          </button>
        )}
      </div>
    </section>
  )
}

export function RecentSessions({ reports, onOpen, onClear, showClear }: {
  reports: SessionReport[]
  onOpen: (report: SessionReport) => void
  onClear: () => void
  showClear?: boolean
}) {
  return (
    <section aria-labelledby="history-heading">
      <div className="section-heading">
        <h2 id="history-heading">{showClear ? 'Session history' : 'Recent sessions'}</h2>
        {showClear && !!reports.length && <button className="button button-quiet" onClick={onClear}><Trash2 aria-hidden="true" size={16} /> Clear history</button>}
      </div>
      {reports.length ? <div className="session-list">
        {reports.map(report => (
          <button className="panel session-row" key={report.id} onClick={() => onOpen(report)}>
            <span className="session-icon"><Activity aria-hidden="true" size={20} /></span>
            <span><strong>{report.title}</strong><span>{dateLabel.format(report.startedAt)} · {report.mode === 'demo' ? 'Demo' : report.mode === 'manual' ? 'Manual' : 'Camera'}</span></span>
            <span className="session-duration"><Clock3 aria-hidden="true" size={16} /> {formatTime(report.duration)}</span>
            <ArrowUpRight aria-hidden="true" size={18} />
          </button>
        ))}
      </div> : <div className="panel history-empty"><Activity aria-hidden="true" size={21} /><p>Completed workouts will appear here.</p></div>}
    </section>
  )
}

export function PrivacyNote() {
  return <p className="privacy-note"><ShieldCheck aria-hidden="true" size={16} /> Pose processing runs on the camera device. Saved local videos and history stay in this browser.</p>
}
