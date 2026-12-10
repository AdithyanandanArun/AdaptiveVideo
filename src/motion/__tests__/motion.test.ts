import { describe, it, expect } from 'vitest'
import { createMovementTracker, createWorkoutMovementTracker, hasUsablePose } from '../index'
import type { Landmark, Movement, PoseFrame } from '../../types'

const FPS = 30
const ASPECT = 16 / 9
const RAD = Math.PI / 180

type P = { x: number; y: number }

// Geometry is written in physical units (fraction of frame height) and projected to MediaPipe
// normalized coordinates: x = X / aspect, y = Y.
function frameAt(
  points: Record<number, P>,
  index: number,
  aspect = ASPECT,
  lowVisibility: number[] = [],
): PoseFrame {
  const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.05 }))
  for (const [key, p] of Object.entries(points)) {
    const i = Number(key)
    landmarks[i] = { x: p.x / aspect, y: p.y, z: 0, visibility: lowVisibility.includes(i) ? 0.1 : 0.95 }
  }
  return { time: index / FPS, landmarks, aspectRatio: aspect }
}

// Two-segment limb: `joint` sits at a fixed position, the distal point rotates around it so the
// interior angle at `joint` between `anchor` and the distal point equals `angle`.
function limbFrom(anchor: P, joint: P, length: number, angle: number, sign: 1 | -1): P {
  const base = Math.atan2(anchor.y - joint.y, anchor.x - joint.x)
  return { x: joint.x + length * Math.cos(base + sign * angle * RAD), y: joint.y + length * Math.sin(base + sign * angle * RAD) }
}

function squatLeg(knee: number, ankleX: number): Record<number, P> {
  const ankle = { x: ankleX, y: 0.9 }
  const kneeP = { x: ankle.x + 0.22 * Math.cos(70 * RAD), y: ankle.y - 0.22 * Math.sin(70 * RAD) }
  const hip = limbFrom(ankle, kneeP, 0.24, knee, 1)
  return { 23: hip, 25: kneeP, 27: ankle }
}

// Side view, both legs overlapping. The far leg is returned separately so tests can hide it.
function squatFrame(knee: number, index: number, lowVisibility: number[] = [], aspect = ASPECT): PoseFrame {
  const near = squatLeg(knee, 0.5)
  const far = squatLeg(knee, 0.53)
  const far24 = { 24: far[23], 26: far[25], 28: far[27] }
  return frameAt({ ...near, ...far24 }, index, aspect, lowVisibility)
}

// Add a clear upright torso to the side-view knee geometry for workout matching.
function workoutSquatFrame(knee: number, index: number): PoseFrame {
  const frame = squatFrame(knee, index)
  const torso = frameAt({ 11: { x: 0.46, y: 0.3 }, 12: { x: 0.54, y: 0.3 } }, index)
  for (const i of [11, 12]) frame.landmarks[i] = torso.landmarks[i]
  return frame
}

function pushupFrame(elbow: number, index: number, farElbow = elbow, farVisibility = 0.95): PoseFrame {
  const wrist = { x: 0.3, y: 0.85 }
  const elbowP = { x: 0.36, y: 0.74 }
  const shoulder = limbFrom(wrist, elbowP, 0.15, elbow, 1)
  const farShoulder = limbFrom(wrist, elbowP, 0.15, farElbow, 1)
  const frame = frameAt({ 11: shoulder, 13: elbowP, 15: wrist, 12: farShoulder, 14: elbowP, 16: wrist }, index)
  for (const i of [12, 14, 16]) frame.landmarks[i].visibility = farVisibility
  return frame
}

// Front view. open 0 = feet together, arms down; open 1 = feet apart (ratio 2.2), arms overhead.
function jackFrame(open: number, index: number, aspect = ASPECT): PoseFrame {
  const hipHalf = 0.06
  const ratio = 0.6 + open * 1.6
  const armAngle = 20 + open * 150
  const hipL = { x: 0.5 - hipHalf, y: 0.5 }
  const hipR = { x: 0.5 + hipHalf, y: 0.5 }
  const shL = { x: 0.41, y: 0.3 }
  const shR = { x: 0.59, y: 0.3 }
  const wristL = limbFrom(hipL, shL, 0.25, armAngle, 1)
  const wristR = limbFrom(hipR, shR, 0.25, armAngle, -1)
  const ankleHalf = ratio * hipHalf
  return frameAt(
    {
      11: shL, 12: shR, 15: wristL, 16: wristR,
      23: hipL, 24: hipR,
      27: { x: 0.5 - ankleHalf, y: 0.9 }, 28: { x: 0.5 + ankleHalf, y: 0.9 },
    },
    index,
    aspect,
  )
}

