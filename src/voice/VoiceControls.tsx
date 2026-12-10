import { useEffect, useRef, useState } from 'react'
import { voicePhrases, type VoiceCommand } from './commands'
import { browserRecognizer, createVoiceListener, type VoiceListener, type VoiceState } from './recognizer'
import './voice.css'

const privacyNote = 'Off by default. While on, your browser listens through the microphone. Browser speech recognition may send that audio to the browser vendor’s speech service, which can depend on an external service. AdaptiveVideo itself does not record, store, or upload audio. Manual controls stay available.'

const initialState = (): VoiceState => browserRecognizer()
  ? { status: 'off', message: 'Voice commands are off. The microphone is not in use.' }
  : { status: 'unsupported', message: 'Voice commands need a browser with speech recognition. Use the on-screen controls.' }

export function VoiceControls({ onCommand }: { onCommand: (command: VoiceCommand) => void }) {
  const [state, setState] = useState<VoiceState>(initialState)
  const listener = useRef<VoiceListener | null>(null)
  const commandRef = useRef(onCommand)
  commandRef.current = onCommand

  // The listener exists only while mounted; it is created by the user's first click, not here.
  useEffect(() => {
    const create = browserRecognizer()
    const created = createVoiceListener({
      create: () => (create ? create() : null),
      lang: typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('en') ? navigator.language : 'en-US',
      onCommand: command => commandRef.current(command),
      onState: setState,
    })
    listener.current = created
    return () => {
      created.dispose()
      listener.current = null
    }
  }, [])

  const on = state.status === 'listening' || state.status === 'starting'
  const unsupported = state.status === 'unsupported'
  const phrases = (Object.keys(voicePhrases) as VoiceCommand[]).map(command => voicePhrases[command]).join(', ')

  return (
    <section className="voice-controls panel" aria-labelledby="voice-controls-title">
      <div className="voice-heading"><span className="voice-indicator" aria-hidden="true"><span /></span><div><span className="voice-kicker">HANDS FREE</span><h2 id="voice-controls-title">Voice commands</h2></div></div>
      <p className="privacy-note" id="voice-privacy">{privacyNote}</p>
      <button
        type="button"
        className={on ? 'button button-primary' : 'button button-quiet'}
        aria-pressed={on}
        aria-describedby="voice-privacy voice-phrases"
        disabled={unsupported}
        onClick={() => (on ? listener.current?.stop() : listener.current?.start())}
      >
        {on ? 'Turn off voice commands' : 'Turn on voice commands'}
      </button>
      <p className="voice-phrase"><span>AVAILABLE COMMANDS</span><span id="voice-phrases">Say: {phrases}.</span></p>
      <p className={`voice-status voice-status-${state.status}`} id="voice-status" role="status" aria-live="polite"><span aria-hidden="true" />{state.message}</p>
    </section>
  )
}
