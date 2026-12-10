import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Activity, Camera, CameraOff, Check, Flag, Gauge, Hand, Pause, Play, Plus, RefreshCw, SkipBack, SkipForward, Timer, ArrowLeft } from '../ui/ink-icons'
import { exercises, type Program, type SessionReport } from '../types'
import type { SessionEvent, SessionState } from '../session'
import { WorkoutSetup } from '../personalize/WorkoutSetup'
import type { WorkoutPreferences } from '../personalize'
import type { assessPose } from '../coaching'
import { defaultCameraOrientation, type CameraOrientation } from '../pose/framing'
import { VoiceControls, type VoiceCommand } from '../voice'
import { WearableControl } from '../wearables'
import { ProgressRing } from '../ui/ProgressRing'
import {
  type CameraStatus,
  type KeyAction,
  cameraBlockReason,
  canStartCamera,
  describeStatus,
  exercisePosition,
  formatClock,
  isTimed,
  keyAction,
  segmentDetail,
  segmentLabel,
  trackingLabel,
  upNext,
} from './logic'
import './Studio.css'

interface StudioProps {
  program: Program
  videoUrl: string
  mode: SessionReport['mode']
  state: SessionState | null
  videoRef: RefObject<HTMLVideoElement | null>
  cameraRef: RefObject<HTMLVideoElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  cameraStatus: CameraStatus
  cameraError: string
  visible: boolean
  preferences: WorkoutPreferences
  onPreferences: (preferences: WorkoutPreferences) => void
  coaching: ReturnType<typeof assessPose> | null
  pairing: ReactNode
  phoneActive: boolean
  phoneVisible: boolean
  cameraOrientation?: CameraOrientation
  onRetry: () => void
  onStart: (mode: SessionReport['mode'], usePhone?: boolean) => void
  onEvent: (event: SessionEvent) => void
  onExit: () => void
}

const MODE_COPY: Record<SessionReport['mode'], { title: string; body: string }> = {
  camera: { title: 'Count with camera', body: 'Counts reps from your movement and adjusts playback to your tempo.' },
  manual: { title: 'Manual count', body: 'Tap Count rep or press R after each repetition.' },
  demo: { title: 'Demo mode', body: 'Runs simulated movement so you can try the workout flow. No camera is used.' },
}

