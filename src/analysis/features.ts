import { motionThresholds } from '../motion/thresholds'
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
  proneAngle: number | null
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
  hipDepth: number | null
  shoulderY: number | null
  shoulderDepth: number | null
  kneeYRelativeToHip: number | null
  ankleSpread: number | null
  ankleHeightDifference: number | null
  wristElevation: number | null
  jackArmElevation: number | null
  wristSpread: number | null
  staggerRatio: number | null
  legDepthStagger: number | null
  kneeYDiff: number | null
  motionEnergy: number
  points: Partial<Record<number, Point2D>>
}

function isVisible(lm: Landmark | undefined): lm is Landmark {
  return (
    lm !== undefined &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    lm.x >= 0 && lm.x <= 1 &&
    lm.y >= 0 && lm.y <= 1 &&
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

function angleDeg2D(a: Point2D, b: Point2D, c: Point2D): number | null {
  const bax = a.x - b.x
  const bay = a.y - b.y
  const bcx = c.x - b.x
  const bcy = c.y - b.y
  const magBA = Math.hypot(bax, bay)
  const magBC = Math.hypot(bcx, bcy)
  if (magBA < 1e-6 || magBC < 1e-6) return null
  const cos = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)))
  return (Math.acos(cos) * 180) / Math.PI
}

