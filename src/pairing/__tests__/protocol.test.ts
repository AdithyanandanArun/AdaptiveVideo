import { describe, expect, it } from 'vitest'
import {
  cameraTokenFromHash, pairingSocketUrl, parseDesktopEvent, parseDesktopRequest, parseFrame,
  parseMovement, parsePhoneEvent, parsePhoneRequest,
} from '../protocol'

const token = 'abcdefghijklmnopqrstuv' // 22 base64url characters
const movement = {
  tracked: true, confidence: 0.9, reps: 3, phase: 0.25, hold: false,
  lastRep: { start: 1, bottom: 1.5, end: 2.1 },
}

describe('parseFrame', () => {
  it('returns undefined for binary-like values and malformed JSON', () => {
    expect(parseFrame(Buffer.from('{}'))).toBeUndefined()
    expect(parseFrame('{not json')).toBeUndefined()
    expect(parseFrame('{"type":"create"}')).toEqual({ type: 'create' })
  })
})

describe('parseDesktopRequest', () => {
  it('accepts create and drops extra fields from target', () => {
    expect(parseDesktopRequest({ type: 'create', extra: 1 })).toEqual({ type: 'create' })
    expect(parseDesktopRequest({ type: 'target', key: 'seg-1:0', exercise: 'squat', extra: 'x' }))
      .toEqual({ type: 'target', key: 'seg-1:0', exercise: 'squat' })
  })

  it('accepts a null exercise as the inactive target', () => {
    expect(parseDesktopRequest({ type: 'target', key: 'seg-2', exercise: null }))
      .toEqual({ type: 'target', key: 'seg-2', exercise: null })
  })

  it('rejects unknown exercises, missing exercise, and unsafe keys', () => {
    expect(parseDesktopRequest({ type: 'target', key: 'seg-1', exercise: 'burpee' })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 'seg-1' })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 'has space', exercise: null })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: '', exercise: null })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 'k'.repeat(65), exercise: null })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 7, exercise: null })).toBeNull()
  })

  it('rejects non-objects, arrays, prototype-style exercise names, and unknown types', () => {
    expect(parseDesktopRequest(null)).toBeNull()
    expect(parseDesktopRequest([{ type: 'create' }])).toBeNull()
    expect(parseDesktopRequest('create')).toBeNull()
    expect(parseDesktopRequest({ type: 'join', token })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 'k', exercise: 'toString' })).toBeNull()
    expect(parseDesktopRequest({ type: 'target', key: 'k', exercise: '__proto__' })).toBeNull()
  })
})

describe('parsePhoneRequest', () => {
  it('accepts a well-formed join and rejects malformed tokens', () => {
    expect(parsePhoneRequest({ type: 'join', token })).toEqual({ type: 'join', token })
    expect(parsePhoneRequest({ type: 'join', token: 'short' })).toBeNull()
    expect(parsePhoneRequest({ type: 'join', token: `${token}!` })).toBeNull()
    expect(parsePhoneRequest({ type: 'join', token: 'a/b/c/d/e/f/g/h/i/j/k/l/m/n' })).toBeNull()
    expect(parsePhoneRequest({ type: 'join' })).toBeNull()
  })

  it('accepts movement and strips unknown fields from the nested object', () => {
    const parsed = parsePhoneRequest({ type: 'movement', key: 'seg-1:0', movement: { ...movement, feedback: 'x', pose: [] } })
    expect(parsed).toEqual({ type: 'movement', key: 'seg-1:0', movement })
  })

  it('does not accept a join as movement or movement as join', () => {
    expect(parsePhoneRequest({ type: 'target', key: 'k', exercise: null })).toBeNull()
    expect(parsePhoneRequest({ type: 'create' })).toBeNull()
  })
})

