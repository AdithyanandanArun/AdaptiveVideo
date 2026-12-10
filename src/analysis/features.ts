import { hasUsablePose } from '../motion'
import type { Landmark, PoseFrame } from '../types'

export const VISIBILITY_THRESHOLD = 0.45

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

const CORE_INDICES = [
  L_SHOULDER,
  R_SHOULDER,
  L_ELBOW,
  R_ELBOW,
  L_WRIST,
  R_WRIST,
  L_HIP,
  R_HIP,
  L_KNEE,
  R_KNEE,
  L_ANKLE,
  R_ANKLE,
] as const

export interface Point2D {
  x: number
  y: number
}

export interface FrameFeatures {
  time: number
  usable: boolean
  visibility: number
  bodyScale: number
  torsoAngle: number | null
  bodyAlignment: number | null
  leftKneeAngle: number | null
  rightKneeAngle: number | null
  minKneeAngle: number | null
  avgKneeAngle: number | null
  kneeAsymmetry: number | null
  avgHipAngle: number | null
  leftElbowAngle: number | null
  rightElbowAngle: number | null
  minElbowAngle: number | null
  avgElbowAngle: number | null
  elbowDepth: number | null
  hipY: number | null
  shoulderY: number | null
  kneeYRelativeToHip: number | null
  ankleSpread: number | null
  wristElevation: number | null
  wristSpread: number | null
  staggerRatio: number | null
  kneeYDiff: number | null
  motionEnergy: number
  points: Partial<Record<number, Point2D>>
}

function isVisible(lm: Landmark | undefined): lm is Landmark {
  return (
    lm !== undefined &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    Number.isFinite(lm.visibility) &&
    lm.visibility >= VISIBILITY_THRESHOLD
  )
}

function getVisible(landmarks: Landmark[], idx: number): Landmark | null {
  const lm = landmarks[idx]
  return isVisible(lm) ? lm : null
}

function toAspectPoint(lm: Landmark, aspect: number): Point2D {
  return { x: lm.x * aspect, y: lm.y }
}

function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function angleDeg2D(a: Point2D, b: Point2D, c: Point2D): number {
  const bax = a.x - b.x
  const bay = a.y - b.y
  const bcx = c.x - b.x
  const bcy = c.y - b.y
  const magBA = Math.hypot(bax, bay)
  const magBC = Math.hypot(bcx, bcy)
  if (magBA < 1e-6 || magBC < 1e-6) return 180
  const cos = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)))
  return (Math.acos(cos) * 180) / Math.PI
}

function angleDeg3D(a: Landmark, b: Landmark, c: Landmark, aspect: number): number {
  const bax = (a.x - b.x) * aspect
  const bay = a.y - b.y
  const baz = (Number.isFinite(a.z) ? a.z : 0) - (Number.isFinite(b.z) ? b.z : 0)
  const bcx = (c.x - b.x) * aspect
  const bcy = c.y - b.y
  const bcz = (Number.isFinite(c.z) ? c.z : 0) - (Number.isFinite(b.z) ? b.z : 0)
  const magBA = Math.hypot(bax, bay, baz)
  const magBC = Math.hypot(bcx, bcy, bcz)
  if (magBA < 1e-6 || magBC < 1e-6) return 180
  const cos = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy + baz * bcz) / (magBA * magBC)))
  return (Math.acos(cos) * 180) / Math.PI
}

function midpoint2D(a: Point2D | null, b: Point2D | null): Point2D | null {
  if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  return a ?? b
}

function pointToLineDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return distance2D(p, a)
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
}

export function isFrameUsable(frame: PoseFrame): boolean {
  if (!frame || !Array.isArray(frame.landmarks) || frame.landmarks.length < 11) {
    return false
  }
  const faceUsable = hasUsablePose(frame)
  const visibleCore = CORE_INDICES.filter(i => isVisible(frame.landmarks[i])).length
  if (visibleCore >= 4) return true
  if (faceUsable && visibleCore >= 3) return true
  // Support minimal 3-joint kinematic chains (e.g. shoulder-hip-ankle)
  const hasChain =
    (isVisible(frame.landmarks[L_SHOULDER]) || isVisible(frame.landmarks[R_SHOULDER])) &&
    (isVisible(frame.landmarks[L_HIP]) || isVisible(frame.landmarks[R_HIP])) &&
    (isVisible(frame.landmarks[L_ANKLE]) || isVisible(frame.landmarks[R_ANKLE]) ||
      isVisible(frame.landmarks[L_KNEE]) || isVisible(frame.landmarks[R_KNEE]))
  return hasChain && visibleCore >= 3
}

