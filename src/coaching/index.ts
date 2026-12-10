import { hasUsablePose, motionThresholds } from '../motion'
import type { Exercise, Landmark, PoseFrame } from '../types'

export type CameraAngle = 'front' | 'side' | 'angled' | 'unknown'

export interface PoseAssessment {
  framing: string
  angle: string
  cue?: string
  ready: boolean
}

const NOSE = 0
const L_SHOULDER = 11
const R_SHOULDER = 12
const L_ELBOW = 13
const R_ELBOW = 14
const L_WRIST = 15
const R_WRIST = 16
const L_HIP = 23
const R_HIP = 24
const L_KNEE = 25
const R_KNEE = 26
const L_ANKLE = 27
const R_ANKLE = 28

const BODY_INDICES = [
  L_SHOULDER, R_SHOULDER,
  L_ELBOW, R_ELBOW,
  L_WRIST, R_WRIST,
  L_HIP, R_HIP,
  L_KNEE, R_KNEE,
  L_ANKLE, R_ANKLE,
] as const

const MARGIN_MIN = 0.03
const MARGIN_MAX = 0.97
const MIN_SPAN = 0.22
const MAX_SPAN = 0.92
const VISIBILITY_MIN = motionThresholds.visibility
const RAD_TO_DEG = 180 / Math.PI

interface Point2D {
  x: number
  y: number
}

function usableAspect(aspectRatio: number): number {
  return Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1
}

function isFiniteCoord(lm: Landmark | undefined): lm is Landmark {
  return (
    lm !== undefined &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    Number.isFinite(lm.visibility)
  )
}

function isVisible(lm: Landmark | undefined, threshold = VISIBILITY_MIN): lm is Landmark {
  return isFiniteCoord(lm) && lm.visibility >= threshold
}

function inBounds(lm: Landmark, min = 0, max = 1): boolean {
  return lm.x >= min && lm.x <= max && lm.y >= min && lm.y <= max
}

function toPhysical(lm: Landmark, aspect: number): Point2D {
  return { x: lm.x * aspect, y: lm.y }
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function midpoint(a: Point2D | null, b: Point2D | null): Point2D | null {
  if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  return a ?? b
}

function interiorAngle(a: Point2D, b: Point2D, c: Point2D): number | null {
  const bax = a.x - b.x
  const bay = a.y - b.y
  const bcx = c.x - b.x
  const bcy = c.y - b.y
  const magBA = Math.hypot(bax, bay)
  const magBC = Math.hypot(bcx, bcy)
  if (magBA < 1e-6 || magBC < 1e-6) return null
  const cos = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)))
  return Math.acos(cos) * RAD_TO_DEG
}

function signedLineOffset(p: Point2D, a: Point2D, b: Point2D): number | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return null
  // Positive when p sits below the shoulder->ankle line in image coordinates (y downward).
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)
  const lineY = a.y + t * dy
  return (p.y - lineY) / len
}

