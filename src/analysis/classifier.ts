import type { Exercise, PoseFrame, SegmentKind } from '../types'
import {
  extractTimelineFeatures,
  smoothTimelineFeatures,
  type FrameFeatures,
} from './features'

export type ExerciseScores = Record<Exercise, number>

export interface WindowClassification {
  kind: SegmentKind
  exercise?: Exercise
  confidence: number
  scores: ExerciseScores
  restScore: number
  motionEnergy: number
  usableRatio: number
}

export interface FrameClassification extends WindowClassification {
  time: number
  usable: boolean
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

function ramp(value: number | null, low: number, high: number): number {
  if (value === null || !Number.isFinite(value)) return 0
  if (high === low) return value >= high ? 1 : 0
  return clamp01((value - low) / (high - low))
}

function meanOf(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (valid.length === 0) return null
  return valid.reduce((a, b) => a + b, 0) / valid.length
}

function minOf(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (valid.length === 0) return null
  return Math.min(...valid)
}

function maxOf(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (valid.length === 0) return null
  return Math.max(...valid)
}

function rangeOf(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (valid.length < 2) return null
  return Math.max(...valid) - Math.min(...valid)
}

function scoreJumpingJack(usable: FrameFeatures[], windowSize: number, torsoAngle: number | null): number {
  const paired = usable.flatMap(frame =>
    frame.jackArmElevation !== null && frame.ankleSpread !== null
      ? [{ arms: frame.jackArmElevation, legs: frame.ankleSpread }]
      : [],
  )
  if (paired.length < 3 || paired.length / windowSize < 0.5) return 0

  const arms = paired.map(frame => frame.arms)
  const legs = paired.map(frame => frame.legs)
  const armMotion = ramp(rangeOf(arms), 0.22, 0.55)
  const legMotion = ramp(rangeOf(legs), 0.14, 0.40)
  const upright = ramp(torsoAngle, 45, 65)
  const armsRaised = ramp(maxOf(arms), -0.10, 0.20)
  const straightLegs = ramp(meanOf(usable.map(frame => frame.avgKneeAngle)), 115, 145)
  const pose = Math.min(armMotion, legMotion, upright, armsRaised)
  if (pose === 0) return 0

  // Use paired samples: unrelated or opposite-phase movement can have large
  // independent ranges without the arms and legs opening together.
  const armMean = arms.reduce((sum, value) => sum + value, 0) / paired.length
  const legMean = legs.reduce((sum, value) => sum + value, 0) / paired.length
  let covariance = 0
  let armVariance = 0
  let legVariance = 0
  for (const frame of paired) {
    const arm = frame.arms - armMean
    const leg = frame.legs - legMean
    covariance += arm * leg
    armVariance += arm * arm
    legVariance += leg * leg
  }
  const coordination = ramp(covariance / Math.sqrt(armVariance * legVariance), 0.2, 0.7)
  return pose * coordination * straightLegs
}

export function classifyFeatureWindow(
  windowFeatures: FrameFeatures[],
): WindowClassification {
  const zeroScores: ExerciseScores = {
    squat: 0,
    pushup: 0,
    'jumping-jack': 0,
    lunge: 0,
    plank: 0,
  }

  if (windowFeatures.length === 0) {
    return {
      kind: 'unknown',
      confidence: 0,
      scores: zeroScores,
      restScore: 0,
      motionEnergy: 0,
      usableRatio: 0,
    }
  }

  const usable = windowFeatures.filter(f => f.usable)
  const usableRatio = usable.length / windowFeatures.length

  if (usable.length === 0 || usableRatio < 0.5) {
    return {
      kind: 'unknown',
      confidence: clamp01(Math.max(0.05, usableRatio * 0.45)),
      scores: zeroScores,
      restScore: 0,
      motionEnergy: 0,
      usableRatio,
    }
  }

  const meanVisibility =
    usable.reduce((acc, f) => acc + f.visibility, 0) / usable.length
  const meanMotionEnergy =
    usable.reduce((acc, f) => acc + f.motionEnergy, 0) / usable.length

  const meanTorsoAngle = meanOf(usable.map(f => f.torsoAngle))
  const meanProneAngle = meanOf(usable.map(f => f.proneAngle))
  const meanBodyAlignment = meanOf(usable.map(f => f.bodyAlignment))

  const minKneeAngle = minOf(usable.map(f => f.minKneeAngle))
  const kneeRange = maxOf([
    rangeOf(usable.map(f => f.leftKneeAngle)),
    rangeOf(usable.map(f => f.rightKneeAngle)),
  ])

  const kneeAsymmetry = usable.map(f => f.kneeAsymmetry)
  const meanKneeAsymmetry = meanOf(kneeAsymmetry)
  const peakKneeAsymmetry = maxOf(kneeAsymmetry)
  const meanKneeYDiff = meanOf(usable.map(f => f.kneeYDiff))
  const hipYRange = rangeOf(usable.map(f => f.hipY))
  const hipDepthRange = rangeOf(usable.map(f => f.hipDepth))
  const kneeRelRange = rangeOf(usable.map(f => f.kneeYRelativeToHip))
  const shoulderYRange = rangeOf(usable.map(f => f.shoulderY))

  const minElbowAngle = minOf(usable.map(f => f.minElbowAngle))
  const elbowRange = maxOf([
    rangeOf(usable.map(f => f.leftElbowAngle)),
    rangeOf(usable.map(f => f.rightElbowAngle)),
  ])
  const elbowDepthRange = rangeOf(usable.map(f => f.elbowDepth))
  const shoulderDepthRange = rangeOf(usable.map(f => f.shoulderDepth))

  const ankleSpreadRange = rangeOf(usable.map(f => f.ankleSpread))

  const maxWristElevation = maxOf(usable.map(f => f.wristElevation))
  const wristElevationRange = rangeOf(usable.map(f => f.wristElevation))

  const maxStagger = maxOf(usable.map(f => f.staggerRatio))
  const staggerRange = rangeOf(usable.map(f => f.staggerRatio))
  const maxLegDepthStagger = maxOf(usable.map(f => f.legDepthStagger))
  const maxKneeYDiff = maxOf(usable.map(f => f.kneeYDiff))

  const jumpingJackScore = scoreJumpingJack(usable, windowFeatures.length, meanTorsoAngle)
  const jackConflict = 1 - 0.75 * jumpingJackScore

  // High knees, kicks and standing quad stretches can flex a knee as far as
  // a squat/lunge. The working foot rises, instead of the hips lowering
  // between two supported feet. Require repeated evidence before rejecting.
  const bentWithFeet = usable.filter(frame =>
    frame.ankleHeightDifference !== null && frame.minKneeAngle !== null && frame.minKneeAngle < 135,
  )
  const footLiftRatio = bentWithFeet.length >= 3
    ? bentWithFeet.filter(frame => (frame.ankleHeightDifference ?? 0) > 0.60).length / bentWithFeet.length
    : 0
  const groundedStrength = 1 - ramp(footLiftRatio, 0.42, 0.78)

  // 1. Squat score: upright torso + symmetric lower-body flexion/vertical drop
  const uprightSquat =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 22, 44) : 0.85
  const lowerBodyMotion = Math.max(
    ramp(kneeRange, 12, 43),
    ramp(kneeRelRange, 0.12, 0.36),
  )
  const lowerBodyDepth = Math.max(ramp(minKneeAngle, 155, 105), ramp(kneeRelRange, 0.14, 0.40))
  const squatDepthSignal = lowerBodyMotion * Math.max(lowerBodyDepth, ramp(hipDepthRange, 0.10, 0.40))
  // Mild persistent left/right differences are common in 3/4 views and should
  // not erase a squat; reserve the penalty for strong asymmetry or split stance.
  const asymPenalty = Math.max(
    ramp(meanKneeAsymmetry, 32, 55),
    maxStagger !== null ? ramp(maxStagger, 0.70, 0.95) : 0,
  )
  const squatSymmetryFactor = clamp01(1 - asymPenalty)
  const squatScore = clamp01(
    uprightSquat * squatDepthSignal * squatSymmetryFactor * jackConflict * groundedStrength,
  )

