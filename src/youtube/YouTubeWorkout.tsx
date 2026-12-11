import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Download, Minus, Plus, Play, Shield } from '../ui/ink-icons'
import { exercises, type Exercise, type SessionReport } from '../types'
import { buildYouTubeEmbedUrl, buildYouTubeWatchUrl, parseYouTubeUrl, type YouTubeVideoLink } from './links'
import './youtube.css'

export interface YouTubeWorkoutProps {
  initialUrl?: string
  onDownload: (link: YouTubeVideoLink) => Promise<void>
  onExit: () => void
  onComplete: (report: SessionReport) => void
}

const exerciseOptions = Object.entries(exercises) as [Exercise, string][]

export function YouTubeWorkout({ initialUrl = '', onDownload, onExit, onComplete }: YouTubeWorkoutProps) {
  const [input, setInput] = useState(initialUrl)
  const [loadedUrl, setLoadedUrl] = useState('')
  const [linkError, setLinkError] = useState('')
  const [exercise, setExercise] = useState<Exercise>('squat')
  const [target, setTarget] = useState(12)
  const [reps, setReps] = useState(0)
  const [holdTarget, setHoldTarget] = useState(30)
  const [holdElapsedMs, setHoldElapsedMs] = useState(0)
  const [holding, setHolding] = useState(false)
  const startedAt = useRef<number | null>(null)
  const holdBaseMs = useRef(0)
  const holdStartedAt = useRef(0)
  const parsed = useMemo(() => parseYouTubeUrl(loadedUrl), [loadedUrl])
  const isHold = exercise === 'plank'
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

  useEffect(() => {
    if (!holding) return
    holdStartedAt.current = performance.now()
    const timer = window.setInterval(() => {
      const elapsed = holdBaseMs.current + performance.now() - holdStartedAt.current
      if (elapsed >= holdTarget * 1000) {
        holdBaseMs.current = holdTarget * 1000
        setHoldElapsedMs(holdBaseMs.current)
        setHolding(false)
      } else {
        setHoldElapsedMs(elapsed)
      }
    }, 200)
    return () => window.clearInterval(timer)
  }, [holding, holdTarget])

  function loadVideo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = parseYouTubeUrl(input)
    if (!next) {
      setLinkError('Paste an HTTPS YouTube watch, Shorts, or youtu.be share link.')
      return
    }
    setLinkError('')
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    // Enter submits the form without a submitter in some browsers. On localhost,
    // make that path match the primary action: download and analyze.
    if (submitter?.getAttribute('value') === 'download' || (!submitter && local)) {
      void onDownload(next)
      return
    }
    if (parsed?.videoId !== next.videoId) {
      startedAt.current = null
      setReps(0)
      resetHold()
    }
    setLoadedUrl(input.trim())
  }

  function changeExercise(value: Exercise) {
    setExercise(value)
    setReps(0)
    setHolding(false)
    holdBaseMs.current = 0
    setHoldElapsedMs(0)
  }

  function toggleHold() {
    if (holding) {
      holdBaseMs.current = Math.min(holdTarget * 1000, holdBaseMs.current + performance.now() - holdStartedAt.current)
      setHoldElapsedMs(holdBaseMs.current)
      setHolding(false)
    } else {
      if (startedAt.current === null) startedAt.current = Date.now()
      setHolding(true)
    }
  }

  function addRep() {
    if (startedAt.current === null) startedAt.current = Date.now()
    setReps(value => value + 1)
  }

  function resetHold() {
    setHolding(false)
    holdBaseMs.current = 0
    setHoldElapsedMs(0)
  }

  function completeWorkout() {
    if (!parsed) return
    const finishedAt = Date.now()
    const sessionStartedAt = startedAt.current ?? finishedAt
    const duration = Math.max(0, Math.floor((finishedAt - sessionStartedAt) / 1000))
    let finalHoldMs = holdElapsedMs
    if (isHold && holding) {
      finalHoldMs = Math.min(holdTarget * 1000, holdBaseMs.current + performance.now() - holdStartedAt.current)
      holdBaseMs.current = finalHoldMs
      setHoldElapsedMs(finalHoldMs)
      setHolding(false)
    }
    const count = isHold ? Math.floor(finalHoldMs / 1000) : reps
    const resultTarget = isHold ? holdTarget : target
    onComplete({
      id: crypto.randomUUID(),
      title: 'YouTube manual workout',
      youtubeUrl: buildYouTubeWatchUrl(parsed),
      startedAt: sessionStartedAt,
      duration,
      mode: 'manual',
      results: [{
        segmentId: crypto.randomUUID(),
        exercise,
        count,
        target: resultTarget,
        skipped: count < resultTarget,
      }],
      averageRate: isHold || duration === 0 ? 0 : reps * 60 / duration,
      adaptations: 0,
    })
  }

  return (
    <section className="youtube-workout" aria-labelledby="youtube-title">
      <header className="youtube-heading">
        <button className="button button-quiet" type="button" onClick={onExit}><ArrowLeft size={17} aria-hidden="true" /> Exit</button>
        <div>
          <span className="print-kicker">Video import</span>
          <h1 id="youtube-title"><svg className="youtube-print-mark" viewBox="0 0 62 44" aria-hidden="true">
            <path className="youtube-print-shadow" d="M8 5h42v29H8z" />
            <path className="youtube-print-frame" d="M4 8h42v29H4z" />
            <path className="youtube-print-play" d="m20 15 13 7-13 7z" />
            <path className="youtube-print-tally" d="M51 11v7m5-7v7m-5 6v7m5-7v7" />
          </svg> YouTube workout</h1>
        </div>
      </header>

      <div className="youtube-disclosure" role="note">
        <Shield size={19} aria-hidden="true" />
        <p>Loading or downloading connects to YouTube. {local
          ? 'Download only videos you have permission to use.'
          : 'Open AdaptiveVideo on localhost to download and analyze a video, or import an MP4.'}</p>
      </div>

      <div className="youtube-layout">
        <section className="youtube-video-panel panel" aria-label="YouTube video">
          <form className="youtube-link-form" onSubmit={loadVideo}>
            <label htmlFor="youtube-url">YouTube video link</label>
            <input id="youtube-url" type="url" inputMode="url" autoComplete="url" placeholder="https://youtu.be/…" value={input}
              onChange={event => { setInput(event.currentTarget.value); setLinkError('') }}
              aria-invalid={Boolean(linkError)} aria-describedby={linkError ? 'youtube-link-error' : undefined} />
            <div className="youtube-link-actions">
              {local && <button className="button button-primary" type="submit" value="download" aria-describedby="youtube-download-requirement">
                <Download size={16} aria-hidden="true" /> Download and analyze
              </button>}
              <button className="button button-quiet" type="submit" value="embed"><Play size={16} aria-hidden="true" /> Load video</button>
            </div>
            {local && <p className="youtube-download-requirement" id="youtube-download-requirement" role="note">
              <strong>Download and analyze</strong> requires yt-dlp on this computer and FFmpeg to merge separate streams.
              {' '}<strong>Load video</strong> works without either tool. <a href="https://github.com/AdithyanandanArun/AdaptiveVideo#youtube-workouts-optional" target="_blank" rel="noreferrer">YouTube download setup</a>
            </p>}
            {linkError && <p className="youtube-error" id="youtube-link-error" role="alert">{linkError}</p>}
          </form>

          {parsed ? (
            <>
              <div className="youtube-player-wrap">
                <iframe className="youtube-player" src={buildYouTubeEmbedUrl(parsed)} title="YouTube workout video" allow="encrypted-media; picture-in-picture; web-share" allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin" />
              </div>
              <a className="youtube-fallback" href={buildYouTubeWatchUrl(parsed)} target="_blank" rel="noreferrer">
                Trouble with the embedded player? Open on YouTube <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </>
          ) : <p className="youtube-mode-note">Use <strong>Load video</strong> if you prefer to follow along and count manually.</p>}
        </section>

        {parsed ? <section className="youtube-tracker panel" aria-labelledby="manual-tracker-title">
          <h2 id="manual-tracker-title">Manual tracker</h2>
          <p className="youtube-tracker-intro">Use the player controls to follow along and record your reps or hold time here.</p>

          <label className="youtube-field" htmlFor="youtube-exercise">Exercise</label>
          <select id="youtube-exercise" value={exercise} onChange={event => changeExercise(event.currentTarget.value as Exercise)}>
            {exerciseOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>

          {isHold ? (
            <div className="youtube-counter-block">
              <label className="youtube-field" htmlFor="hold-target">Hold target (seconds)</label>
              <input id="hold-target" className="youtube-target-input" type="number" min="1" max="3600" step="1" value={holdTarget}
                disabled={holding} onChange={event => setHoldTarget(Math.min(3600, Math.max(1, Math.round(Number(event.currentTarget.value) || 1))))} />
              <div className="youtube-hold-clock" aria-live="off">{Math.floor(holdElapsedMs / 1000)}<span> sec</span></div>
              <progress max={holdTarget * 1000} value={Math.min(holdElapsedMs, holdTarget * 1000)} aria-label="Timed hold progress" />
              <div className="youtube-hold-actions">
                <button className="button button-primary" type="button" onClick={toggleHold} disabled={!parsed || holdElapsedMs >= holdTarget * 1000}>
                  {holding ? 'Pause hold' : holdElapsedMs ? 'Resume hold' : 'Start hold'}
                </button>
                <button className="button button-quiet" type="button" onClick={resetHold}>Reset</button>
              </div>
            </div>
          ) : (
            <div className="youtube-counter-block">
              <label className="youtube-field" htmlFor="rep-target">Rep target</label>
              <input id="rep-target" className="youtube-target-input" type="number" min="1" max="999" step="1" value={target}
                onChange={event => setTarget(Math.min(999, Math.max(1, Math.round(Number(event.currentTarget.value) || 1))))} />
              <div className="youtube-rep-count" aria-live="polite"><strong>{reps}</strong><span> / {target} reps</span></div>
              <progress max={target} value={Math.min(reps, target)} aria-label="Repetition target progress" />
              <div className="youtube-rep-actions">
                <button className="button button-quiet" type="button" aria-label="Remove one rep" disabled={reps === 0} onClick={() => setReps(value => Math.max(0, value - 1))}><Minus size={17} aria-hidden="true" /></button>
                <button className="button button-primary" type="button" onClick={addRep} disabled={!parsed}><Plus size={17} aria-hidden="true" /> Add rep</button>
              </div>
            </div>
          )}

          <button className="button button-complete" type="button" disabled={!parsed} onClick={completeWorkout}>Finish &amp; save session</button>
          <p className="youtube-local-note">Your manual counts and session report are saved on this device.</p>
        </section> : local && <section className="youtube-tracker panel" aria-labelledby="youtube-steps-title">
          <h2 id="youtube-steps-title">02 / From link to workout</h2>
          <ol className="youtube-steps">
            <li><span aria-hidden="true">01</span><div><strong>Download</strong><p>Get a copy of the video on this device.</p></div></li>
            <li><span aria-hidden="true">02</span><div><strong>Review</strong><p>Check the detected exercises and set your rep targets.</p></div></li>
            <li><span aria-hidden="true">03</span><div><strong>Adaptive training</strong><p>Enable your camera for pace-aware video playback.</p></div></li>
          </ol>
        </section>}
      </div>
    </section>
  )
}
