import { Maximize, Pause, Play, Volume2, VolumeX } from './ink-icons'
import { useEffect, useState, type CSSProperties, type RefObject } from 'react'
import { formatTime } from '../demo'

export function VideoTransport({ video, duration }: { video: RefObject<HTMLVideoElement | null>; duration: number }) {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const player = video.current
    if (!player) return
    const sync = () => {
      setTime(player.currentTime)
      setPlaying(!player.paused && !player.ended)
      setMuted(player.muted)
    }
    const events = ['timeupdate', 'loadedmetadata', 'seeked', 'play', 'pause', 'ended', 'volumechange']
    const syncFullscreen = () => setFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === player.parentElement))
    sync()
    document.addEventListener('fullscreenchange', syncFullscreen)
    events.forEach(event => player.addEventListener(event, sync))
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen)
      events.forEach(event => player.removeEventListener(event, sync))
    }
  }, [video])

  async function togglePlayback() {
    const player = video.current
    if (!player) return
    setMessage('')
    if (!player.paused) player.pause()
    else await player.play().catch(() => setMessage('The preview could not play. Try again.'))
  }

  const current = Math.min(duration, time)
  return <div className="video-transport" role="group" aria-label="Instructor preview controls">
    <button className="button button-quiet icon-button" type="button" aria-label={playing ? 'Pause preview' : 'Play preview'}
      onClick={() => void togglePlayback()}>
      {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
    </button>
    <input type="range" min={0} max={duration} step={0.01} value={current} aria-label="Preview position"
      aria-valuetext={`${formatTime(current)} of ${formatTime(duration)}`}
      style={{ '--played': `${duration > 0 ? current / duration * 100 : 0}%` } as CSSProperties}
      onChange={event => {
        const player = video.current
        if (!player) return
        const next = event.currentTarget.valueAsNumber
        // oxlint-disable-next-line react/immutability -- Seeking writes to the browser's media element, not React state.
        player.currentTime = next
        setTime(next)
      }} />
    <span className="transport-time" aria-hidden="true">{formatTime(current)} / {formatTime(duration)}</span>
    <button className="button button-quiet icon-button" type="button" aria-label={muted ? 'Unmute preview' : 'Mute preview'}
      onClick={() => {
        const player = video.current
        // oxlint-disable-next-line react/immutability -- Muting uses the browser's media element API.
        if (player) player.muted = !player.muted
      }}>
      {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
    </button>
    {typeof document !== 'undefined' && document.fullscreenEnabled && <button className="button button-quiet icon-button"
      type="button" aria-label={fullscreen ? 'Exit fullscreen preview' : 'Fullscreen preview'}
      onClick={() => {
        const action = fullscreen ? document.exitFullscreen() : video.current?.parentElement?.requestFullscreen()
        void action?.catch(() => setMessage('Fullscreen is unavailable for this video.'))
      }}>
      <Maximize size={16} aria-hidden="true" />
    </button>}
    {message && <span className="transport-message" role="status">{message}</span>}
  </div>
}