export function extractFrameFeatures(frame: PoseFrame): FrameFeatures {
  const aspect =
    Number.isFinite(frame.aspectRatio) && frame.aspectRatio > 0 ? frame.aspectRatio : 1
  const usable = isFrameUsable(frame)
  const lms = frame.landmarks ?? []

  const coreVisibleLms = CORE_INDICES.map(i => getVisible(lms, i)).filter(
    (v): v is Landmark => v !== null,
  )
  const visibility =
    coreVisibleLms.length > 0
      ? coreVisibleLms.reduce((acc, lm) => acc + lm.visibility, 0) / coreVisibleLms.length
      : 0

  if (!usable) {
    return {
      time: frame.time,
      usable: false,
      visibility,
      bodyScale: 0.25,
      torsoAngle: null,
      bodyAlignment: null,
      leftKneeAngle: null,
      rightKneeAngle: null,
      minKneeAngle: null,
      avgKneeAngle: null,
      kneeAsymmetry: null,
      avgHipAngle: null,
      leftElbowAngle: null,
      rightElbowAngle: null,
      minElbowAngle: null,
      avgElbowAngle: null,
      elbowDepth: null,
      hipY: null,
      shoulderY: null,
      kneeYRelativeToHip: null,
      ankleSpread: null,
      wristElevation: null,
      wristSpread: null,
      staggerRatio: null,
      kneeYDiff: null,
      motionEnergy: 0,
      points: {},
    }
  }

  const pts: Partial<Record<number, Point2D>> = {}
  for (const idx of CORE_INDICES) {
    const lm = getVisible(lms, idx)
    if (lm) pts[idx] = toAspectPoint(lm, aspect)
  }

  const lSh = pts[L_SHOULDER] ?? null
  const rSh = pts[R_SHOULDER] ?? null
  const lEl = pts[L_ELBOW] ?? null
  const rEl = pts[R_ELBOW] ?? null
  const lWr = pts[L_WRIST] ?? null
  const rWr = pts[R_WRIST] ?? null
  const lHip = pts[L_HIP] ?? null
  const rHip = pts[R_HIP] ?? null
  const lKnee = pts[L_KNEE] ?? null
  const rKnee = pts[R_KNEE] ?? null
  const lAnkle = pts[L_ANKLE] ?? null
  const rAnkle = pts[R_ANKLE] ?? null

  const shMid = midpoint2D(lSh, rSh)
  const hipMid = midpoint2D(lHip, rHip)
  const kneeMid = midpoint2D(lKnee, rKnee)
  const ankleMid = midpoint2D(lAnkle, rAnkle)
  const wrMid = midpoint2D(lWr, rWr)

  // Body scale estimation (prefer torso length, fallback to leg or upper-body span)
  let bodyScale = 0.25
  if (shMid && hipMid) {
    const torso = distance2D(shMid, hipMid)
    if (torso > 0.08) bodyScale = torso
  } else if (hipMid && ankleMid) {
    const leg = distance2D(hipMid, ankleMid)
    if (leg > 0.1) bodyScale = leg * 0.75
  } else if (hipMid && kneeMid) {
    const thigh = distance2D(hipMid, kneeMid)
    if (thigh > 0.05) bodyScale = Math.max(0.15, thigh * 1.4)
  } else if (shMid && wrMid) {
    const armSpan = distance2D(shMid, wrMid)
    if (armSpan > 0.08) bodyScale = Math.max(0.15, armSpan)
  }
  bodyScale = Math.max(0.12, bodyScale)

  const torsoAngle =
    shMid && hipMid
      ? (Math.atan2(Math.abs(shMid.y - hipMid.y), Math.abs(shMid.x - hipMid.x)) * 180) / Math.PI
      : null

  const bodyAlignment =
    shMid && hipMid && ankleMid && distance2D(shMid, ankleMid) > 0.1
      ? pointToLineDistance(hipMid, shMid, ankleMid) / distance2D(shMid, ankleMid)
      : null

  const leftKneeAngle =
    lHip && lKnee && lAnkle ? angleDeg2D(lHip, lKnee, lAnkle) : null
  const rightKneeAngle =
    rHip && rKnee && rAnkle ? angleDeg2D(rHip, rKnee, rAnkle) : null

  const kneeAngles = [leftKneeAngle, rightKneeAngle].filter((v): v is number => v !== null)
  const minKneeAngle = kneeAngles.length > 0 ? Math.min(...kneeAngles) : null
  const avgKneeAngle =
    kneeAngles.length > 0
      ? kneeAngles.reduce((a, b) => a + b, 0) / kneeAngles.length
      : null
  const kneeAsymmetry =
    leftKneeAngle !== null && rightKneeAngle !== null
      ? Math.abs(leftKneeAngle - rightKneeAngle)
      : null

  const leftHipAngle =
    lSh && lHip && lKnee ? angleDeg2D(lSh, lHip, lKnee) : null
  const rightHipAngle =
    rSh && rHip && rKnee ? angleDeg2D(rSh, rHip, rKnee) : null
  const hipAngles = [leftHipAngle, rightHipAngle].filter((v): v is number => v !== null)
  const avgHipAngle =
    hipAngles.length > 0
      ? hipAngles.reduce((a, b) => a + b, 0) / hipAngles.length
      : null

  const lShLm = getVisible(lms, L_SHOULDER)
  const rShLm = getVisible(lms, R_SHOULDER)
  const lElLm = getVisible(lms, L_ELBOW)
  const rElLm = getVisible(lms, R_ELBOW)
  const lWrLm = getVisible(lms, L_WRIST)
  const rWrLm = getVisible(lms, R_WRIST)

  const leftElbowAngle =
    lShLm && lElLm && lWrLm ? angleDeg3D(lShLm, lElLm, lWrLm, aspect) : null
  const rightElbowAngle =
    rShLm && rElLm && rWrLm ? angleDeg3D(rShLm, rElLm, rWrLm, aspect) : null
  const elbowAngles = [leftElbowAngle, rightElbowAngle].filter((v): v is number => v !== null)
  const minElbowAngle = elbowAngles.length > 0 ? Math.min(...elbowAngles) : null
  const avgElbowAngle =
    elbowAngles.length > 0
      ? elbowAngles.reduce((a, b) => a + b, 0) / elbowAngles.length
      : null

  const depthSamples: number[] = []
  if (lShLm && lElLm && Number.isFinite(lShLm.z) && Number.isFinite(lElLm.z)) {
    depthSamples.push(lShLm.z - lElLm.z)
  }
  if (rShLm && rElLm && Number.isFinite(rShLm.z) && Number.isFinite(rElLm.z)) {
    depthSamples.push(rShLm.z - rElLm.z)
  }
  const elbowDepth =
    depthSamples.length > 0
      ? depthSamples.reduce((a, b) => a + b, 0) / depthSamples.length
      : null

  const hipY = hipMid ? hipMid.y : null
  const shoulderY = shMid ? shMid.y : null
  const kneeYRelativeToHip =
    kneeMid && hipMid ? (kneeMid.y - hipMid.y) / bodyScale : null

  const ankleSpread =
    lAnkle && rAnkle ? Math.abs(lAnkle.x - rAnkle.x) / bodyScale : null
  const wristElevation =
    shMid && wrMid ? (shMid.y - wrMid.y) / bodyScale : null
  const wristSpread =
    lWr && rWr ? Math.abs(lWr.x - rWr.x) / bodyScale : null

  // Stride stagger beyond hip width & asymmetric knee offset (captures side-view and front-view lunges without penalizing wide-stance squats)
  let staggerRatio: number | null = null
  if (lKnee && rKnee && lHip && rHip) {
    const hipSepX = Math.abs(lHip.x - rHip.x) / bodyScale
    const kneeSepX = Math.abs(lKnee.x - rKnee.x) / bodyScale
    const ankleSepX = lAnkle && rAnkle ? Math.abs(lAnkle.x - rAnkle.x) / bodyScale : 0
    const lHipToKneeX = Math.abs(lKnee.x - lHip.x) / bodyScale
    const rHipToKneeX = Math.abs(rKnee.x - rHip.x) / bodyScale
    const asymHipKneeX = Math.abs(lHipToKneeX - rHipToKneeX)
    const strideBeyondHip = Math.max(0, Math.max(kneeSepX, ankleSepX) - hipSepX)
    staggerRatio = Math.max(strideBeyondHip, asymHipKneeX)
  }

  const kneeYDiff =
    lKnee && rKnee ? Math.abs(lKnee.y - rKnee.y) / bodyScale : null

  return {
    time: frame.time,
    usable: true,
    visibility,
    bodyScale,
    torsoAngle,
    bodyAlignment,
    leftKneeAngle,
    rightKneeAngle,
    minKneeAngle,
    avgKneeAngle,
    kneeAsymmetry,
    avgHipAngle,
    leftElbowAngle,
    rightElbowAngle,
    minElbowAngle,
    avgElbowAngle,
    elbowDepth,
    hipY,
    shoulderY,
    kneeYRelativeToHip,
    ankleSpread,
    wristElevation,
    wristSpread,
    staggerRatio,
    kneeYDiff,
    motionEnergy: 0,
    points: pts,
  }
}

