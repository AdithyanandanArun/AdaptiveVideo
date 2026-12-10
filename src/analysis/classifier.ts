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
  const meanBodyAlignment = meanOf(usable.map(f => f.bodyAlignment))

  const minKneeAngle = minOf(usable.map(f => f.minKneeAngle))
  const maxAvgKneeAngle = maxOf(usable.map(f => f.avgKneeAngle))
  const kneeRange =
    minKneeAngle !== null && maxAvgKneeAngle !== null
      ? Math.max(0, maxAvgKneeAngle - minKneeAngle)
      : rangeOf(usable.map(f => f.avgKneeAngle))

  const meanKneeAsymmetry = meanOf(usable.map(f => f.kneeAsymmetry))
  const hipYRange = rangeOf(usable.map(f => f.hipY))
  const kneeRelRange = rangeOf(usable.map(f => f.kneeYRelativeToHip))
  const shoulderYRange = rangeOf(usable.map(f => f.shoulderY))

  const minElbowAngle = minOf(usable.map(f => f.minElbowAngle))
  const maxAvgElbowAngle = maxOf(usable.map(f => f.avgElbowAngle))
  const elbowRange =
    minElbowAngle !== null && maxAvgElbowAngle !== null
      ? Math.max(0, maxAvgElbowAngle - minElbowAngle)
      : rangeOf(usable.map(f => f.avgElbowAngle))
  const elbowDepthRange = rangeOf(usable.map(f => f.elbowDepth))

  const maxAnkleSpread = maxOf(usable.map(f => f.ankleSpread))
  const ankleSpreadRange = rangeOf(usable.map(f => f.ankleSpread))

  const maxWristElevation = maxOf(usable.map(f => f.wristElevation))
  const wristElevationRange = rangeOf(usable.map(f => f.wristElevation))

  const maxStagger = maxOf(usable.map(f => f.staggerRatio))
  const staggerRange = rangeOf(usable.map(f => f.staggerRatio))
  const maxKneeYDiff = maxOf(usable.map(f => f.kneeYDiff))

  // 1. Squat score: upright torso + symmetric lower-body flexion/vertical drop
  const uprightSquat =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 22, 44) : 0.85
  const squatDepthSignal = Math.max(
    ramp(kneeRange, 16, 52),
    minKneeAngle !== null ? ramp(155 - minKneeAngle, 12, 50) : 0,
    ramp(kneeRelRange, 0.14, 0.45),
    ramp(hipYRange, 0.05, 0.20),
  )
  const asymPenalty = Math.max(
    meanKneeAsymmetry !== null ? ramp(meanKneeAsymmetry, 18, 36) : 0,
    maxStagger !== null ? ramp(maxStagger, 0.35, 0.75) : 0,
    maxKneeYDiff !== null ? ramp(maxKneeYDiff, 0.22, 0.50) : 0,
  )
  const squatSymmetryFactor = clamp01(1 - asymPenalty)
  const jackConflictForSquat =
    wristElevationRange !== null &&
    ankleSpreadRange !== null &&
    wristElevationRange > 0.35 &&
    ankleSpreadRange > 0.30
      ? 0.25
      : 1
  const squatScore = clamp01(
    uprightSquat * squatDepthSignal * squatSymmetryFactor * jackConflictForSquat,
  )

  // 2. Lunge score: upright torso + knee/hip depth + asymmetric split-leg stance
  const uprightLunge =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 28, 50) : 0.85
  const lungeDepthSignal = Math.max(
    ramp(kneeRange, 12, 48),
    minKneeAngle !== null ? ramp(155 - minKneeAngle, 12, 48) : 0,
    ramp(staggerRange, 0.16, 0.55),
    ramp(hipYRange, 0.04, 0.18),
    ramp(kneeRelRange, 0.10, 0.35),
  )
  const lungeAsymSignal = Math.max(
    ramp(meanKneeAsymmetry, 12, 30),
    ramp(maxStagger, 0.30, 0.80),
    ramp(maxKneeYDiff, 0.16, 0.42),
  )
  const jackConflictForLunge =
    wristElevationRange !== null && wristElevationRange > 0.45 ? 0.35 : 1
  const lungeScore = clamp01(
    uprightLunge * lungeDepthSignal * lungeAsymSignal * jackConflictForLunge,
  )

  // 3. Jumping jack score: upright + straight/soft knees + overhead arms and/or ankle spread oscillation
  const uprightJack =
    meanTorsoAngle !== null ? ramp(meanTorsoAngle, 40, 62) : 0.85
  const legStraightFactor =
    minKneeAngle !== null ? ramp(minKneeAngle, 95, 130) : 1
  const armJackSignal =
    maxWristElevation !== null && wristElevationRange !== null
      ? 0.5 * ramp(maxWristElevation, -0.05, 0.45) +
        0.5 * ramp(wristElevationRange, 0.22, 0.70)
      : 0
  const legJackSignal =
    ankleSpreadRange !== null && maxAnkleSpread !== null
      ? 0.65 * ramp(ankleSpreadRange, 0.18, 0.65) +
        0.35 * ramp(maxAnkleSpread, 0.35, 0.90)
      : 0

  let jackOscillation = 0
  if (
    wristElevationRange !== null &&
    ankleSpreadRange !== null
  ) {
    // When both arms and ankles are visible, require at least some arm motion if legs aren't spreading widely,
    // and penalize pure lunge stride without overhead arms
    const bothSignal = 0.5 * armJackSignal + 0.5 * legJackSignal
    const armOrLeg =
      armJackSignal > 0.45 && legJackSignal > 0.35
        ? Math.min(1, bothSignal * 1.15)
        : armJackSignal > 0.65
          ? armJackSignal * 0.85
          : legJackSignal > 0.65 && (hipYRange ?? 0) < 0.08
            ? legJackSignal * 0.75
            : bothSignal * 0.7
    jackOscillation = armOrLeg
  } else {
    jackOscillation = Math.max(armJackSignal, legJackSignal)
  }
  const notSquatDepth =
    hipYRange !== null && wristElevationRange !== null && wristElevationRange < 0.2
      ? ramp(0.14 - hipYRange, 0.02, 0.09)
      : 1
  const jumpingJackScore = clamp01(
    uprightJack * legStraightFactor * jackOscillation * notSquatDepth,
  )

  // 4. Push-up score: horizontal prone body (or front-facing depth) + dynamic elbow flexion
  const proneOrientation =
    meanTorsoAngle !== null ? ramp(45 - meanTorsoAngle, 5, 25) : 0
  const frontDepthSignal =
    elbowDepthRange !== null &&
    (meanTorsoAngle === null || meanTorsoAngle < 55) &&
    (minKneeAngle === null || minKneeAngle > 125)
      ? ramp(elbowDepthRange, 0.08, 0.25)
      : 0
  const upperOnlyFallback =
    meanTorsoAngle === null && minKneeAngle === null ? 0.85 : 0
  const pushupOrientation = Math.max(
    proneOrientation,
    frontDepthSignal,
    upperOnlyFallback,
  )
  const pushupFlex = Math.max(
    ramp(elbowRange, 20, 65),
    minElbowAngle !== null ? ramp(150 - minElbowAngle, 15, 55) : 0,
    ramp(elbowDepthRange, 0.08, 0.24),
    ramp(shoulderYRange, 0.04, 0.16),
  )
  const pushupDynamic = Math.max(
    ramp(elbowRange, 16, 38),
    ramp(elbowDepthRange, 0.06, 0.18),
    ramp(shoulderYRange, 0.03, 0.11),
  )
  const pushupScore = clamp01(pushupOrientation * pushupFlex * pushupDynamic)

  // 5. Plank score: horizontal straight body + sustained low motion (no pushup oscillations)
  const plankOrientation =
    meanTorsoAngle !== null ? ramp(42 - meanTorsoAngle, 5, 24) : 0
  const plankAlignment =
    meanBodyAlignment !== null ? ramp(0.32 - meanBodyAlignment, 0.04, 0.22) : 0.75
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

  if (bestScore >= 0.52 && (margin >= 0.10 || bestScore >= 0.72)) {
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
  if (frames.length === 0) return []

  const rawFeatures = extractTimelineFeatures(frames)
  const features = smoothTimelineFeatures(rawFeatures, 1)

  return features.map((center, idx) => {
    const tMin = center.time - windowRadiusSeconds
    const tMax = center.time + windowRadiusSeconds

    let startIdx = idx
    while (startIdx > 0 && features[startIdx - 1].time >= tMin) {
      startIdx--
    }
    let endIdx = idx
    while (endIdx < features.length - 1 && features[endIdx + 1].time <= tMax) {
      endIdx++
    }

    const windowSlice = features.slice(startIdx, endIdx + 1)
    const classified = classifyFeatureWindow(windowSlice)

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
