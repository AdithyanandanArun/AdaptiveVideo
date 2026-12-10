import { createPoseDetector } from '../pose'
import type { PoseDetector } from '../pose'
import { exercises } from '../types'
import type { PoseFrame, Program, SegmentKind } from '../types'
import { groupFramesToProgram } from './grouping'

export {
  extractFrameFeatures,
  extractTimelineFeatures,
  isFrameUsable,
  smoothTimelineFeatures,
  VISIBILITY_THRESHOLD,
} from './features'
export type { FrameFeatures, Point2D } from './features'
export { classifyFeatureWindow, classifyFrames } from './classifier'
export type { ExerciseScores, FrameClassification, WindowClassification } from './classifier'
export { segmentRepetitions } from './reps'
export { groupFramesToProgram } from './grouping'
export type { GroupingOptions } from './grouping'

export interface AnalyzeVideoOptions {
  url: string
  title: string
  signal: AbortSignal
  onProgress: (fraction: number) => void
}

export interface AnalyzeVideoDependencies {
  createDetector: typeof createPoseDetector
}

const VALID_KINDS = new Set<SegmentKind>([
  'exercise',
  'rest',
  'demonstration',
  'transition',
  'unknown',
])

const MIN_PLAYBACK_RATE = 0.25
const MAX_PLAYBACK_RATE = 6
const FRAME_WAIT_MS = 120
const PLAYBACK_STALL_MS = 350
const METADATA_TIMEOUT_MS = 12_000
const SEEK_TIMEOUT_MS = 5_000
const TIME_EPSILON = 1e-3

function toAbortError(signal: AbortSignal): Error {
  const reason = signal.reason
  if (reason instanceof Error) return reason
  return new DOMException(typeof reason === 'string' && reason ? reason : 'Video analysis aborted', 'AbortError')
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw toAbortError(signal)
  }
}

// Short clips get 8 fps. Longer workouts use 5 fps, which still gives every rep several samples
// and gave the same sets and counts as 8 fps on the long benchmark while halving inference.
export function sampleStepFor(duration: number): number {
  return duration <= 120 ? 0.125 : 0.2
}

function computeSampleTimes(duration: number, from = 0): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return []
  const maxEnd = Math.max(0, duration - 0.03)
  const step = sampleStepFor(duration)
  const times: number[] = []
  for (let t = from; t <= maxEnd + 1e-6; t += step) {
    times.push(Math.min(maxEnd, Math.round(t * 1000) / 1000))
  }
  if (times.length === 0) {
    if (from === 0) times.push(0)
    else if (maxEnd - (from - step) > 0.06) times.push(Math.round(maxEnd * 1000) / 1000)
  } else if (maxEnd - times[times.length - 1] > 0.06) {
    times.push(Math.round(maxEnd * 1000) / 1000)
  }
  return times
}

function waitForNextFrame(video: HTMLVideoElement, signal: AbortSignal): Promise<number | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(toAbortError(signal))
      return
    }
    let handle: number | null = null
    const cleanup = () => {
      globalThis.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (handle !== null) video.cancelVideoFrameCallback?.(handle)
    }
    const onAbort = () => {
      cleanup()
      reject(toAbortError(signal))
    }
    const timer = globalThis.setTimeout(() => {
      cleanup()
      resolve(null)
    }, FRAME_WAIT_MS)
    signal.addEventListener('abort', onAbort, { once: true })
    handle = video.requestVideoFrameCallback((_now, metadata) => {
      handle = null
      cleanup()
      resolve(metadata.mediaTime)
    })
  })
}

async function tryPlay(video: HTMLVideoElement): Promise<boolean> {
  try {
    await video.play()
    return true
  } catch {
    return false
  }
}

/**
 * Plays the muted video and samples decoded frames as they arrive, which avoids a
 * keyframe re-decode per sample. Playback speed follows the measured inference cost so
 * samples stay close to the target spacing. Returns the time reached; the caller seeks
 * through whatever remains if playback could not continue.
 */
