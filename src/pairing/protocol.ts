import { exercises } from '../types'
import type { Exercise, Movement, Repetition } from '../types'

// Shared by the browser clients and the same-origin relay in server/pairing.ts.
// Every inbound message is parsed here before it is trusted or forwarded.

export const PAIRING_PATH = '/api/pairing'
export const PAIRING_HASH_PREFIX = '#camera='
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/ // 16 random bytes, base64url
export const KEY_PATTERN = /^[\w:.-]{1,64}$/ // targetKey from the workout session
export const MAX_REPS = 100_000
export const MAX_TIME_SECONDS = 10_000_000

export type PairingReason = 'busy' | 'unavailable' | 'invalid' | 'rate-limited'

// Requests a desktop sends to the relay.
export type DesktopRequest =
  | { type: 'create' }
  | { type: 'target'; key: string; exercise: Exercise | null }

// Requests a phone sends to the relay.
export type PhoneRequest =
  | { type: 'join'; token: string }
  | { type: 'movement'; key: string; movement: Movement }

// Messages the relay sends to the desktop.
export type DesktopEvent =
  | { type: 'code'; token: string; expiresAt: number }
  | { type: 'status'; state: 'paired' | 'closed' | 'expired' }
  | { type: 'movement'; key: string; movement: Movement }
  | { type: 'error'; reason: PairingReason }

// Messages the relay sends to the phone.
export type PhoneEvent =
  | { type: 'status'; state: 'paired' | 'closed' }
  | { type: 'target'; key: string; exercise: Exercise | null }
  | { type: 'error'; reason: PairingReason }

type Json = Record<string, unknown>

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function boundedNumber(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null
}

// Reads a WebSocket frame payload. Returns undefined for binary or malformed JSON.
export function parseFrame(raw: unknown): unknown {
  if (typeof raw !== 'string') return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value)
}

export function isKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value)
}

export function isExercise(value: unknown): value is Exercise {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(exercises, value)
}

function exerciseOrNull(value: unknown): Exercise | null | undefined {
  if (value === null) return null
  return isExercise(value) ? value : undefined
}

function parseRepetition(value: unknown): Repetition | null {
  if (!isRecord(value)) return null
  const start = boundedNumber(value.start, 0, MAX_TIME_SECONDS)
  const bottom = boundedNumber(value.bottom, 0, MAX_TIME_SECONDS)
  const end = boundedNumber(value.end, 0, MAX_TIME_SECONDS)
  if (start === null || bottom === null || end === null) return null
  if (!(start <= bottom && bottom <= end)) return null
  return { start, bottom, end }
}

// Unknown fields are dropped, so a sender cannot smuggle extra data through the relay.
export function parseMovement(value: unknown): Movement | null {
  if (!isRecord(value)) return null
  const { tracked, hold } = value
  const confidence = boundedNumber(value.confidence, 0, 1)
  const reps = boundedNumber(value.reps, 0, MAX_REPS)
  if (typeof tracked !== 'boolean' || typeof hold !== 'boolean') return null
  if (confidence === null || reps === null || !Number.isInteger(reps)) return null
  let phase: number | null = null
  if (value.phase !== null) {
    const parsed = boundedNumber(value.phase, 0, 1)
    if (parsed === null) return null
    phase = parsed
  }
  const movement: Movement = { tracked, confidence, reps, phase, hold }
  if (value.matching !== undefined) {
    if (typeof value.matching !== 'boolean') return null
    movement.matching = value.matching
  }
  if (value.lastRep !== undefined) {
    const lastRep = parseRepetition(value.lastRep)
    if (!lastRep) return null
    movement.lastRep = lastRep
  }
  return movement
}

export function parseDesktopRequest(value: unknown): DesktopRequest | null {
  if (!isRecord(value)) return null
  if (value.type === 'create') return { type: 'create' }
  if (value.type !== 'target' || !isKey(value.key)) return null
  const exercise = exerciseOrNull(value.exercise)
  return exercise === undefined ? null : { type: 'target', key: value.key, exercise }
}

export function parsePhoneRequest(value: unknown): PhoneRequest | null {
  if (!isRecord(value)) return null
  if (value.type === 'join') return isToken(value.token) ? { type: 'join', token: value.token } : null
  if (value.type !== 'movement' || !isKey(value.key)) return null
  const movement = parseMovement(value.movement)
  return movement ? { type: 'movement', key: value.key, movement } : null
}

export function parseDesktopEvent(value: unknown): DesktopEvent | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'code': {
      const expiresAt = boundedNumber(value.expiresAt, 0, Number.MAX_SAFE_INTEGER)
      return isToken(value.token) && expiresAt !== null ? { type: 'code', token: value.token, expiresAt } : null
    }
    case 'status':
      return value.state === 'paired' || value.state === 'closed' || value.state === 'expired'
        ? { type: 'status', state: value.state } : null
    case 'movement': {
      const movement = parseMovement(value.movement)
      return movement && isKey(value.key) ? { type: 'movement', key: value.key, movement } : null
    }
    case 'error':
      return isReason(value.reason) ? { type: 'error', reason: value.reason } : null
    default:
      return null
  }
}

export function parsePhoneEvent(value: unknown): PhoneEvent | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'status':
      return value.state === 'paired' || value.state === 'closed' ? { type: 'status', state: value.state } : null
    case 'target': {
      const exercise = exerciseOrNull(value.exercise)
      return isKey(value.key) && exercise !== undefined ? { type: 'target', key: value.key, exercise } : null
    }
    case 'error':
      return isReason(value.reason) ? { type: 'error', reason: value.reason } : null
    default:
      return null
  }
}

function isReason(value: unknown): value is PairingReason {
  return value === 'busy' || value === 'unavailable' || value === 'invalid' || value === 'rate-limited'
}

// Extracts the token from a `#camera=<token>` hash. Returns null for any other route.
export function cameraTokenFromHash(hash: string): string | null {
  if (!hash.startsWith(PAIRING_HASH_PREFIX)) return null
  const token = hash.slice(PAIRING_HASH_PREFIX.length)
  return isToken(token) ? token : null
}

// Same-origin WebSocket URL for the relay. The token never appears in the URL.
export function pairingSocketUrl(location: { protocol: string; host: string }): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}${PAIRING_PATH}`
}
