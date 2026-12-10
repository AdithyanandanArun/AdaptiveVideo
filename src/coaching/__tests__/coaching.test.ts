import { describe, expect, it } from 'vitest'
import { assessPose } from '../index'
import type { Exercise, Landmark, PoseFrame } from '../../types'

const ASPECT = 16 / 9
const RAD = Math.PI / 180

type Pt = { x: number; y: number; z?: number; v?: number }

function makeFrame(
  points: Record<number, Pt>,
  aspect = ASPECT,
  time = 0,
): PoseFrame {
  const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.05,
  }))
  for (const [idxStr, pt] of Object.entries(points)) {
    const idx = Number(idxStr)
    landmarks[idx] = {
      x: pt.x,
      y: pt.y,
      z: pt.z ?? 0,
      visibility: pt.v ?? 0.95,
    }
  }
  return { time, landmarks, aspectRatio: aspect }
}

function standingFront(aspect = ASPECT, offsetX = 0, scale = 1): PoseFrame {
  const cx = 0.5 + offsetX
  const halfSh = (0.14 * scale) / aspect
  const halfHip = (0.09 * scale) / aspect
  const halfAnkle = (0.08 * scale) / aspect
  const cy = 0.52
  const y = (dy: number) => cy + dy * scale

  return makeFrame(
    {
      0: { x: cx, y: y(-0.37) },
      11: { x: cx - halfSh, y: y(-0.26) },
      12: { x: cx + halfSh, y: y(-0.26) },
      13: { x: cx - halfSh * 1.15, y: y(-0.14) },
      14: { x: cx + halfSh * 1.15, y: y(-0.14) },
      15: { x: cx - halfSh * 1.2, y: y(-0.02) },
      16: { x: cx + halfSh * 1.2, y: y(-0.02) },
      23: { x: cx - halfHip, y: y(0.02) },
      24: { x: cx + halfHip, y: y(0.02) },
      25: { x: cx - halfAnkle, y: y(0.20) },
      26: { x: cx + halfAnkle, y: y(0.20) },
      27: { x: cx - halfAnkle, y: y(0.38) },
      28: { x: cx + halfAnkle, y: y(0.38) },
    },
    aspect,
  )
}

function standingSide(aspect = ASPECT): PoseFrame {
  const cx = 0.5
  return makeFrame(
    {
      0: { x: cx + 0.01, y: 0.14 },
      11: { x: cx - 0.005, y: 0.25 },
      12: { x: cx + 0.008, y: 0.255 },
      13: { x: cx, y: 0.37 },
      14: { x: cx + 0.01, y: 0.37 },
      15: { x: cx + 0.01, y: 0.49 },
      16: { x: cx + 0.015, y: 0.49 },
      23: { x: cx - 0.004, y: 0.52 },
      24: { x: cx + 0.006, y: 0.525 },
      25: { x: cx + 0.01, y: 0.70 },
      26: { x: cx + 0.015, y: 0.70 },
      27: { x: cx, y: 0.88 },
      28: { x: cx + 0.01, y: 0.88 },
    },
    aspect,
  )
}

function horizontalSidePlank(hipOffsetY = 0, aspect = ASPECT): PoseFrame {
  return makeFrame(
    {
      0: { x: 0.18, y: 0.52 },
      11: { x: 0.24, y: 0.52 },
      12: { x: 0.245, y: 0.525 },
      13: { x: 0.24, y: 0.63 },
      14: { x: 0.245, y: 0.63 },
      15: { x: 0.28, y: 0.66 },
      16: { x: 0.285, y: 0.66 },
      23: { x: 0.50, y: 0.52 + hipOffsetY },
      24: { x: 0.505, y: 0.525 + hipOffsetY },
      25: { x: 0.66, y: 0.52 },
      26: { x: 0.665, y: 0.525 },
      27: { x: 0.80, y: 0.52 },
      28: { x: 0.805, y: 0.525 },
    },
    aspect,
  )
}

function limbFrom(anchor: Pt, joint: Pt, length: number, angleDeg: number, sign: 1 | -1): Pt {
  const base = Math.atan2(anchor.y - joint.y, anchor.x - joint.x)
  return {
    x: joint.x + length * Math.cos(base + sign * angleDeg * RAD),
    y: joint.y + length * Math.sin(base + sign * angleDeg * RAD),
  }
}