export default function Studio({
  program,
  videoUrl,
  mode,
  state,
  videoRef,
  cameraRef,
  canvasRef,
  cameraStatus,
  cameraError,
  visible,
  preferences,
  onPreferences,
  coaching,
  pairing,
  phoneActive,
  phoneVisible,
  cameraOrientation,
  onRetry,
  onStart,
  onEvent,
  onExit,
}: StudioProps) {
  const [pairingEnabled, setPairingEnabled] = useState(false)
  const isCalibration = state === null
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (isCalibration) return
    titleRef.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [isCalibration])
  const status = state?.status
  const paused = status === 'paused'
  const lost = status === 'tracking-lost'
  const complete = status === 'complete'
  const segment = state ? program.segments[state.index] : undefined
  const isRest = state?.resting ?? segment?.kind === 'rest'
  const timed = isTimed(segment)
  const replaying = state?.replaying ?? false
  const cameraActive = mode === 'camera'
  const showLocalCamera = isCalibration || (cameraActive && !phoneActive && !complete)
  const firstExercise = isCalibration ? program.segments.find(item => item.kind === 'exercise')?.exercise : undefined
  const orientation = cameraOrientation ?? defaultCameraOrientation(segment?.exercise ?? firstExercise)
  const cameraRatio = orientation === 'landscape' ? 16 / 9 : 3 / 4
  const [instructorRatio, setInstructorRatio] = useState(16 / 9)
  const instructorOrientation = instructorRatio >= 1 ? 'landscape' : 'portrait'
  const updateInstructorRatio = (video: HTMLVideoElement) => {
    if (!video.videoWidth || !video.videoHeight) return
    const nextRatio = video.videoWidth / video.videoHeight
    setInstructorRatio(current => Math.abs(current - nextRatio) < 0.01 ? current : nextRatio)
  }
  const target = segment?.target ?? 0
  const restLeft = isRest ? state?.remaining ?? 0 : 0
  const position = exercisePosition(program, state?.index ?? 0)
  const next = state ? upNext(program, state.index) : undefined
  const tracking = phoneActive ? { label: 'Phone camera', tone: 'accent' } : trackingLabel(mode, cameraStatus, status)
  const chip = complete
    ? { label: 'Complete', tone: 'success' }
    : paused
      ? { label: 'Paused', tone: 'accent' }
      : status === 'recovery'
        ? { label: 'Recovery', tone: 'info' }
        : status === 'tracking-lost'
          ? { label: 'Tracking lost', tone: 'danger' }
          : isRest
            ? { label: 'Rest', tone: 'info' }
            : tracking
  const banner = state
    ? state.seekFailed
      ? { tone: 'danger', title: 'Video could not reach this segment', body: 'Press Resume to try again.' }
      : status === 'active' && !replaying && state.matchingMovement === false
        ? { tone: 'info', title: 'Match the instructor’s exercise',
          body: segment?.exercise ? `Perform ${exercises[segment.exercise].toLowerCase()} to continue.` : 'Follow the movement shown in the video.' }
      : replaying
      ? { tone: 'info', title: 'Watching the demonstration', body: 'Counting resumes when you return to the workout.' }
      : describeStatus({ status, isRest, restLeft, elapsed: state.elapsed, mode, cameraStatus: phoneActive ? 'ready' : cameraStatus, adaptive: state.adaptive, waiting: state.message === 'Waiting for your rep' })
    : null

  const jump = useJumpNotice(state, program)

  const run = (action: KeyAction) => {
    if (action === 'exit') return onExit()
    if (isCalibration || complete) return
    const now = Date.now()
    switch (action) {
      case 'toggle': return onEvent({ type: paused || lost ? 'resume' : 'pause', now })
      case 'skip': return onEvent({ type: 'skip', now })
      case 'previous': return onEvent({ type: 'previous', now })
      case 'count': return onEvent({ type: 'count', now })
      case 'extend': return onEvent({ type: 'extend', now })
    }
  }

  // Shortcuts are global to the studio; native controls keep Space and Enter when a button has focus.
  const runRef = useRef(run)
  useEffect(() => {
    runRef.current = run
  })
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const element = event.target instanceof HTMLElement ? event.target : null
      if (element?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (element?.tagName === 'BUTTON' && (event.key === ' ' || event.key === 'Enter')) return
      const action = keyAction(event.key, { mode, isRest })
      if (!action) return
      event.preventDefault()
      runRef.current(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, isRest])

  const startMode = (option: SessionReport['mode']) => {
    if (option === 'camera' && !canStartCamera(cameraStatus, visible)) return
    onStart(option)
  }

  const cameraBlock = cameraBlockReason(cameraStatus, visible)
  const cameraAction = cameraStatus === 'off' ? 'Enable camera' : cameraStatus === 'error' ? 'Try again' : null
  const showCameraOverlay = showLocalCamera && cameraStatus !== 'ready'
  const showRetry = showCameraOverlay && cameraAction !== null

  const stageClass = [
    'studio-stage',
    showLocalCamera ? '' : 'is-camera-inactive',
  ].join(' ')

  const onVoice = (command: VoiceCommand) => {
    const now = Date.now()
    switch (command) {
      case 'pause': return onEvent({ type: 'pause', now })
      case 'slow': return onEvent({ type: 'slow', now })
      case 'replay': return onEvent({ type: 'replay', now })
      case 'skip': return onEvent({ type: 'skip', now })
      case 'rest': return onEvent({ type: isRest ? 'extend' : 'rest', now })
      case 'ready': return onEvent({ type: isRest ? 'ready' : 'resume', now })
    }
  }

  return (
    <section
      className={`studio ${isCalibration ? 'is-calibration' : 'is-session'}${complete ? ' is-complete' : ''}`}
      aria-labelledby="studio-title"
    >
      <header className="studio-header">
        <div className="studio-titles">
          <p className="studio-eyebrow">
            {isCalibration
              ? program.title
              : complete
                ? program.title
                : `Exercise ${String(position.current).padStart(2, '0')} / ${String(position.total).padStart(2, '0')}`}
          </p>
          <h1 ref={titleRef} id="studio-title" className="studio-title" tabIndex={-1}>
            {isCalibration ? 'Calibration' : complete ? 'Workout complete' : isRest ? 'Recovery' : segmentLabel(segment)}
          </h1>
        </div>
        {!isCalibration && (
          <div className="studio-header-side">
            <span className={`studio-chip tone-${chip.tone}`}>{chip.label}</span>
            <span className="studio-clock" aria-label={`Elapsed ${formatClock(state.elapsed)}`}>
              {formatClock(state.elapsed)}
            </span>
            <button type="button" className="studio-btn studio-btn-quiet" onClick={onExit}>
              <ArrowLeft aria-hidden="true" size={18} /> Exit
            </button>
          </div>
        )}
      </header>

      <div className={stageClass}
        data-paired-portrait={showLocalCamera && cameraStatus === 'ready' && orientation === 'portrait' && instructorOrientation === 'portrait' ? '' : undefined}
        style={{
          '--instructor-ratio': instructorRatio,
          '--instructor-weight': `${instructorRatio}fr`,
          '--camera-ratio': cameraRatio,
          '--camera-weight': `${cameraRatio}fr`,
        } as CSSProperties}>
        <figure className="studio-instructor" data-orientation={instructorOrientation}>
          <video
            ref={videoRef}
            className="studio-video"
            src={videoUrl}
            preload="auto"
            playsInline
            muted={isCalibration || mode === 'demo'}
            aria-label="Instructor video"
            onLoadedMetadata={event => updateInstructorRatio(event.currentTarget)}
            onResize={event => updateInstructorRatio(event.currentTarget)}
          />
          {!isCalibration && paused && (
            <div className="stage-scrim" aria-hidden="true">
              <span className="stage-state">Paused</span>
            </div>
          )}
          {!isCalibration && !paused && jump && (
            <p className="stage-notice" role="status">{jump}</p>
          )}
          {isCalibration && (
            <figcaption className="stage-caption">
              Instructor clip · {formatClock(program.duration)} · {position.total} exercises
            </figcaption>
          )}
        </figure>

        <div data-orientation={orientation} className={`studio-camera status-${cameraStatus}${showLocalCamera ? '' : ' is-inactive'}`}>
          <video
            ref={cameraRef}
            className="studio-camera-video"
            autoPlay
            playsInline
            muted
            aria-label="Your camera preview"
          />
          <canvas ref={canvasRef} className="studio-camera-canvas" aria-hidden="true" />
          {showCameraOverlay && (
            <div className="camera-overlay" role="status">
              {cameraStatus === 'off' && <CameraOff aria-hidden="true" size={28} />}
              {cameraStatus === 'starting' && <Camera aria-hidden="true" size={28} className="camera-pulse" />}
              {cameraStatus === 'error' && <CameraOff aria-hidden="true" size={28} />}
              <p className="camera-overlay-title">
                {cameraStatus === 'off' && 'Camera is off'}
                {cameraStatus === 'starting' && 'Requesting camera access'}
                {cameraStatus === 'error' && 'Camera unavailable'}
              </p>
              <p className="camera-overlay-body">
                {cameraStatus === 'error' ? cameraError || 'Check camera permission, then try again.' : null}
                {cameraStatus === 'starting' ? 'Allow access if your browser asks.' : null}
                {cameraStatus === 'off' ? 'Reps are counted from your camera. Turn it on to check your position.' : null}
              </p>
              {showRetry && (
                <button type="button" className="studio-btn studio-btn-primary" onClick={onRetry}>
                  <RefreshCw aria-hidden="true" size={18} /> {cameraAction}
                </button>
              )}
            </div>
          )}
          {cameraStatus === 'ready' && (
            <span className="camera-badge">
              <span className="live-dot" aria-hidden="true" /> {isCalibration ? 'Camera ready' : 'Your camera'}
            </span>
          )}
        </div>
      </div>

      {isCalibration ? (
        <div className="studio-calibration">
          <p className="calibration-lead">
            Check that your full body is in frame and you have room to move. Reps count only while the camera can see you.
          </p>
          <ul className="calibration-checks" aria-label="Calibration checks">
            <li className={`check-row tone-${cameraStatus === 'ready' ? 'accent' : cameraStatus === 'error' ? 'danger' : 'muted'}`}>
              <span className="check-label">Camera</span>
              <span className="check-value">
                {cameraStatus === 'ready' && 'Live'}
                {cameraStatus === 'starting' && 'Starting'}
                {cameraStatus === 'off' && 'Off'}
                {cameraStatus === 'error' && 'Unavailable'}
              </span>
            </li>
            <li className={`check-row tone-${cameraStatus === 'ready' && visible ? 'accent' : 'muted'}`}>
              <span className="check-label">Body in frame</span>
              <span className="check-value">
                {cameraStatus !== 'ready' ? 'Waiting for camera' : coaching?.framing ?? (visible ? 'Pose visible' : 'Step back until visible')}
              </span>
            </li>
            <li className="check-row tone-muted">
              <span className="check-label">Camera angle</span>
              <span className="check-value">{coaching?.angle ?? 'Waiting for pose'}</span>
            </li>
            <li className="check-row tone-muted">
              <span className="check-label">Space</span>
              <span className="check-value">Clear space around you. The camera checks space within the frame.</span>
            </li>
          </ul>

          <WorkoutSetup preferences={preferences} onChange={onPreferences}
            hasJumpingJacks={program.segments.some(item => item.exercise === 'jumping-jack' || item.sourceExercise === 'jumping-jack')} />

          <div className="calibration-modes">
            {(['camera', 'manual', 'demo'] as const).map(option => {
              const disabled = option === 'camera' && !canStartCamera(cameraStatus, visible)
              return (
                <button
                  key={option}
                  type="button"
                  className={`studio-mode${option === 'camera' ? ' studio-mode-primary' : ''}`}
                  onClick={() => startMode(option)}
                  disabled={disabled}
                  aria-describedby={`mode-${option}-note`}
                >
                  <span className="studio-mode-title">
                    {option === 'camera' && <Camera aria-hidden="true" size={20} />}
                    {option === 'manual' && <Hand aria-hidden="true" size={20} />}
                    {option === 'demo' && <Play aria-hidden="true" size={20} />}
                    {MODE_COPY[option].title}
                  </span>
                  <span className="studio-mode-body">{MODE_COPY[option].body}</span>
                  <span id={`mode-${option}-note`} className={`studio-mode-note${option === 'camera' ? (cameraBlock ? ' is-blocked' : ' is-ready') : ''}`}>
                    {option === 'camera' ? cameraBlock ?? 'Ready to start' : ''}
                  </span>
                </button>
              )
            })}
          </div>

          <button type="button" className="studio-btn studio-btn-quiet" onClick={onExit}>
            <ArrowLeft aria-hidden="true" size={18} /> Back
          </button>
        </div>
      ) : complete ? (
        <div className="studio-hud">
          <div className={`studio-banner tone-${banner?.tone ?? 'muted'}`} role="status">
            <Flag aria-hidden="true" size={22} />
            <div>
              <strong>{banner?.title}</strong>
              <span>{banner?.body}</span>
            </div>
          </div>
          <div className="studio-controls">
            <button type="button" className="studio-btn studio-btn-primary studio-btn-xl" onClick={onExit}>
              <Check aria-hidden="true" size={22} /> Done
            </button>
          </div>
        </div>
      ) : state && (
        <>
          <div className="studio-controls" role="group" aria-label="Workout controls">
            {lost ? (
              <ControlButton primary wide icon={<Play />} onClick={() => run('toggle')} label="Resume" disabled={cameraActive && !(phoneActive ? phoneVisible : visible)} />
            ) : (
              <ControlButton
                primary
                wide
                icon={paused ? <Play /> : <Pause />}
                onClick={() => run('toggle')}
                label={paused ? 'Resume' : 'Pause'}
                shortcut="Space"
              />
            )}
            <ControlButton
              icon={<SkipBack />}
              onClick={() => run('previous')}
              label="Previous"
              disabled={state.index <= 0}
              shortcut="←"
            />
            <ControlButton
              icon={<SkipForward />}
              onClick={() => run('skip')}
              label="Skip"
              shortcut="→"
            />
            {isRest ? (
              <>
                <ControlButton icon={<Plus />} onClick={() => run('extend')} label="15 s" ariaLabel="Add 15 seconds to rest" shortcut="E" />
                <ControlButton icon={<Check />} onClick={() => onEvent({ type: 'ready', now: Date.now() })} label="Ready" ariaLabel="End rest and continue" />
              </>
            ) : (
              <ControlButton icon={<Timer />} onClick={() => onEvent({ type: 'rest', now: Date.now() })} label="Rest" ariaLabel="Start rest" />
            )}
            {mode === 'manual' && segment?.kind === 'exercise' && !timed && !isRest && !replaying && (
              <ControlButton primary icon={<Hand />} onClick={() => run('count')} label="Count rep" shortcut="R" />
            )}
            {!isRest && (segment?.kind === 'exercise' || segment?.kind === 'demonstration') && (
              <ControlButton icon={<RefreshCw />} onClick={() => onEvent({ type: 'replay', now: Date.now() })}
                label={replaying ? 'Return to workout' : 'Replay demonstration'} />
            )}
            {!isRest && (
              <ControlButton icon={<Gauge />} onClick={() => onEvent({ type: 'slow', now: Date.now() })} label="Slow down" disabled={state.rate <= 0.5} />
            )}
            {mode !== 'manual' && (
              <ControlButton
                icon={<Gauge />}
                onClick={() => onEvent({ type: 'adaptive', enabled: !state.adaptive, now: Date.now() })}
                label={`Adaptive ${state.adaptive ? 'on' : 'off'}`}
                pressed={state.adaptive}
              />
            )}
            <ControlButton icon={<Flag />} onClick={() => onEvent({ type: 'finish', now: Date.now() })} label="End workout" />
          </div>
          <div className="studio-hud">
            <div className={`studio-banner tone-${banner?.tone ?? 'muted'}`} role="status" aria-live="polite">
              <Activity aria-hidden="true" size={22} />
              <div>
                <strong>{banner?.title}</strong>
                <span>{banner?.body}</span>
              </div>
            </div>
            {segment?.sourceExercise && <p className="studio-coaching panel">Do {segment.exercise ? exercises[segment.exercise].toLowerCase() : 'the substitute'} while the instructor shows {exercises[segment.sourceExercise].toLowerCase()}.</p>}
            {preferences.style === 'technique' && coaching?.cue && !isRest && !replaying
              && <p className="studio-coaching panel">{coaching.cue}</p>}

            <dl className="studio-stats">
              <Stat
                label={isRest ? 'Recovery left' : timed ? 'Hold' : 'Reps'}
                value={isRest ? formatClock(restLeft) : `${state.count}`}
                unit={isRest ? '' : timed ? `of ${target}s` : `of ${target}`}
              />
              <Stat
                label="Tempo"
                value={state.tempo !== null ? (60 / state.tempo).toFixed(1) : '—'}
                unit={state.tempo !== null ? 's per rep' : preferences.tempo === null ? '' : `target ${preferences.tempo}s per rep`}
              />
              <Stat label="Playback" value={`${state.rate.toFixed(2)}×`} unit={cameraActive ? (state.adaptive ? 'adaptive' : 'fixed') : ''} />
              <Stat label="Elapsed" value={formatClock(state.elapsed)} unit="" />
            </dl>

            <div className="studio-progress">
              {!isRest && (
                <Meter label={timed ? 'Hold' : 'Reps'} value={target > 0 ? state.count / target : 0} />
              )}
              <Meter label="Workout" value={program.duration > 0 ? Math.min(1, state.elapsed / program.duration) : 0} />
            </div>

            <p className="studio-next">
              <span>Up next</span>
              {next ? `${segmentLabel(next)} · ${segmentDetail(next)}` : 'Last segment'}
            </p>
          </div>
          <p className="studio-keys">
            <kbd>Space</kbd> pause · <kbd>←</kbd> previous · <kbd>→</kbd> skip · <kbd>E</kbd> add rest
            {mode === 'manual' && <> · <kbd>R</kbd> count rep</>} · <kbd>Esc</kbd> exit
          </p>
          <div className="studio-extras">
            <VoiceControls onCommand={onVoice} />
            <WearableControl />
          </div>
        </>
      )}
      {(isCalibration || phoneActive) && <div className="studio-extras">
        {pairingEnabled ? pairing : <button className="studio-btn" type="button"
          onClick={() => setPairingEnabled(true)}>Pair a phone camera</button>}
        {isCalibration && phoneVisible && <button className="studio-btn studio-btn-primary" type="button"
          onClick={() => onStart('camera', true)}>Start with phone camera</button>}
      </div>}
    </section>
  )
}

