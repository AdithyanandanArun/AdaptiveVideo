import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeVideo,
  classifyFeatureWindow,
  classifyFrames,
  extractFrameFeatures,
  extractTimelineFeatures,
  groupFramesToProgram,
  isFrameUsable,
  segmentRepetitions,
  smoothTimelineFeatures,
  validateProgram,
} from '../index'
import type { Landmark, PoseFrame, Program } from '../../types'
import { normalizeVideoOrientation } from '../features'

function lm(x: number, y: number, z = 0, visibility = 0.95): Landmark {
  return { x, y, z, visibility }
}

function emptyLandmarks(visibility = 0.05): Landmark[] {
  return Array.from({ length: 33 }, () => lm(0, 0, 0, visibility))
}

function buildPose(
  time: number,
  joints: Partial<Record<number, Landmark>>,
  aspectRatio = 16 / 9,
): PoseFrame {
  const landmarks = emptyLandmarks(0.1)
  for (let i = 0; i <= 10; i++) {
    landmarks[i] = lm(0.5, 0.2, 0, 0.95)
  }
  for (const [idx, point] of Object.entries(joints)) {
    if (point) landmarks[Number(idx)] = point
  }
  return { time, landmarks, aspectRatio }
}

/**
 * Generates a side/3-4 view squat frame where depth in [0, 1] bends knees & drops hips.
 */
function makeSquatFrame(time: number, depth: number, aspectRatio = 9 / 16): PoseFrame {
  const hipY = 0.45 + depth * 0.19
  const hipX = 0.50 - depth * 0.05
  const shoulderY = hipY - 0.24 + depth * 0.03
  const shoulderX = hipX + depth * 0.06
  const kneeY = 0.66 - depth * 0.01
  const kneeX = 0.54 + depth * 0.08
  const ankleY = 0.87
  const ankleX = 0.50

  return buildPose(
    time,
    {
      11: lm(shoulderX - 0.04, shoulderY, 0),
      12: lm(shoulderX + 0.04, shoulderY, 0),
      13: lm(shoulderX - 0.02, shoulderY + 0.10, 0),
      14: lm(shoulderX + 0.06, shoulderY + 0.10, 0),
      15: lm(shoulderX, shoulderY + 0.18, 0),
      16: lm(shoulderX + 0.07, shoulderY + 0.18, 0),
      23: lm(hipX - 0.03, hipY, 0),
      24: lm(hipX + 0.03, hipY, 0),
      25: lm(kneeX - 0.03, kneeY, 0),
      26: lm(kneeX + 0.03, kneeY, 0),
      27: lm(ankleX - 0.03, ankleY, 0),
      28: lm(ankleX + 0.03, ankleY, 0),
    },
    aspectRatio,
  )
}

/**
 * Generates a horizontal side-view pushup frame where depth in [0, 1] bends elbows & lowers shoulders.
 */
function makePushupFrame(time: number, depth: number, aspectRatio = 16 / 9): PoseFrame {
  const shoulderY = 0.50 + depth * 0.16
  const hipY = 0.56 + depth * 0.08
  const ankleY = 0.64
  const elbowX = 0.32 - depth * 0.09
  const elbowY = 0.61 + depth * 0.06

  return buildPose(
    time,
    {
      11: lm(0.32, shoulderY, -0.02),
      12: lm(0.33, shoulderY, 0.02),
      13: lm(elbowX, elbowY, -0.05),
      14: lm(elbowX + 0.01, elbowY, 0.05),
      15: lm(0.32, 0.72, 0),
      16: lm(0.33, 0.72, 0),
      23: lm(0.55, hipY, 0),
      24: lm(0.56, hipY, 0),
      25: lm(0.68, 0.60 + depth * 0.03, 0),
      26: lm(0.69, 0.60 + depth * 0.03, 0),
      27: lm(0.80, ankleY, 0),
      28: lm(0.81, ankleY, 0),
    },
    aspectRatio,
  )
}

/**
 * Generates a front-view jumping-jack frame where open in [0, 1] raises wrists & spreads ankles.
 */
function makeJumpingJackFrame(time: number, open: number, aspectRatio = 16 / 9): PoseFrame {
  const ankleOffset = 0.032 + open * 0.148
  const wristY = 0.44 - open * 0.32
  const wristOffset = 0.10 + open * 0.06

  return buildPose(
    time,
    {
      11: lm(0.45, 0.28, 0),
      12: lm(0.55, 0.28, 0),
      13: lm(0.41 - open * 0.06, 0.36 - open * 0.16, 0),
      14: lm(0.59 + open * 0.06, 0.36 - open * 0.16, 0),
      15: lm(0.5 - wristOffset, wristY, 0),
      16: lm(0.5 + wristOffset, wristY, 0),
      23: lm(0.46, 0.52, 0),
      24: lm(0.54, 0.52, 0),
      25: lm(0.46 - open * 0.06, 0.69, 0),
      26: lm(0.54 + open * 0.06, 0.69, 0),
      27: lm(0.5 - ankleOffset, 0.87, 0),
      28: lm(0.5 + ankleOffset, 0.87, 0),
    },
    aspectRatio,
  )
}

