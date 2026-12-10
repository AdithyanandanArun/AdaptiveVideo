import { createMovementTracker, motionThresholds } from '../motion'
import type { Exercise, PoseFrame, Repetition } from '../types'
import type { FrameFeatures } from './features'

interface SignalSample {
  time: number
  value: number
  neutral?: boolean
}

function selectExerciseSignal(
  features: FrameFeatures[],
  exercise: Exercise,
): { samples: SignalSample[]; minExcursion: number } {
  const usable = features.filter(f => f.usable)
  if (usable.length < 3) return { samples: [], minExcursion: Infinity }

  const rangeOf = (vals: Array<number | null>) => {
    const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v))
    if (valid.length < 2) return 0
    return Math.max(...valid) - Math.min(...valid)
  }

  switch (exercise) {
    case 'squat': {
      const kneeAngles = usable.map(f =>
        f.avgKneeAngle !== null ? 180 - f.avgKneeAngle : null,
      )
      if (rangeOf(kneeAngles) >= 20) {
        return {
          samples: usable
            .filter(f => f.avgKneeAngle !== null)
            .map(f => ({ time: f.time, value: 180 - f.avgKneeAngle! })),
          minExcursion: 20,
        }
      }
      if (rangeOf(usable.map(f => f.hipDepth)) >= 0.2) {
        return {
          samples: usable
            .filter(f => f.hipDepth !== null)
            .map(f => ({ time: f.time, value: f.hipDepth! })),
          minExcursion: 0.2,
        }
      }
      const kneeRels = usable.map(f => f.kneeYRelativeToHip)
      return {
        samples: usable
          .filter(f => f.kneeYRelativeToHip !== null)
          .map(f => ({ time: f.time, value: -f.kneeYRelativeToHip! })),
        minExcursion: 0.14,
      }
    }

    case 'pushup': {
      // With planted hands, shoulder travel relative to the wrists is stable
      // even when the far elbow is occluded or badly foreshortened.
      if (rangeOf(usable.map(f => f.shoulderDepth)) >= 0.07) {
        return {
          samples: usable
            .filter(f => f.shoulderDepth !== null)
            .map(f => ({ time: f.time, value: f.shoulderDepth! })),
          minExcursion: 0.06,
        }
      }
      const elbowAngles = usable.map(f =>
        f.avgElbowAngle !== null ? 180 - f.avgElbowAngle : null,
      )
      if (rangeOf(elbowAngles) >= 16) {
        return {
          samples: usable
            .filter(f => f.avgElbowAngle !== null)
            .map(f => ({ time: f.time, value: 180 - f.avgElbowAngle! })),
          minExcursion: 18,
        }
      }
      const depths = usable.map(f => f.elbowDepth)
      if (rangeOf(depths) >= 0.06) {
        return {
          samples: usable
            .filter(f => f.elbowDepth !== null)
            .map(f => ({ time: f.time, value: f.elbowDepth! })),
          minExcursion: 0.08,
        }
      }
      return {
        samples: usable
          .filter(f => f.shoulderY !== null)
          .map(f => ({ time: f.time, value: f.shoulderY! })),
        minExcursion: 0.04,
      }
    }

    case 'jumping-jack': {
      const paired = usable.filter(f => f.ankleSpread !== null && f.jackArmElevation !== null)
      const arms = paired.map(f => f.jackArmElevation!)
      const legs = paired.map(f => f.ankleSpread!)
      const armRange = rangeOf(arms)
      const legRange = rangeOf(legs)
      if (armRange < 0.3 || legRange < 0.2 || Math.max(...arms) < 0.05) return { samples: [], minExcursion: Infinity }
      const minArms = Math.min(...arms)
      const minLegs = Math.min(...legs)
      return {
        samples: paired.map((f, i) => {
          const armDepth = (arms[i] - minArms) / armRange
          const legDepth = (legs[i] - minLegs) / legRange
          return {
            time: f.time,
            // Mean tolerates a noisier limb while neutral still requires both
            // arms and legs to be closed.
            value: 0.5 * (armDepth + legDepth),
            neutral: armDepth <= 0.35 && legDepth <= 0.35,
          }
        }),
        minExcursion: 0.5,
      }
    }

    case 'lunge': {
      const kneeAngles = usable.map(f =>
        f.minKneeAngle !== null ? 180 - f.minKneeAngle : null,
      )
      if (rangeOf(kneeAngles) >= 18) {
        return {
          samples: usable
            .filter(f => f.minKneeAngle !== null)
            .map(f => ({ time: f.time, value: 180 - f.minKneeAngle! })),
          minExcursion: 18,
        }
      }
      const staggers = usable.map(f => f.staggerRatio)
      if (rangeOf(staggers) >= 0.14) {
        return {
          samples: usable
            .filter(f => f.staggerRatio !== null)
            .map(f => ({ time: f.time, value: f.staggerRatio! })),
          minExcursion: 0.16,
        }
      }
      return {
        samples: usable
          .filter(f => f.hipDepth !== null)
          .map(f => ({ time: f.time, value: f.hipDepth! })),
        minExcursion: 0.2,
      }
    }

    case 'plank':
      return { samples: [], minExcursion: Infinity }
  }
}