export function extractTimelineFeatures(frames: PoseFrame[]): FrameFeatures[] {
  const raw = frames.map(extractFrameFeatures)

  for (let i = 1; i < raw.length; i++) {
    const prev = raw[i - 1]
    const curr = raw[i]
    if (!prev.usable || !curr.usable) continue
    const dt = curr.time - prev.time
    if (dt <= 1e-4) continue

    let sumDist = 0
    let count = 0
    for (const idx of CORE_INDICES) {
      const p0 = prev.points[idx]
      const p1 = curr.points[idx]
      if (p0 && p1) {
        sumDist += distance2D(p0, p1)
        count++
      }
    }
    if (count > 0) {
      const scale = (prev.bodyScale + curr.bodyScale) / 2
      curr.motionEnergy = sumDist / count / scale / dt
    }
  }

  return raw
}

function averageNullable(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (valid.length === 0) return null
  return valid.reduce((a, b) => a + b, 0) / valid.length
}

export function smoothTimelineFeatures(
  features: FrameFeatures[],
  radius: number = 1,
): FrameFeatures[] {
  if (features.length <= 2 || radius <= 0) return features

  return features.map((f, idx) => {
    if (!f.usable) return f
    const neighbors: FrameFeatures[] = []
    const lo = Math.max(0, idx - radius)
    const hi = Math.min(features.length - 1, idx + radius)
    for (let j = lo; j <= hi; j++) {
      if (features[j].usable) neighbors.push(features[j])
    }
    if (neighbors.length <= 1) return f

    return {
      ...f,
      torsoAngle: averageNullable(neighbors.map(n => n.torsoAngle)),
      bodyAlignment: averageNullable(neighbors.map(n => n.bodyAlignment)),
      minKneeAngle: averageNullable(neighbors.map(n => n.minKneeAngle)),
      avgKneeAngle: averageNullable(neighbors.map(n => n.avgKneeAngle)),
      kneeAsymmetry: averageNullable(neighbors.map(n => n.kneeAsymmetry)),
      avgHipAngle: averageNullable(neighbors.map(n => n.avgHipAngle)),
      minElbowAngle: averageNullable(neighbors.map(n => n.minElbowAngle)),
      avgElbowAngle: averageNullable(neighbors.map(n => n.avgElbowAngle)),
      elbowDepth: averageNullable(neighbors.map(n => n.elbowDepth)),
      hipY: averageNullable(neighbors.map(n => n.hipY)),
      shoulderY: averageNullable(neighbors.map(n => n.shoulderY)),
      kneeYRelativeToHip: averageNullable(neighbors.map(n => n.kneeYRelativeToHip)),
      ankleSpread: averageNullable(neighbors.map(n => n.ankleSpread)),
      wristElevation: averageNullable(neighbors.map(n => n.wristElevation)),
      wristSpread: averageNullable(neighbors.map(n => n.wristSpread)),
      staggerRatio: averageNullable(neighbors.map(n => n.staggerRatio)),
      kneeYDiff: averageNullable(neighbors.map(n => n.kneeYDiff)),
      motionEnergy:
        neighbors.reduce((acc, n) => acc + n.motionEnergy, 0) / neighbors.length,
    }
  })
}