async function sampleByPlayback(
  video: HTMLVideoElement,
  detector: PoseDetector,
  duration: number,
  frames: PoseFrame[],
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<number> {
  if (typeof video.requestVideoFrameCallback !== 'function' || !document.body || document.hidden) return 0
  const step = sampleStepFor(duration)
  // Browsers only present frames for attached media, so keep the element in the page but unseen.
  video.style.cssText =
    'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1'
  document.body.appendChild(video)

  let lastSample = -Infinity
  let inferenceMs = 40
  let lastPresented = lastSample
  let lastFrameAt = performance.now()
  let recovered = false
  const recoverPlayback = async (): Promise<boolean> => {
    video.pause()
    if (recovered) return false
    recovered = true
    const recoveryTime = Math.min(Math.max(0, duration - 0.03), Number.isFinite(lastSample) ? lastSample + step : 0)
    if (recoveryTime <= lastSample || !(await seekToDecodedFrame(video, recoveryTime, signal)) || !isDecodedFrameReady(video)) return false
    const frame = await detector.detect(video, recoveryTime)
    throwIfAborted(signal)
    frames.push(frame)
    lastSample = recoveryTime
    onProgress(Math.min(0.99, recoveryTime / duration))
    if (!(await tryPlay(video))) return false
    lastPresented = recoveryTime
    lastFrameAt = performance.now()
    return true
  }
  if (isDecodedFrameReady(video)) {
    // The first inference compiles GPU shaders or warms up WASM, so run it before the clock starts.
    lastSample = video.currentTime
    frames.push(await detector.detect(video, lastSample))
    throwIfAborted(signal)
  }
  video.playbackRate = 1
  if (!(await tryPlay(video))) return Math.max(0, lastSample)
  lastPresented = lastSample
  lastFrameAt = performance.now()
  while (!video.ended) {
    throwIfAborted(signal)
    if (document.hidden) {
      // Background tabs often suspend frame callbacks. Return to the seek sampler,
      // which can still decode requested timestamps without waiting for visibility.
      break
    } else if (video.paused && !(await tryPlay(video))) {
      break
    }

    const time = await waitForNextFrame(video, signal)
    throwIfAborted(signal)
    if (time === null || !Number.isFinite(time) || time <= lastPresented) {
      if (performance.now() - lastFrameAt >= PLAYBACK_STALL_MS || video.error) {
        if (video.error || !(await recoverPlayback())) break
      }
      continue
    }
    lastPresented = time
    lastFrameAt = performance.now()
    // A single delayed frame should not force the entire tail into seek mode.
    // Fill the next planned timestamp and resume playback from there.
    if (Number.isFinite(lastSample) && time - lastSample > step * 2.5) {
      if (!(await recoverPlayback())) break
      continue
    }
    if (time - lastSample < step * 0.9 || !isDecodedFrameReady(video)) continue

    const started = performance.now()
    const frame = await detector.detect(video, Math.min(duration, time))
    throwIfAborted(signal)
    inferenceMs = 0.8 * inferenceMs + 0.2 * Math.max(1, performance.now() - started)
    frames.push(frame)
    lastSample = time
    recovered = false
    const rate = (step * 1000 * 0.55) / inferenceMs
    video.playbackRate = Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rate))
    lastFrameAt = performance.now()
    onProgress(Math.min(0.99, time / duration))
  }
  video.pause()
  return Math.max(0, lastSample)
}

function loadVideoForSampling(url: string, signal: AbortSignal): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal)

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'

    let settled = false
    const timer = globalThis.setTimeout(() => {
      cleanup()
      disposeVideoElement(video)
      reject(new Error('The video metadata did not load in time.'))
    }, METADATA_TIMEOUT_MS)

    const onAbort = () => {
      cleanup()
      disposeVideoElement(video)
      reject(toAbortError(signal))
    }

    const onError = () => {
      cleanup()
      disposeVideoElement(video)
      reject(new Error('This browser could not decode the video. Try an MP4 with H.264 encoding.'))
    }

    const tryResolve = () => {
      if (settled) return
      if (
        Number.isFinite(video.duration) &&
        video.duration > 0 &&
        video.readyState >= 1
      ) {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          settled = true
          cleanup()
          resolve(video)
        }
      }
    }

    const onLoadedMetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        cleanup()
        disposeVideoElement(video)
        reject(new Error('This file has no finite video duration.'))
        return
      }
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        tryResolve()
      } else {
        // Prompt browsers that stay at HAVE_METADATA to decode the first frame.
        try {
          video.currentTime = 0
        } catch {
          // Ignore seek failures while waiting for loadeddata.
        }
      }
    }

    const cleanup = () => {
      globalThis.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      video.removeEventListener('loadedmetadata', onLoadedMetadata)
      video.removeEventListener('loadeddata', tryResolve)
      video.removeEventListener('canplay', tryResolve)
      video.removeEventListener('seeked', tryResolve)
      video.removeEventListener('error', onError)
    }

    signal.addEventListener('abort', onAbort, { once: true })
    video.addEventListener('loadedmetadata', onLoadedMetadata)
    video.addEventListener('loadeddata', tryResolve)
    video.addEventListener('canplay', tryResolve)
    video.addEventListener('seeked', tryResolve)
    video.addEventListener('error', onError)

    video.src = url
    if (typeof video.load === 'function') {
      video.load()
    }
    tryResolve()
  })
}