function makePlankFrame(time: number, aspectRatio = 16 / 9): PoseFrame {
  return makePushupFrame(time, 0, aspectRatio)
}

function makeRestFrame(time: number, aspectRatio = 9 / 16): PoseFrame {
  return makeSquatFrame(time, 0, aspectRatio)
}

/**
 * Unrecognized single-arm wave / side-bend that shouldn't match squat, pushup, jumping-jack, lunge, plank, or static rest.
 */
function makeUnknownMotionFrame(time: number, phase: number): PoseFrame {
  const wave = Math.sin(phase * Math.PI * 2)
  return buildPose(
    time,
    {
      11: lm(0.45, 0.30, 0),
      12: lm(0.55, 0.30, 0),
      13: lm(0.40, 0.38, 0),
      14: lm(0.62 + wave * 0.12, 0.26, 0),
      15: lm(0.42, 0.48, 0),
      16: lm(0.68 + wave * 0.18, 0.20 + wave * 0.08, 0),
      23: lm(0.46, 0.54, 0),
      24: lm(0.54, 0.54, 0),
      25: lm(0.46, 0.72, 0),
      26: lm(0.54, 0.72, 0),
      27: lm(0.46, 0.88, 0),
      28: lm(0.54, 0.88, 0),
    },
    16 / 9,
  )
}

function sampleOscillation(
  start: number,
  end: number,
  step: number,
  cycles: number,
  builder: (t: number, phase01: number) => PoseFrame,
): PoseFrame[] {
  const frames: PoseFrame[] = []
  const dur = Math.max(0.1, end - start)
  for (let t = start; t < end - 1e-6; t += step) {
    const u = (t - start) / dur
    const phase01 = 0.5 - 0.5 * Math.cos(2 * Math.PI * cycles * u)
    frames.push(builder(Math.round(t * 1000) / 1000, phase01))
  }
  return frames
}

function sampleStatic(
  start: number,
  end: number,
  step: number,
  builder: (t: number) => PoseFrame,
): PoseFrame[] {
  const frames: PoseFrame[] = []
  for (let t = start; t < end - 1e-6; t += step) {
    frames.push(builder(Math.round(t * 1000) / 1000))
  }
  return frames
}

function validProgram(overrides: Partial<Program> = {}): Program {
  return {
    title: 'Morning Flow',
    duration: 20,
    segments: [
      {
        id: 'seg-1',
        kind: 'exercise',
        exercise: 'squat',
        start: 0,
        end: 10,
        reps: [
          { start: 0.5, bottom: 1.8, end: 3.2 },
          { start: 5.0, bottom: 6.5, end: 8.2 },
        ],
        target: 2,
        confidence: 0.92,
      },
      {
        id: 'seg-2',
        kind: 'rest',
        start: 10,
        end: 14,
        reps: [],
        target: 4,
        confidence: 0.85,
      },
      {
        id: 'seg-3',
        kind: 'unknown',
        start: 14,
        end: 20,
        reps: [],
        target: 0,
        confidence: 0.35,
      },
    ],
    ...overrides,
  }
}

