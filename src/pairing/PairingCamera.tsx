import { useCallback, useEffect, useRef, useState } from 'react'
import { createWorkoutMovementTracker } from '../motion'
import type { MovementTracker } from '../motion'
import { useCamera } from '../pose/camera'
import { exercises } from '../types'
import type { Exercise, PoseFrame } from '../types'
import { parseFrame, parseMovement, parsePhoneEvent, pairingSocketUrl } from './protocol'
import type { PairingReason } from './protocol'
import './pairing.css'

export interface PairingCameraProps {
  token: string
}

type Link = 'connecting' | 'waiting' | 'tracking' | 'closed'

const reasons: Record<PairingReason, string> = {
  busy: 'The pairing service is busy. Try a new code on the laptop in a moment.',
  unavailable: 'This code expired or was already used. Scan a new code on the laptop.',
  invalid: 'The laptop connection was refused. Scan a new code on the laptop.',
  'rate-limited': 'The connection sent too many messages. Scan a new code on the laptop.',
}

// Phone side of the dual-device mode. Pose runs here; only movement state is sent to the laptop.
export function PairingCamera({ token }: PairingCameraProps) {
  const [link, setLink] = useState<Link>('connecting')
  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [notice, setNotice] = useState('')
  const [enabled, setEnabled] = useState(false)
  const socket = useRef<WebSocket | null>(null)
  const current = useRef<{ key: string; tracker: MovementTracker } | null>(null)

  // Reads the latest frame and forwards parsed movement only. parseMovement also strips any extra fields.
  const onPose = useCallback((frame: PoseFrame) => {
    const active = current.current
    const ws = socket.current
    if (!active || !ws || ws.readyState !== WebSocket.OPEN) return
    const movement = parseMovement(active.tracker.update(frame))
    if (movement) ws.send(JSON.stringify({ type: 'movement', key: active.key, movement }))
  }, [])

  const linked = link === 'waiting' || link === 'tracking'
  const camera = useCamera(enabled && linked, onPose)

  useEffect(() => {
    const ws = new WebSocket(pairingSocketUrl(window.location))
    socket.current = ws
    let done = false

    // Ends the link once. The camera is released because link becomes 'closed'.
    const finish = (text: string) => {
      if (done) return
      done = true
      current.current = null
      setNotice(text)
      setLink('closed')
      ws.close()
    }

    // The token is sent in the first frame, not the URL, so it is not logged by intermediaries.
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', token }))
    ws.onmessage = (event: MessageEvent) => {
      if (done) return
      const message = parsePhoneEvent(parseFrame(event.data))
      if (!message) return
      switch (message.type) {
        case 'status':
          if (message.state === 'paired') setLink('waiting')
          else finish('The laptop disconnected. Scan a new code to pair again.')
          break
        case 'target':
          // A fresh tracker needs a neutral pose before it counts, which is the recalibration on resume.
          current.current = message.exercise
            ? { key: message.key, tracker: createWorkoutMovementTracker(message.exercise) }
            : null
          setExercise(message.exercise)
          setLink(message.exercise ? 'tracking' : 'waiting')
          break
        case 'error':
          finish(reasons[message.reason])
          break
      }
    }
    ws.onclose = () => finish('The connection to the laptop ended. Scan a new code to pair again.')

    return () => {
      done = true
      current.current = null
      socket.current = null
      ws.close()
    }
  }, [token])

  const status = link === 'closed' ? notice
    : link === 'connecting' ? 'Connecting to your laptop…'
      : !enabled ? 'Connected. Enable the phone camera to check your position.'
      : link === 'waiting' ? 'Connected. Continue the workout on your laptop.'
        : `Tracking ${exercise ? exercises[exercise] : ''}. Keep your full body in view.`

  return (
    <main className="pairing-camera" aria-labelledby="pairing-camera-title">
      <h1 id="pairing-camera-title">Phone camera</h1>
      <p className="pairing-status" role="status" aria-live="polite">{status}</p>
      {linked && <div className="pairing-actions">
        {!enabled && <button className="button button-primary" type="button" onClick={() => setEnabled(true)}>Enable phone camera</button>}
        <button className="button button-quiet" type="button" onClick={() => {
          setEnabled(false)
          socket.current?.close()
        }}>Disconnect phone camera</button>
      </div>}
      <div className="pairing-stage" hidden={!enabled || !linked}>
        <video ref={camera.videoRef} className="pairing-video" muted playsInline aria-hidden="true" />
        <canvas ref={camera.canvasRef} className="pairing-overlay" aria-hidden="true" />
      </div>
      {link !== 'closed' && camera.error && <div className="pairing-error" role="alert">
        <p>{camera.error}</p>
        <button className="button button-quiet" type="button" onClick={camera.retry}>Try camera again</button>
      </div>}
    </main>
  )
}