// Side view: front leg bends to `front`, back leg stays straight.
function lungeFrame(front: number, index: number): PoseFrame {
  const left = squatLeg(front, 0.4)
  const right = squatLeg(170, 0.62)
  return frameAt({ ...left, 24: right[23], 26: right[25], 28: right[27] }, index)
}

function plankFrame(sag: number, index: number, aspect = ASPECT): PoseFrame {
  const shoulder = { x: 0.2, y: 0.5 }
  const hip = { x: 0.5, y: 0.5 + sag }
  const ankle = { x: 0.8, y: 0.5 }
  return frameAt({ 11: shoulder, 12: shoulder, 23: hip, 24: hip, 27: ankle, 28: ankle }, index, aspect)
}

// Angles to hold `from` then transition linearly to `to` over `steps` frames (exclusive of `from`).
function sweep(from: number, to: number, steps: number): number[] {
  return Array.from({ length: steps }, (_, i) => from + ((to - from) * (i + 1)) / steps)
}

function run(exercise: Parameters<typeof createMovementTracker>[0], frames: PoseFrame[]): Movement[] {
  const tracker = createMovementTracker(exercise)
  return frames.map(f => tracker.update(f))
}

// Independent check of the synthetic geometry: interior angle in aspect-corrected space.
function angleOf(frame: PoseFrame, a: number, b: number, c: number, aspect = ASPECT): number {
  const pt = (i: number) => ({ x: frame.landmarks[i].x * aspect, y: frame.landmarks[i].y })
  const A = pt(a), B = pt(b), C = pt(c)
  const u = [A.x - B.x, A.y - B.y]
  const v = [C.x - B.x, C.y - B.y]
  const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))
  return Math.acos(Math.min(1, Math.max(-1, cos))) / RAD
}

function squatProfile(bottom = 90, hold = 5, steps = 15): number[] {
  return [
    ...Array(hold).fill(170),
    ...sweep(170, bottom, steps),
    ...Array(3).fill(bottom),
    ...sweep(bottom, 170, steps),
    ...Array(hold).fill(170),
  ]
}