describe('analysis features and classification', () => {
  it('checks usability and extracts aspect-aware features', () => {
    const empty: PoseFrame = { time: 0, landmarks: [], aspectRatio: 1 }
    expect(isFrameUsable(empty)).toBe(false)

    const squat = makeSquatFrame(0.5, 0.9, 9 / 16)
    expect(isFrameUsable(squat)).toBe(true)

    const feat = extractFrameFeatures(squat)
    expect(feat.usable).toBe(true)
    expect(feat.minKneeAngle).not.toBeNull()
    expect(feat.minKneeAngle!).toBeLessThan(125)
    expect(feat.torsoAngle).not.toBeNull()
    expect(feat.torsoAngle!).toBeGreaterThan(45)
  })

  it('does not use front-view depth knee angles when the shoulders show a turned pose', () => {
    const sideView = buildPose(0, {
      11: lm(0.539, 0.235, -0.224),
      12: lm(0.468, 0.239, -0.002),
      13: lm(0.53, 0.34, -0.18),
      14: lm(0.47, 0.34, 0.02),
      15: lm(0.53, 0.43, -0.12),
      16: lm(0.47, 0.43, 0.04),
      23: lm(0.527, 0.464, -0.073),
      24: lm(0.484, 0.467, 0.073),
      25: lm(0.544, 0.670, -0.115),
      26: lm(0.460, 0.654, 0.032),
      27: lm(0.571, 0.866, -0.035),
      28: lm(0.458, 0.839, 0.159),
    }, 16 / 9)

    const features = extractFrameFeatures(sideView)
    expect(features.leftKneeAngle).toBeGreaterThan(130)
    expect(features.rightKneeAngle).toBeGreaterThan(85)
  })

  it.each([true, false])('normalizes a full workout clip encoded sideways before classifying it (clockwise=%s)', clockwise => {
    const upright = sampleOscillation(0, 9, 0.125, 3, (time, depth) =>
      makeSquatFrame(time, depth, 16 / 9),
    )
    const sideways = upright.map(frame => ({
      ...frame,
      aspectRatio: 9 / 16,
      landmarks: frame.landmarks.map(point => ({
        ...point,
        x: clockwise ? 1 - point.y : point.y,
        y: clockwise ? point.x : 1 - point.x,
      })),
    }))

    const normalized = normalizeVideoOrientation(sideways)
    expect(normalized[0].aspectRatio).toBe(16 / 9)
    const program = groupFramesToProgram(sideways, { duration: 9 })
    expect(program.segments.filter(segment => segment.kind === 'exercise')).toMatchObject([
      { exercise: 'squat', target: 3 },
    ])
  })

  it('classifies the 3 primary exercises accurately across rolling windows', () => {
    const squatFrames = sampleOscillation(0, 6, 0.125, 2, (t, d) => makeSquatFrame(t, d))
    const pushupFrames = sampleOscillation(0, 6, 0.125, 2, (t, d) => makePushupFrame(t, d))
    const jackFrames = sampleOscillation(0, 6, 0.125, 3, (t, d) => makeJumpingJackFrame(t, d))

    const squatMid = classifyFrames(squatFrames)[Math.floor(squatFrames.length / 2)]
    const pushupMid = classifyFrames(pushupFrames)[Math.floor(pushupFrames.length / 2)]
    const jackMid = classifyFrames(jackFrames)[Math.floor(jackFrames.length / 2)]

    expect(squatMid.kind).toBe('exercise')
    expect(squatMid.exercise).toBe('squat')
    expect(squatMid.confidence).toBeGreaterThan(0.6)

    expect(pushupMid.kind).toBe('exercise')
    expect(pushupMid.exercise).toBe('pushup')
    expect(pushupMid.confidence).toBeGreaterThan(0.6)

    expect(jackMid.kind).toBe('exercise')
    expect(jackMid.exercise).toBe('jumping-jack')
    expect(jackMid.confidence).toBeGreaterThan(0.6)
  })

  it.each(['arms only', 'legs only', 'opposite phases', 'cropped ankles'])('does not confuse %s with jumping jacks', variant => {
    const frames = sampleOscillation(0, 6, 0.125, 3, (time, open) => {
      const pose = makeJumpingJackFrame(time, open)
      const closed = makeJumpingJackFrame(time, 0)
      if (variant === 'legs only') {
        for (const joint of [13, 14, 15, 16]) pose.landmarks[joint] = closed.landmarks[joint]
      } else if (variant === 'cropped ankles') {
        for (const joint of [27, 28]) pose.landmarks[joint].y = 1.05
      } else {
        const legs = variant === 'opposite phases' ? makeJumpingJackFrame(time, 1 - open) : closed
        for (const joint of [25, 26, 27, 28]) pose.landmarks[joint] = legs.landmarks[joint]
      }
      return pose
    })

    expect(classifyFrames(frames).some(label => label.exercise === 'jumping-jack')).toBe(false)
    expect(groupFramesToProgram(frames).segments.some(segment => segment.exercise === 'jumping-jack')).toBe(false)
  })

  it('recognizes a distant front-view squat even when both arms rise', () => {
    const frames = sampleOscillation(0, 8, 0.125, 2, (time, depth) => {
      const pose = makeJumpingJackFrame(time, depth, 1)
      const neutral = makeJumpingJackFrame(time, 0, 1)
      for (const joint of [25, 26, 27, 28]) pose.landmarks[joint] = neutral.landmarks[joint]
      for (const joint of [11, 12, 13, 14, 15, 16, 23, 24]) {
        pose.landmarks[joint].y += 0.15 * depth
      }
      for (const joint of [25, 26]) pose.landmarks[joint].z = -0.16 * depth
      for (const joint of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
        const point = pose.landmarks[joint]
        point.x = 0.5 + (point.x - 0.5) * 0.3
        point.y = 0.5 + (point.y - 0.5) * 0.3
        point.z *= 0.3
      }
      return pose
    })

    const program = groupFramesToProgram(frames, { duration: 8 })
    expect(program.segments.filter(s => s.kind === 'exercise')).toMatchObject([{ exercise: 'squat', target: 2 }])
    expect(validateProgram(program)).toBeNull()
  })

  it('recognizes a front-facing lunge with an overhead arm swing', () => {
    const frames = sampleOscillation(0, 6, 0.125, 2, (time, depth) => {
      const pose = makeJumpingJackFrame(time, depth, 1)
      const hipY = 0.52 + 0.14 * depth
      pose.landmarks[11].x = 0.40
      pose.landmarks[12].x = 0.60
      for (const joint of [11, 12, 13, 14, 15, 16, 23, 24]) {
        pose.landmarks[joint].y += 0.14 * depth
      }
      pose.landmarks[25] = lm(0.46, 0.69, -0.19 * depth)
      pose.landmarks[26] = lm(0.54, hipY + 0.17 * (1 - depth) + 0.09 * depth, 0.08 * depth)
      pose.landmarks[27] = lm(0.46, 0.87)
      pose.landmarks[28] = lm(0.54, 0.87, 0.16 * depth)
      return pose
    })

    const program = groupFramesToProgram(frames, { duration: 6 })
    expect(program.segments.filter(s => s.kind === 'exercise')).toMatchObject([{ exercise: 'lunge', target: 2 }])
  })

  it('does not turn standing knee lifts into lunges or squats', () => {
    const frames = sampleOscillation(0, 8, 0.125, 4, (time, lift) => {
      const pose = makeRestFrame(time, 1)
      pose.landmarks[25] = lm(0.51 + 0.14 * lift, 0.66 - 0.20 * lift)
      pose.landmarks[27] = lm(0.48 + 0.07 * lift, 0.87 - 0.24 * lift)
      return pose
    })

    expect(groupFramesToProgram(frames, { duration: 8 }).segments.some(segment => segment.kind === 'exercise')).toBe(false)
  })

  it('recognizes push-ups filmed from the end of the mat', () => {
    const frames = sampleOscillation(0, 6, 0.125, 2, (time, depth) => {
      const pose = makePushupFrame(time, depth, 1)
      for (const joint of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
        const point = pose.landmarks[joint]
        point.z = point.x - 0.5
        point.x = (joint % 2 === 0 ? 0.56 : 0.44) + (point.x - 0.56) * 0.12
      }
      return pose
    })

    const program = groupFramesToProgram(frames, { duration: 6 })
    expect(program.segments.filter(s => s.kind === 'exercise')).toMatchObject([{ exercise: 'pushup', target: 2 }])
  })

  it('produces honest unknown classifications for low-visibility and unrecognized movements', () => {
    const poorFrames = sampleStatic(0, 2, 0.125, t => ({
      time: t,
      aspectRatio: 16 / 9,
      landmarks: emptyLandmarks(0.1),
    }))
    const poorFeatures = smoothTimelineFeatures(extractTimelineFeatures(poorFrames))
    const poorWindow = classifyFeatureWindow(poorFeatures)
    expect(poorWindow.kind).toBe('unknown')
    expect(poorWindow.exercise).toBeUndefined()

    const unknownFrames = sampleStatic(0, 3, 0.125, t => makeUnknownMotionFrame(t, t / 1.5))
    const unknownCls = classifyFrames(unknownFrames)
    const middle = unknownCls[Math.floor(unknownCls.length / 2)]
    expect(middle.kind).toBe('unknown')
    expect(middle.exercise).toBeUndefined()
  })

  it('classifies standing rest and plank holds accurately', () => {
    const restFrames = sampleStatic(0, 3, 0.125, t => makeRestFrame(t))
    const plankFrames = sampleStatic(0, 3, 0.125, t => makePlankFrame(t))

    const restMid = classifyFrames(restFrames)[Math.floor(restFrames.length / 2)]
    const plankMid = classifyFrames(plankFrames)[Math.floor(plankFrames.length / 2)]

    expect(restMid.kind).toBe('rest')
    expect(plankMid.kind).toBe('exercise')
    expect(plankMid.exercise).toBe('plank')
  })

  it('recognizes quiet standing through small landmark jitter', () => {
    const frames = sampleStatic(0, 3, 0.125, time => {
      const pose = makeRestFrame(time)
      for (let joint = 11; joint <= 28; joint++) {
        const frame = Math.round(time / 0.125)
        pose.landmarks[joint].x += 0.007 * Math.sin(5 * joint + 2.8 * frame)
        pose.landmarks[joint].y += 0.007 * Math.cos(2 * joint + 2.5 * frame)
      }
      return pose
    })

    expect(groupFramesToProgram(frames).segments.map(segment => segment.kind)).toEqual(['rest'])
  })
})