describe('parseMovement', () => {
  it('accepts the phone tracker output with null phase and without lastRep', () => {
    expect(parseMovement({ tracked: false, confidence: 0, reps: 0, phase: null, hold: false }))
      .toEqual({ tracked: false, confidence: 0, reps: 0, phase: null, hold: false })
  })

  it('accepts the boundary values exactly', () => {
    expect(parseMovement({ tracked: true, confidence: 1, reps: 100000, phase: 1, hold: true })).not.toBeNull()
    expect(parseMovement({ tracked: true, confidence: 0, reps: 0, phase: 0, hold: false })).not.toBeNull()
  })

  it('rejects out-of-range, non-finite, and non-integer numbers', () => {
    const base = { tracked: true, confidence: 0.5, reps: 1, phase: 0.5, hold: false }
    expect(parseMovement({ ...base, confidence: 1.01 })).toBeNull()
    expect(parseMovement({ ...base, confidence: -0.01 })).toBeNull()
    expect(parseMovement({ ...base, confidence: Number.NaN })).toBeNull()
    expect(parseMovement({ ...base, confidence: Number.POSITIVE_INFINITY })).toBeNull()
    expect(parseMovement({ ...base, reps: 100001 })).toBeNull()
    expect(parseMovement({ ...base, reps: 1.5 })).toBeNull()
    expect(parseMovement({ ...base, reps: -1 })).toBeNull()
    expect(parseMovement({ ...base, phase: 1.2 })).toBeNull()
    expect(parseMovement({ ...base, phase: '0.5' })).toBeNull()
  })

  it('rejects non-boolean flags and missing fields', () => {
    expect(parseMovement({ tracked: 'yes', confidence: 1, reps: 0, phase: null, hold: false })).toBeNull()
    expect(parseMovement({ tracked: true, confidence: 1, reps: 0, phase: null })).toBeNull()
    expect(parseMovement(null)).toBeNull()
    expect(parseMovement([])).toBeNull()
  })

  it('rejects malformed lastRep values, including reversed or negative times', () => {
    const base = { tracked: true, confidence: 1, reps: 1, phase: 0.5, hold: false }
    expect(parseMovement({ ...base, lastRep: { start: 2, bottom: 1, end: 3 } })).toBeNull()
    expect(parseMovement({ ...base, lastRep: { start: 1, bottom: 2, end: 1.5 } })).toBeNull()
    expect(parseMovement({ ...base, lastRep: { start: -1, bottom: 0, end: 1 } })).toBeNull()
    expect(parseMovement({ ...base, lastRep: { start: 1, bottom: 2 } })).toBeNull()
    expect(parseMovement({ ...base, lastRep: 'x' })).toBeNull()
    expect(parseMovement({ ...base, lastRep: null })).toBeNull()
  })
})

describe('parseDesktopEvent and parsePhoneEvent', () => {
  it('validates server events by role and rejects unknown reasons', () => {
    expect(parseDesktopEvent({ type: 'code', token, expiresAt: 1 })).toEqual({ type: 'code', token, expiresAt: 1 })
    expect(parseDesktopEvent({ type: 'status', state: 'expired' })).toEqual({ type: 'status', state: 'expired' })
    expect(parseDesktopEvent({ type: 'status', state: 'joined' })).toBeNull()
    expect(parseDesktopEvent({ type: 'error', reason: 'nope' })).toBeNull()
    expect(parseDesktopEvent({ type: 'code', token: 'bad', expiresAt: 1 })).toBeNull()
    expect(parsePhoneEvent({ type: 'status', state: 'paired' })).toEqual({ type: 'status', state: 'paired' })
    expect(parsePhoneEvent({ type: 'status', state: 'expired' })).toBeNull()
    expect(parsePhoneEvent({ type: 'target', key: 'seg-1', exercise: null })).toEqual({ type: 'target', key: 'seg-1', exercise: null })
    expect(parsePhoneEvent({ type: 'target', key: 'seg-1', exercise: 'plank' })).toEqual({ type: 'target', key: 'seg-1', exercise: 'plank' })
    expect(parsePhoneEvent({ type: 'target', key: 'seg-1', exercise: 'nope' })).toBeNull()
    expect(parsePhoneEvent({ type: 'error', reason: 'busy' })).toEqual({ type: 'error', reason: 'busy' })
  })

  it('does not forward movement inside a desktop event with a bad key', () => {
    expect(parseDesktopEvent({ type: 'movement', key: 'bad key', movement })).toBeNull()
    expect(parseDesktopEvent({ type: 'movement', key: 'seg-1', movement })).toEqual({ type: 'movement', key: 'seg-1', movement })
  })
})

describe('cameraTokenFromHash', () => {
  it('reads a valid camera token and ignores other routes', () => {
    expect(cameraTokenFromHash(`#camera=${token}`)).toBe(token)
    expect(cameraTokenFromHash('')).toBeNull()
    expect(cameraTokenFromHash('#studio')).toBeNull()
    expect(cameraTokenFromHash(`#camera=${token.slice(1)}`)).toBeNull()
    expect(cameraTokenFromHash(`#camera=${token}&x=1`)).toBeNull()
    expect(cameraTokenFromHash(`?camera=${token}`)).toBeNull()
  })
})

describe('pairingSocketUrl', () => {
  it('uses the page origin and the matching WebSocket scheme', () => {
    expect(pairingSocketUrl({ protocol: 'http:', host: '192.168.1.5:5173' })).toBe('ws://192.168.1.5:5173/api/pairing')
    expect(pairingSocketUrl({ protocol: 'https:', host: 'example.test' })).toBe('wss://example.test/api/pairing')
  })
})