describe('Motion Tracking', () => {
  describe('hasUsablePose', () => {
    it('returns false with insufficient landmarks', () => {
      const frame: PoseFrame = { time: 0, aspectRatio: 1, landmarks: Array(5).fill({ x: 0, y: 0, z: 0, visibility: 0.9 }) }
      expect(hasUsablePose(frame)).toBe(false)
    })

    it('returns false with low visibility', () => {
      const frame: PoseFrame = { time: 0, aspectRatio: 1, landmarks: Array(33).fill({ x: 0, y: 0, z: 0, visibility: 0.3 }) }
      expect(hasUsablePose(frame)).toBe(false)
    })

    it('returns true with sufficient high-visibility landmarks', () => {
      const frame: PoseFrame = { time: 0, aspectRatio: 1, landmarks: Array(33).fill({ x: 0, y: 0, z: 0, visibility: 0.9 }) }
      expect(hasUsablePose(frame)).toBe(true)
    })

    it('does not calibrate on a face-only crop', () => {
      const landmarks = Array.from({ length: 33 }, (_, index) => ({
        x: 0.5, y: 0.5, z: 0, visibility: index < 11 ? 0.95 : 0.1,
      }))
      expect(hasUsablePose({ time: 0, aspectRatio: 1, landmarks })).toBe(false)
    })
  })

  describe('geometry', () => {
    it('synthetic knee angle matches the designed angle after aspect correction', () => {
      for (const knee of [170, 130, 90]) {
        expect(angleOf(squatFrame(knee, 0), 23, 25, 27)).toBeCloseTo(knee, 3)
      }
    })
  })

  describe('squat', () => {
    it('counts a full rep when the upright body and knee geometry match a squat', () => {
      const frames = squatProfile(90).map((k, i) => workoutSquatFrame(k, i))
      const tracker = createWorkoutMovementTracker('squat')
      const tracked = frames.map(frame => tracker.update(frame))
      expect(tracked.at(-1)?.reps).toBe(1)
    })

    it('does not publish phases or count reps for a deep bend with a horizontal torso', () => {
      const tracker = createWorkoutMovementTracker('squat')
      const frames = squatProfile(90).map((k, i) => {
        const frame = workoutSquatFrame(k, i)
        frame.landmarks[11] = frameAt({ 11: { x: 0.2, y: 0.5 } }, i).landmarks[11]
        frame.landmarks[12] = frameAt({ 12: { x: 0.2, y: 0.5 } }, i).landmarks[12]
        return frame
      })
      const moves = frames.map(frame => tracker.update(frame))
      expect(moves.at(-1)?.reps).toBe(0)
      expect(moves.every(move => move.phase === null)).toBe(true)
    })

    it('does not use a squat to pace or complete a lunge', () => {
      const tracker = createWorkoutMovementTracker('lunge')
      const moves = squatProfile(85).map((knee, i) => tracker.update(workoutSquatFrame(knee, i)))
      expect(moves.at(-1)?.reps).toBe(0)
      expect(moves.every(move => move.phase === null)).toBe(true)
      expect(moves.some(move => move.matching === false)).toBe(true)
    })

    it('requires neutral at the start and after an idle tracking gap', () => {
      const clipped = [...sweep(145, 90, 9), ...sweep(90, 170, 12)]
      const tracker = createMovementTracker('squat')
      expect(clipped.map((k, i) => tracker.update(squatFrame(k, i))).at(-1)?.reps).toBe(0)
      const afterGap = FPS * 2
      expect(clipped.map((k, i) => tracker.update(squatFrame(k, afterGap + i))).at(-1)?.reps).toBe(0)
      const final = squatProfile().map((k, i) => tracker.update(squatFrame(k, afterGap + clipped.length + i))).at(-1)
      expect(final?.reps).toBe(1)
    })

    it('counts one full squat with true phase positions', () => {
      const profile = squatProfile(90)
      const frames = profile.map((k, i) => squatFrame(k, i))
      const moves = run('squat', frames)
      const last = moves[moves.length - 1]

      expect(last.reps).toBe(1)
      expect(last.lastRep).toBeDefined()
      const { start, bottom, end } = last.lastRep!
      expect(start).toBeLessThan(bottom)
      expect(bottom).toBeLessThan(end)
      // The deepest point is first reached at the end of the descent (frame 19).
      expect(bottom).toBeCloseTo(19 / FPS, 6)

      const phases = moves.map(m => m.phase)
      expect(phases.slice(0, 5).every(p => p === null)).toBe(true)
      const inRep = phases.filter((p): p is number => p !== null)
      expect(inRep.length).toBeGreaterThan(20)
      for (let i = 1; i < inRep.length; i++) expect(inRep[i]).toBeGreaterThanOrEqual(inRep[i - 1] - 1e-9)
      // First sampled in-rep frame is just past the enter threshold (~0.07 of the descent).
      expect(Math.min(...inRep)).toBeLessThan(0.1)
      expect(Math.max(...inRep)).toBeCloseTo(1, 1)
      expect(phases[20]).toBeCloseTo(0.5, 2)
      expect(last.phase).toBeNull()
      expect(last.tracked).toBe(true)
      expect(last.confidence).toBeGreaterThan(0.9)
    })

    it('does not count a shallow squat', () => {
      const moves = run('squat', squatProfile(140).map((k, i) => squatFrame(k, i)))
      expect(moves[moves.length - 1].reps).toBe(0)
    })

    it('ignores standing sway below the entry threshold', () => {
      const sway = Array.from({ length: 90 }, (_, i) => 164 + 4 * Math.sin(i / 3))
      const moves = run('squat', sway.map((k, i) => squatFrame(k, i)))
      expect(moves[moves.length - 1].reps).toBe(0)
      expect(moves.every(m => m.phase === null)).toBe(true)
    })

    it('does not split a rep when the ascent stalls above the exit threshold', () => {
      const profile = [
        ...Array(4).fill(170),
        ...sweep(170, 90, 12),
        ...sweep(90, 150, 8), // partial ascent, still in the hysteresis band
        ...Array(4).fill(150),
        ...sweep(150, 90, 6), // dips again
        ...sweep(90, 170, 12),
        ...Array(4).fill(170),
      ]
      const moves = run('squat', profile.map((k, i) => squatFrame(k, i)))
      expect(moves[moves.length - 1].reps).toBe(1)
    })

    it('ignores an occluded far leg with garbage coordinates', () => {
      const frames = squatProfile(90).map((k, i) => {
        const near = squatLeg(k, 0.5)
        const garbage: Record<number, P> = { 24: { x: 0.99, y: 0.99 }, 26: { x: 0.01, y: 0.01 }, 28: { x: 0.9, y: 0.01 } }
        return frameAt({ ...near, ...garbage }, 0, ASPECT, [24, 26, 28])
      }).map((f, i) => ({ ...f, time: i / FPS }))
      const moves = run('squat', frames)
      expect(moves[moves.length - 1].reps).toBe(1)
    })

    it('gives the same movement in portrait and landscape frames', () => {
      const profile = squatProfile(90)
      const wide = run('squat', profile.map((k, i) => squatFrame(k, i)))
      const portrait = run('squat', profile.map((k, i) => squatFrame(k, i, [], 9 / 16)))
      expect(portrait.map(m => m.reps)).toEqual(wide.map(m => m.reps))
      portrait.forEach((m, i) => {
        if (wide[i].phase === null) expect(m.phase).toBeNull()
        else expect(m.phase).toBeCloseTo(wide[i].phase!, 9)
      })
      expect(portrait.at(-1)!.lastRep).toEqual(wide.at(-1)!.lastRep)
    })

    it('keeps completed reps across a loss and discards only the incomplete rep', () => {
      const hidden = [23, 24, 25, 26, 27, 28]
      const frames: PoseFrame[] = []
      const push = (f: PoseFrame) => frames.push({ ...f, time: frames.length / FPS })
      squatProfile(90).forEach(k => push(squatFrame(k, 0)))
      // Start a second rep, then lose tracking for 1 s at the bottom.
      const repTwoStart = frames.length
      sweep(170, 90, 15).forEach(k => push(squatFrame(k, 0)))
      const lossStart = frames.length
      for (let i = 0; i < FPS; i++) push(squatFrame(90, 0, hidden))
      const lossEnd = frames.length
      // Resume and finish the ascent: the incomplete rep must not count.
      sweep(90, 170, 15).forEach(k => push(squatFrame(k, 0)))
      const moves = run('squat', frames)

      expect(moves[repTwoStart - 1].reps).toBe(1)
      const lost = moves.slice(lossStart, lossEnd)
      expect(lost.every(m => !m.tracked && m.phase === null)).toBe(true)
      expect(lost.every(m => m.reps === 1)).toBe(true)
      expect(moves.at(-1)!.reps).toBe(1)

      // A complete rep after the loss still counts.
      squatProfile(90).forEach(k => push(squatFrame(k, 0)))
      expect(run('squat', frames).at(-1)!.reps).toBe(2)
    })

    it('counts a rep that spans a short loss within the grace period', () => {
      const hidden = [23, 24, 25, 26, 27, 28]
      const frames = squatProfile(90).map((k, i) => squatFrame(k, i, i >= 18 && i < 24 ? hidden : []))
      const moves = run('squat', frames)
      expect(moves.slice(18, 24).every(m => !m.tracked)).toBe(true)
      expect(moves.at(-1)!.reps).toBe(1)
    })

    it('reset clears reps and the last repetition', () => {
      const tracker = createMovementTracker('squat')
      squatProfile(90).forEach((k, i) => tracker.update(squatFrame(k, i)))
      tracker.reset()
      const after = tracker.update(squatFrame(170, 0))
      expect(after.reps).toBe(0)
      expect(after.lastRep).toBeUndefined()
      expect(after.phase).toBeNull()
    })
  })

  describe('push-up', () => {
    it('uses the clearer arm to check neutral and complete an angled push-up', () => {
      const clipped = [...sweep(150, 75, 12), ...sweep(75, 170, 12)]
      const full = squatProfile(85)
      const frames = [...clipped, ...full].map((near, i) => {
        const far = i < clipped.length ? Math.min(175, near + 26) : 170
        return pushupFrame(near, i, far, 0.84)
      })
      const movements = run('pushup', frames)
      expect(movements[clipped.length - 1].reps).toBe(0)
      expect(movements.at(-1)?.reps).toBe(1)
      expect(movements.at(-1)?.confidence).toBe(0.95)
    })

    it('counts a full push-up and rejects a shallow one', () => {
      const deep = [...Array(4).fill(160), ...sweep(160, 90, 12), ...sweep(90, 160, 12), ...Array(4).fill(160)]
      const shallow = [...Array(4).fill(160), ...sweep(160, 135, 12), ...sweep(135, 160, 12), ...Array(4).fill(160)]
      expect(run('pushup', deep.map((k, i) => pushupFrame(k, i))).at(-1)!.reps).toBe(1)
      expect(run('pushup', shallow.map((k, i) => pushupFrame(k, i))).at(-1)!.reps).toBe(0)
    })
  })

  describe('jumping jack', () => {
    it('counts open-and-close jacks', () => {
      const cycle = [...sweep(0, 1, 10), ...sweep(1, 0, 10)]
      const frames = [0, 0, 0, ...cycle, 0, 0].map((o, i) => jackFrame(o, i))
      expect(run('jumping-jack', frames).at(-1)!.reps).toBe(1)
    })

    it('does not count arms alone while the feet stay together', () => {
      const armsOnly = [...sweep(0, 1, 10), ...sweep(1, 0, 10)].map((arms, i) => {
        const f = jackFrame(arms, i)
        // Pull the ankles back together while the arms rise.
        const feet = jackFrame(0, i).landmarks
        f.landmarks[27] = feet[27]
        f.landmarks[28] = feet[28]
        return f
      })
      expect(run('jumping-jack', armsOnly).at(-1)!.reps).toBe(0)
    })

    it('is independent of aspect ratio', () => {
      const cycle = [...sweep(0, 1, 10), ...sweep(1, 0, 10)]
      const wide = run('jumping-jack', cycle.map((o, i) => jackFrame(o, i, ASPECT)))
      const square = run('jumping-jack', cycle.map((o, i) => jackFrame(o, i, 1)))
      expect(square.map(m => m.reps)).toEqual(wide.map(m => m.reps))
      expect(square.map(m => m.phase)).toEqual(wide.map(m => m.phase))
    })
  })

  describe('lunge', () => {
    it('counts a lunge by the working knee', () => {
      const profile = [...Array(4).fill(170), ...sweep(170, 100, 12), ...sweep(100, 170, 12), ...Array(4).fill(170)]
      expect(run('lunge', profile.map((k, i) => lungeFrame(k, i))).at(-1)!.reps).toBe(1)
    })

    it('does not count while both legs stay straight', () => {
      const frames = Array.from({ length: 40 }, (_, i) => lungeFrame(170, i))
      expect(run('lunge', frames).at(-1)!.reps).toBe(0)
    })
  })

  describe('plank', () => {
    it('holds on a straight horizontal body without counting reps', () => {
      const moves = run('plank', Array.from({ length: 10 }, (_, i) => plankFrame(0.01, i)))
      const last = moves.at(-1)!
      expect(last.hold).toBe(true)
      expect(last.tracked).toBe(true)
      expect(last.reps).toBe(0)
      expect(last.phase).toBeNull()
    })

    it('does not hold when standing upright', () => {
      const upright: PoseFrame = frameAt(
        { 11: { x: 0.5, y: 0.2 }, 12: { x: 0.5, y: 0.2 }, 23: { x: 0.5, y: 0.5 }, 24: { x: 0.5, y: 0.5 }, 27: { x: 0.5, y: 0.9 }, 28: { x: 0.5, y: 0.9 } },
        0,
      )
      const last = run('plank', [upright]).at(-1)!
      expect(last.tracked).toBe(true)
      expect(last.hold).toBe(false)
    })

    it('breaks the hold when the hips sag', () => {
      const last = run('plank', [plankFrame(0.1, 0)]).at(-1)!
      expect(last.tracked).toBe(true)
      expect(last.hold).toBe(false)
    })

    it('reports untracked without holding when the body is not visible', () => {
      const frame = plankFrame(0.01, 0)
      const hidden = { ...frame, landmarks: frame.landmarks.map(l => ({ ...l, visibility: 0.1 })) }
      const last = run('plank', [hidden]).at(-1)!
      expect(last.tracked).toBe(false)
      expect(last.hold).toBe(false)
    })
  })
})
