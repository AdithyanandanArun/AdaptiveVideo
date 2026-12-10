import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Film, Plus, Save, Scissors, Trash2 } from '../ui/ink-icons'
import { formatTime } from '../demo'
import { exercises } from '../types'
import type { Exercise, Program, Segment, SegmentKind } from '../types'
import { VideoTransport } from '../ui/VideoTransport'
import './review.css'

interface Props {
  program: Program
  onChange: (program: Program) => void
  videoUrl: string
  onBack: () => void
  onSave: () => void
  onStart: () => void
  error: string
  saving: boolean
}

const kinds = {
  rest: 'Recovery',
  demonstration: 'Demonstration',
  transition: 'Transition',
  unknown: 'Unidentified',
} as const

function label(segment: Segment) {
  return segment.kind === 'exercise'
    ? exercises[segment.exercise ?? 'squat']
    : kinds[segment.kind]
}

function hasRepTarget(segment: Segment) {
  return segment.kind === 'exercise' && segment.exercise !== undefined && segment.exercise !== 'plank'
}

export default function Review({ program, onChange, videoUrl, onBack, onSave, onStart, error, saving }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [selectedId, setSelectedId] = useState(program.segments[0]?.id)
  const [bulkReps, setBulkReps] = useState('')
  const [bulkNotice, setBulkNotice] = useState('')
  const selected = program.segments.find(segment => segment.id === selectedId) ?? program.segments[0]
  const activeCount = program.segments.filter(segment => segment.kind === 'exercise').length
  const repSetCount = program.segments.filter(hasRepTarget).length
  const bulkTarget = Number(bulkReps)
  const canApplyBulkTarget = repSetCount > 0 && Number.isSafeInteger(bulkTarget) && bulkTarget > 0

  function changeSegment(segment: Segment, patch: Partial<Segment>) {
    const next = { ...segment, ...patch }
    next.reps = next.reps.filter(rep => rep.start >= next.start && rep.end <= next.end)
    onChange({ ...program, segments: program.segments.map(item => item.id === segment.id ? next : item) })
  }

  function setKind(segment: Segment, value: string) {
    if (value.startsWith('exercise:')) {
      const exercise = value.slice(9) as Exercise
      changeSegment(segment, {
        kind: 'exercise', exercise, reps: [], target: exercise === 'plank' ? 20 : 8, confidence: 0,
      })
    } else {
      const kind = value as SegmentKind
      changeSegment(segment, {
        kind, exercise: undefined, reps: [], target: kind === 'rest' ? 20 : 0, confidence: 0,
      })
    }
  }

  function select(segment: Segment) {
    setSelectedId(segment.id)
    const clip = video.current
    if (clip && Number.isFinite(segment.start)) {
      clip.pause()
      clip.currentTime = Math.min(program.duration, Math.max(0, segment.start))
    }
  }

  function split() {
    if (!selected || selected.end - selected.start < 0.4) return
    const middle = Math.round((selected.start + selected.end) * 500) / 1000
    const left = { ...selected, end: middle }
    const right = { ...selected, id: crypto.randomUUID(), start: middle }
    for (const part of [left, right]) {
      part.reps = part.reps.filter(rep => rep.start >= part.start && rep.end <= part.end)
      if (part.kind === 'exercise' && part.exercise !== 'plank' && part.target > 0) {
        part.target = Math.max(1, part.reps.length || Math.round(part.target / 2))
      }
    }
    onChange({ ...program, segments: program.segments.flatMap(item => item.id === selected.id ? [left, right] : [item]) })
    select(right)
  }

  function add() {
    const start = program.segments.at(-1)?.end ?? 0
    if (start >= program.duration) return
    const segment: Segment = {
      id: crypto.randomUUID(), kind: 'unknown', start, end: program.duration, target: 0, confidence: 0, reps: [],
    }
    onChange({ ...program, segments: [...program.segments, segment] })
    select(segment)
  }

  function openPreset(factor: number) {
    onChange({
      ...program,
      segments: program.segments.map(segment => {
        if (segment.kind !== 'exercise' || segment.target === 0) return segment
        const baseline = segment.reps.length || (segment.exercise === 'plank' ? Math.round(segment.end - segment.start) : 8)
        return { ...segment, target: Math.max(1, Math.round(baseline * factor)) }
      }),
    })
  }

  const value = selected?.kind === 'exercise' ? `exercise:${selected.exercise ?? 'squat'}` : selected?.kind
  const targetLabel = selected?.kind === 'rest' ? 'Recovery seconds' : selected?.exercise === 'plank' ? 'Hold seconds' : 'Target repetitions'

  return <section className="review" aria-labelledby="review-title">
    <button className="button button-quiet review-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Back to library</button>
    <div className="review-heading">
      <div>
        <span className="print-kicker">Training record</span>
        <h1 id="review-title">Workout analyzer</h1>
        <p>{error ? 'Check the message below before continuing.' : 'Check the detected exercises and set your targets.'}</p>
      </div>
      <div className="review-actions">
        <button className="button button-quiet" disabled={Boolean(error) || saving} onClick={onSave}>
          <Save size={17} aria-hidden="true" /> {saving ? 'Saving…' : 'Save workout'}
        </button>
        <button className="button button-primary" disabled={Boolean(error)} onClick={onStart}>
          Continue <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
    {error && <p className="review-error" role="alert">{error}</p>}

    {repSetCount > 0 && <section className="panel review-presets review-bulk-targets" aria-labelledby="review-all-reps">
      <div>
        <h2 id="review-all-reps">Set reps for all sets</h2>
        <p>Use the same rep target for every set. Plank holds and recovery times stay as set.</p>
        <p role="status">{bulkNotice}</p>
      </div>
      <form className="review-actions review-bulk-reps" onSubmit={event => {
        event.preventDefault()
        if (!canApplyBulkTarget) return
        onChange({
          ...program,
          segments: program.segments.map(segment => hasRepTarget(segment) ? { ...segment, target: bulkTarget } : segment),
        })
        setBulkNotice(`Set ${bulkTarget} ${bulkTarget === 1 ? 'rep' : 'reps'} for ${repSetCount} ${repSetCount === 1 ? 'set' : 'sets'}.`)
      }}>
        <label>Reps per set<input type="number" min="1" step="1" inputMode="numeric" placeholder="e.g. 12"
          value={bulkReps} onChange={event => { setBulkReps(event.target.value); setBulkNotice('') }} /></label>
        <button className="button button-primary" type="submit" disabled={!canApplyBulkTarget}>Apply to all</button>
      </form>
    </section>}

    <div className="review-grid">
      <div className="panel review-preview">
        <div className="review-panel-header">
          <Film size={18} aria-hidden="true" />
          <span>Source footage</span>
          <span className="review-duration">{formatTime(program.duration)}</span>
        </div>
        <div className="review-player">
          <video ref={video} src={videoUrl} preload="metadata" playsInline aria-label="Instructor preview" />
          <VideoTransport key={videoUrl} video={video} duration={program.duration} />
        </div>
        <div className="review-preview-footer">
          <label>Workout title<input value={program.title} onChange={event => onChange({ ...program, title: event.target.value })} /></label>
          <span>{activeCount} {activeCount === 1 ? 'exercise' : 'exercises'}</span>
        </div>
      </div>
      <div className="panel review-timeline">
        <div className="review-panel-header"><span>Detected timeline</span></div>
        {program.segments.length > 0 && <div className="review-duration-strip" aria-hidden="true">
          {program.segments.map(segment => <span key={segment.id} className={`review-duration-mark segment-${segment.kind}`}
            style={{ flexGrow: Math.max(0.02, segment.end - segment.start) }} />)}
        </div>}
        {program.segments.length ? <ol className="review-segments">
          {program.segments.map(segment => (
            <li key={segment.id}>
              <button type="button" onClick={() => select(segment)} aria-pressed={segment.id === selected?.id}>
                <i className={`segment-mark segment-${segment.kind}`} aria-hidden="true" />
                <span><strong>{label(segment)}</strong><small>{formatTime(segment.start)} – {formatTime(segment.end)}</small></span>
                {segment.kind === 'exercise' && segment.target === 0
                  ? <small>Set rep target</small>
                  : segment.kind !== 'unknown' && segment.confidence > 0 &&
                    <small title="Estimated detection confidence">{Math.round(segment.confidence * 100)}% match</small>}
              </button>
            </li>
          ))}
        </ol> : <p className="review-empty">Add a segment to build the workout.</p>}
        {selected && <div className="review-inspector">
          <label>Segment type
            <select value={value} onChange={event => setKind(selected, event.target.value)}>
              <optgroup label="Exercises">
                {(Object.keys(exercises) as Exercise[]).map(exercise => <option value={`exercise:${exercise}`} key={exercise}>{exercises[exercise]}</option>)}
              </optgroup>
              <optgroup label="Other segments">
                {Object.entries(kinds).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
              </optgroup>
            </select>
          </label>
          <div className="review-fields">
            <label>Start (s)<input type="number" step="0.01" min="0" max={program.duration} value={selected.start}
              onChange={event => changeSegment(selected, { start: Number(event.target.value) })} /></label>
            <label>End (s)<input type="number" step="0.01" min="0" max={program.duration} value={selected.end}
              onChange={event => changeSegment(selected, { end: Number(event.target.value) })} /></label>
            {(selected.kind === 'rest' || selected.kind === 'exercise') && <label>{targetLabel}<input type="number" min="1" step="1" value={selected.target}
              onChange={event => changeSegment(selected, { target: Number(event.target.value) })} /></label>}
          </div>
          {selected.kind === 'exercise' && selected.target === 0 &&
            <p className="review-empty">The exercise was detected, but no complete reps were counted. Enter a target or change the segment type.</p>}
          {selected.kind === 'unknown' && <p className="review-empty">Label this span to count reps, or remove it to leave it out.</p>}
          <div className="review-edit-actions">
            <button className="button button-quiet" onClick={split} disabled={selected.end - selected.start < 0.4}><Scissors size={15} aria-hidden="true" /> Split</button>
            <button className="button button-quiet" onClick={() => onChange({ ...program, segments: program.segments.filter(item => item.id !== selected.id) })}><Trash2 size={15} aria-hidden="true" /> Remove</button>
          </div>
        </div>}
        {(program.segments.at(-1)?.end ?? 0) < program.duration - 0.01 && <div className="review-edit-actions review-add">
          <button className="button button-quiet" onClick={add}><Plus size={16} aria-hidden="true" /> Add segment</button>
        </div>}
      </div>
    </div>
    <div className="panel review-presets">
      <div><h2>Target presets</h2><p>Set all exercise targets from the detected workout. You can adjust any target above.</p></div>
      <div className="review-actions">
        <button className="button button-quiet" onClick={() => openPreset(0.75)} disabled={!activeCount}>Easier</button>
        <button className="button button-quiet" onClick={() => openPreset(1)} disabled={!activeCount}>Original</button>
        <button className="button button-quiet" onClick={() => openPreset(1.25)} disabled={!activeCount}>Harder</button>
      </div>
    </div>
  </section>
}
