import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPoseDetector } from './index'
import type { PoseDetector } from './index'
import { clearSkeleton, drawSkeleton } from './skeleton'
import type { PoseFrame } from '../types'

export type CameraStatus = 'off' | 'starting' | 'ready' | 'error'

export interface CameraState {
  videoRef: RefObject<HTMLVideoElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  status: CameraStatus
  error: string
  retry: () => void
}

const POSE_INTERVAL_MS = 50
export const POSE_MAX_AGE_MS = 650

function watchCameraFrames(video: HTMLVideoElement, onFrame: (mediaTime: number) => void): () => void {
  if (typeof video.requestVideoFrameCallback === 'function' && typeof video.cancelVideoFrameCallback === 'function') {
    const tick: VideoFrameRequestCallback = (_now, frame) => {
      handle = video.requestVideoFrameCallback(tick)
      onFrame(frame.mediaTime)
    }
    let handle = video.requestVideoFrameCallback(tick)
    return () => video.cancelVideoFrameCallback(handle)
  }

  const tick = () => {
    handle = requestAnimationFrame(tick)
    onFrame(video.currentTime)
  }
  let handle = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(handle)
}

async function requestCameraStream(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    })
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')
    ) {
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    }
    throw err
  }
}

function formatCameraError(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Camera permission was denied. Allow access and retry, or use Manual or Demo mode.'
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'No camera was found on this device.'
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Camera is already in use by another application.'
      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return 'Camera settings are not supported on this device.'
      case 'SecurityError':
        return 'Camera access requires HTTPS or localhost.'
      case 'AbortError':
        return 'Camera startup was interrupted.'
    }
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return 'Could not start camera.'
}

export function useCamera(enabled: boolean, onPose: (frame: PoseFrame) => void): CameraState {
  const [status, setStatus] = useState<CameraStatus>('off')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const onPoseRef = useRef(onPose)
  useLayoutEffect(() => {
    onPoseRef.current = onPose
  }, [onPose])
  const runRef = useRef(0)

  const retry = useCallback(() => {
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    const runId = ++runRef.current
    let cancelled = false
    let stream: MediaStream | null = null
    let detector: PoseDetector | null = null
    let stopSampling: (() => void) | undefined
    const video = videoRef.current

    const isStale = () => cancelled || runRef.current !== runId

    const dispose = () => {
      cancelled = true
      stopSampling?.()
      stopSampling = undefined
      if (stream) {
        for (const track of stream.getTracks()) {
          track.onended = null
          track.stop()
        }
        stream = null
      }
      if (video) {
        video.pause()
        video.srcObject = null
      }
      if (detector) {
        detector.close()
        detector = null
      }
      if (canvasRef.current) {
        clearSkeleton(canvasRef.current)
      }
    }

    if (!enabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- Stream shutdown and its status are synchronized here.
      setStatus('off')
      setError('')
      return dispose
    }

    // oxlint-disable-next-line react/set-state-in-effect -- This effect starts the camera acquisition.
    setStatus('starting')
    setError('')

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is not supported in this browser or requires HTTPS.')
        }
        if (!video) throw new Error('The camera preview is unavailable. Retry or count manually.')

        const streamPromise = requestCameraStream()
        const detectorPromise = createPoseDetector().then(
          (created) => {
            // Permission can still be pending when the detector finishes loading.
            if (isStale()) created.close()
            else detector = created
            return { ok: true as const }
          },
          (detErr: unknown) => ({ ok: false as const, error: detErr }),
        )

        const acquiredStream = await streamPromise
        if (isStale()) {
          for (const track of acquiredStream.getTracks()) {
            track.stop()
          }
          return
        }
        stream = acquiredStream

        for (const track of acquiredStream.getVideoTracks()) {
          track.onended = () => {
            if (isStale()) return
            dispose()
            setStatus('error')
            setError('Camera stream ended. Check your camera connection and retry.')
          }
        }

        video.srcObject = acquiredStream
        video.muted = true
        video.playsInline = true
        await video.play()

        if (isStale()) return

        const detectorResult = await detectorPromise
        if (isStale()) {
          return
        }
        if (!detectorResult.ok) {
          throw detectorResult.error
        }

        setStatus('ready')
        setError('')

        let inFlight = false
        let lastMediaTime = -1
        let nextDetectAt = 0
        let lastFrame: PoseFrame | undefined
        const redrawOverlay = () => {
          const canvas = canvasRef.current
          if (!canvas || isStale() || document.hidden) return
          const videoAspect = video.videoWidth / video.videoHeight
          if (lastFrame && performance.now() - lastFrame.time * 1000 <= POSE_MAX_AGE_MS &&
            Math.abs(videoAspect - lastFrame.aspectRatio) < 0.01) {
            drawSkeleton(canvas, lastFrame)
          } else {
            clearSkeleton(canvas)
          }
        }
        const sample = (mediaTime: number) => {
          if (isStale() || document.hidden || inFlight || !detector || mediaTime === lastMediaTime ||
            video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.paused || video.ended) return
          const now = performance.now()
          if (now < nextDetectAt) return
          // Carry the sampling deadline forward so a 24 or 30 FPS feed doesn't lose every other frame.
          nextDetectAt = Math.max(nextDetectAt + POSE_INTERVAL_MS, now + POSE_INTERVAL_MS / 2)
          lastMediaTime = mediaTime
          inFlight = true

          void detector
            .detect(video, now / 1000)
            .then((frame) => {
              if (isStale() || document.hidden || performance.now() - now > POSE_MAX_AGE_MS) return
              lastFrame = frame
              onPoseRef.current(frame)
              redrawOverlay()
            })
            .catch(() => {
              // Ignore transient frame errors; cleanup is guarded by isStale().
            })
            .finally(() => {
              inFlight = false
            })
        }

        let stopFrames: (() => void) | undefined
        const syncVisibility = () => {
          stopFrames?.()
          stopFrames = document.hidden ? undefined : watchCameraFrames(video, sample)
        }
        // Reproject the last pose when the pane changes shape, even between video frames.
        const overlay = canvasRef.current
        const resizeObserver = overlay && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(redrawOverlay) : undefined
        if (overlay) resizeObserver?.observe(overlay)
        video.addEventListener('resize', redrawOverlay)
        document.addEventListener('visibilitychange', syncVisibility)
        stopSampling = () => {
          resizeObserver?.disconnect()
          video.removeEventListener('resize', redrawOverlay)
          document.removeEventListener('visibilitychange', syncVisibility)
          stopFrames?.()
        }
        syncVisibility()
      } catch (err) {
        if (isStale()) return
        dispose()
        setStatus('error')
        setError(formatCameraError(err))
      }
    }

    void start()

    return dispose
  }, [enabled, attempt])

  return { videoRef, canvasRef, status, error, retry }
}
