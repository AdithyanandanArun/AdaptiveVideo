import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseVoiceCommand, voicePhrases, type VoiceCommand } from '../commands'
import { createVoiceListener, type SpeechRecognitionLike, type VoiceState } from '../recognizer'
import { VoiceControls } from '../VoiceControls'

class FakeRecognition implements SpeechRecognitionLike {
  static constructed = 0
  continuous = false
  interimResults = true
  lang = ''
  onstart: (() => void) | null = null
  onresult: SpeechRecognitionLike['onresult'] = null
  onerror: SpeechRecognitionLike['onerror'] = null
  onend: (() => void) | null = null
  starts = 0
  stops = 0
  aborts = 0
  throwOnStart = false

  constructor() {
    FakeRecognition.constructed++
  }
  start() {
    if (this.throwOnStart) throw new Error('InvalidStateError')
    this.starts++
  }
  stop() {
    this.stops++
  }
  abort() {
    this.aborts++
  }
  final(transcript: string) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript } }] })
  }
  interim(transcript: string) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript } }] })
  }
}

function harness(recognition: FakeRecognition | null = new FakeRecognition()) {
  const commands: VoiceCommand[] = []
  const states: VoiceState[] = []
  let clock = 0
  const listener = createVoiceListener({
    create: () => recognition,
    lang: 'en-US',
    onCommand: command => commands.push(command),
    onState: state => states.push(state),
    now: () => clock,
  })
  return {
    listener,
    commands,
    states,
    recognition: recognition!,
    last: () => states[states.length - 1],
    tick: (ms: number) => { clock += ms },
  }
}

describe('parseVoiceCommand', () => {
  it('maps each exact phrase from the plan to its command', () => {
    expect(parseVoiceCommand('pause')).toBe('pause')
    expect(parseVoiceCommand('slow down')).toBe('slow')
    expect(parseVoiceCommand('show me again')).toBe('replay')
    expect(parseVoiceCommand('more rest')).toBe('rest')
    expect(parseVoiceCommand('skip this')).toBe('skip')
    expect(parseVoiceCommand('ready')).toBe('ready')
    expect(Object.keys(voicePhrases).sort()).toEqual(['pause', 'ready', 'replay', 'rest', 'skip', 'slow'])
  })

  it('ignores case, surrounding space, repeated inner space and trailing punctuation only', () => {
    expect(parseVoiceCommand('  Slow   DOWN. ')).toBe('slow')
    expect(parseVoiceCommand('Ready!')).toBe('ready')
    expect(parseVoiceCommand('pause?')).toBe('pause')
    expect(parseVoiceCommand('show  me\tagain')).toBe('replay')
  })

  it('rejects anything that is not one of the exact known phrases', () => {
    for (const text of [
      '', '   ', '.', 'please pause', 'pause now', 'pause 2', 'do not pause', 'paused', 'pau se',
      'slow', 'slow down please', 'show me', 'skip', 'skip this one', 'rest', 'more', 'ready?!x', 'readyy',
    ]) {
      expect(parseVoiceCommand(text), text).toBeNull()
    }
  })

  it('covers every command in the union with a parseable phrase', () => {
    const commands = Object.keys(voicePhrases) as VoiceCommand[]
    expect(commands.map(c => parseVoiceCommand(voicePhrases[c]))).toEqual(commands)
  })
})