function disposeVideoElement(video: HTMLVideoElement): void {
  try {
    video.pause()
  } catch {
    // Ignore pause failures on disposed elements.
  }
  video.remove?.()
  video.removeAttribute('src')
  try {
    video.load()
  } catch {
    // Ignore load failures during cleanup.
  }
}

function isDecodedFrameReady(video: HTMLVideoElement): boolean {
  return (
    video.readyState >= 2 &&
    Number.isFinite(video.videoWidth) &&
    Number.isFinite(video.videoHeight) &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  )
}

function seekToDecodedFrame(
  video: HTMLVideoElement,
  targetTime: number,
  signal: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(toAbortError(signal))
      return
    }

    if (!video.seeking && Math.abs(video.currentTime - targetTime) <= 0.002 && isDecodedFrameReady(video)) {
      resolve(true)
      return
    }

    let settled = false
    let timer = globalThis.setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      resolve(isTargetFrameReady())
    }, SEEK_TIMEOUT_MS)

    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(toAbortError(signal))
    }

    const onError = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('The video failed while seeking a frame.'))
    }

    const checkDecoded = () => {
      if (settled) return
      if (isTargetFrameReady()) {
        settled = true
        cleanup()
        resolve(true)
      }
    }

    const onSeeked = () => {
      if (settled) return
      if (isTargetFrameReady()) {
        settled = true
        cleanup()
        resolve(true)
        return
      }
      // Wait briefly for decoded pixel data if seeked fired before readyState >= 2.
      globalThis.clearTimeout(timer)
      timer = globalThis.setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        resolve(isTargetFrameReady())
      }, 100)
      video.addEventListener('loadeddata', checkDecoded)
      video.addEventListener('canplay', checkDecoded)
    }

    const isTargetFrameReady = () => !video.seeking &&
      Math.abs(video.currentTime - targetTime) <= 0.06 && isDecodedFrameReady(video)

    const cleanup = () => {
      globalThis.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('loadeddata', checkDecoded)
      video.removeEventListener('canplay', checkDecoded)
      video.removeEventListener('error', onError)
    }

    signal.addEventListener('abort', onAbort, { once: true })
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.currentTime = targetTime
  })
}

export async function analyzeVideo(
  options: AnalyzeVideoOptions,
  dependencies: AnalyzeVideoDependencies = { createDetector: createPoseDetector },
): Promise<Program> {
  const { url, title, signal, onProgress } = options
  throwIfAborted(signal)

  onProgress(0)

  let video: HTMLVideoElement | null = null
  let detector: PoseDetector | null = null
  const closeDetector = () => {
    const active = detector
    detector = null
    try {
      active?.close()
    } catch {
      // The detector may already have been disposed by its runtime.
    }
  }
  signal.addEventListener('abort', closeDetector, { once: true })

  try {
    video = await loadVideoForSampling(url, signal)
    throwIfAborted(signal)

    const duration = video.duration

    const createdDetector = await dependencies.createDetector()
    if (signal.aborted) {
      createdDetector.close()
      throw toAbortError(signal)
    }
    detector = createdDetector

    const frames: PoseFrame[] = []
    const reached = await sampleByPlayback(video, createdDetector, duration, frames, signal, onProgress)
    let decodedCount = frames.length

    const step = sampleStepFor(duration)
    const sampleTimes = computeSampleTimes(duration, frames.length ? reached + step : 0)
    let missedInARow = 0
    for (let i = 0; i < sampleTimes.length; i++) {
      throwIfAborted(signal)

      const targetTime = sampleTimes[i]
      const decoded = await seekToDecodedFrame(video, targetTime, signal)
      throwIfAborted(signal)

      if (decoded && isDecodedFrameReady(video)) {
        missedInARow = 0
        decodedCount++
        const sampleTime =
          Number.isFinite(video.currentTime) && video.currentTime >= 0
            ? Math.min(duration, video.currentTime)
            : targetTime
        const frame = await createdDetector.detect(video, sampleTime)
        throwIfAborted(signal)
        frames.push(frame)
      } else {
        if (++missedInARow === 3) throw new Error('Video decoding stalled. Try a shorter clip or an H.264 MP4.')
        frames.push({ time: targetTime, landmarks: [], aspectRatio: 1 })
      }

      onProgress(Math.min(1, targetTime / duration))
    }

    if (decodedCount === 0) {
      throw new Error('No video frames could be decoded for analysis.')
    }

    const program = groupFramesToProgram(frames, { title, duration })
    onProgress(1)
    return program
  } catch (error) {
    throwIfAborted(signal)
    throw error
  } finally {
    signal.removeEventListener('abort', closeDetector)
    closeDetector()
    if (video) {
      disposeVideoElement(video)
    }
  }
}

