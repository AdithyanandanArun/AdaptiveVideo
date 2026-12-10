import { useCallback, useEffect, useRef, useState } from 'react'
import { createWorkoutMovementTracker, hasUsablePose } from './motion'
import { POSE_MAX_AGE_MS, useCamera } from './pose/camera'
import { clearSkeleton } from './pose/skeleton'
import { assessPose } from './coaching'
import { CameraOrientationTracker, defaultCameraOrientation, type CameraOrientation } from './pose/framing'
import type { WorkoutPreferences } from './personalize'
import { createSession } from './session'
import type { SessionEvent, SessionState } from './session'
import { demoMovement } from './demo'
import type { Exercise, Movement, PoseFrame, Program, SessionReport } from './types'

const VIDEO_END_TOLERANCE = 0.15

function timelineExceedsVideo(program: Program | undefined, video: HTMLVideoElement | null) {
  return Boolean(video && Number.isFinite(video.duration) &&
    program?.segments.some(segment => segment.end > video.duration + VIDEO_END_TOLERANCE))
}

const timelineError = 'The workout timeline extends past the instructor video. Review the segment end times.'

export function useWorkout(program: Program | undefined, open: boolean, preferences: WorkoutPreferences) {
  const [state, setState] = useState<SessionState | null>(null)
  const [mode, setMode] = useState<SessionReport['mode']>('camera')
  const [visible, setVisible] = useState(false)
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [mediaError, setMediaError] = useState('')
  const [report, setReport] = useState<SessionReport | null>(null)
  const [coaching, setCoaching] = useState<ReturnType<typeof assessPose> | null>(null)
  const [phoneActive, setPhoneActive] = useState(false)
  const [phoneVisible, setPhoneVisible] = useState(false)
  const [cameraOrientation, setCameraOrientation] = useState<CameraOrientation>()
  const videoRef = useRef<HTMLVideoElement>(null)
  const engine = useRef<ReturnType<typeof createSession> | null>(null)
  const activity = useRef<{ index: number; time: number; lastTick: number } | null>(null)
  const motion = useRef<{
    index: number
    tracker: ReturnType<typeof createWorkoutMovementTracker>
    offset: number
  } | null>(null)
  const pose = useRef<{ at: number; usable: boolean; movement?: Movement }>({
    at: -Infinity, usable: false,
  })
  const appliedSeek = useRef(-1)
  const phone = useRef<{ at: number; movement: Movement } | null>(null)
  const orientation = useRef<CameraOrientationTracker | null>(null)
  const firstExercise = program?.segments.find(segment => segment.kind === 'exercise')?.exercise

  const resetOrientation = useCallback((exercise?: Exercise) => {
    const framing = defaultCameraOrientation(exercise)
    if (orientation.current) orientation.current.reset(framing)
    else orientation.current = new CameraOrientationTracker(framing)
    setCameraOrientation(framing)
  }, [])

  const receivePhoneMovement = useCallback((movement: Movement | null) => {
    phone.current = movement ? { at: performance.now(), movement } : null
    setPhoneVisible(Boolean(movement?.tracked && movement.confidence >= 0.5))
  }, [])

  const onPose = useCallback((frame: PoseFrame) => {
    const at = frame.time * 1000
    if (performance.now() - at > POSE_MAX_AGE_MS) return
    const usable = hasUsablePose(frame)
    const current = engine.current?.getState()
    const exercise = current ? program?.segments[current.index]?.exercise : firstExercise
    const framing = orientation.current ??= new CameraOrientationTracker(defaultCameraOrientation(exercise))
    const previousFraming = framing.value
    const nextFraming = framing.update(frame)
    if (nextFraming !== previousFraming) setCameraOrientation(nextFraming)
    setVisible(usable)
    pose.current = { at, usable }
    const coachingNext = assessPose(frame, exercise)
    setCoaching(previous => previous?.framing === coachingNext.framing && previous.angle === coachingNext.angle
      && previous.cue === coachingNext.cue && previous.ready === coachingNext.ready ? previous : coachingNext)
    if (!current || !program) return
    if (!exercise) return

    if (current.status !== 'active' || current.replaying) {
      motion.current = null
      pose.current.movement = {
        tracked: usable, confidence: usable ? 1 : 0, reps: current.count, phase: null, hold: false,
      }
      return
    }

    if (motion.current?.index !== current.index) {
      motion.current = {
        index: current.index,
        tracker: createWorkoutMovementTracker(exercise),
        offset: exercise === 'plank' ? 0 : current.count,
      }
    }

    const movement = motion.current.tracker.update(frame)
    pose.current.movement = { ...movement, reps: movement.reps + motion.current.offset }
  }, [firstExercise, program])

  const camera = useCamera(open && cameraEnabled, onPose)

  const syncMedia = useCallback((fromGesture = false) => {
    const video = videoRef.current
    const session = engine.current
    if (!video) return
    if (!session) {
      video.pause()
      return
    }

    const current = session.getState()
    const hasMetadata = video.readyState >= HTMLMediaElement.HAVE_METADATA
    if (hasMetadata && current.seekTo != null && appliedSeek.current !== current.seekId) {
      video.currentTime = Math.max(0, Math.min(current.seekTo, video.duration))
      appliedSeek.current = current.seekId
    }
    video.playbackRate = current.rate
    if (!current.playing) {
      video.pause()
      return
    }
    if (!video.paused || video.ended || (!fromGesture && (!hasMetadata || video.seeking))) return

    void video.play().catch((error: unknown) => {
      if (session !== engine.current || !session.getState().playing) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      motion.current = null
      pose.current.movement = undefined
      setMediaError('Playback was interrupted. Press resume to try again.')
      setState(session.dispatch({ type: 'pause', now: Date.now() }))
    })
  }, [])

  const dispatch = useCallback((event: SessionEvent) => {
    if (!engine.current) return
    const old = engine.current.getState()
    if (old.status === 'complete') return
    const next = engine.current.dispatch(event)
    const nextExercise = program?.segments[next.index]?.exercise
    if (next.index !== old.index && nextExercise) resetOrientation(nextExercise)
    if (next.index !== old.index || next.status !== old.status || next.replaying !== old.replaying) {
      phone.current = null
    }
    if (next.index !== old.index || next.replaying !== old.replaying || (old.status === 'active' && next.status !== 'active')) {
      motion.current = null
      pose.current.movement = undefined
    }
    if (event.type === 'resume') setMediaError('')
    setState(next)
    syncMedia(event.type === 'resume')
    if (next.status === 'complete') {
      setCameraEnabled(false)
      setReport(engine.current.report(event.now))
    }
  }, [program, resetOrientation, syncMedia])

  const reset = useCallback(() => {
    engine.current = null
    videoRef.current?.pause()
    appliedSeek.current = -1
    activity.current = null
    motion.current = null
    pose.current = { at: -Infinity, usable: false }
    orientation.current = null
    setCameraOrientation(undefined)
    setState(null)
    setVisible(false)
    setCoaching(null)
    setPhoneActive(false)
    receivePhoneMovement(null)
    setCameraEnabled(false)
    setMediaError('')
    setReport(null)
    setMode('camera')
  }, [receivePhoneMovement])

  function start(nextMode: SessionReport['mode'], usePhone = false) {
    if (!program) return
    if (timelineExceedsVideo(program, videoRef.current)) {
      setMediaError(timelineError)
      return
    }
    if (usePhone && (!phone.current?.movement.tracked || phone.current.movement.confidence < 0.5
      || performance.now() - phone.current.at > POSE_MAX_AGE_MS)) {
      receivePhoneMovement(null)
      return
    }
    if (nextMode === 'camera' && !usePhone &&
      (camera.status !== 'ready' || !pose.current.usable || performance.now() - pose.current.at > POSE_MAX_AGE_MS)) {
      setVisible(false)
      return
    }
    setMode(nextMode)
    setPhoneActive(usePhone)
    setCameraEnabled(nextMode === 'camera' && !usePhone)
    setMediaError('')
    const now = Date.now()
    engine.current = createSession(program, {
      mode: nextMode,
      adaptive: nextMode !== 'manual',
      preferredTempo: preferences.tempo,
      technique: preferences.style === 'technique',
      now,
    })
    const first = engine.current.getState()
    resetOrientation(program.segments[first.index]?.exercise ?? firstExercise)
    activity.current = { index: first.index, time: 0, lastTick: now }
    motion.current = null
    pose.current.movement = undefined
    appliedSeek.current = -1
    if (videoRef.current) videoRef.current.muted = nextMode === 'demo'
    syncMedia(nextMode !== 'demo')
    setState(first)
  }

  useEffect(() => {
    if (!open) return
    const video = videoRef.current
    if (!video) return

    const update = () => {
      if (timelineExceedsVideo(program, video)) {
        const status = engine.current?.getState().status
        if (status && status !== 'paused') dispatch({ type: 'pause', now: Date.now() })
        setMediaError(timelineError)
        return
      }
      syncMedia()
    }
    const failed = () => {
      dispatch({ type: 'pause', now: Date.now() })
      setMediaError('The instructor video could not be played by this browser.')
    }
    update()
    video.addEventListener('loadedmetadata', update)
    video.addEventListener('canplay', update)
    video.addEventListener('seeked', update)
    video.addEventListener('error', failed)
    return () => {
      video.pause()
      video.removeEventListener('loadedmetadata', update)
      video.removeEventListener('canplay', update)
      video.removeEventListener('seeked', update)
      video.removeEventListener('error', failed)
    }
  }, [dispatch, open, program, syncMedia])

  useEffect(() => {
    if (!open) return
    const video = videoRef.current
    if (!video) return

    const tick = () => {
      if (phone.current && performance.now() - phone.current.at > POSE_MAX_AGE_MS) receivePhoneMovement(null)
      if (pose.current.at !== -Infinity && performance.now() - pose.current.at > POSE_MAX_AGE_MS) {
        pose.current = { at: -Infinity, usable: false }
        motion.current = null
        setVisible(false)
        setCoaching(null)
        if (camera.canvasRef.current) clearSkeleton(camera.canvasRef.current)
      }
      const active = engine.current?.getState()
      if (!active || active.status === 'complete') return
      const now = Date.now()
      let movement: Movement | undefined
      if (mode === 'demo') {
        const last = activity.current
        if (!last || last.index !== active.index) activity.current = { index: active.index, time: 0, lastTick: now }
        else {
          // Keep moving while the instructor waits for the next rep.
          if (active.status === 'active' && !active.replaying && !video.seeking && (!active.playing || !video.paused)) {
            last.time += Math.min(Math.max(0, (now - last.lastTick) / 1000), 0.15)
          }
          last.lastTick = now
        }
        movement = demoMovement(activity.current?.time ?? 0)
      } else if (mode === 'camera') {
        movement = phoneActive ? phone.current?.movement : pose.current.movement
      }
      const videoTime = !video.seeking && video.ended && program
        ? Math.max(video.currentTime, Math.min(video.currentTime + VIDEO_END_TOLERANCE, program.duration))
        : video.currentTime
      const seeking = video.seeking || (active.seekTo !== null && active.seekId !== appliedSeek.current)
      dispatch({ type: 'tick', now, videoTime, seeking, movement })
    }

    const onVisibility = () => {
      const status = engine.current?.getState().status
      if (document.hidden && (status === 'active' || status === 'recovery')) {
        dispatch({ type: 'pause', now: Date.now() })
      }
    }

    const timer = window.setInterval(tick, 80)
    video.addEventListener('ended', tick)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      video.removeEventListener('ended', tick)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [camera.canvasRef, dispatch, mode, open, phoneActive, program, receivePhoneMovement])

  return {
    camera, cameraOrientation, coaching, dispatch, mediaError, mode, phoneActive, phoneVisible, receivePhoneMovement,
    report, reset, start, state, videoRef, visible,
    requestCamera() {
      pose.current = { at: -Infinity, usable: false }
      const current = engine.current?.getState()
      const exercise = current ? program?.segments[current.index]?.exercise : firstExercise
      if (exercise || !orientation.current) resetOrientation(exercise)
      motion.current = null
      setVisible(false)
      setCoaching(null)
      if (cameraEnabled) camera.retry()
      else setCameraEnabled(true)
    },
  }
}