/** Briefly names the segment after a command moved the video (seekId changes on every commanded seek). */
function useJumpNotice(state: SessionState | null, program: Program): string | null {
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const seen = useRef<number | null>(null)
  const seekId = state?.seekId ?? null
  const label = state ? segmentLabel(program.segments[state.index]) : ''

  useEffect(() => {
    if (seekId === null) {
      seen.current = null
      return
    }
    if (seen.current === null) {
      seen.current = seekId
      return
    }
    if (seekId === seen.current) return
    seen.current = seekId
    setNotice({ text: `Moved to ${label}` })
  }, [seekId, label])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 2500)
    return () => window.clearTimeout(timer)
  }, [notice])

  return notice?.text ?? null
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="studio-stat">
      <dt>{label}</dt>
      <dd>
        <span className="stat-number">{value}</span>
        {unit && <span className="stat-unit">{unit}</span>}
      </dd>
    </div>
  )
}

function Meter({ label, value }: { label: string; value: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className="studio-meter">
      <ProgressRing label={label} value={value} />
      <div className="studio-meter-head">
        <span>{label}</span>
        <span>{percent}%</span>
      </div>
    </div>
  )
}

function ControlButton({
  label,
  icon,
  onClick,
  disabled,
  primary,
  wide,
  pressed,
  shortcut,
  ariaLabel,
}: {
  label: string
  icon: ReactNode
  onClick: () => void
  disabled?: boolean
  primary?: boolean
  wide?: boolean
  pressed?: boolean
  shortcut?: string
  ariaLabel?: string
}) {
  const className = ['studio-btn', primary ? 'studio-btn-primary' : '', wide ? 'studio-btn-xl' : '', pressed ? 'is-pressed' : '']
    .filter(Boolean)
    .join(' ')
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      title={shortcut ? `Shortcut: ${shortcut}` : undefined}
    >
      <span aria-hidden="true" className="studio-btn-icon">{icon}</span>
      <span>{label}</span>
    </button>
  )
}