describe('repetition segmentation and grouping', () => {
  it('segments accurate repetitions for squat, pushup, and jumping-jack', () => {
    const squatFrames = sampleOscillation(0, 9, 0.125, 3, (t, d) => makeSquatFrame(t, d))
    const squatFeats = smoothTimelineFeatures(extractTimelineFeatures(squatFrames))
    const squatReps = segmentRepetitions(squatFrames, squatFeats, 'squat', 0, 9)
    expect(squatReps).toHaveLength(3)
    for (const rep of squatReps) {
      expect(rep.start).toBeLessThan(rep.bottom)
      expect(rep.bottom).toBeLessThan(rep.end)
    }

    const pushupFrames = sampleOscillation(0, 6, 0.125, 2, (t, d) => makePushupFrame(t, d))
    const pushupFeats = smoothTimelineFeatures(extractTimelineFeatures(pushupFrames))
    const pushupReps = segmentRepetitions(pushupFrames, pushupFeats, 'pushup', 0, 6)
    expect(pushupReps).toHaveLength(2)

    const jackFrames = sampleOscillation(0, 6, 0.125, 3, (t, d) => makeJumpingJackFrame(t, d))
    const jackFeats = smoothTimelineFeatures(extractTimelineFeatures(jackFrames))
    const jackReps = segmentRepetitions(jackFrames, jackFeats, 'jumping-jack', 0, 6)
    expect(jackReps).toHaveLength(3)
  })

  it('groups multi-exercise timelines with rest and honest unknown segments', () => {
    const frames = [
      ...sampleOscillation(0, 7, 0.125, 2, (t, d) => makeSquatFrame(t, d)),
      ...sampleStatic(7, 10, 0.125, t => makeRestFrame(t)),
      ...sampleOscillation(10, 16, 0.125, 3, (t, d) => makeJumpingJackFrame(t, d)),
      ...sampleStatic(16, 19, 0.125, t => ({
        time: t,
        aspectRatio: 16 / 9,
        landmarks: emptyLandmarks(0.05),
      })),
    ]

    const program = groupFramesToProgram(frames, { title: 'Mixed Circuit', duration: 19 })
    expect(program.title).toBe('Mixed Circuit')
    expect(program.duration).toBe(19)
    expect(program.segments[0].start).toBe(0)
    expect(program.segments.at(-1)!.end).toBe(19)

    const squatSeg = program.segments.find(s => s.kind === 'exercise' && s.exercise === 'squat')
    const restSeg = program.segments.find(s => s.kind === 'rest')
    const jackSeg = program.segments.find(s => s.kind === 'exercise' && s.exercise === 'jumping-jack')
    const unknownSeg = program.segments.find(s => s.kind === 'unknown')

    expect(squatSeg?.reps).toHaveLength(2)
    expect(squatSeg?.target).toBe(2)
    expect(restSeg).toBeDefined()
    expect(jackSeg?.reps).toHaveLength(3)
    expect(jackSeg?.target).toBe(3)
    expect(unknownSeg).toBeDefined()
    expect(validateProgram(program)).toBeNull()
  })

  it('handles demo-clip pacing (slow 3-rep squats with pauses)', () => {
    const frames = [
      ...sampleOscillation(0.35, 3.13, 0.125, 1, (t, d) => makeSquatFrame(t, d)),
      ...sampleStatic(3.13, 5.16, 0.125, t => makeRestFrame(t)),
      ...sampleOscillation(5.16, 9.22, 0.125, 1, (t, d) => makeSquatFrame(t, d)),
      ...sampleStatic(9.22, 12.0, 0.125, t => makeRestFrame(t)),
      ...sampleOscillation(12.0, 16.41, 0.125, 1, (t, d) => makeSquatFrame(t, d)),
      ...sampleStatic(16.41, 17.04, 0.125, t => makeRestFrame(t)),
    ]

    const program = groupFramesToProgram(frames, { title: 'squat', duration: 17.042 })
    const squatSegs = program.segments.filter(s => s.kind === 'exercise' && s.exercise === 'squat')
    const totalReps = squatSegs.reduce((sum, s) => sum + s.reps.length, 0)
    expect(totalReps).toBe(3)
    expect(program.segments.filter(s => s.kind === 'unknown')).toHaveLength(0)
    expect(validateProgram(program)).toBeNull()
  })

  it('keeps one set together across standing pauses between slow reps, at long-video sampling', () => {
    const step = 0.2
    const frames: PoseFrame[] = [...sampleStatic(0, 15, step, t => makeRestFrame(t))]
    let t = 15
    for (let rep = 0; rep < 5; rep++) {
      frames.push(...sampleOscillation(t, t + 3, step, 1, (time, d) => makeSquatFrame(time, d)))
      frames.push(...sampleStatic(t + 3, t + 7, step, time => makeRestFrame(time)))
      t += 7
    }
    frames.push(...sampleStatic(t, t + 20, step, time => makeRestFrame(time)))

    const program = groupFramesToProgram(frames, { title: 'slow squats', duration: t + 20 })
    const sets = program.segments.filter(s => s.kind === 'exercise')
    expect(sets).toHaveLength(1)
    expect(sets[0].exercise).toBe('squat')
    expect(sets[0].reps).toHaveLength(5)
    expect(sets[0].target).toBe(5)
    expect(program.segments.at(-1)?.kind).toBe('rest')
    expect(validateProgram(program)).toBeNull()
  })

  it('keeps sets of the same exercise apart when a real rest separates them', () => {
    const step = 0.2
    const frames: PoseFrame[] = [
      ...sampleOscillation(0, 9, step, 3, (t, d) => makeSquatFrame(t, d)),
      ...sampleStatic(9, 24, step, t => makeRestFrame(t)),
      ...sampleOscillation(24, 33, step, 3, (t, d) => makeSquatFrame(t, d)),
    ]
    const program = groupFramesToProgram(frames, { title: 'two sets', duration: 33 })
    const sets = program.segments.filter(s => s.kind === 'exercise' && s.exercise === 'squat')
    expect(sets).toHaveLength(2)
    expect(sets.map(s => s.reps.length)).toEqual([3, 3])
  })

  it('keeps a recognizable partial rep labeled without inventing a target', () => {
    const frames = sampleStatic(0, 2.5, 0.125, t => makeSquatFrame(t, 1 - t / 2.5))
    const program = groupFramesToProgram(frames, { duration: 2.5 })
    expect(program.segments.find(segment => segment.kind === 'exercise')).toMatchObject({
      exercise: 'squat', reps: [], target: 0,
    })
    expect(validateProgram(program)).toMatch(/set a repetition target/i)
  })

  it('counts full push-ups without counting the repetition already underway at the start', () => {
    const frames = sampleStatic(0, 8.5, 0.125, time => {
      const depth = 0.5 - 0.5 * Math.cos(2 * Math.PI * (time + 0.5) / 3)
      return makePushupFrame(time, depth)
    })
    const features = smoothTimelineFeatures(extractTimelineFeatures(frames))
    expect(segmentRepetitions(frames, features, 'pushup', 0, 8.5)).toHaveLength(2)
  })

  it('does not merge sets across sustained tracking loss', () => {
    const frames = [
      ...sampleOscillation(0, 6, 0.125, 2, makeSquatFrame),
      ...sampleStatic(6, 10, 0.125, time => ({ time, landmarks: [], aspectRatio: 1 })),
      ...sampleOscillation(10, 16, 0.125, 2, makeSquatFrame),
    ]
    const program = groupFramesToProgram(frames, { duration: 16 })
    expect(program.segments.map(segment => segment.exercise ?? segment.kind)).toEqual(['squat', 'unknown', 'squat'])
  })
})