function detectAngle(landmarks: Landmark[], aspect: number): CameraAngle {
  const lSh = isVisible(landmarks[L_SHOULDER]) ? toPhysical(landmarks[L_SHOULDER], aspect) : null
  const rSh = isVisible(landmarks[R_SHOULDER]) ? toPhysical(landmarks[R_SHOULDER], aspect) : null
  const lHip = isVisible(landmarks[L_HIP]) ? toPhysical(landmarks[L_HIP], aspect) : null
  const rHip = isVisible(landmarks[R_HIP]) ? toPhysical(landmarks[R_HIP], aspect) : null
  const lAnkle = isVisible(landmarks[L_ANKLE]) ? toPhysical(landmarks[L_ANKLE], aspect) : null
  const rAnkle = isVisible(landmarks[R_ANKLE]) ? toPhysical(landmarks[R_ANKLE], aspect) : null

  const leftChainVisible =
    isVisible(landmarks[L_SHOULDER]) && isVisible(landmarks[L_HIP]) && isVisible(landmarks[L_ANKLE])
  const rightChainVisible =
    isVisible(landmarks[R_SHOULDER]) && isVisible(landmarks[R_HIP]) && isVisible(landmarks[R_ANKLE])

  // If only one complete side is visible, the user is turned sideways.
  if (leftChainVisible !== rightChainVisible && (!lSh || !rSh || !lHip || !rHip)) {
    return 'side'
  }

  const shMid = midpoint(lSh, rSh)
  const hipMid = midpoint(lHip, rHip)
  const ankleMid = midpoint(lAnkle, rAnkle)

  let torsoLen = shMid && hipMid ? dist(shMid, hipMid) : 0
  if (torsoLen < 0.06 && shMid && ankleMid) {
    torsoLen = dist(shMid, ankleMid) * 0.45
  }
  if (torsoLen < 0.05) {
    return 'unknown'
  }

  const ratios: number[] = []
  if (lSh && rSh) {
    ratios.push(dist(lSh, rSh) / torsoLen)
  }
  if (lHip && rHip) {
    ratios.push(dist(lHip, rHip) / torsoLen)
  }

  if (ratios.length === 0) {
    return leftChainVisible || rightChainVisible ? 'side' : 'unknown'
  }

  const widthRatio = lSh && rSh ? ratios[0] : ratios.reduce((s, v) => s + v, 0) / ratios.length
  const hipRatio = lHip && rHip ? dist(lHip, rHip) / torsoLen : widthRatio

  // Side view: shoulder/hip pairs nearly overlap or one side is strongly occluded.
  if (widthRatio < 0.26 && hipRatio < 0.24) return 'side'
  if (leftChainVisible !== rightChainVisible && widthRatio < 0.36) return 'side'

  // Optional 3D yaw check when z-depth differs substantially between shoulders.
  const lShLm = landmarks[L_SHOULDER]
  const rShLm = landmarks[R_SHOULDER]
  if (
    lSh &&
    rSh &&
    isVisible(lShLm) &&
    isVisible(rShLm) &&
    Number.isFinite(lShLm.z) &&
    Number.isFinite(rShLm.z)
  ) {
    const zDiff = Math.abs(lShLm.z - rShLm.z) * aspect
    if (zDiff > 0.08 && zDiff > dist(lSh, rSh) * 0.65) {
      return 'angled'
    }
  }

  // Front view: shoulders and hips span cleanly across the torso axis.
  if (widthRatio >= 0.55 && hipRatio >= 0.28) return 'front'

  return 'angled'
}

function formatAngle(detected: CameraAngle, exercise?: Exercise): string {
  if (detected === 'unknown') {
    return 'Waiting for full body to check camera angle'
  }
  if (!exercise) {
    if (detected === 'front') return 'Front view'
    if (detected === 'side') return 'Side view'
    return 'Angled (3/4) view'
  }

  switch (exercise) {
    case 'squat':
      if (detected === 'side') return 'Side view — good angle for squats'
      if (detected === 'angled') return 'Angled view — good angle for squats'
      return 'Front view — turn 45°–90° sideways for clearer knee depth'

    case 'pushup':
      if (detected === 'side') return 'Side view — good angle for push-ups'
      if (detected === 'angled') return 'Angled view — good angle for push-ups'
      return 'Front view — turn sideways so elbow bend stays visible'

    case 'jumping-jack':
      if (detected === 'front') return 'Front view — good angle for jumping jacks'
      if (detected === 'angled') return 'Angled view — face the camera squarely for best tracking'
      return 'Side view — face the camera so arm and leg spread are visible'

    case 'lunge':
      if (detected === 'side') return 'Side view — good angle for lunges'
      if (detected === 'angled') return 'Angled view — good angle for lunges'
      return 'Front view — a slight side angle makes stride depth easier to track'

    case 'plank':
      if (detected === 'side') return 'Side view — good angle for planks'
      if (detected === 'angled') return 'Angled view — turn sideways to show shoulder-to-ankle line'
      return 'Front view — turn sideways to show shoulder-to-ankle alignment'
  }
}

