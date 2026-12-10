import type { Exercise, Landmark, Movement, PoseFrame, Repetition } from '../types'

// Thresholds are normalized: depth 0 = rest position, 1 = full range of the exercise.
export const motionThresholds = {
  visibility: 0.5, // per landmark, required for any joint that feeds a measurement
  enter: 0.15, // depth that starts a repetition (hysteresis upper edge)
  exit: 0.08, // depth that completes a repetition (hysteresis lower edge)
  valid: 0.5, // minimum peak depth for a repetition to count
  reverse: 0.1, // drop from the peak that confirms the turnaround
  minRepSeconds: 0.35,
  minPhaseSeconds: 0.1,
  maxRepSeconds: 10,
  graceSeconds: 0.5, // tracking loss tolerated before an incomplete repetition is discarded
  plankHipDegrees: 160,
  plankHorizontalSin: 0.5, // shoulder-to-ankle slope allowed for a horizontal body
} as const

export interface MovementTracker {
  update(frame: PoseFrame): Movement
  reset(): void
}

export function hasUsablePose(frame: PoseFrame): boolean {
  return [[11, 23, 25, 27], [12, 24, 26, 28]].some(side => side.every(index => {
    const joint = frame.landmarks[index]
    return joint && joint.visibility >= motionThresholds.visibility &&
      joint.x >= 0 && joint.x <= 1 && joint.y >= 0 && joint.y <= 1
  }))
}

// MediaPipe indices. Triples are [proximal, joint, distal] for the interior angle at `joint`.
const LEG_SIDES: Array<[number, number, number]> = [[23, 25, 27], [24, 26, 28]] // hip, knee, ankle
const ELBOW_SIDES: Array<[number, number, number]> = [[11, 13, 15], [12, 14, 16]] // shoulder, elbow, wrist
const RAISE_SIDES: Array<[number, number, number]> = [[23, 11, 15], [24, 12, 16]] // hip, shoulder, wrist
const PLANK_SIDES: Array<[number, number, number]> = [[11, 23, 27], [12, 24, 28]] // shoulder, hip, ankle

const SQUAT_KNEE = { rest: 165, full: 90 }
const PUSHUP_ELBOW = { rest: 160, full: 90 }
const LUNGE_KNEE = { rest: 165, full: 100 }
const JACK_LEG_RATIO = { rest: 0.8, full: 2.2 } // ankle spread / hip spread
const JACK_ARM_ANGLE = { rest: 30, full: 150 } // hip-shoulder-wrist angle

interface Point {
  x: number
  y: number
  v: number
}

interface Reading {
  depth: number
  confidence: number
}

// Pose coordinates are normalized by width and height; scaling x by the aspect ratio makes
// distances and angles physical (isotropic), so limb angles do not depend on frame shape.
function usableAspect(aspect: number): number {
  return Number.isFinite(aspect) && aspect > 0 ? aspect : 1
}

function point(lm: Landmark[], index: number, aspect: number): Point | null {
  const l = lm[index]
  if (!l || !(l.visibility >= motionThresholds.visibility)) return null
  return { x: l.x * aspect, y: l.y, v: l.visibility }
}

function interiorAngle(a: Point, b: Point, c: Point): number | null {
  const ux = a.x - b.x
  const uy = a.y - b.y
  const vx = c.x - b.x
  const vy = c.y - b.y
  const nu = Math.hypot(ux, uy)
  const nv = Math.hypot(vx, vy)
  if (nu < 1e-6 || nv < 1e-6) return null
  const cos = Math.min(1, Math.max(-1, (ux * vx + uy * vy) / (nu * nv)))
  return (Math.acos(cos) * 180) / Math.PI
}

// Angles for every side whose three joints are all visible; null if no side qualifies.
function sideAngles(
  lm: Landmark[],
  aspect: number,
  sides: Array<[number, number, number]>,
): { angles: number[]; confidence: number; best: { angle: number; confidence: number } } | null {
  const angles: number[] = []
  let confidence = 1
  let best: { angle: number; confidence: number } | undefined
  for (const [i, j, k] of sides) {
    const a = point(lm, i, aspect)
    const b = point(lm, j, aspect)
    const c = point(lm, k, aspect)
    if (!a || !b || !c) continue
    const angle = interiorAngle(a, b, c)
    if (angle === null) continue
    angles.push(angle)
    const jointConfidence = Math.min(a.v, b.v, c.v)
    confidence = Math.min(confidence, jointConfidence)
    if (!best || jointConfidence > best.confidence) best = { angle, confidence: jointConfidence }
  }
  return best ? { angles, confidence, best } : null
}