function angleDeg3D(a: Landmark, b: Landmark, c: Landmark, aspect: number): number | null {
  const bax = (a.x - b.x) * aspect
  const bay = a.y - b.y
  // MediaPipe z is expressed on roughly the same scale as normalized x.
  const hasDepth = [a.z, b.z, c.z].every(Number.isFinite)
  const baz = hasDepth ? (a.z - b.z) * aspect : 0
  const bcx = (c.x - b.x) * aspect
  const bcy = c.y - b.y
  const bcz = hasDepth ? (c.z - b.z) * aspect : 0
  const magBA = Math.hypot(bax, bay, baz)
  const magBC = Math.hypot(bcx, bcy, bcz)
  if (magBA < 1e-6 || magBC < 1e-6) return null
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
  const visibleCore = CORE_INDICES.filter(i => isVisible(frame.landmarks[i])).length
  if (visibleCore >= 4) return true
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
      proneAngle: null,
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
      hipDepth: null,
      shoulderY: null,
      shoulderDepth: null,
      kneeYRelativeToHip: null,
      ankleSpread: null,
      ankleHeightDifference: null,
      wristElevation: null,
      jackArmElevation: null,
      wristSpread: null,
      staggerRatio: null,
      legDepthStagger: null,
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
  // Use the same side(s) for both ends of the torso so occlusion cannot tilt the
  // estimated torso just by hiding a shoulder or hip.
  const torsoShoulder = midpoint2D(lHip ? lSh : null, rHip ? rSh : null)
  const torsoHip = midpoint2D(lSh ? lHip : null, rSh ? rHip : null)
  const kneeMid = midpoint2D(lKnee, rKnee)
  const ankleMid = midpoint2D(lAnkle, rAnkle)
  const wrMid = midpoint2D(lWr, rWr)

  // Body scale estimation (prefer torso length, fallback to leg or upper-body span)
  let bodyScale = 0.25
  if (torsoShoulder && torsoHip) {
    const torso = distance2D(torsoShoulder, torsoHip)
    if (torso > 0.025) bodyScale = torso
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
  const torsoAngle =
    torsoShoulder && torsoHip
      ? (Math.atan2(Math.abs(torsoShoulder.y - torsoHip.y), Math.abs(torsoShoulder.x - torsoHip.x)) * 180) / Math.PI
      : null
  const torsoDepths: number[] = []
  for (const [shoulder, hip] of [[L_SHOULDER, L_HIP], [R_SHOULDER, R_HIP]]) {
    if (pts[shoulder] && pts[hip] && Number.isFinite(lms[shoulder].z) && Number.isFinite(lms[hip].z)) {
      torsoDepths.push((lms[shoulder].z - lms[hip].z) * aspect)
    }
  }
  const torsoDepth = torsoDepths.length ? torsoDepths.reduce((sum, depth) => sum + depth, 0) / torsoDepths.length : 0
  const proneAngle = torsoShoulder && torsoHip
    ? Math.atan2(Math.abs(torsoShoulder.y - torsoHip.y), Math.hypot(torsoShoulder.x - torsoHip.x, torsoDepth)) * 180 / Math.PI
    : null

  const bodyAlignment =
    shMid && hipMid && ankleMid && distance2D(shMid, ankleMid) > 0.1
      ? pointToLineDistance(hipMid, shMid, ankleMid) / distance2D(shMid, ankleMid)
      : null

  // Depth supplies the bend that's foreshortened in a frontal view. Shoulder
  // width alone is ambiguous in 3/4 poses; large left/right shoulder depth
  // separation means the person is turned and MediaPipe's knee depth can
  // exaggerate a normal squat into a lunge.
  const shoulderWidth = lSh && rSh ? Math.abs(lSh.x - rSh.x) : 0
  const shoulderDepthSeparation =
    Number.isFinite(lms[L_SHOULDER]?.z) && Number.isFinite(lms[R_SHOULDER]?.z)
      ? Math.abs(lms[L_SHOULDER].z - lms[R_SHOULDER].z) * aspect
      : Infinity
  const frontFacing =
    lSh && rSh &&
    shoulderWidth > 0.7 * bodyScale &&
    shoulderDepthSeparation < 0.75 * shoulderWidth
  const kneeAngle = (hip: number, knee: number, ankle: number) => {
    const a = pts[hip], b = pts[knee], c = pts[ankle]
    if (!a || !b || !c) return null
    return frontFacing ? angleDeg3D(lms[hip], lms[knee], lms[ankle], aspect) : angleDeg2D(a, b, c)
  }
  const leftKneeAngle = kneeAngle(L_HIP, L_KNEE, L_ANKLE)
  const rightKneeAngle = kneeAngle(R_HIP, R_KNEE, R_ANKLE)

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
  const shoulderDepths: number[] = []
  if (lSh && lWr) shoulderDepths.push(lSh.y - lWr.y)
  if (rSh && rWr) shoulderDepths.push(rSh.y - rWr.y)
  const shoulderDepth = shoulderDepths.length
    ? shoulderDepths.reduce((sum, depth) => sum + depth, 0) / shoulderDepths.length
    : null
  const hipDepths: number[] = []
  const thighHeights: number[] = []
  for (const [hip, knee, ankle] of [[lHip, lKnee, lAnkle], [rHip, rKnee, rAnkle]]) {
    if (!hip || !knee || !ankle) continue
    const shin = distance2D(knee, ankle)
    if (shin < 0.025) continue
    hipDepths.push((hip.y - ankle.y) / shin)
    thighHeights.push((knee.y - hip.y) / shin)
  }
  const hipDepth = hipDepths.length ? hipDepths.reduce((sum, depth) => sum + depth, 0) / hipDepths.length : null
  const kneeYRelativeToHip = thighHeights.length
    ? thighHeights.reduce((sum, height) => sum + height, 0) / thighHeights.length
    : null

  const ankleSpread =
    lAnkle && rAnkle ? Math.abs(lAnkle.x - rAnkle.x) / bodyScale : null
  const ankleHeightDifference =
    lAnkle && rAnkle ? Math.abs(lAnkle.y - rAnkle.y) / bodyScale : null
  const wristElevation =
    shMid && wrMid ? (shMid.y - wrMid.y) / bodyScale : null
  const jackArmElevation =
    lSh && rSh && lWr && rWr
      ? Math.min(lSh.y - lWr.y, rSh.y - rWr.y) / bodyScale
      : null
  const wristSpread =
    lWr && rWr ? Math.abs(lWr.x - rWr.x) / bodyScale : null

  // Compare each leg with its own hip. Feet simply being wide is not a split stance.
  let staggerRatio: number | null = null
  if (lKnee && rKnee && lHip && rHip) {
    const kneeOffset = Math.abs(Math.abs(lKnee.x - lHip.x) - Math.abs(rKnee.x - rHip.x))
    const ankleOffset = lAnkle && rAnkle
      ? Math.abs(Math.abs(lAnkle.x - lHip.x) - Math.abs(rAnkle.x - rHip.x))
      : 0
    staggerRatio = Math.max(kneeOffset, ankleOffset) / bodyScale
  }

  const legDepthStagger = frontFacing && lHip && rHip && lKnee && rKnee &&
      lAnkle && rAnkle &&
      [L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANKLE, R_ANKLE].every(index => Number.isFinite(lms[index].z))
    ? Math.max(
        Math.abs(
          (lms[L_KNEE].z - lms[L_HIP].z) -
          (lms[R_KNEE].z - lms[R_HIP].z),
        ),
        Math.abs(
          (lms[L_ANKLE].z - lms[L_HIP].z) -
          (lms[R_ANKLE].z - lms[R_HIP].z),
        ),
      ) * aspect / bodyScale
    : null

  const kneeYDiff =
    lKnee && rKnee ? Math.abs(lKnee.y - rKnee.y) / bodyScale : null

  return {
    time: frame.time,
    usable: true,
    visibility,
    bodyScale,
    torsoAngle,
    proneAngle,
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
    hipDepth,
    shoulderY,
    shoulderDepth,
    kneeYRelativeToHip,
    ankleSpread,
    ankleHeightDifference,
    wristElevation,
    jackArmElevation,
    wristSpread,
    staggerRatio,
    legDepthStagger,
    kneeYDiff,
    motionEnergy: 0,
    points: pts,
  }
}

function rotatedFrameVotes(frames: PoseFrame[]): {
  eligible: number
  rotate: number
  horizontalParallel: number
  parallel: number
} {
  const counts = { eligible: 0, rotate: 0, horizontalParallel: 0, parallel: 0 }
  for (const frame of frames) {
    const aspect = Number.isFinite(frame.aspectRatio) && frame.aspectRatio > 0 ? frame.aspectRatio : 1
    const lms = frame.landmarks ?? []
    const sh = midpoint2D(
      getVisible(lms, L_SHOULDER) ? toAspectPoint(getVisible(lms, L_SHOULDER)!, aspect) : null,
      getVisible(lms, R_SHOULDER) ? toAspectPoint(getVisible(lms, R_SHOULDER)!, aspect) : null,
    )
    const hip = midpoint2D(
      getVisible(lms, L_HIP) ? toAspectPoint(getVisible(lms, L_HIP)!, aspect) : null,
      getVisible(lms, R_HIP) ? toAspectPoint(getVisible(lms, R_HIP)!, aspect) : null,
    )
    const wrist = midpoint2D(
      getVisible(lms, L_WRIST) ? toAspectPoint(getVisible(lms, L_WRIST)!, aspect) : null,
      getVisible(lms, R_WRIST) ? toAspectPoint(getVisible(lms, R_WRIST)!, aspect) : null,
    )
    if (!sh || !hip || !wrist) continue

    const torsoX = sh.x - hip.x
    const torsoY = sh.y - hip.y
    const armX = wrist.x - sh.x
    const armY = wrist.y - sh.y
    const torsoLength = Math.hypot(torsoX, torsoY)
    const armLength = Math.hypot(armX, armY)
    if (torsoLength < 0.04 || armLength < 0.03) continue

    const alignment = Math.abs((torsoX * armX + torsoY * armY) / (torsoLength * armLength))
    const parallel = alignment > 0.75
    const perpendicular = alignment < 0.30
    if (!parallel && !perpendicular) continue

    const torsoVertical = Math.abs(torsoY) >= Math.abs(torsoX)
    counts.eligible++
    if (parallel) {
      counts.parallel++
      if (!torsoVertical) {
        counts.rotate++
        counts.horizontalParallel++
      }
    } else if (torsoVertical) {
      // Upright arms are usually parallel to the torso. If a largely horizontal
      // arm is consistently perpendicular to a vertical torso, this may be a
      // horizontal exercise filmed after a 90-degree camera rotation.
      counts.rotate++
    }
  }
  return counts
}

/**
 * Detect videos whose standing subject is encoded sideways without rotation
 * metadata. Require many high-confidence poses and strong torso/arm agreement
 * so ordinary horizontal push-ups are not mistaken for rotated standing clips.
 */
export function normalizeVideoOrientation(frames: PoseFrame[]): PoseFrame[] {
  const votes = rotatedFrameVotes(frames)
  if (
    votes.eligible < 40 ||
    votes.parallel / votes.eligible < 0.65 ||
    votes.horizontalParallel / Math.max(1, votes.parallel) < 0.80 ||
    votes.rotate / votes.eligible < 0.80
  ) {
    return frames
  }

  const first = frames.find(frame => {
    const nose = getVisible(frame.landmarks ?? [], 0)
    const ankle = midpoint2D(
      getVisible(frame.landmarks ?? [], L_ANKLE),
      getVisible(frame.landmarks ?? [], R_ANKLE),
    )
    return nose && ankle && Math.abs(nose.x - ankle.x) > 0.02
  })
  const nose = first ? getVisible(first.landmarks, 0) : null
  const ankle = first
    ? midpoint2D(getVisible(first.landmarks, L_ANKLE), getVisible(first.landmarks, R_ANKLE))
    : null
  if (!nose || !ankle) return frames

  // Point the head toward the top of the normalized frame whichever way the
  // source was rolled. Rotating coordinates also requires swapping aspect.
  const rotateClockwise = nose.x < ankle.x
  return frames.map(frame => {
    const aspect = Number.isFinite(frame.aspectRatio) && frame.aspectRatio > 0 ? frame.aspectRatio : 1
    return {
      ...frame,
      aspectRatio: 1 / aspect,
      landmarks: (frame.landmarks ?? []).map(point => ({
        ...point,
        x: rotateClockwise ? 1 - point.y : point.y,
        y: rotateClockwise ? point.x : 1 - point.x,
        z: point.z * aspect,
      })),
    }
  })
}

export function extractTimelineFeatures(frames: PoseFrame[]): FrameFeatures[] {
  return extractTimelineFeaturesFromNormalized(normalizeVideoOrientation(frames))
}

export function extractTimelineFeaturesFromNormalized(frames: PoseFrame[]): FrameFeatures[] {
  const raw = frames.map(extractFrameFeatures)

  for (let i = 1; i < raw.length; i++) {
    const prev = raw[i - 1]
    const curr = raw[i]
    if (!prev.usable || !curr.usable) continue
    const dt = curr.time - prev.time
    if (dt <= 1e-4 || dt > motionThresholds.graceSeconds) continue

    let sumDist = 0
    let count = 0
    let totalX = 0
    let totalY = 0
    for (const idx of CORE_INDICES) {
      const p0 = prev.points[idx]
      const p1 = curr.points[idx]
      if (p0 && p1) {
        sumDist += distance2D(p0, p1)
        totalX += p1.x - p0.x
        totalY += p1.y - p0.y
        count++
      }
    }
    if (count > 0) {
      const scale = (prev.bodyScale + curr.bodyScale) / 2
      // Discount displacement shared by all joints (camera movement) and a
      // small amount of per-frame landmark jitter.
      const relativeMotion = (sumDist - 0.65 * Math.hypot(totalX, totalY)) / count
      curr.motionEnergy = Math.max(0, relativeMotion / scale - 0.035) / dt
    }
  }

  return raw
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
      if (j !== idx && features[j].usable && Math.abs(features[j].time - f.time) <= motionThresholds.graceSeconds) {
        neighbors.push(features[j])
      }
    }
    if (neighbors.length === 0) return f

    const smooth = (key: keyof Omit<FrameFeatures, 'usable' | 'points'>) => {
      const center = f[key]
      if (center === null) return null
      const values = neighbors.map(n => n[key]).filter((value): value is number => value !== null)
      return values.length === 0 ? center : 0.6 * center + 0.4 * values.reduce((sum, value) => sum + value, 0) / values.length
    }

    return {
      ...f,
      torsoAngle: smooth('torsoAngle'),
      proneAngle: smooth('proneAngle'),
      bodyAlignment: smooth('bodyAlignment'),
      leftKneeAngle: smooth('leftKneeAngle'),
      rightKneeAngle: smooth('rightKneeAngle'),
      minKneeAngle: smooth('minKneeAngle'),
      avgKneeAngle: smooth('avgKneeAngle'),
      kneeAsymmetry: smooth('kneeAsymmetry'),
      avgHipAngle: smooth('avgHipAngle'),
      leftElbowAngle: smooth('leftElbowAngle'),
      rightElbowAngle: smooth('rightElbowAngle'),
      minElbowAngle: smooth('minElbowAngle'),
      avgElbowAngle: smooth('avgElbowAngle'),
      elbowDepth: smooth('elbowDepth'),
      hipY: smooth('hipY'),
      hipDepth: smooth('hipDepth'),
      shoulderY: smooth('shoulderY'),
      shoulderDepth: smooth('shoulderDepth'),
      kneeYRelativeToHip: smooth('kneeYRelativeToHip'),
      ankleSpread: smooth('ankleSpread'),
      wristElevation: smooth('wristElevation'),
      jackArmElevation: smooth('jackArmElevation'),
      wristSpread: smooth('wristSpread'),
      staggerRatio: smooth('staggerRatio'),
      legDepthStagger: smooth('legDepthStagger'),
      kneeYDiff: smooth('kneeYDiff'),
      motionEnergy: smooth('motionEnergy') ?? f.motionEnergy,
    }
  })
}