function smoothSignal(samples: SignalSample[]): SignalSample[] {
  if (samples.length < 5) return samples
  return samples.map((s, i) => {
    const prev = samples[i - 1]
    const next = samples[i + 1]
    if (!prev || !next || next.time - s.time > motionThresholds.graceSeconds ||
        s.time - prev.time > motionThresholds.graceSeconds) return s
    return {
      ...s,
      value: 0.2 * prev.value + 0.6 * s.value + 0.2 * next.value,
    }
  })
}

function collectMotionTrackerReps(
  frames: PoseFrame[],
  exercise: Exercise,
  startTime: number,
  endTime: number,
): Repetition[] {
  const tracker = createMovementTracker(exercise)
  const reps: Repetition[] = []
  let lastSeenRepEnd = -Infinity

  for (const frame of frames) {
    const movement = tracker.update(frame)
    if (movement.lastRep) {
      const r = movement.lastRep
      if (
        Number.isFinite(r.start) &&
        Number.isFinite(r.bottom) &&
        Number.isFinite(r.end) &&
        r.start >= startTime - 1e-6 &&
        r.end <= endTime + 1e-6 &&
        r.start < r.bottom &&
        r.bottom < r.end &&
        r.end - r.start >= 0.35 &&
        r.end > lastSeenRepEnd + 1e-6
      ) {
        reps.push({ start: r.start, bottom: r.bottom, end: r.end })
        lastSeenRepEnd = r.end
      }
    }
  }
  return reps
}

function roundTime(t: number): number {
  return Math.round(t * 1000) / 1000
}

export function segmentRepetitions(
  frames: PoseFrame[],
  features: FrameFeatures[],
  exercise: Exercise,
  segStart: number,
  segEnd: number,
): Repetition[] {
  if (exercise === 'plank' || frames.length < 3) return []

  // The live jack tracker can arm with one visible arm. Imported videos use
  // the paired signal so a single moving limb cannot create a jack rep.
  const motionReps = () => exercise === 'jumping-jack'
    ? []
    : collectMotionTrackerReps(frames, exercise, segStart, segEnd)
  const { samples: rawSamples, minExcursion } = selectExerciseSignal(
    features,
    exercise,
  )

  if (rawSamples.length < 3) {
    return motionReps()
  }

  const samples = smoothSignal(rawSamples)
  const values = samples.map(s => s.value)
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const excursion = maxVal - minVal

  if (excursion < minExcursion) {
    return motionReps()
  }

  const norm = values.map(v => (v - minVal) / excursion)
  const enterThreshold = 0.30
  const exitThreshold = 0.28
  const initialNeutralThreshold = exercise === 'pushup' ? 0.10 : 0.18
  const peakThreshold = 0.55

  const reps: Repetition[] = []
  let inRep = false
  let neutralIdx = -1
  let repStartIdx = 0
  let peakIdx = 0
  let peakVal = 0

  for (let i = 0; i < norm.length; i++) {
    const v = norm[i]
    if (i > 0 && samples[i].time - samples[i - 1].time > motionThresholds.graceSeconds) {
      inRep = false
      neutralIdx = -1
    }
    const neutral = v <= exitThreshold && samples[i].neutral !== false
    if (!inRep) {
      // Require a clear neutral pose at startup or after a tracking gap.
      // Finishing a rep arms the next one at the ordinary exit threshold.
      if (neutral && (neutralIdx >= 0 || v <= initialNeutralThreshold)) neutralIdx = i
      if (neutralIdx >= 0 && v >= enterThreshold) {
        // Walk backward to nearest local minimum before crossing threshold
        let sIdx = i
        while (sIdx > neutralIdx && norm[sIdx - 1] <= norm[sIdx]) {
          sIdx--
        }
        inRep = true
        repStartIdx = sIdx
        peakIdx = i
        peakVal = v
      }
    } else {
      if (v > peakVal) {
        peakVal = v
        peakIdx = i
      }
      const isLastSample = i === norm.length - 1
      const nearEndCompletion =
        isLastSample && v <= 0.40 && peakVal - v >= 0.35 && samples[i].neutral !== false

      if (neutral || nearEndCompletion) {
        const startT = Math.max(segStart, samples[repStartIdx].time)
        const endT = Math.min(segEnd, samples[i].time)
        const rawBottomT = samples[peakIdx].time
        const bottomT =
          rawBottomT > startT && rawBottomT < endT
            ? rawBottomT
            : (startT + endT) / 2
        if (
          peakVal >= peakThreshold &&
          (peakVal - Math.max(norm[repStartIdx], v)) * excursion >= minExcursion * 0.55 &&
          endT - startT >= 0.38 &&
          endT - startT <= motionThresholds.maxRepSeconds &&
          startT < bottomT &&
          bottomT < endT
        ) {
          reps.push({
            start: roundTime(startT),
            bottom: roundTime(bottomT),
            end: roundTime(endT),
          })
        }
        inRep = false
        neutralIdx = i
      }
    }
  }

  // If the planted-hand signal saw movement but no complete push-up, the
  // elbow-only counter can still hallucinate a rep from the clipped descent.
  if (reps.length === 0 && exercise !== 'pushup') return motionReps()
  return reps
}