describe('validateProgram', () => {
  it('accepts valid programs including mixed exercise, rest, and unknown segments', () => {
    expect(validateProgram(validProgram())).toBeNull()
  })

  it('rejects invalid titles, durations, boundaries, overlaps, targets, and missing exercises', () => {
    expect(validateProgram(validProgram({ title: '   ' }))).toMatch(/title/i)
    expect(validateProgram(validProgram({ duration: 0 }))).toMatch(/duration/i)
    expect(validateProgram(validProgram({ segments: [] }))).toMatch(/segment/i)

    const noExercise = validProgram({
      segments: [
        { id: 'u1', kind: 'unknown', start: 0, end: 20, reps: [], target: 0, confidence: 0.2 },
      ],
    })
    expect(validateProgram(noExercise)).toMatch(/exercise/i)

    const overlapping = validProgram()
    overlapping.segments[1] = { ...overlapping.segments[1], start: 9.5 }
    expect(validateProgram(overlapping)).toMatch(/overlap/i)

    const pastEnd = validProgram()
    pastEnd.segments[2] = { ...pastEnd.segments[2], end: 21 }
    expect(validateProgram(pastEnd)).toMatch(/duration/i)

    const badTarget = validProgram()
    badTarget.segments[0] = { ...badTarget.segments[0], target: 0 }
    expect(validateProgram(badTarget)).toMatch(/target/i)

    const badRep = validProgram()
    badRep.segments[0] = {
      ...badRep.segments[0],
      reps: [{ start: 0.5, bottom: 1.5, end: 11 }],
    }
    expect(validateProgram(badRep)).toMatch(/repetition/i)
  })
})