// 0 at `rest`, 1 at `full`, linear and clamped.
function progress(value: number, rest: number, full: number): number {
  return Math.min(1, Math.max(0, (value - rest) / (full - rest)))
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

type DepthReader = (lm: Landmark[], aspect: number) => Reading | null

function angleDepth(
  sides: Array<[number, number, number]>,
  reduce: (angles: number[]) => number,
  range: { rest: number; full: number },
): DepthReader {
  return (lm, aspect) => {
    const s = sideAngles(lm, aspect, sides)
    if (!s) return null
    return { depth: progress(reduce(s.angles), range.rest, range.full), confidence: s.confidence }
  }
}

const readers: Record<Exclude<Exercise, 'plank'>, DepthReader> = {
  // Side view: the knee flexes; both visible legs agree, so average them.
  squat: angleDepth(LEG_SIDES, mean, SQUAT_KNEE),
  // In angled views the farther elbow can be inferred even when bent; use the clearer arm.
  pushup: (lm, aspect) => {
    const reading = sideAngles(lm, aspect, ELBOW_SIDES)?.best
    if (!reading) return null
    return {
      depth: progress(reading.angle, PUSHUP_ELBOW.rest, PUSHUP_ELBOW.full),
      confidence: reading.confidence,
    }
  },
  // Front view: the working (more flexed) knee drives the lunge, so use the minimum.
  lunge: angleDepth(LEG_SIDES, a => Math.min(...a), LUNGE_KNEE),
  // Front view: legs and arms must both open, so the slower of the two limits the depth.
  'jumping-jack': (lm, aspect) => {
    const arms = sideAngles(lm, aspect, RAISE_SIDES)
    const hipL = point(lm, 23, aspect)
    const hipR = point(lm, 24, aspect)
    const ankleL = point(lm, 27, aspect)
    const ankleR = point(lm, 28, aspect)
    if (!arms || !hipL || !hipR || !ankleL || !ankleR) return null
    const hipWidth = Math.abs(hipL.x - hipR.x)
    if (hipWidth < 1e-6) return null
    const legs = progress(Math.abs(ankleL.x - ankleR.x) / hipWidth, JACK_LEG_RATIO.rest, JACK_LEG_RATIO.full)
    const liftedArms = progress(mean(arms.angles), JACK_ARM_ANGLE.rest, JACK_ARM_ANGLE.full)
    return {
      depth: Math.min(legs, liftedArms),
      confidence: Math.min(arms.confidence, hipL.v, hipR.v, ankleL.v, ankleR.v),
    }
  },
}

// Plank is a hold: straight hip angle and a horizontal shoulder-to-ankle line.
function readPlank(lm: Landmark[], aspect: number): { aligned: boolean; confidence: number } | null {
  let found = false
  let aligned = true
  let confidence = 1
  for (const [s, h, f] of PLANK_SIDES) {
    const shoulder = point(lm, s, aspect)
    const hip = point(lm, h, aspect)
    const ankle = point(lm, f, aspect)
    if (!shoulder || !hip || !ankle) continue
    const angle = interiorAngle(shoulder, hip, ankle)
    if (angle === null) continue
    const length = Math.hypot(ankle.x - shoulder.x, ankle.y - shoulder.y)
    const horizontal = length > 1e-6 && Math.abs(ankle.y - shoulder.y) <= motionThresholds.plankHorizontalSin * length
    found = true
    confidence = Math.min(confidence, shoulder.v, hip.v, ankle.v)
    aligned = aligned && angle >= motionThresholds.plankHipDegrees && horizontal
  }
  return found ? { aligned, confidence } : null
}

function createHoldTracker(): MovementTracker {
  return {
    update(frame) {
      const reading = readPlank(frame.landmarks ?? [], usableAspect(frame.aspectRatio))
      return {
        tracked: reading !== null,
        confidence: reading?.confidence ?? 0,
        reps: 0,
        phase: null,
        hold: reading?.aligned ?? false,
      }
    },
    reset() {},
  }
}

function createRepTracker(read: DepthReader): MovementTracker {
  const t = motionThresholds
  let reps = 0
  let lastRep: Repetition | undefined
  let stage: 'idle' | 'down' | 'up' = 'idle'
  let start = 0
  let bottom = 0
  let peak = 0
  let lastSeen = -Infinity
  let armed = false

  const abandon = () => {
    stage = 'idle'
    armed = false
  }

  const finish = (time: number) => {
    const counted =
      peak >= t.valid &&
      bottom - start >= t.minPhaseSeconds &&
      time - bottom >= t.minPhaseSeconds &&
      time - start >= t.minRepSeconds
    if (counted) {
      reps++
      lastRep = { start, bottom, end: time }
    }
    stage = 'idle'
    armed = true
  }

  // Continuous across the turnaround: 0 where the rep starts (enter), 0.5 at the deepest point,
  // 1 back at the enter level. Depth is scaled by the deepest point reached, floored at `valid`.
  const phaseOf = (depth: number) => {
    const reference = Math.max(peak, t.valid)
    const k = Math.min(1, Math.max(0, (depth - t.enter) / (reference - t.enter)))
    return depth >= peak ? 0.5 * k : 1 - 0.5 * k
  }

  return {
    update(frame) {
      const time = frame.time
      const reading = read(frame.landmarks ?? [], usableAspect(frame.aspectRatio))

      if (!reading) {
        if (time - lastSeen > t.graceSeconds) abandon()
        return { tracked: false, confidence: 0, reps, phase: null, lastRep, hold: false }
      }

      if (time - lastSeen > t.graceSeconds || (stage !== 'idle' && time - start > t.maxRepSeconds)) {
        abandon()
      }
      lastSeen = time

      const depth = Math.min(1, Math.max(0, reading.depth))
      if (stage === 'idle') {
        // Require a neutral pose before starting a rep after startup, reset, or loss.
        if (depth <= t.exit) armed = true
        if (armed && depth > t.enter) {
          stage = 'down'
          start = bottom = time
          peak = depth
        }
      } else {
        if (depth > peak) {
          peak = depth
          bottom = time
          stage = 'down'
        } else if (stage === 'down' && depth <= peak - t.reverse) {
          stage = 'up'
        }
        if (depth <= t.exit) finish(time)
      }

      return {
        tracked: true,
        confidence: reading.confidence,
        reps,
        phase: stage === 'idle' ? null : phaseOf(depth),
        lastRep,
        hold: false,
      }
    },

    reset() {
      reps = 0
      lastRep = undefined
      abandon()
      lastSeen = -Infinity
    },
  }
}

export function createMovementTracker(exercise: Exercise): MovementTracker {
  return exercise === 'plank' ? createHoldTracker() : createRepTracker(readers[exercise])
}