describe('assessPose', () => {
  describe('calibration default compatibility and missing poses', () => {
    it('handles empty or malformed frames without throwing', () => {
      const empty = assessPose({ time: 0, landmarks: [], aspectRatio: 16 / 9 })
      expect(empty.ready).toBe(false)
      expect(empty.framing.length).toBeGreaterThan(0)
      expect(empty.angle.length).toBeGreaterThan(0)
      expect(empty.cue).toBeUndefined()

      const nanFrame = assessPose({
        time: Number.NaN,
        aspectRatio: 0,
        landmarks: Array.from({ length: 33 }, () => ({
          x: Number.NaN,
          y: Number.NaN,
          z: 0,
          visibility: Number.NaN,
        })),
      })
      expect(nanFrame.ready).toBe(false)
      expect(nanFrame.framing).toContain('full body')
    })

    it('rejects face-only frames and prompts for lower body', () => {
      const faceOnly = makeFrame({
        0: { x: 0.5, y: 0.3 },
        1: { x: 0.48, y: 0.28 },
        4: { x: 0.52, y: 0.28 },
      })
      const result = assessPose(faceOnly, 'squat')
      expect(result.ready).toBe(false)
      expect(result.framing.toLowerCase()).toContain('lower body')
    })

    it('rejects upper-body-only and lower-body-only crops', () => {
      const upperOnly = makeFrame({
        0: { x: 0.5, y: 0.2 },
        11: { x: 0.42, y: 0.35 },
        12: { x: 0.58, y: 0.35 },
        15: { x: 0.40, y: 0.60 },
        16: { x: 0.60, y: 0.60 },
      })
      expect(assessPose(upperOnly).ready).toBe(false)
      expect(assessPose(upperOnly).framing.toLowerCase()).toContain('lower body')

      const lowerOnly = makeFrame({
        23: { x: 0.45, y: 0.3 },
        24: { x: 0.55, y: 0.3 },
        25: { x: 0.45, y: 0.6 },
        26: { x: 0.55, y: 0.6 },
        27: { x: 0.45, y: 0.85 },
        28: { x: 0.55, y: 0.85 },
      })
      expect(assessPose(lowerOnly).ready).toBe(false)
      expect(assessPose(lowerOnly).framing.toLowerCase()).toContain('upper body')
    })
  })

  describe('framing and margin estimation', () => {
    it('flags head near top edge and feet near bottom edge', () => {
      const topTight = standingFront()
      topTight.landmarks[0].y = 0.01
      const topRes = assessPose(topTight)
      expect(topRes.ready).toBe(false)
      expect(topRes.framing.toLowerCase()).toContain('top edge')

      const bottomTight = standingFront()
      bottomTight.landmarks[27].y = 0.99
      bottomTight.landmarks[28].y = 0.99
      const bottomRes = assessPose(bottomTight)
      expect(bottomRes.ready).toBe(false)
      expect(bottomRes.framing.toLowerCase()).toContain('bottom edge')
    })

    it('flags side clipping and tiny distant framing', () => {
      const offSide = standingFront(ASPECT, 0.44, 1)
      const sideRes = assessPose(offSide)
      expect(sideRes.ready).toBe(false)
      expect(sideRes.framing.toLowerCase()).toContain('center')

      const tooFar = standingFront(ASPECT, 0, 0.2)
      const farRes = assessPose(tooFar)
      expect(farRes.ready).toBe(false)
      expect(farRes.framing.toLowerCase()).toContain('closer')
    })

    it('reports ready when well-framed in portrait and landscape aspects', () => {
      expect(assessPose(standingFront(16 / 9)).ready).toBe(true)
      expect(assessPose(standingFront(9 / 16)).ready).toBe(true)
      expect(assessPose(standingSide(16 / 9)).ready).toBe(true)
    })
  })

  describe('angle detection and exercise-specific guidance', () => {
    it('distinguishes front, side, and angled views', () => {
      expect(assessPose(standingFront()).angle).toBe('Front view')
      expect(assessPose(standingSide()).angle).toBe('Side view')

      // 45° angled: narrower shoulder/hip ratio (~0.38)
      const angled = makeFrame({
        0: { x: 0.5, y: 0.14 },
        11: { x: 0.47, y: 0.25 },
        12: { x: 0.53, y: 0.25 },
        23: { x: 0.48, y: 0.52 },
        24: { x: 0.52, y: 0.52 },
        25: { x: 0.48, y: 0.70 },
        26: { x: 0.52, y: 0.70 },
        27: { x: 0.48, y: 0.88 },
        28: { x: 0.52, y: 0.88 },
      })
      expect(assessPose(angled).angle).toContain('Angled')
    })

    it('gives exercise-appropriate angle guidance for front vs side', () => {
      const squatSide = assessPose(standingSide(), 'squat')
      expect(squatSide.ready).toBe(true)
      expect(squatSide.angle.toLowerCase()).toContain('side view')

      const squatFront = assessPose(standingFront(), 'squat')
      expect(squatFront.angle.toLowerCase()).toContain('sideways')

      const jackFront = assessPose(standingFront(), 'jumping-jack')
      expect(jackFront.ready).toBe(true)
      expect(jackFront.angle.toLowerCase()).toContain('good angle')

      const jackSide = assessPose(standingSide(), 'jumping-jack')
      expect(jackSide.ready).toBe(false)
      expect(jackSide.angle.toLowerCase()).toContain('face the camera')

      const plankSide = assessPose(horizontalSidePlank(0), 'plank')
      expect(plankSide.ready).toBe(true)
      expect(plankSide.angle.toLowerCase()).toContain('good angle')

      const plankFront = assessPose(standingFront(), 'plank')
      expect(plankFront.angle.toLowerCase()).toContain('turn sideways')
    })

    it('requires visible arms when calibrating for push-ups', () => {
      const noArms = standingSide()
      for (const idx of [13, 14, 15, 16]) {
        noArms.landmarks[idx].visibility = 0.1
      }
      const res = assessPose(noArms, 'pushup')
      expect(res.ready).toBe(false)
      expect(res.framing.toLowerCase()).toContain('elbows')
    })
  })

  describe('conservative form cues and safety boundaries', () => {
    it('gives hip sag and pike cues for plank and push-up without claiming room is clear', () => {
      const sag = assessPose(horizontalSidePlank(0.11), 'plank')
      expect(sag.ready).toBe(true)
      expect(sag.cue?.toLowerCase()).toContain('core')

      const pike = assessPose(horizontalSidePlank(-0.11), 'pushup')
      expect(pike.ready).toBe(true)
      expect(pike.cue?.toLowerCase()).toContain('lower your hips')

      const neutral = assessPose(horizontalSidePlank(0), 'plank')
      expect(neutral.ready).toBe(true)
      expect(neutral.cue).toBeUndefined()
    })

    it('gives a chest-lifted cue when squatting with excessive forward torso lean', () => {
      // Side squat with torso leaned near horizontal (< 42 deg from horizontal) and flexed knee (~100 deg)
      const ankle = { x: 0.5 * ASPECT, y: 0.88 }
      const knee = { x: 0.55 * ASPECT, y: 0.68 }
      const hip = limbFrom(ankle, knee, 0.22, 95, 1)
      const shoulder = { x: hip.x + 0.22, y: hip.y - 0.11 } // tan^-1(0.11/0.22) = 26.5 deg
      const leanedSquat = makeFrame({
        11: { x: shoulder.x / ASPECT, y: shoulder.y },
        12: { x: (shoulder.x + 0.01) / ASPECT, y: shoulder.y + 0.005 },
        23: { x: hip.x / ASPECT, y: hip.y },
        24: { x: (hip.x + 0.01) / ASPECT, y: hip.y + 0.005 },
        25: { x: knee.x / ASPECT, y: knee.y },
        26: { x: (knee.x + 0.01) / ASPECT, y: knee.y },
        27: { x: ankle.x / ASPECT, y: ankle.y },
        28: { x: (ankle.x + 0.01) / ASPECT, y: ankle.y },
      })
      const res = assessPose(leanedSquat, 'squat')
      expect(res.ready).toBe(true)
      expect(res.cue?.toLowerCase()).toContain('chest')
    })

    it('gives conservative cues for jumping jacks and lunges when geometry is off-balance', () => {
      // Jumping jack: feet wide while wrists stay down by hips
      const wideFeet = standingFront()
      wideFeet.landmarks[27].x = 0.30
      wideFeet.landmarks[28].x = 0.70
      const jackRes = assessPose(wideFeet, 'jumping-jack')
      expect(jackRes.ready).toBe(true)
      expect(jackRes.cue?.toLowerCase()).toContain('arms overhead')

      // Lunge: torso leaned forward while knee bends deeply
      const ankle = { x: 0.5 * ASPECT, y: 0.88 }
      const knee = { x: 0.55 * ASPECT, y: 0.68 }
      const hip = limbFrom(ankle, knee, 0.22, 100, 1)
      const shoulder = { x: hip.x + 0.19, y: hip.y - 0.13 } // ~34 deg (< 55 deg)
      const leanedLunge = makeFrame({
        11: { x: shoulder.x / ASPECT, y: shoulder.y },
        12: { x: (shoulder.x + 0.01) / ASPECT, y: shoulder.y },
        23: { x: hip.x / ASPECT, y: hip.y },
        24: { x: (hip.x + 0.01) / ASPECT, y: hip.y },
        25: { x: knee.x / ASPECT, y: knee.y },
        26: { x: (knee.x + 0.14) / ASPECT, y: knee.y },
        27: { x: ankle.x / ASPECT, y: ankle.y },
        28: { x: (ankle.x + 0.18) / ASPECT, y: ankle.y },
      })
      const lungeRes = assessPose(leanedLunge, 'lunge')
      expect(lungeRes.ready).toBe(true)
      expect(lungeRes.cue?.toLowerCase()).toContain('torso tall')
    })

    it('never claims that the physical room or floor space is clear', () => {
      const exercisesList: Array<Exercise | undefined> = [
        undefined,
        'squat',
        'pushup',
        'jumping-jack',
        'lunge',
        'plank',
      ]
      const frames = [
        { time: 0, landmarks: [], aspectRatio: ASPECT },
        standingFront(),
        standingSide(),
        horizontalSidePlank(0),
        horizontalSidePlank(0.11),
      ]
      for (const frame of frames) {
        for (const ex of exercisesList) {
          const out = assessPose(frame, ex)
          const text = `${out.framing} ${out.angle} ${out.cue ?? ''}`.toLowerCase()
          expect(text).not.toMatch(/room is clear|space is clear|floor is clear|no obstacles/)
        }
      }
    })
  })
})
