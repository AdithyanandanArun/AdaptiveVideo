import {
  Activity, ArrowRight, ArrowUpRight, Clock3, Film, FolderOpen, Play, ShieldCheck, Trash2, Upload,
} from './ui/ink-icons'
import { asset, demoPoster, formatTime } from './demo'
import type { SavedWorkout, SessionReport } from './types'
import { InkText } from './ui/InkPlate'
import { WorkoutPoster } from './ui/WorkoutPoster'
import './Dashboard.css'

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function Dashboard({ onImport, onDemo, onYouTube, children }: {
  onImport: () => void
  onDemo: () => void
  onYouTube: () => void
  children: React.ReactNode
}) {
  return (
    <>
      <section className="dashboard-hero" aria-labelledby="dashboard-title">
        <MotionPlate />
        <div className="hero-copy">
          <span className="hero-label"><Activity aria-hidden="true" size={16} /> VIDEO WORKOUTS</span>
          <h1 id="dashboard-title">Train at <InkText>your pace.</InkText></h1>
          <p>Pick a workout video. AdaptiveVideo adjusts playback as you follow along and count reps.</p>
          <div className="hero-actions">
            <button className="button button-primary hero-youtube" onClick={onYouTube}><Film aria-hidden="true" size={18} /> Open YouTube workout <ArrowRight aria-hidden="true" size={16} /></button>
            <button className="button button-quiet" onClick={onImport}><Upload aria-hidden="true" size={16} /> Import a video</button>
            <button className="button button-quiet" onClick={onDemo}><Play aria-hidden="true" size={15} /> Try the demo</button>
          </div>
        </div>
      </section>
      <div className="dashboard-sections">{children}</div>
    </>
  )
}

function MotionPlate() {
  return <figure className="hero-graphic">
    <WorkoutPoster />
    <figcaption><span>Bodyweight squat</span><span>Two-ink print</span></figcaption>
  </figure>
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
        <div><span className="eyebrow">YOUR TRAINING</span><h2 id="library-heading">Workout library</h2></div>
        <div className="hero-actions library-actions">
          {onClear && workouts.length > 0 && <button className="button button-quiet" onClick={onClear}>Clear saved workouts</button>}
          <button className="button button-quiet" onClick={onImport}><Upload aria-hidden="true" size={16} /> Import video</button>
        </div>
      </div>
      <div className="workout-grid">
        <button className="workout-card demo-card" onClick={onDemo}>
          <img src={asset(demoPoster)} alt="" />
          <span className="demo-label">SAMPLE / 01</span>
          <div className="workout-card-body">
            <div><strong>Squat tempo</strong><span>Start a guided adaptive session</span></div>
            <span className="card-action"><Play size={17} aria-hidden="true" /></span>
          </div>
        </button>
        {workouts.map(workout => (
          <article className="workout-card saved-card" key={workout.id}>
            <button className="saved-workout-open" type="button" onClick={() => onOpen(workout)}>
              <span className="saved-film"><Film aria-hidden="true" size={21} /></span>
              <span><strong>{workout.program.title}</strong><span>{formatTime(workout.program.duration)} · {workout.program.segments.filter(segment => segment.kind === 'exercise').length} exercises</span></span>
              <ArrowUpRight aria-hidden="true" size={18} />
            </button>
            <button className="button button-quiet icon-button" type="button" onClick={() => onDelete(workout)} aria-label={`Delete ${workout.program.title}`} title={`Delete ${workout.program.title}`}><Trash2 size={17} aria-hidden="true" /></button>
          </article>
        ))}
        {!workouts.length && (
          <button className="workout-card upload-card" onClick={onImport}>
            <span className="upload-card-icon"><FolderOpen aria-hidden="true" size={22} /></span>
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
        <div><span className="eyebrow">ON THIS DEVICE</span><h2 id="history-heading">{showClear ? 'Session history' : 'Recent sessions'}</h2></div>
        {showClear && !!reports.length && <button className="button button-quiet" onClick={onClear}><Trash2 aria-hidden="true" size={16} /> Clear history</button>}
      </div>
      {reports.length ? <div className="session-list">
        {reports.map(report => (
          <button className="panel session-row" key={report.id} onClick={() => onOpen(report)}>
            <span className="session-icon"><Activity aria-hidden="true" size={18} /></span>
            <span><strong>{report.title}</strong><span>{dateLabel.format(report.startedAt)} · {report.mode === 'demo' ? 'Demo' : report.mode === 'manual' ? 'Manual' : 'Camera'}</span></span>
            <span className="session-duration"><Clock3 aria-hidden="true" size={15} /> {formatTime(report.duration)}</span>
            <ArrowUpRight aria-hidden="true" size={17} />
          </button>
        ))}
      </div> : <div className="panel history-empty"><Activity aria-hidden="true" size={20} /><p>Completed workouts will appear here.</p></div>}
    </section>
  )
}

export function PrivacyNote() {
  return <p className="privacy-note"><ShieldCheck aria-hidden="true" size={16} /> Pose processing runs on the camera device. Saved local videos and history stay in this browser.</p>
}