function buildCue(landmarks: Landmark[], aspect: number, exercise?: Exercise): string | undefined {
  if (!exercise) return undefined

  const lSh = isVisible(landmarks[L_SHOULDER]) ? toPhysical(landmarks[L_SHOULDER], aspect) : null
  const rSh = isVisible(landmarks[R_SHOULDER]) ? toPhysical(landmarks[R_SHOULDER], aspect) : null
  const lEl = isVisible(landmarks[L_ELBOW]) ? toPhysical(landmarks[L_ELBOW], aspect) : null
  const rEl = isVisible(landmarks[R_ELBOW]) ? toPhysical(landmarks[R_ELBOW], aspect) : null
  const lWr = isVisible(landmarks[L_WRIST]) ? toPhysical(landmarks[L_WRIST], aspect) : null
  const rWr = isVisible(landmarks[R_WRIST]) ? toPhysical(landmarks[R_WRIST], aspect) : null
  const lHip = isVisible(landmarks[L_HIP]) ? toPhysical(landmarks[L_HIP], aspect) : null
  const rHip = isVisible(landmarks[R_HIP]) ? toPhysical(landmarks[R_HIP], aspect) : null
  const lKnee = isVisible(landmarks[L_KNEE]) ? toPhysical(landmarks[L_KNEE], aspect) : null
  const rKnee = isVisible(landmarks[R_KNEE]) ? toPhysical(landmarks[R_KNEE], aspect) : null
  const lAnkle = isVisible(landmarks[L_ANKLE]) ? toPhysical(landmarks[L_ANKLE], aspect) : null
  const rAnkle = isVisible(landmarks[R_ANKLE]) ? toPhysical(landmarks[R_ANKLE], aspect) : null

  const shMid = midpoint(lSh, rSh)
  const hipMid = midpoint(lHip, rHip)
  const ankleMid = midpoint(lAnkle, rAnkle)
  const wrMid = midpoint(lWr, rWr)

  const torsoScale = shMid && hipMid ? Math.max(0.08, dist(shMid, hipMid)) : 0.25
  // 90° = vertical torso, 0° = horizontal torso.
  const torsoAngle =
    shMid && hipMid
      ? Math.atan2(Math.abs(shMid.y - hipMid.y), Math.abs(shMid.x - hipMid.x)) * RAD_TO_DEG
      : null

  const leftKneeAngle = lHip && lKnee && lAnkle ? interiorAngle(lHip, lKnee, lAnkle) : null
  const rightKneeAngle = rHip && rKnee && rAnkle ? interiorAngle(rHip, rKnee, rAnkle) : null
  const kneeAngles = [leftKneeAngle, rightKneeAngle].filter((v): v is number => v !== null)
  const minKnee = kneeAngles.length > 0 ? Math.min(...kneeAngles) : null

  if (exercise === 'squat') {
    if (minKnee !== null && minKnee < 140) {
      if (torsoAngle !== null && torsoAngle < 42) {
        return 'Keep your chest lifted as you lower into the squat'
      }
      if (leftKneeAngle !== null && rightKneeAngle !== null && Math.abs(leftKneeAngle - rightKneeAngle) > 25) {
        return 'Distribute weight evenly across both legs'
      }
    }
    return undefined
  }

  if (exercise === 'lunge') {
    if (minKnee !== null && minKnee < 145) {
      if (torsoAngle !== null && torsoAngle < 55) {
        return 'Keep your torso tall as you lower into the lunge'
      }
      if (lKnee && rKnee && lHip && rHip) {
        const kneeSep = Math.abs(lKnee.x - rKnee.x) / torsoScale
        const hipSep = Math.abs(lHip.x - rHip.x) / torsoScale
        const ankleSep = lAnkle && rAnkle ? Math.abs(lAnkle.x - rAnkle.x) / torsoScale : 0
        if (Math.max(kneeSep, ankleSep) - hipSep < 0.2) {
          return 'Use a steady split stance to keep balance'
        }
      }
    }
    return undefined
  }

  if (exercise === 'pushup' || exercise === 'plank') {
    if (torsoAngle !== null && torsoAngle < 40 && shMid && hipMid && ankleMid) {
      const offset = signedLineOffset(hipMid, shMid, ankleMid)
      if (offset !== null) {
        if (offset > 0.07) {
          return 'Engage your core to keep your hips from dipping'
        }
        if (offset < -0.07) {
          return 'Lower your hips slightly to align shoulders and ankles'
        }
      }
    }
    if (exercise === 'pushup' && torsoAngle !== null && torsoAngle < 45) {
      const leftElbow = lSh && lEl && lWr ? interiorAngle(lSh, lEl, lWr) : null
      const rightElbow = rSh && rEl && rWr ? interiorAngle(rSh, rEl, rWr) : null
      const elbows = [leftElbow, rightElbow].filter((v): v is number => v !== null)
      if (elbows.length > 0 && Math.min(...elbows) < 130 && Math.min(...elbows) > 105) {
        return 'Lower with steady control before pressing back up'
      }
    }
    return undefined
  }

  if (exercise === 'jumping-jack') {
    if (lHip && rHip && lAnkle && rAnkle && shMid && wrMid) {
      const hipWidth = Math.max(0.04, Math.abs(lHip.x - rHip.x))
      const legRatio = Math.abs(lAnkle.x - rAnkle.x) / hipWidth
      const armsRaised = (shMid.y - wrMid.y) / torsoScale
      if (legRatio > 1.8 && armsRaised < 0.15) {
        return 'Reach your arms overhead as your feet step wide'
      }
      if (armsRaised > 0.4 && legRatio < 1.1) {
        return 'Match your foot width to your overhead arm reach'
      }
    }
    return undefined
  }

  return undefined
}