describe('createVoiceListener', () => {
  it('does not touch the microphone until start is called', () => {
    let created = 0
    const listener = createVoiceListener({
      create: () => { created++; return new FakeRecognition() },
      lang: 'en-US',
      onCommand: () => {},
      onState: () => {},
    })
    expect(created).toBe(0)
    listener.dispose()
    expect(created).toBe(0)
  })

  it('reports unsupported browsers and never starts', () => {
    const h = harness(null)
    h.listener.start()
    expect(h.last()).toMatchObject({ status: 'unsupported' })
  })

  it('configures continuous final-only recognition in the given language and starts once', () => {
    const h = harness()
    h.listener.start()
    h.listener.start()
    expect(h.recognition).toMatchObject({ continuous: true, interimResults: false, lang: 'en-US', starts: 1 })
    expect(h.last()).toMatchObject({ status: 'starting' })
    h.recognition.onstart?.()
    expect(h.last()).toMatchObject({ status: 'listening' })
  })

  it('emits a command for each final known phrase and ignores interim results', () => {
    const h = harness()
    h.listener.start()
    h.recognition.interim('pause')
    h.recognition.final('Pause.')
    h.recognition.final('show me again')
    expect(h.commands).toEqual(['pause', 'replay'])
  })

  it('processes only the new results after resultIndex', () => {
    const h = harness()
    h.listener.start()
    h.recognition.onresult?.({
      resultIndex: 1,
      results: [{ isFinal: true, 0: { transcript: 'skip this' } }, { isFinal: true, 0: { transcript: 'ready' } }],
    })
    expect(h.commands).toEqual(['ready'])
  })

  it('suggests valid commands without displaying an unrelated transcript', () => {
    const h = harness()
    h.listener.start()
    h.recognition.final('pause 2 minutes')
    expect(h.commands).toEqual([])
    expect(h.last()).toMatchObject({ status: 'listening', message: expect.stringContaining('Try one of these commands') })
    expect(h.last()?.message).not.toContain('pause 2 minutes')
  })

  it('stops by aborting so pending audio cannot produce commands afterwards', () => {
    const h = harness()
    h.listener.start()
    h.listener.stop()
    expect(h.recognition.aborts).toBe(1)
    expect(h.last()).toMatchObject({ status: 'off' })
    h.recognition.final('pause')
    expect(h.commands).toEqual([])
    h.recognition.onend?.()
    expect(h.recognition.starts).toBe(1)
  })

  it('restarts after the browser ends a normal silent session', () => {
    const h = harness()
    h.listener.start()
    h.tick(8000)
    h.recognition.onerror?.({ error: 'no-speech' })
    h.recognition.onend?.()
    expect(h.recognition.starts).toBe(2)
    expect(h.last().status).toBe('starting')
  })

  it('stops with a clear message on a permission error and does not restart', () => {
    const h = harness()
    h.listener.start()
    h.recognition.onerror?.({ error: 'not-allowed' })
    h.recognition.onend?.()
    expect(h.recognition.starts).toBe(1)
    expect(h.recognition.aborts).toBe(1)
    expect(h.last()).toMatchObject({ status: 'error', message: expect.stringContaining('Microphone access was blocked') })
  })

  it('reports a missing microphone and network failure as fatal', () => {
    for (const [error, text] of [['audio-capture', 'No microphone'], ['network', 'could not be reached']] as const) {
      const h = harness()
      h.listener.start()
      h.recognition.onerror?.({ error })
      h.recognition.onend?.()
      expect(h.recognition.starts).toBe(1)
      expect(h.last()).toMatchObject({ status: 'error', message: expect.stringContaining(text) })
    }
  })

  it('gives up when the browser keeps ending immediately', () => {
    const h = harness()
    h.listener.start()
    h.recognition.onend?.()
    h.recognition.onend?.()
    h.recognition.onend?.()
    expect(h.recognition.starts).toBe(3)
    expect(h.last()).toMatchObject({ status: 'error', message: expect.stringContaining('keeps ending') })
  })

  it('does not count slow ends as rapid failures', () => {
    const h = harness()
    h.listener.start()
    for (let i = 0; i < 5; i++) {
      h.tick(5000)
      h.recognition.onend?.()
    }
    expect(h.recognition.starts).toBe(6)
    expect(h.last().status).toBe('starting')
  })

  it('reports a start that throws instead of leaving the mic state unknown', () => {
    const h = harness()
    h.recognition.throwOnStart = true
    h.listener.start()
    expect(h.last()).toMatchObject({ status: 'error' })
  })

  it('can be turned on again after an error', () => {
    const h = harness()
    h.listener.start()
    h.recognition.onerror?.({ error: 'not-allowed' })
    h.recognition.onend?.()
    h.listener.start()
    expect(h.recognition.starts).toBe(2)
    expect(h.last().status).toBe('starting')
  })

  it('dispose aborts, detaches handlers and stops reporting', () => {
    const h = harness()
    h.listener.start()
    const before = h.states.length
    const onresult = h.recognition.onresult
    h.listener.dispose()
    expect(h.recognition.aborts).toBe(1)
    expect(h.recognition.onresult).toBeNull()
    expect(h.recognition.onend).toBeNull()
    expect(h.states.length).toBe(before)
    onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'pause' } }] })
    expect(h.commands).toEqual([])
  })
})

describe('VoiceControls markup', () => {
  const realWindow = (globalThis as { window?: unknown }).window

  afterEach(() => {
    if (realWindow === undefined) delete (globalThis as { window?: unknown }).window
    else (globalThis as { window?: unknown }).window = realWindow
  })

  beforeEach(() => {
    FakeRecognition.constructed = 0
  })

  const render = () => renderToStaticMarkup(createElement(VoiceControls, { onCommand: () => {} }))

  it('is disabled with an explanation where speech recognition is unavailable', () => {
    delete (globalThis as { window?: unknown }).window
    const html = render()
    expect(html).toContain('disabled=""')
    expect(html).toContain('need a browser with speech recognition')
    expect(html).toContain('aria-pressed="false"')
  })

  it('starts off, announces politely, and does not create a recognizer while rendering', () => {
    ;(globalThis as { window?: unknown }).window = { SpeechRecognition: FakeRecognition }
    const html = render()
    expect(FakeRecognition.constructed).toBe(0)
    expect(html).toContain('Turn on voice commands')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('role="status" aria-live="polite"')
    expect(html).toContain('The microphone is not in use.')
    expect(html).not.toContain('disabled=""')
  })

  it('discloses the browser speech service and that AdaptiveVideo does not store audio', () => {
    ;(globalThis as { window?: unknown }).window = { SpeechRecognition: FakeRecognition }
    const html = render()
    expect(html).toContain('speech service')
    expect(html).toContain('does not record, store, or upload audio')
    expect(html).toContain('Manual controls stay available')
  })

  it('lists the exact phrases the user can say', () => {
    ;(globalThis as { window?: unknown }).window = { SpeechRecognition: FakeRecognition }
    const html = render()
    for (const phrase of Object.values(voicePhrases)) expect(html).toContain(phrase)
  })
})
