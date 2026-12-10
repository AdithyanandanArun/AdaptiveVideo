import { parseVoiceCommand, voicePhrases, type VoiceCommand } from './commands'

// Minimal shape of the Web Speech API recognizer that this module uses.
export interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type VoiceState =
  | { status: 'unsupported'; message: string }
  | { status: 'off'; message: string }
  | { status: 'starting'; message: string }
  | { status: 'listening'; message: string }
  | { status: 'error'; message: string }

export interface VoiceListenerOptions {
  // Returns null when the browser has no speech recognition.
  create: () => SpeechRecognitionLike | null
  lang: string
  onCommand: (command: VoiceCommand) => void
  onState: (state: VoiceState) => void
  now?: () => number
}

export interface VoiceListener {
  start(): void
  stop(): void
  dispose(): void
}

const FATAL_MESSAGES = new Map<string, string>([
  ['not-allowed', 'Microphone access was blocked. Allow the microphone for this site, then turn voice commands on again.'],
  ['service-not-allowed', 'Microphone access was blocked. Allow the microphone for this site, then turn voice commands on again.'],
  ['audio-capture', 'No microphone was found. Connect one, then turn voice commands on again.'],
  ['network', 'The browser speech service could not be reached. Voice commands are off; use the on-screen controls.'],
  ['language-not-supported', 'This browser does not support speech recognition for your language.'],
])

const phraseList = (Object.keys(voicePhrases) as VoiceCommand[]).map(command => `“${voicePhrases[command]}”`).join(', ')

// shortcut: restarts immediately on every end with no backoff, a browser that ends at once is stopped after RAPID_END_LIMIT, add backoff if device tests show restart loops.
const RAPID_END_MS = 1000
const RAPID_END_LIMIT = 3

export function createVoiceListener(options: VoiceListenerOptions): VoiceListener {
  const now = options.now ?? Date.now
  let recognition: SpeechRecognitionLike | null = null
  let wanted = false
  let startedAt = 0
  let rapidEnds = 0
  let onState = options.onState

  const set = (state: VoiceState) => onState(state)

  function fail(message: string) {
    wanted = false
    recognition?.abort()
    set({ status: 'error', message })
  }

  function launch(rec: SpeechRecognitionLike) {
    startedAt = now()
    try {
      rec.start()
    } catch {
      fail('Voice commands could not start. Turn them on again.')
    }
  }

  function attach(rec: SpeechRecognitionLike) {
    rec.continuous = true
    rec.interimResults = false
    rec.lang = options.lang
    rec.onstart = () => {
      if (wanted) set({ status: 'listening', message: `Listening. Say ${phraseList}.` })
    }
    rec.onresult = event => {
      if (!wanted) return
      rapidEnds = 0
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (!result.isFinal) continue
        const transcript = result[0]?.transcript ?? ''
        const command = parseVoiceCommand(transcript)
        if (command) {
          set({ status: 'listening', message: `Heard “${voicePhrases[command]}”.` })
          options.onCommand(command)
        } else if (transcript.trim()) {
          set({ status: 'listening', message: `Try one of these commands: ${phraseList}.` })
        }
      }
    }
    rec.onerror = event => {
      if (!wanted) return
      const fatal = FATAL_MESSAGES.get(event.error)
      if (fatal) fail(fatal)
      else if (event.error !== 'no-speech' && event.error !== 'aborted') fail(`Voice commands stopped (${event.error}). Turn them on again.`)
      // no-speech and aborted are normal: the browser ends the session and onend restarts it.
    }
    rec.onend = () => {
      if (!wanted || !recognition) return
      rapidEnds = now() - startedAt < RAPID_END_MS ? rapidEnds + 1 : 0
      if (rapidEnds >= RAPID_END_LIMIT) fail('The browser keeps ending voice recognition. Turn voice commands on again.')
      else launch(recognition)
    }
  }

  return {
    start() {
      if (wanted) return
      if (!recognition) {
        const created = options.create()
        if (!created) {
          set({ status: 'unsupported', message: 'Voice commands need a browser with speech recognition. Use the on-screen controls.' })
          return
        }
        recognition = created
        attach(created)
      }
      wanted = true
      rapidEnds = 0
      set({ status: 'starting', message: 'Asking the browser for microphone access…' })
      launch(recognition)
    },

    // abort discards any audio not yet turned into a result, so nothing is heard after stop.
    stop() {
      if (!wanted) return
      wanted = false
      recognition?.abort()
      set({ status: 'off', message: 'Voice commands are off. The microphone is not in use.' })
    },

    dispose() {
      wanted = false
      onState = () => {}
      if (recognition) {
        recognition.onresult = recognition.onend = recognition.onerror = recognition.onstart = null
        recognition.abort()
        recognition = null
      }
    },
  }
}

type SpeechCtor = new () => SpeechRecognitionLike

// Reads the browser's recognizer without loading anything. Returns null where it is unavailable.
export function browserRecognizer(): (() => SpeechRecognitionLike | null) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return Ctor ? () => new Ctor() : null
}
