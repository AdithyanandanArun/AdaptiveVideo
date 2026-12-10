import { Activity, ArrowLeft, ArrowRight, Check, Clock3, Gauge, RotateCcw, Sparkles, Timer } from '../ui/ink-icons'
import { exercises, type SessionReport } from '../types'
import './Report.css'

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })

function durationLabel(seconds: number) {
  const total = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}` : `${minutes}:${String(remainder).padStart(2, '0')}`
}

function modeLabel(mode: SessionReport['mode']) {
  return mode === 'camera' ? 'Camera tracking' : mode === 'manual' ? 'Manual count' : 'Demo session'
}

function ReportMetric({ Icon, label, value, detail }: {
  Icon: typeof Activity
  label: string
  value: string
  detail: string
}) {
  return (
    <div className="report-metric">
      <span className="report-metric-icon"><Icon size={19} aria-hidden="true" /></span>
      <span className="report-metric-label">{label}</span>
      <strong>{value}</strong>
      <span className="report-metric-detail">{detail}</span>
    </div>
  )
}

export default function Report({ report, onHome, onReplay }: {
  report: SessionReport
  onHome: () => void
  onReplay: () => void
}) {
  const completed = report.results.filter(result => !result.skipped).length
  const totalReps = report.results
    .filter(result => result.exercise !== 'plank')
    .reduce((sum, result) => sum + Math.max(0, result.count), 0)
  const holdSeconds = report.results
    .filter(result => result.exercise === 'plank')
    .reduce((sum, result) => sum + Math.max(0, result.count), 0)
  const allComplete = report.results.length > 0 && completed === report.results.length

  return (
    <section className="report-page" aria-labelledby="report-title">
      <div className="report-topline">
        <span className="report-kicker"><Sparkles size={15} aria-hidden="true" /> Workout complete</span>
        <span className="report-mode">{modeLabel(report.mode)}</span>
      </div>

      <header className="report-heading">
        <div>
          <p className="report-date"><time dateTime={new Date(report.startedAt).toISOString()}>{dateLabel.format(report.startedAt)}</time></p>
          <h1 id="report-title">{report.title}</h1>
          <p className="report-intro">{allComplete ? 'Every planned exercise, done.' : 'Your work, captured on this device.'}</p>
        </div>
        <div className="report-stamp" aria-hidden="true">
          <svg className="report-stamp-art" viewBox="0 0 72 48" focusable="false">
            <path className="stamp-plate stamp-plate-back" d="M8 8 59 5l7 7-3 27-7 5-48-2-4-6 1-22z" />
            <path className="stamp-plate stamp-plate-front" d="m11 5 49 2 5 7-3 27-7 3-48-4-3-6 2-23z" />
            <path className="stamp-mark" d="m23 26 8 8 18-21" />
          </svg>
          <span>SESSION<br />REPORT</span>
        </div>
      </header>

      <div className="report-metrics" aria-label="Workout summary">
        <ReportMetric Icon={Check} label="Exercises" value={`${completed}/${report.results.length}`} detail="completed" />
        <ReportMetric Icon={Activity} label="Repetitions" value={String(totalReps)} detail="total reps" />
        <ReportMetric Icon={Clock3} label="Duration" value={durationLabel(report.duration)} detail="active time" />
        <ReportMetric Icon={Gauge} label="Avg. pace" value={`${Math.max(0, report.averageRate || 0).toFixed(1)}`} detail="reps per minute" />
      </div>

      {(holdSeconds > 0 || report.adaptations > 0 || report.averagePlaybackRate !== undefined) && (
        <div className="report-extras" aria-label="Additional session details">
          {holdSeconds > 0 && <span><Timer size={16} aria-hidden="true" /><strong>{durationLabel(holdSeconds)}</strong> in timed holds</span>}
          {report.averagePlaybackRate !== undefined && <span><Gauge size={16} aria-hidden="true" /><strong>{report.averagePlaybackRate.toFixed(2)}×</strong> average playback</span>}
          {report.adaptations > 0 && <span><Activity size={16} aria-hidden="true" /><strong>{report.adaptations}</strong> playback adjustments</span>}
        </div>
      )}

      <section className="report-results" aria-labelledby="results-title">
        <div className="report-section-heading">
          <div><span className="report-overline">THE BREAKDOWN</span><h2 id="results-title">Your exercises</h2></div>
          <span className="report-result-count">{report.results.length} {report.results.length === 1 ? 'exercise' : 'exercises'}</span>
        </div>
        {report.results.length ? (
          <ol className="report-result-list">
            {report.results.map((result, index) => {
              const target = Math.max(0, result.target)
              const count = Math.max(0, result.count)
              const isHold = result.exercise === 'plank'
              const progress = target > 0 ? Math.min(1, count / target) : Number(!result.skipped)
              const amount = isHold ? `${durationLabel(count)} / ${durationLabel(target)}` : `${count} / ${target} reps`
              return (
                <li className="report-result" key={result.segmentId}>
                  <span className="report-result-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                  <div className="report-result-content">
                    <div className="report-result-title">
                      <h3>{exercises[result.exercise]}</h3>
                      <span className={`report-result-status${result.skipped ? ' is-skipped' : ''}`}>
                        {result.skipped ? 'Incomplete' : 'Complete'}
                      </span>
                    </div>
                    <div className="report-progress-line">
                      <progress value={progress} max={1} aria-label={`${exercises[result.exercise]} completion`} />
                      <span>{amount}</span>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        ) : (
          <div className="report-empty panel" role="status">
            <Activity size={20} aria-hidden="true" />
            <p>No exercise segments were recorded in this session.</p>
          </div>
        )}
      </section>

      <footer className="report-actions">
        <button className="button button-quiet" type="button" onClick={onHome}><ArrowLeft size={16} aria-hidden="true" /> Dashboard</button>
        <button className="button button-primary" type="button" onClick={onReplay}><RotateCcw size={16} aria-hidden="true" /> Run it again <ArrowRight size={16} aria-hidden="true" /></button>
      </footer>
    </section>
  )
}
