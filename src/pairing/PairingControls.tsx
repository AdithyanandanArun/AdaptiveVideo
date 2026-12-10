import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Exercise, Movement } from '../types'
import { PAIRING_HASH_PREFIX, parseDesktopEvent, parseFrame, pairingSocketUrl } from './protocol'
import type { PairingReason } from './protocol'
import './pairing.css'

export interface PairingControlsProps {
  exercise: Exercise | undefined
  onMovement: (movement: Movement | null) => void
  // Must change whenever the segment or exercise changes; movement carrying an older key is dropped.
  targetKey: string
  // True when the display needs a pose check or workout movement.
  active: boolean
}

type Phase = 'connecting' | 'waiting' | 'paired' | 'closed'

const STALE_MS = 1000 // no movement for this long means the phone stopped reporting

const reasons: Record<PairingReason, string> = {
  busy: 'The pairing service is busy. Try a new code in a moment.',
  unavailable: 'This code expired or was already used. Create a new code.',
  invalid: 'The phone connection was refused. Create a new code.',
  'rate-limited': 'The phone connection sent too many messages. Create a new code.',
}

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)

// Desktop side of the dual-device mode. Only movement state arrives here; camera frames stay on the phone.
export function PairingControls({ exercise, onMovement, targetKey, active }: PairingControlsProps) {
  const [generation, setGeneration] = useState(0)
  const [phase, setPhase] = useState<Phase>('connecting')
  const [token, setToken] = useState<string>()
  const [qr, setQr] = useState<{ url: string; dataUrl: string }>()
  const [notice, setNotice] = useState('')
  const phoneUrl = token ? `${location.origin}${location.pathname}${PAIRING_HASH_PREFIX}${token}` : undefined
  const socket = useRef<WebSocket | null>(null)
  const emit = useRef(onMovement)
  const target = useRef({ key: targetKey, exercise, active })
  const live = useRef(false)
  const lastAt = useRef(0)
  // Only sends null after a non-null movement, so the parent is not notified on every render.
  const publish = useCallback((movement: Movement | null) => {
    if (movement) {
      live.current = true
      lastAt.current = performance.now()
    } else if (!live.current) {
      return
    } else {
      live.current = false
    }
    emit.current(movement)
  }, [])

  useLayoutEffect(() => {
    emit.current = onMovement
    target.current = { key: targetKey, exercise, active }
  }, [onMovement, targetKey, exercise, active])

  // Invalidate the previous target as soon as its replacement is committed.
  useLayoutEffect(() => {
    publish(null)
  }, [targetKey, exercise, active, publish])

  useEffect(() => {
    const ws = new WebSocket(pairingSocketUrl(window.location))
    socket.current = ws
    let done = false

    // Marks the connection done first, so the close event that follows cannot replace the reason.
    const fail = (text: string) => {
      done = true
      ws.close()
      setPhase('closed')
      setToken(undefined)
      setNotice(text)
      publish(null)
    }

    ws.onopen = () => ws.send(JSON.stringify({ type: 'create' }))
    ws.onmessage = (event: MessageEvent) => {
      if (done) return
      const message = parseDesktopEvent(parseFrame(event.data))
      if (!message) return
      switch (message.type) {
        case 'code':
          setToken(message.token)
          setPhase('waiting')
          break
        case 'status':
          if (message.state === 'paired') setPhase('paired')
          else if (message.state === 'expired') fail('This code expired. Create a new code.')
          else fail('The phone disconnected. Create a new code to pair again.')
          break
        case 'movement': {
          const current = target.current
          if (current.active && message.key === current.key) publish(message.movement)
          break
        }
        case 'error':
          fail(reasons[message.reason])
          break
      }
    }
    ws.onclose = () => {
      if (!done) fail('The pairing connection ended. Create a new code.')
    }
    ws.onerror = () => {
      if (!done) fail('Could not reach the phone camera relay. Use this device’s camera or count manually.')
    }

    return () => {
      done = true
      socket.current = null
      ws.close()
      publish(null)
    }
  }, [generation, publish])

  // Sent once paired. Inactive targets carry no exercise, so the phone drops its tracker.
  useEffect(() => {
    if (phase !== 'paired') return
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'target',
        key: targetKey,
        exercise: active && exercise ? exercise : null,
      }))
    }
    publish(null)
  }, [phase, targetKey, exercise, active, publish])

  useEffect(() => {
    if (phase !== 'paired') return
    const timer = window.setInterval(() => {
      if (live.current && performance.now() - lastAt.current > STALE_MS) publish(null)
    }, 250)
    return () => window.clearInterval(timer)
  }, [phase, publish])

  useEffect(() => {
    if (!phoneUrl) {
      return
    }
    let cancelled = false
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(phoneUrl, { errorCorrectionLevel: 'M', margin: 2, width: 240 }))
      .then((dataUrl: string) => {
        if (!cancelled) setQr({ url: phoneUrl, dataUrl })
      })
      .catch(() => {
        if (!cancelled) setNotice('The QR code could not be drawn. Open the phone camera link instead.')
      })
    return () => {
      cancelled = true
    }
  }, [phoneUrl])

  const description = {
    connecting: 'Creating a one-use code.',
    waiting: 'Scan this code with your phone on the same network. The code expires in two minutes and works once.',
    paired: 'Phone connected. Enable its camera and step into view.',
    closed: 'The phone camera is not connected.',
  }[phase]

  return (
    <section className="pairing panel" aria-labelledby="pairing-title">
      <div className="pairing-copy">
        <h3 id="pairing-title">Use your phone camera</h3>
        <p>{description}</p>
        <p>The phone sends movement data and keeps camera frames on the device.</p>
        {isLocalHost() && <p role="note">For a phone on your network, open the app at this computer’s HTTPS network address to generate a reachable QR code.</p>}
        {phase === 'waiting' && phoneUrl && <a href={phoneUrl} target="_blank" rel="noreferrer">Open phone camera link</a>}
      </div>
      {phase === 'waiting' && phoneUrl && qr?.url === phoneUrl && (
        <img className="pairing-qr" src={qr.dataUrl} width={240} height={240} alt="QR code that opens the phone camera page" />
      )}
      {phase === 'closed' && (
        <button className="button button-primary" type="button" onClick={() => {
          setPhase('connecting')
          setToken(undefined)
          setNotice('')
          setGeneration(n => n + 1)
        }}>
          New code
        </button>
      )}
      <p className="pairing-status" role="status" aria-live="polite">{notice}</p>
    </section>
  )
}