describe('analyzeVideo', () => {
  const originalDocument = globalThis.document

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalDocument) {
      vi.stubGlobal('document', originalDocument)
    }
  })

  function setupMockVideo(options: {
    duration: number
    failSeekAt?: number[]
    errorOnLoad?: boolean
  }) {
    const listeners = new Map<string, Set<EventListener>>()
    let currentTime = 0
    let src = ''
    let readyState = 0
    let videoWidth = 0
    let videoHeight = 0

    const emit = (type: string) => {
      const set = listeners.get(type)
      if (!set) return
      for (const fn of [...set]) {
        fn(new Event(type))
      }
    }

    const video = {
      muted: false,
      playsInline: false,
      preload: 'metadata',
      duration: options.duration,
      get readyState() {
        return readyState
      },
      get videoWidth() {
        return videoWidth
      },
      get videoHeight() {
        return videoHeight
      },
      get src() {
        return src
      },
      set src(val: string) {
        src = val
      },
      get currentTime() {
        return currentTime
      },
      set currentTime(val: number) {
        currentTime = val
        const undecoded = options.failSeekAt?.some(t => Math.abs(t - val) < 0.05) ?? false
        readyState = undecoded ? 1 : 4
        queueMicrotask(() => emit('seeked'))
      },
      load: vi.fn(() => {
        if (!src) return
        if (options.errorOnLoad) {
          queueMicrotask(() => emit('error'))
          return
        }
        readyState = 4
        videoWidth = 338
        videoHeight = 640
        queueMicrotask(() => {
          emit('loadedmetadata')
          emit('loadeddata')
        })
      }),
      pause: vi.fn(),
      removeAttribute: vi.fn((attr: string) => {
        if (attr === 'src') {
          src = ''
          readyState = 0
        }
      }),
      addEventListener: vi.fn((type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      }),
      removeEventListener: vi.fn((type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn)
      }),
    }

    vi.stubGlobal('document', {
      createElement: vi.fn((tag: string) => {
        if (tag === 'video') return video
        throw new Error(`Unexpected tag: ${tag}`)
      }),
    })

    return video
  }

  it('uses one detector, samples only decoded frames, reports progress, and cleans up', async () => {
    const video = setupMockVideo({ duration: 3.0, failSeekAt: [0.5] })
    const close = vi.fn()
    const detect = vi.fn(async (_source: HTMLVideoElement, time: number) => {
      const depth = 0.5 - 0.5 * Math.cos(2 * Math.PI * (time / 3.0))
      return makeSquatFrame(time, depth)
    })
    const createDetector = vi.fn(async () => ({ detect, close }))
    const progress: number[] = []

    const controller = new AbortController()
    const program = await analyzeVideo(
      {
        url: 'blob:test-squat',
        title: 'Demo Squat',
        signal: controller.signal,
        onProgress: p => progress.push(p),
      },
      { createDetector },
    )

    expect(createDetector).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(video.removeAttribute).toHaveBeenCalledWith('src')
    // Skipped undecoded frame around 0.5s
    expect(detect.mock.calls.some(call => Math.abs(call[1] - 0.5) < 0.01)).toBe(false)
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    expect(program.title).toBe('Demo Squat')
    expect(program.segments.some(s => s.kind === 'exercise' && s.exercise === 'squat')).toBe(true)
  })

  it('stops an in-flight inference when the import is cancelled', async () => {
    const video = setupMockVideo({ duration: 2 })
    const controller = new AbortController()
    let rejectInference: (error: Error) => void = () => {}
    const close = vi.fn(() => rejectInference(new Error('Detector closed')))
    const detect = vi.fn(() => new Promise<PoseFrame>((_, reject) => {
      rejectInference = reject
      queueMicrotask(() => controller.abort())
    }))

    await expect(analyzeVideo(
      { url: 'blob:abort', title: 'Abort', signal: controller.signal, onProgress: () => {} },
      { createDetector: async () => ({ detect, close }) },
    )).rejects.toMatchObject({ name: 'AbortError' })
    expect(close).toHaveBeenCalledTimes(1)
    expect(video.removeAttribute).toHaveBeenCalledWith('src')
  })

  it('closes detector and cleans up video on abort or detector failure', async () => {
    const video1 = setupMockVideo({ duration: 2.0 })
    const close1 = vi.fn()
    const controller = new AbortController()
    const detect1 = vi.fn(async (_s: HTMLVideoElement, time: number) => {
      if (time > 0.3) controller.abort(new DOMException('User cancelled', 'AbortError'))
      return makeRestFrame(time)
    })

    await expect(
      analyzeVideo(
        { url: 'blob:abort', title: 'Abort', signal: controller.signal, onProgress: () => {} },
        { createDetector: async () => ({ detect: detect1, close: close1 }) },
      ),
    ).rejects.toThrow()

    expect(close1).toHaveBeenCalledTimes(1)
    expect(video1.removeAttribute).toHaveBeenCalledWith('src')

    const video2 = setupMockVideo({ duration: 2.0 })
    const close2 = vi.fn()
    await expect(
      analyzeVideo(
        {
          url: 'blob:fail',
          title: 'Fail',
          signal: new AbortController().signal,
          onProgress: () => {},
        },
        {
          createDetector: async () => ({
            detect: async () => {
              throw new Error('WASM inference error')
            },
            close: close2,
          }),
        },
      ),
    ).rejects.toThrow('WASM inference error')

    expect(close2).toHaveBeenCalledTimes(1)
    expect(video2.removeAttribute).toHaveBeenCalledWith('src')
  })

  it('samples a long video by playing it, pacing speed to inference and finishing the tail by seeking', async () => {
    const duration = 150
    const stopAt = 140
    const video = setupMockVideo({ duration })
    let paused = true
    let rate = 1
    const rates: number[] = []
    const style = { cssText: '' }
    const extra = {
      style,
      get paused() { return paused },
      ended: false,
      get playbackRate() { return rate },
      set playbackRate(value: number) { rate = value; rates.push(value) },
      // Playback stalls for good at 140 s, so the analyzer must seek through the rest.
      play: vi.fn(async () => {
        if (video.currentTime >= stopAt) throw new Error('stalled')
        paused = false
      }),
      remove: vi.fn(),
      requestVideoFrameCallback: vi.fn((cb: VideoFrameRequestCallback) => {
        setTimeout(() => {
          if (!paused) {
            const next = Math.min(stopAt, video.currentTime + rate / 30)
            video.currentTime = next
            if (next >= stopAt) paused = true
          }
          // The media clock can be ahead of the actual decoded frame timestamp.
          cb(performance.now(), { mediaTime: video.currentTime - 0.01 } as VideoFrameCallbackMetadata)
        }, 0)
        return 1
      }),
      cancelVideoFrameCallback: vi.fn(),
    }
    Object.defineProperties(video, Object.getOwnPropertyDescriptors(extra))
    video.pause.mockImplementation(() => { paused = true })
    const appendChild = vi.fn()
    vi.stubGlobal('document', { ...document, body: { appendChild }, hidden: false })

    const times: number[] = []
    const mediaOffsets: number[] = []
    const detect = vi.fn(async (_source: HTMLVideoElement, time: number) => {
      times.push(time)
      if (time > 0 && time < stopAt - 1) mediaOffsets.push(video.currentTime - time)
      return makeRestFrame(time)
    })
    const progress: number[] = []
    const program = await analyzeVideo(
      { url: 'blob:long', title: 'Long', signal: new AbortController().signal, onProgress: p => progress.push(p) },
      { createDetector: async () => ({ detect, close: vi.fn() }) },
    )

    expect(appendChild).toHaveBeenCalledWith(video)
    expect(extra.play).toHaveBeenCalled()
    expect(rates.some(r => r > 1)).toBe(true)
    // Long workouts sample at 5 fps with no holes, through the seek fallback to the end.
    const gaps = times.slice(1).map((t, i) => t - times[i])
    expect(Math.max(...gaps)).toBeLessThan(0.45)
    expect(times[0]).toBe(0)
    expect(mediaOffsets.length).toBeGreaterThan(0)
    expect(mediaOffsets.every(offset => Math.abs(offset - 0.01) < 1e-6)).toBe(true)
    expect(times.at(-1)).toBeGreaterThan(duration - 0.3)
    expect(times.length).toBeGreaterThan(duration * 4)
    expect(times.length).toBeLessThan(duration * 6)
    expect(progress.at(-1)).toBe(1)
    expect(extra.remove).toHaveBeenCalled()
    expect(program.segments.at(-1)?.end).toBe(duration)
  }, 30_000)
})
