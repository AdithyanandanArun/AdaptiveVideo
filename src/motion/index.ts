import type { Exercise, Landmark, Movement, PoseFrame, Repetition } from '../types'
import { extractFrameFeatures } from '../analysis/features'
import { motionThresholds } from './thresholds'

export { motionThresholds } from './thresholds'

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
  matching?: boolean
  neutral?: boolean
  confirmed?: boolean
}

// Pose coordinates are normalized by width and height; scaling x by the aspect ratio makes
// distances and angles physical (isotropic), so limb angles do not depend on frame shape.
function usableAspect(aspect: number): number {
  return Number.isFinite(aspect) && aspect > 0 ? aspect : 1
}

function point(lm: Landmark[], index: number, aspect: number): Point | null {
  const l = lm[index]
  if (!l || !(l.visibility >= motionThresholds.visibility) || !Number.isFinite(l.x) || !Number.isFinite(l.y)) return null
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

function createRepTracker(read: (frame: PoseFrame) => Reading | null, neutralSeconds = 0): MovementTracker {
  const t = motionThresholds
  let reps = 0
  let lastRep: Repetition | undefined
  let stage: 'idle' | 'down' | 'up' = 'idle'
  let start = 0
  let bottom = 0
  let peak = 0
  let lastSeen = -Infinity
  let armed = false
  let confirmed = false
  let neutralSince: number | null = null

  const abandon = () => {
    stage = 'idle'
    armed = false
    neutralSince = null
  }

  const finish = (time: number) => {
    const counted =
      peak >= t.valid &&
      confirmed &&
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
    return stage === 'up' ? 1 - 0.5 * k : depth < peak ? lastPhase : 0.5 * k
  }
  let lastPhase = 0

  return {
    update(frame) {
      const time = frame.time
      const reading = read(frame)

      if (!reading) {
        if (time - lastSeen > t.graceSeconds) abandon()
        return { tracked: false, confidence: 0, reps, phase: null, lastRep, hold: false }
      }

      if (time - lastSeen > t.graceSeconds || (stage !== 'idle' && time - start > t.maxRepSeconds)) {
        abandon()
      }
      lastSeen = time

      if (reading.matching === false) {
        abandon()
        return { tracked: true, confidence: reading.confidence, matching: false, reps, phase: null, lastRep, hold: false }
      }

      const depth = Math.min(1, Math.max(0, reading.depth))
      const neutral = depth <= t.exit && reading.neutral !== false
      if (stage === 'idle') {
        // Require a neutral pose before starting a rep after startup, reset, or loss.
        if (neutral) {
          neutralSince ??= time
          if (time - neutralSince >= neutralSeconds) armed = true
        } else {
          neutralSince = null
        }
        if (armed && depth > t.enter) {
          stage = 'down'
          start = bottom = time
          peak = depth
          lastPhase = 0
          confirmed = reading.confirmed !== false
        }
      } else {
        confirmed ||= reading.confirmed !== false
        if (depth > peak) {
          peak = depth
          bottom = time
          stage = 'down'
        } else if (stage === 'down' && depth <= peak - t.reverse) {
          stage = 'up'
        }
        if (neutral) finish(time)
      }

      if (stage !== 'idle') lastPhase = Math.max(lastPhase, phaseOf(depth))
      return {
        tracked: true,
        confidence: reading.confidence,
        ...(stage !== 'idle' && !confirmed && peak >= t.valid ? { matching: false } : {}),
        reps,
        phase: stage === 'idle' || !confirmed ? null : lastPhase,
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
  return exercise === 'plank' ? createHoldTracker() : createRepTracker(frame =>
    readers[exercise](frame.landmarks ?? [], usableAspect(frame.aspectRatio)),
  )
}

/** Live pose matching adds exercise context before allowing a repetition or phase to drive the instructor. */
export function createWorkoutMovementTracker(exercise: Exercise): MovementTracker {
  if (exercise === 'plank') {
    let previous: { time: number; depth: number } | undefined
    let stableSince = 0
    return {
      update(frame) {
        const feature = extractFrameFeatures(frame)
        const { torsoAngle, proneAngle, bodyAlignment, shoulderDepth, avgKneeAngle } = feature
        const tracked = torsoAngle !== null && shoulderDepth !== null && avgKneeAngle !== null
        const aligned = tracked && (proneAngle ?? 90) <= 26 &&
          (bodyAlignment ?? 0.16) <= 0.25 && avgKneeAngle >= 143 && shoulderDepth <= -0.035
        if (!aligned || !previous || frame.time - previous.time > motionThresholds.graceSeconds ||
          Math.abs(shoulderDepth - previous.depth) > feature.bodyScale * 0.10) stableSince = frame.time
        previous = aligned ? { time: frame.time, depth: shoulderDepth } : undefined
        return { tracked, confidence: feature.visibility, reps: 0, phase: null,
          matching: aligned, hold: aligned && frame.time - stableSince >= 0.4 }
      },
      reset() {
        previous = undefined
      },
    }
  }

  return createRepTracker(frame => {
    const features = extractFrameFeatures(frame)
    if (!features.usable || features.torsoAngle === null) return null
    const confidence = features.visibility
    const { torsoAngle, proneAngle, avgKneeAngle, minKneeAngle, kneeAsymmetry } = features
    const split = (features.staggerRatio ?? 0) >= 0.55 ||
      (features.legDepthStagger ?? 0) >= 0.65 || (features.kneeYDiff ?? 0) >= 0.30
    const upright = torsoAngle >= 35

    if (exercise === 'squat' || exercise === 'lunge') {
      const knee = exercise === 'squat' ? avgKneeAngle : minKneeAngle
      if (knee === null) return null
      const range = exercise === 'squat' ? SQUAT_KNEE : LUNGE_KNEE
      const kneeDepth = progress(knee, range.rest, range.full)
      // At the front view, estimated knee depth can remain bent even at a
      // fully upright top. Visible hip travel confirms whether the squat is down.
      const thighHeight = features.kneeYRelativeToHip
      const depth = exercise === 'squat' && features.legDepthStagger !== null && thighHeight !== null
        ? Math.min(kneeDepth, progress(thighHeight, 0.94, 0.36))
        : kneeDepth
      // Neutral standing is a valid start for both exercises. At depth, a lunge
      // needs a split stance, while a clearly split and asymmetric bend is not a squat.
      const supported = (features.ankleHeightDifference ?? 0) < 0.6
      const wrongSquat = exercise === 'squat' && split && (kneeAsymmetry ?? 0) >= 20
      const matching = upright && (depth < 0.35 || (supported && !wrongSquat))
      return { depth, confidence, matching, confirmed: exercise === 'squat' || (split && depth >= 0.35) }
    }

    const landmarks = frame.landmarks ?? []
    const aspect = usableAspect(frame.aspectRatio)
    if (exercise === 'pushup') {
      const prone = torsoAngle < 36 || (torsoAngle < 55 && (proneAngle ?? 90) < 26)
      const shoulderDepth = features.shoulderDepth
      if (shoulderDepth === null) return null
      const forearms = ELBOW_SIDES.flatMap(([s, e, w]) => {
        const elbow = features.points[e]
        const wrist = features.points[w]
        if (!features.points[s] || !elbow || !wrist) return []
        const length = Math.hypot(elbow.x - wrist.x, elbow.y - wrist.y)
        return length >= 0.04 ? [length] : []
      })
      // In angled views, the elbow angle can be wrong even at full extension.
      // Shoulder clearance above the planted wrist still tracks the whole press.
      const depth = forearms.length
        ? progress(-shoulderDepth / mean(forearms), 1.85, 1.05)
        : features.avgElbowAngle === null ? null
          : progress(features.avgElbowAngle, PUSHUP_ELBOW.rest, PUSHUP_ELBOW.full)
      return depth === null ? null : { depth, confidence, matching: prone && shoulderDepth <= 0.08 }
    }

    const arms = sideAngles(landmarks, aspect, RAISE_SIDES)
    const leftHip = point(landmarks, 23, aspect)
    const rightHip = point(landmarks, 24, aspect)
    const leftAnkle = point(landmarks, 27, aspect)
    const rightAnkle = point(landmarks, 28, aspect)
    if (arms?.angles.length !== 2 || !leftHip || !rightHip || !leftAnkle || !rightAnkle || avgKneeAngle === null) return null
    const hipWidth = Math.abs(leftHip.x - rightHip.x)
    if (hipWidth < 1e-6) return null
    const legs = progress(Math.abs(leftAnkle.x - rightAnkle.x) / hipWidth, JACK_LEG_RATIO.rest, JACK_LEG_RATIO.full)
    const bothArms = progress(Math.min(...arms.angles), JACK_ARM_ANGLE.rest, JACK_ARM_ANGLE.full)
    return {
      depth: Math.min(legs, bothArms),
      confidence: Math.min(arms.confidence, leftHip.v, rightHip.v, leftAnkle.v, rightAnkle.v),
      matching: torsoAngle >= 53 && avgKneeAngle >= 130,
      neutral: legs <= 0.18 && Math.max(...arms.angles) <= 50,
    }
  }, exercise === 'pushup' ? 0.32 : 0)
}