  // 2. Lunge score: upright torso + knee/hip depth + asymmetric split-leg stance
  const uprightLunge =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 28, 50) : 0.85
  const lungeAsymSignal = Math.max(
    ramp(peakKneeAsymmetry, 14, 32),
    ramp(maxStagger, 0.30, 0.80),
    ramp(maxKneeYDiff, 0.16, 0.42),
    ramp(maxLegDepthStagger, 0.30, 0.80),
  )
  const lungeDepthSignal = Math.max(
    ramp(kneeRange, 12, 48),
    ramp(minKneeAngle !== null ? 155 - minKneeAngle : null, 12, 48),
    ramp(staggerRange, 0.16, 0.55),
    ramp(hipYRange, 0.04, 0.18),
    ramp(kneeRelRange, 0.10, 0.35),
  )
  const rawLungeScore = clamp01(
    uprightLunge * lungeDepthSignal * lungeAsymSignal * jackConflict * groundedStrength,
  )
  // Projection can make diagonal squats look split-stanced, while ordinary
  // squats in 3/4 view may have one knee appear lower. Keep squat depth when
  // either the torso leans with compact feet, or both knees descend together.
  const diagonalSquatProjection =
    meanTorsoAngle !== null &&
    meanTorsoAngle < 75 &&
    (maxStagger ?? 0) < 0.55 &&
    (meanKneeYDiff ?? 0) > 0.12
  const symmetricSquatProjection =
    lowerBodyMotion > 0.4 &&
    lowerBodyDepth > 0.4 &&
    maxStagger !== null && maxStagger < 0.65 &&
    (maxLegDepthStagger ?? 0) < 0.55 &&
    (meanKneeYDiff ?? 0) < 0.12
  const lungeScore =
    diagonalSquatProjection || symmetricSquatProjection
      ? Math.min(rawLungeScore, 0.35)
      : rawLungeScore

  // 4. Push-up score: horizontal prone body (or front-facing depth) + dynamic elbow flexion
  // A forward lean in a diagonal squat can look "prone" in MediaPipe z even
  // though the person is upright. Require the lower body to stay quiet before
  // allowing 3D prone orientation to vote for a push-up. Clear image-plane
  // horizontality or strong elbow flexion remains useful for side/end-view
  // push-ups, where the lower body can be foreshortened.
  const proneLowerBodyStability = ramp(0.75 - lowerBodyMotion, 0.05, 0.45)
  const imagePlaneProne =
    meanTorsoAngle !== null ? ramp(45 - meanTorsoAngle, 5, 25) : 0
  const depthProneStability = Math.max(proneLowerBodyStability, ramp(elbowRange, 40, 70))
  const depthProne = ramp(meanProneAngle, 45, 20) * depthProneStability
  const proneOrientation = Math.max(imagePlaneProne, depthProne)
  const frontDepthSignal =
    elbowDepthRange !== null &&
    meanProneAngle !== null && meanProneAngle < 50 &&
    (minKneeAngle === null || minKneeAngle > 125)
      ? ramp(elbowDepthRange, 0.08, 0.25)
      : 0
  const pushupOrientation = Math.max(
    proneOrientation,
    frontDepthSignal,
  )
  const pushupFlex = Math.max(
    ramp(elbowRange, 20, 65),
    minElbowAngle !== null ? ramp(150 - minElbowAngle, 15, 55) : 0,
    ramp(elbowDepthRange, 0.08, 0.24),
    ramp(shoulderDepthRange, 0.04, 0.16),
  )
  const pushupDynamic = Math.max(
    ramp(elbowRange, 16, 38),
    ramp(elbowDepthRange, 0.06, 0.18),
    ramp(shoulderDepthRange, 0.03, 0.11),
  )
  const pushupScore = clamp01(pushupOrientation * pushupFlex * pushupDynamic)

  // 5. Plank score: horizontal straight body + sustained low motion (no pushup oscillations)
  const plankOrientation =
    ramp(meanProneAngle, 40, 18)
  const plankAlignment =
    meanBodyAlignment !== null ? ramp(0.42 - meanBodyAlignment, 0.04, 0.26) : 0.75
  const staticElbow =
    elbowRange !== null ? ramp(28 - elbowRange, 4, 18) : 1
  const staticDepth =
    elbowDepthRange !== null ? ramp(0.12 - elbowDepthRange, 0.02, 0.08) : 1
  const staticShoulder =
    shoulderYRange !== null ? ramp(0.08 - shoulderYRange, 0.01, 0.05) : 1
  const staticEnergy = ramp(0.28 - meanMotionEnergy, 0.04, 0.20)
  const plankScore = clamp01(
    plankOrientation *
      plankAlignment *
      Math.min(staticElbow, staticDepth, staticShoulder) *
      staticEnergy,
  )

  // 6. Rest score: non-horizontal neutral posture + minimal lower-body/overall motion
  const nonHorizontal =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 35, 55) : 0.9
  const lowEnergy = ramp(0.28 - meanMotionEnergy, 0.03, 0.18)
  const armsRaised = maxWristElevation !== null && maxWristElevation > -0.25
  const lowElbowWhenRaised =
    armsRaised && elbowRange !== null ? ramp(32 - elbowRange, 4, 18) : 1
  const lowJointMotion = Math.min(
    kneeRange !== null ? ramp(24 - kneeRange, 4, 16) : 1,
    lowElbowWhenRaised,
    ankleSpreadRange !== null ? ramp(0.22 - ankleSpreadRange, 0.03, 0.14) : 1,
    wristElevationRange !== null ? ramp(0.30 - wristElevationRange, 0.04, 0.18) : 1,
    hipYRange !== null ? ramp(0.075 - hipYRange, 0.01, 0.05) : 1,
  )
  const restScore = clamp01(nonHorizontal * lowEnergy * lowJointMotion)

  const scores: ExerciseScores = {
    squat: squatScore,
    pushup: pushupScore,
    'jumping-jack': jumpingJackScore,
    lunge: lungeScore,
    plank: plankScore,
  }

  const ranked = (Object.entries(scores) as Array<[Exercise, number]>).sort(
    (a, b) => b[1] - a[1],
  )
  const [bestExercise, bestScore] = ranked[0]
  const secondScore = ranked[1][1]
  const margin = bestScore - secondScore
  const visibilityFactor = clamp01(0.45 + 0.55 * meanVisibility)

  // Decide label honestly
  if (restScore >= 0.50 && bestScore < 0.48) {
    return {
      kind: 'rest',
      confidence: clamp01(restScore * visibilityFactor),
      scores,
      restScore,
      motionEnergy: meanMotionEnergy,
      usableRatio,
    }
  }

  if (bestScore >= 0.52 && margin >= 0.08) {
    return {
      kind: 'exercise',
      exercise: bestExercise,
      confidence: clamp01(bestScore * visibilityFactor),
      scores,
      restScore,
      motionEnergy: meanMotionEnergy,
      usableRatio,
    }
  }

  // Ambiguous tie or unrecognized active movement -> honest unknown
  return {
    kind: 'unknown',
    confidence: clamp01(Math.min(0.54, Math.max(0.12, bestScore * 0.65 * visibilityFactor))),
    scores,
    restScore,
    motionEnergy: meanMotionEnergy,
    usableRatio,
  }
}

