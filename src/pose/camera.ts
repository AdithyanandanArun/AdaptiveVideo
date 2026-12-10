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
    let rafId = 0
    let inFlight = false
    let lastDetectAt = 0

    const isStale = () => cancelled || runRef.current !== runId

    const dispose = () => {
      cancelled = true
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.onended = null
          track.stop()
        }
        stream = null
      }
      const video = videoRef.current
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

        const streamPromise = requestCameraStream()
        const detectorPromise = createPoseDetector().then(
          (created) => ({ ok: true as const, detector: created }),
          (detErr: unknown) => ({ ok: false as const, error: detErr }),
        )

        // Guarantee detector disposal if startup errors or cancels before detectorPromise resolves.
        void detectorPromise.then((res) => {
          if (isStale() && res.ok) {
            res.detector.close()
          }
        })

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

        const video = videoRef.current
        if (video) {
          video.srcObject = acquiredStream
          video.muted = true
          video.playsInline = true
          try {
            await Promise.resolve(video.play())
          } catch (playErr) {
            if (isStale()) return
            if (playErr instanceof DOMException && playErr.name === 'AbortError') {
              return
            }
            throw playErr
          }
        }

        if (isStale()) return

        const detectorResult = await detectorPromise
        if (isStale()) {
          return
        }
        if (!detectorResult.ok) {
          throw detectorResult.error
        }
        detector = detectorResult.detector

        setStatus('ready')
        setError('')

        const tick = () => {
          if (isStale()) return
          rafId = requestAnimationFrame(tick)

          const currentVideo = videoRef.current
          if (currentVideo && stream && currentVideo.srcObject !== stream) {
            currentVideo.srcObject = stream
            currentVideo.muted = true
            currentVideo.playsInline = true
            void Promise.resolve(currentVideo.play()).catch(() => {})
          }
          if (
            inFlight ||
            !detector ||
            !currentVideo ||
            currentVideo.readyState < 2 ||
            currentVideo.videoWidth <= 0 ||
            currentVideo.videoHeight <= 0 ||
            currentVideo.paused ||
            currentVideo.ended
          ) {
            return
          }

          const now = performance.now()
          if (now - lastDetectAt < 50) return
          lastDetectAt = now
          inFlight = true

          const activeDetector = detector
          void activeDetector
            .detect(currentVideo, now / 1000)
            .then((frame) => {
              if (isStale()) return
              onPoseRef.current(frame)
              if (canvasRef.current) {
                drawSkeleton(canvasRef.current, frame)
              }
            })
            .catch(() => {
              // Ignore transient frame errors; cleanup is guarded by isStale().
            })
            .finally(() => {
              inFlight = false
            })
        }

        rafId = requestAnimationFrame(tick)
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
