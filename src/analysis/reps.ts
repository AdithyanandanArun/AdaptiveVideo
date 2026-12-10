import { createMovementTracker } from '../motion'
import type { Exercise, PoseFrame, Repetition } from '../types'
import type { FrameFeatures } from './features'

interface SignalSample {
  time: number
  value: number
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
      if (rangeOf(kneeAngles) >= 16) {
        return {
          samples: usable
            .filter(f => f.avgKneeAngle !== null)
            .map(f => ({ time: f.time, value: 180 - f.avgKneeAngle! })),
          minExcursion: 20,
        }
      }
      const hipYs = usable.map(f => f.hipY)
      if (rangeOf(hipYs) >= 0.04) {
        return {
          samples: usable
            .filter(f => f.hipY !== null)
            .map(f => ({ time: f.time, value: f.hipY! })),
          minExcursion: 0.05,
        }
      }
      const kneeRels = usable.map(f => f.kneeYRelativeToHip)
      return {
        samples: usable
          .filter(f => f.kneeYRelativeToHip !== null)
          .map(f => ({ time: f.time, value: f.kneeYRelativeToHip! })),
        minExcursion: 0.14,
      }
    }

    case 'pushup': {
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
      const hasBoth = usable.some(
        f => f.ankleSpread !== null && f.wristElevation !== null,
      )
      if (hasBoth) {
        return {
          samples: usable
            .filter(f => f.ankleSpread !== null && f.wristElevation !== null)
            .map(f => ({
              time: f.time,
              value: 0.5 * f.ankleSpread! + 0.5 * f.wristElevation!,
            })),
          minExcursion: 0.22,
        }
      }
      const hasAnkle = usable.some(f => f.ankleSpread !== null)
      if (hasAnkle) {
        return {
          samples: usable
            .filter(f => f.ankleSpread !== null)
            .map(f => ({ time: f.time, value: f.ankleSpread! })),
          minExcursion: 0.20,
        }
      }
      return {
        samples: usable
          .filter(f => f.wristElevation !== null)
          .map(f => ({ time: f.time, value: f.wristElevation! })),
        minExcursion: 0.22,
      }
    }

    case 'lunge': {
      const kneeAngles = usable.map(f =>
        f.minKneeAngle !== null ? 180 - f.minKneeAngle : null,
      )
      if (rangeOf(kneeAngles) >= 16) {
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
          .filter(f => f.hipY !== null)
          .map(f => ({ time: f.time, value: f.hipY! })),
        minExcursion: 0.05,
      }
    }

    case 'plank':
      return { samples: [], minExcursion: Infinity }
  }
}

function smoothSignal(samples: SignalSample[]): SignalSample[] {
  if (samples.length < 5) return samples
  return samples.map((s, i) => {
    if (i === 0 || i === samples.length - 1) return s
    return {
      time: s.time,
      value:
        0.2 * samples[i - 1].value +
        0.6 * s.value +
        0.2 * samples[i + 1].value,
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

  const motionReps = collectMotionTrackerReps(frames, exercise, segStart, segEnd)
  const { samples: rawSamples, minExcursion } = selectExerciseSignal(
    features,
    exercise,
  )

  if (rawSamples.length < 3) {
    return motionReps
  }

  const samples = smoothSignal(rawSamples)
  const values = samples.map(s => s.value)
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const excursion = maxVal - minVal

  if (excursion < minExcursion) {
    return motionReps
  }

  const norm = values.map(v => (v - minVal) / excursion)
  const enterThreshold = 0.30
  const exitThreshold = 0.28
  const peakThreshold = 0.55

  const reps: Repetition[] = []
  let inRep = false
  let repStartIdx = 0
  let peakIdx = 0
  let peakVal = 0

  for (let i = 0; i < norm.length; i++) {
    const v = norm[i]
    if (!inRep) {
      if (v >= enterThreshold) {
        // Walk backward to nearest local minimum before crossing threshold
        let sIdx = i
        while (sIdx > 0 && norm[sIdx - 1] <= norm[sIdx]) {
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
      const exited = v <= exitThreshold
      const nearEndCompletion =
        isLastSample && v <= 0.40 && peakVal - v >= 0.35

      if (exited || nearEndCompletion) {
        const startT = Math.max(segStart, samples[repStartIdx].time)
        const endT = Math.min(segEnd, samples[i].time)
        const rawBottomT = samples[peakIdx].time
        const bottomT =
          rawBottomT > startT && rawBottomT < endT
            ? rawBottomT
            : (startT + endT) / 2
        // A clip can begin mid-rep. Only credit the boundary case after observing a neutral pose.
        const hasObservedStart = startT > 1e-6 ||
          motionReps.some(rep => rep.start <= 0.75 && rep.start < bottomT && rep.end > bottomT)

        if (
          hasObservedStart &&
          peakVal >= peakThreshold &&
          endT - startT >= 0.38 &&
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
        peakVal = 0
      }
    }
  }

  if (reps.length === 0 && motionReps.length > 0) {
    return motionReps
  }
  return reps
}