export function validateProgram(program: Program): string | null {
  if (!program || typeof program !== 'object') {
    return 'Workout program is missing.'
  }

  if (typeof program.title !== 'string' || program.title.trim().length === 0) {
    return 'Enter a workout title.'
  }

  if (!Number.isFinite(program.duration) || program.duration <= 0) {
    return 'Workout duration must be greater than zero.'
  }

  if (!Array.isArray(program.segments) || program.segments.length === 0) {
    return 'Add at least one segment to the workout.'
  }

  let hasExercise = false
  let prevEnd = 0

  for (let i = 0; i < program.segments.length; i++) {
    const seg = program.segments[i]
    if (!seg || typeof seg !== 'object') {
      return `Segment ${i + 1} is invalid.`
    }
    if (typeof seg.id !== 'string' || seg.id.trim().length === 0) {
      return `Segment ${i + 1} is missing an identifier.`
    }
    if (!VALID_KINDS.has(seg.kind)) {
      return `Segment ${i + 1} has an unsupported type.`
    }
    if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end)) {
      return `Segment ${i + 1} needs valid start and end times.`
    }
    if (seg.start < 0) {
      return `Segment ${i + 1} start time cannot be negative.`
    }
    if (seg.end <= seg.start) {
      return `Segment ${i + 1} end time must be after its start time.`
    }
    if (seg.end > program.duration + TIME_EPSILON) {
      return `Segment ${i + 1} extends past the video duration.`
    }
    if (i > 0 && seg.start < prevEnd - TIME_EPSILON) {
      return `Segment ${i + 1} overlaps the previous segment.`
    }
    prevEnd = seg.end

    if (!Number.isFinite(seg.confidence) || seg.confidence < 0 || seg.confidence > 1) {
      return `Segment ${i + 1} has an invalid confidence score.`
    }

    if (seg.kind === 'exercise') {
      hasExercise = true
      if (!seg.exercise || !Object.prototype.hasOwnProperty.call(exercises, seg.exercise)) {
        return `Choose a supported exercise for segment ${i + 1}.`
      }
      if (!Number.isInteger(seg.target) || seg.target < 1) {
        if (seg.target === 0 && seg.exercise !== 'plank') return `Set a repetition target for segment ${i + 1}.`
        return seg.exercise === 'plank'
          ? `Segment ${i + 1} hold target must be at least 1 second.`
          : `Segment ${i + 1} repetition target must be a whole number of at least 1.`
      }
    } else if (seg.kind === 'rest') {
      if (!Number.isInteger(seg.target) || seg.target < 1) {
        return `Recovery segment ${i + 1} must be at least 1 second.`
      }
    }

    if (!Array.isArray(seg.reps)) {
      return `Segment ${i + 1} repetitions list is invalid.`
    }
    for (const rep of seg.reps) {
      if (
        !rep ||
        !Number.isFinite(rep.start) ||
        !Number.isFinite(rep.bottom) ||
        !Number.isFinite(rep.end)
      ) {
        return `Segment ${i + 1} contains an invalid repetition timestamp.`
      }
      if (
        rep.start < seg.start - TIME_EPSILON ||
        rep.end > seg.end + TIME_EPSILON ||
        !(rep.start < rep.bottom && rep.bottom < rep.end)
      ) {
        return `Segment ${i + 1} repetitions must fall within its start and end times.`
      }
    }
  }

  if (!hasExercise) {
    return 'Label at least one exercise segment before continuing.'
  }

  return null
}