export function classifyFrames(
  frames: PoseFrame[],
  windowRadiusSeconds: number = 0.75,
): FrameClassification[] {
  return classifyTimelineFeatures(smoothTimelineFeatures(extractTimelineFeatures(frames)), windowRadiusSeconds)
}

export function classifyTimelineFeatures(
  features: FrameFeatures[],
  windowRadiusSeconds: number = 0.75,
): FrameClassification[] {
  const windowAt = (idx: number, radius: number) => {
    const tMin = features[idx].time - radius
    const tMax = features[idx].time + radius
    let startIdx = idx
    while (startIdx > 0 && features[startIdx - 1].time >= tMin) {
      startIdx--
    }
    let endIdx = idx
    while (endIdx < features.length - 1 && features[endIdx + 1].time <= tMax) {
      endIdx++
    }

    return classifyFeatureWindow(features.slice(startIdx, endIdx + 1))
  }

  return features.map((center, idx) => {
    let classified = windowAt(idx, windowRadiusSeconds)
    // A slow rep may reveal only part of its depth in the short window.
    // Extend the window only when it already shows local strength movement.
    if (classified.kind === 'unknown' && center.usable && windowRadiusSeconds === 0.75 &&
        Math.max(classified.scores.squat, classified.scores.lunge, classified.scores.pushup) >= 0.18) {
      const wider = windowAt(idx, 1.25)
      const exercise = wider.exercise
      if ((exercise === 'squat' || exercise === 'lunge' || exercise === 'pushup') &&
          classified.scores[exercise] >= 0.18) {
        classified = wider
      }
    }

    if (!center.usable && classified.usableRatio < 0.65) {
      return {
        ...classified,
        kind: 'unknown',
        exercise: undefined,
        confidence: clamp01(Math.min(0.45, classified.confidence * 0.7)),
        time: center.time,
        usable: false,
      }
    }

    return {
      ...classified,
      time: center.time,
      usable: center.usable,
    }
  })
}
