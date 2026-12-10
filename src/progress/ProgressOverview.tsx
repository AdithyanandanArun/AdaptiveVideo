import { Activity, Calendar, CheckCircle2, Clock3, Flame, Info } from '../ui/ink-icons'
import type { SessionReport } from '../types'
import { summarizeProgress, type CalendarDayBucket } from './metrics'
import './ProgressOverview.css'

export interface ProgressOverviewProps {
  reports: SessionReport[]
  now?: number
}

const WEEKDAYS = [
  { short: 'Mon', full: 'Monday' },
  { short: 'Tue', full: 'Tuesday' },
  { short: 'Wed', full: 'Wednesday' },
  { short: 'Thu', full: 'Thursday' },
  { short: 'Fri', full: 'Friday' },
  { short: 'Sat', full: 'Saturday' },
  { short: 'Sun', full: 'Sunday' },
] as const

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m`
  return `${remainder}s`
}

function formatClockDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0))
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

function dayDescription(day: CalendarDayBucket): string {
  if (day.isFuture) return `${day.label}: Upcoming day`
  if (day.sessions === 0) return `${day.label}: No personal sessions`
  const sessionWord = day.sessions === 1 ? 'session' : 'sessions'
  return `${day.label}: ${day.sessions} ${sessionWord}, ${formatDuration(day.duration)} active`
}

export function ProgressOverview({ reports, now }: ProgressOverviewProps) {
  const summary = summarizeProgress(reports, now)

  if (summary.totalSessions === 0) {
    return (
      <section className="progress-overview" aria-labelledby="progress-heading">
        <div className="section-heading progress-heading">
          <div>
            <h2 id="progress-heading">Personal progress</h2>
            <p className="progress-subtitle">Sessions, exercise completion, and consistency across saved workouts.</p>
          </div>
        </div>

        <div className="panel progress-empty" role="status">
          <span className="progress-empty-icon" aria-hidden="true">
            <Calendar size={22} />
          </span>
          <div className="progress-empty-copy">
            <strong>No personal workouts recorded yet</strong>
            <p>
              {summary.demoExcludedCount > 0
                ? `${summary.demoExcludedCount} ${summary.demoExcludedCount === 1 ? 'demo session is' : 'demo sessions are'} saved in history and excluded from personal metrics. Complete a camera or manual workout to track sessions, completion, and consistency.`
                : 'Complete a camera-tracked or manual workout to build your long-term session totals, completion rate, and active-day calendar.'}
            </p>
          </div>
        </div>
      </section>
    )
  }

  const weeks: CalendarDayBucket[][] = [0, 1, 2, 3].map(w =>
    summary.calendarDays.slice(w * 7, w * 7 + 7),
  )

  const modeParts: string[] = []
  if (summary.cameraSessions > 0) modeParts.push(`${summary.cameraSessions} camera`)
  if (summary.manualSessions > 0) modeParts.push(`${summary.manualSessions} manual`)
  const modeDetail = modeParts.join(' · ') || 'Saved sessions'

  const volumeParts: string[] = []
  if (summary.totalReps > 0) volumeParts.push(`${summary.totalReps} reps`)
  if (summary.totalHoldSeconds > 0) volumeParts.push(`${formatClockDuration(summary.totalHoldSeconds)} plank hold`)
  const volumeDetail = volumeParts.join(' · ') || formatDuration(summary.totalDuration)

  return (
    <section className="progress-overview" aria-labelledby="progress-heading">
      <div className="section-heading progress-heading">
        <div>
          <h2 id="progress-heading">Personal progress</h2>
          <p className="progress-subtitle">
            Camera and manual workouts saved on this device · {volumeDetail}
          </p>
        </div>
        {summary.demoExcludedCount > 0 && (
          <span className="progress-demo-note">
            <Info size={14} aria-hidden="true" />
            Excluding {summary.demoExcludedCount} demo {summary.demoExcludedCount === 1 ? 'session' : 'sessions'}
          </span>
        )}
      </div>

      <dl className="progress-kpis" aria-label="Long-term personal totals">
        <div className="panel progress-kpi">
          <dt>
            <span className="progress-kpi-icon" aria-hidden="true"><Activity size={17} /></span>
            Sessions
          </dt>
          <dd className="progress-kpi-value">{summary.totalSessions}</dd>
          <dd className="progress-kpi-detail">{modeDetail}</dd>
        </div>

        <div className="panel progress-kpi">
          <dt>
            <span className="progress-kpi-icon" aria-hidden="true"><CheckCircle2 size={17} /></span>
            Completion
          </dt>
          <dd className="progress-kpi-value">
            {summary.completionRate !== null ? `${summary.completionRate}%` : '—'}
          </dd>
          <dd className="progress-kpi-detail">
            {summary.totalExercises > 0
              ? `${summary.completedExercises} of ${summary.totalExercises} exercises`
              : `${summary.completedSessions} of ${summary.totalSessions} sessions`}
          </dd>
        </div>

        <div className="panel progress-kpi">
          <dt>
            <span className="progress-kpi-icon" aria-hidden="true"><Flame size={17} /></span>
            Consistency
          </dt>
          <dd className="progress-kpi-value">{summary.activeDaysLast28}/28</dd>
          <dd className="progress-kpi-detail">
            {summary.currentStreak > 0
              ? `${summary.currentStreak}-day streak · ${summary.totalActiveDays} active ${summary.totalActiveDays === 1 ? 'day' : 'days'}`
              : `Best ${summary.longestStreak}-day streak · ${summary.totalActiveDays} active ${summary.totalActiveDays === 1 ? 'day' : 'days'}`}
          </dd>
        </div>

        <div className="panel progress-kpi">
          <dt>
            <span className="progress-kpi-icon" aria-hidden="true"><Clock3 size={17} /></span>
            Active time
          </dt>
          <dd className="progress-kpi-value">{formatDuration(summary.totalDuration)}</dd>
          <dd className="progress-kpi-detail">
            {summary.activeDaysLast7} active {summary.activeDaysLast7 === 1 ? 'day' : 'days'} this week
          </dd>
        </div>
      </dl>

      <div className="progress-details">
        <section className="panel progress-calendar-card" aria-labelledby="progress-calendar-heading">
          <div className="progress-card-head">
            <div>
              <h3 id="progress-calendar-heading">Activity calendar</h3>
              <p className="progress-card-sub">
                {summary.calendarMode === 'latest'
                  ? `Latest 4-week window · ${summary.calendarRangeLabel}`
                  : `4-week view · ${summary.calendarRangeLabel}`}
              </p>
            </div>
            <div className="progress-legend" aria-hidden="true">
              <span>No sessions</span>
              <span className="legend-dot level-0" />
              <span className="legend-dot level-1" />
              <span className="legend-dot level-2" />
              <span className="legend-dot level-3" />
              <span>More</span>
            </div>
          </div>

          <div className="progress-calendar-scroll">
            <table className="progress-calendar-table" aria-label="4-week workout activity calendar">
              <thead>
                <tr>
                  {WEEKDAYS.map(day => (
                    <th key={day.short} scope="col">
                      <span aria-hidden="true">{day.short}</span>
                      <span className="visually-hidden">{day.full}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((week, weekIdx) => (
                  <tr key={week[0]?.dayKey ?? weekIdx}>
                    {week.map(day => {
                      const classes = [
                        'calendar-cell',
                        `level-${day.level}`,
                        day.isToday ? 'is-today' : '',
                        day.isFuture ? 'is-future' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')
                      return (
                        <td key={day.dayKey} className={classes} title={dayDescription(day)} aria-current={day.isToday ? 'date' : undefined}>
                          <span className="calendar-day-num" aria-hidden="true">{day.dayNumber}</span>
                          {day.sessions > 0 && (
                            <span className="calendar-day-count" aria-hidden="true">
                              {day.sessions}×
                            </span>
                          )}
                          <span className="visually-hidden">{dayDescription(day)}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="progress-weeks" aria-label="Weekly session buckets">
            {summary.weeklyBuckets.map(week => (
              <li key={week.weekKey} className="progress-week-chip">
                <span className="week-label">Wk of {week.label}</span>
                <strong className="week-value">{week.sessions} {week.sessions === 1 ? 'session' : 'sessions'}</strong>
                <span className="week-meta">{week.activeDays}d · {formatDuration(week.duration)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel progress-exercises-card" aria-labelledby="progress-exercises-heading">
          <div className="progress-card-head">
            <div>
              <h3 id="progress-exercises-heading">Exercise breakdown</h3>
              <p className="progress-card-sub">Saved sets and target completion</p>
            </div>
          </div>

          {summary.exerciseBreakdown.length > 0 ? (
            <ul className="progress-exercise-list">
              {summary.exerciseBreakdown.map(item => {
                const rate = item.completionRate ?? 0
                const totalLabel = item.isTimed
                  ? `${formatClockDuration(item.totalAmount)} held`
                  : `${item.totalAmount} reps`
                return (
                  <li key={item.exercise} className="progress-exercise-item">
                    <div className="progress-exercise-row">
                      <strong>{item.label}</strong>
                      <span className="progress-exercise-meta">
                        {totalLabel} · {item.completedSets}/{item.sets} {item.sets === 1 ? 'set' : 'sets'}
                      </span>
                    </div>
                    <div className="progress-exercise-bar">
                      <progress
                        value={rate}
                        max={100}
                        aria-label={`${item.label} completion rate`}
                      />
                      <span>{item.completionRate !== null ? `${rate}%` : '—'}</span>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="progress-card-sub">No exercise segments recorded yet.</p>
          )}
        </section>
      </div>
    </section>
  )
}

export default ProgressOverview