/**
 * Assesses camera framing, margins, viewing angle, and conservative form cues from a single pose frame.
 * Safe to call with empty or partial pose frames before the camera or tracker is ready.
 */
export function assessPose(frame: PoseFrame, exercise?: Exercise): PoseAssessment {
  const landmarks = Array.isArray(frame?.landmarks) ? frame.landmarks : []
  const aspect = usableAspect(frame?.aspectRatio ?? 1)

  const visibleBody: Array<{ index: number; lm: Landmark }> = []
  for (const index of BODY_INDICES) {
    const lm = landmarks[index]
    if (isVisible(lm)) visibleBody.push({ index, lm })
  }

  if (visibleBody.length === 0 && !isVisible(landmarks[NOSE])) {
    return {
      framing: 'Step into frame so your full body is visible',
      angle: 'Waiting for full body to check camera angle',
      ready: false,
    }
  }

  const hasUpper = isVisible(landmarks[L_SHOULDER]) || isVisible(landmarks[R_SHOULDER])
  const hasHips = isVisible(landmarks[L_HIP]) || isVisible(landmarks[R_HIP])
  const hasLower =
    isVisible(landmarks[L_KNEE]) ||
    isVisible(landmarks[R_KNEE]) ||
    isVisible(landmarks[L_ANKLE]) ||
    isVisible(landmarks[R_ANKLE])

  const detectedAngle = detectAngle(landmarks, aspect)
  const angle = formatAngle(detectedAngle, exercise)

  if (!hasLower && (hasUpper || isVisible(landmarks[NOSE]))) {
    return {
      framing: 'Lower body out of frame — step back or tilt camera down',
      angle,
      ready: false,
    }
  }

  if (!hasUpper && (hasHips || hasLower)) {
    return {
      framing: 'Upper body out of frame — step back or tilt camera up',
      angle,
      ready: false,
    }
  }

  const marginSamples: Array<{ index: number; lm: Landmark }> = [...visibleBody]
  if (isVisible(landmarks[NOSE])) {
    marginSamples.push({ index: NOSE, lm: landmarks[NOSE] })
  }

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const { lm } of marginSamples) {
    if (lm.x < minX) minX = lm.x
    if (lm.x > maxX) maxX = lm.x
    if (lm.y < minY) minY = lm.y
    if (lm.y > maxY) maxY = lm.y
  }

  const spanX = maxX - minX
  const spanY = maxY - minY
  const clippedOut = marginSamples.some(({ lm }) => !inBounds(lm, 0, 1))

  if (clippedOut || minY < MARGIN_MIN || maxY > MARGIN_MAX || minX < MARGIN_MIN || maxX > MARGIN_MAX) {
    if (minY < MARGIN_MIN && maxY > MARGIN_MAX) {
      return {
        framing: 'Body fills vertical frame — step back for margin top and bottom',
        angle,
        ready: false,
      }
    }
    if (minY < MARGIN_MIN) {
      return {
        framing: 'Near top edge — step back or tilt camera slightly up',
        angle,
        ready: false,
      }
    }
    if (maxY > MARGIN_MAX) {
      return {
        framing: 'Feet near bottom edge — step back or tilt camera slightly down',
        angle,
        ready: false,
      }
    }
    return {
      framing: 'Near side edge — center your body in the frame',
      angle,
      ready: false,
    }
  }

  if (Math.max(spanX, spanY) < MIN_SPAN) {
    return {
      framing: 'Too far from camera — move closer so joints are clear',
      angle,
      ready: false,
    }
  }

  if (spanX > MAX_SPAN || spanY > MAX_SPAN) {
    return {
      framing: 'Very close to frame edges — step back slightly for margin',
      angle,
      ready: false,
    }
  }

  const safeFrame: PoseFrame = {
    time: Number.isFinite(frame?.time) ? frame.time : 0,
    landmarks,
    aspectRatio: aspect,
  }
  const usable = hasUsablePose(safeFrame)
  if (!usable) {
    return {
      framing: 'Show at least one full side from shoulder to ankle',
      angle,
      ready: false,
    }
  }

  if (exercise === 'pushup') {
    const hasArm =
      (isVisible(landmarks[L_SHOULDER]) && isVisible(landmarks[L_ELBOW]) && isVisible(landmarks[L_WRIST])) ||
      (isVisible(landmarks[R_SHOULDER]) && isVisible(landmarks[R_ELBOW]) && isVisible(landmarks[R_WRIST]))
    if (!hasArm) {
      return {
        framing: 'Keep shoulders, elbows, and wrists visible in frame',
        angle,
        ready: false,
      }
    }
  }

  if (exercise === 'jumping-jack') {
    const bothSides =
      isVisible(landmarks[L_SHOULDER]) &&
      isVisible(landmarks[R_SHOULDER]) &&
      isVisible(landmarks[L_WRIST]) &&
      isVisible(landmarks[R_WRIST]) &&
      isVisible(landmarks[L_HIP]) &&
      isVisible(landmarks[R_HIP]) &&
      isVisible(landmarks[L_ANKLE]) &&
      isVisible(landmarks[R_ANKLE])
    if (!bothSides) {
      return {
        framing: 'Keep both arms and both ankles visible inside the frame',
        angle,
        ready: false,
      }
    }
    if (detectedAngle === 'side') {
      return {
        framing: 'Full body framed with comfortable margins',
        angle,
        ready: false,
      }
    }
  }

  const cue = buildCue(landmarks, aspect, exercise)
  return {
    framing: 'Full body framed with comfortable margins',
    angle,
    ...(cue ? { cue } : {}),
    ready: true,
  }
}
