import type { Exercise, PoseFrame, Program, Repetition, Segment, SegmentKind } from '../types'
import { classifyTimelineFeatures, type FrameClassification } from './classifier'
import {
  extractTimelineFeaturesFromNormalized,
  normalizeVideoOrientation,
  smoothTimelineFeatures,
  type FrameFeatures,
} from './features'
import { segmentRepetitions } from './reps'

interface Run {
  kind: SegmentKind
  exercise?: Exercise
  startIdx: number
  endIdx: number
  start: number
  end: number
  confidence: number
  usableRatio: number
}

function roundTime(t: number): number {
  return Math.round(t * 1000) / 1000
}

function sameLabel(
  a: { kind: SegmentKind; exercise?: Exercise },
  b: { kind: SegmentKind; exercise?: Exercise },
): boolean {
  return a.kind === b.kind && a.exercise === b.exercise
}

function buildInitialRuns(
  frames: PoseFrame[],
  labels: FrameClassification[],
  duration: number,
): Run[] {
  if (frames.length === 0) return []

  const runs: Run[] = []
  let startIdx = 0

  const flushRun = (endIdx: number, nextStartTime: number) => {
    const slice = labels.slice(startIdx, endIdx + 1)
    const first = slice[0]
    const avgConf =
      slice.reduce((acc, item) => acc + item.confidence, 0) / slice.length
    const avgUsable = slice.filter(item => item.usable).length / slice.length
    const start =
      runs.length === 0 ? 0 : runs[runs.length - 1].end

    runs.push({
      kind: first.kind,
      exercise: first.kind === 'exercise' ? first.exercise : undefined,
      startIdx,
      endIdx,
      start,
      end: roundTime(nextStartTime),
      confidence: Math.round(avgConf * 1000) / 1000,
      usableRatio: avgUsable,
    })
  }

  for (let i = 1; i < labels.length; i++) {
    if (!sameLabel(labels[i - 1], labels[i])) {
      const boundary = (frames[i - 1].time + frames[i].time) / 2
      flushRun(i - 1, boundary)
      startIdx = i
    }
  }
  flushRun(labels.length - 1, duration)
  return runs
}

function mergeRunPair(a: Run, b: Run): Run {
  const countA = a.endIdx - a.startIdx + 1
  const countB = b.endIdx - b.startIdx + 1
  const total = Math.max(1, countA + countB)
  return {
    kind: a.kind,
    exercise: a.exercise,
    startIdx: Math.min(a.startIdx, b.startIdx),
    endIdx: Math.max(a.endIdx, b.endIdx),
    start: Math.min(a.start, b.start),
    end: Math.max(a.end, b.end),
    confidence: Math.round(((a.confidence * countA + b.confidence * countB) / total) * 1000) / 1000,
    usableRatio: (a.usableRatio * countA + b.usableRatio * countB) / total,
  }
}

function debounceRuns(runs: Run[], labels: FrameClassification[]): Run[] {
  if (runs.length <= 1) return runs

  let current = runs.map(r => ({ ...r }))
  let changed = true

  while (changed) {
    changed = false
    const next: Run[] = []

    for (let i = 0; i < current.length; i++) {
      const run = current[i]
      const dur = run.end - run.start
      const prev = next[next.length - 1]
      const upcoming = current[i + 1]

      // Absorb leading edge sliver (< 0.45s) into following exercise/rest if usable or sub-0.25s
      if (
        !prev &&
        upcoming &&
        dur < 0.45 &&
        (run.usableRatio >= 0.5 || dur < 0.25) &&
        (upcoming.kind === 'exercise' || upcoming.kind === 'rest') &&
        !sameLabel(run, upcoming)
      ) {
        next.push(
          mergeRunPair(
            { ...run, kind: upcoming.kind, exercise: upcoming.exercise },
            upcoming,
          ),
        )
        i++
        changed = true
        continue
      }

      // Absorb trailing edge sliver (< 0.45s) into preceding exercise/rest if usable or sub-0.25s
      if (
        prev &&
        !upcoming &&
        dur < 0.45 &&
        (run.usableRatio >= 0.5 || dur < 0.25) &&
        (prev.kind === 'exercise' || prev.kind === 'rest') &&
        !sameLabel(prev, run)
      ) {
        next[next.length - 1] = mergeRunPair(prev, {
          ...run,
          kind: prev.kind,
          exercise: prev.exercise,
        })
        changed = true
        continue
      }

      // Absorb a short classification flicker between matching active bouts.
      // Rolling pose windows can briefly switch to unknown or a neighboring
      // strength label near rep transitions; splitting there hides a complete
      // cycle from the repetition segmenter.
      const flickerLimit = prev?.kind === 'exercise' && prev.exercise === 'lunge' ? 2.5 : 1.6
      if (
        prev &&
        upcoming &&
        sameLabel(prev, upcoming) &&
        !sameLabel(prev, run) &&
        (
          dur < 0.65 ||
          (prev.kind === 'exercise' && run.kind === 'unknown' && dur < flickerLimit && run.usableRatio >= 0.65)
        )
      ) {
        const mergedPrev = mergeRunPair(prev, {
          ...run,
          kind: prev.kind,
          exercise: prev.exercise,
          confidence: Math.min(prev.confidence, run.confidence + 0.15),
        })
        next[next.length - 1] = mergeRunPair(mergedPrev, upcoming)
        i++ // skip upcoming since merged
        changed = true
        continue
      }

      // Resolve short rolling-window transition (< 1.1s, good visibility) between exercise and rest
      if (
        prev &&
        upcoming &&
        run.kind === 'unknown' &&
        dur < 1.1 &&
        run.usableRatio >= 0.65 &&
        ((prev.kind === 'exercise' && upcoming.kind === 'rest') ||
          (prev.kind === 'rest' && upcoming.kind === 'exercise'))
      ) {
        const exRun = prev.kind === 'exercise' ? prev : upcoming
        const ex = exRun.exercise!
        const slice = labels.slice(run.startIdx, run.endIdx + 1)
        const avgExScore =
          slice.reduce((acc, item) => acc + item.scores[ex], 0) / Math.max(1, slice.length)
        const avgRestScore =
          slice.reduce((acc, item) => acc + item.restScore, 0) / Math.max(1, slice.length)
        const assignToPrev =
          (prev.kind === 'exercise' && avgExScore >= avgRestScore) ||
          (prev.kind === 'rest' && avgRestScore > avgExScore)

        if (assignToPrev) {
          next[next.length - 1] = mergeRunPair(prev, {
            ...run,
            kind: prev.kind,
            exercise: prev.exercise,
          })
        } else {
          next.push(
            mergeRunPair(
              { ...run, kind: upcoming.kind, exercise: upcoming.exercise },
              upcoming,
            ),
          )
          i++
        }
        changed = true
        continue
      }

      // Absorb short rest (< 1.4s) between two sets of the SAME exercise (normal intra-set pause)
      if (
        prev &&
        upcoming &&
        run.kind === 'rest' &&
        dur < 1.4 &&
        prev.kind === 'exercise' &&
        sameLabel(prev, upcoming)
      ) {
        const merged = mergeRunPair(prev, { ...run, kind: prev.kind, exercise: prev.exercise })
        next[next.length - 1] = mergeRunPair(merged, upcoming)
        i++
        changed = true
        continue
      }

      // Merge adjacent identical runs
      if (prev && sameLabel(prev, run)) {
        next[next.length - 1] = mergeRunPair(prev, run)
        changed = true
        continue
      }

      next.push(run)
    }

    current = next
  }

  return current
}

interface Candidate {
  kind: SegmentKind
  exercise?: Exercise
  start: number
  end: number
  reps: Repetition[]
  target: number
  confidence: number
}

/**
 * Longest pause inside one set. Windows are only 1.5 s wide, so the standing pause at the
 * top of a slow squat or push-up reads as rest and would split a set into one-rep pieces.
 * Real rests between sets are usually much longer.
 */
const MAX_INTRASET_GAP_SEC = 5

function joinSets(candidates: Candidate[]): Candidate[] {
  const out: Candidate[] = []
  for (const cand of candidates) {
    if (cand.kind === 'exercise' && cand.exercise) {
      let j = out.length - 1
      let gap = 0
      while (j >= 0 && (out[j].kind === 'rest' || out[j].kind === 'transition')) {
        gap += out[j].end - out[j].start
        j--
      }
      const set = out[j]
      // A sustained rest between two complete sets is distinct from pausing
      // at the top of a slow single rep.
      const separateSets = (set?.reps.length ?? 0) >= 2 && cand.reps.length >= 2
      const maxGap = cand.exercise === 'plank' ? 0.65 : separateSets ? 2 : MAX_INTRASET_GAP_SEC
      if (set && j < out.length - 1 && set.kind === 'exercise' && set.exercise === cand.exercise && gap <= maxGap) {
        const activeA = set.end - set.start
        const activeB = cand.end - cand.start
        set.confidence = Math.round(((set.confidence * activeA + cand.confidence * activeB) / Math.max(0.01, activeA + activeB)) * 1000) / 1000
        set.end = cand.end
        set.reps = [...set.reps, ...cand.reps]
        set.target = set.exercise === 'plank' ? Math.max(1, Math.round(set.end - set.start)) : set.reps.length
        out.length = j + 1
        continue
      }
    }
    out.push({ ...cand, reps: [...cand.reps] })
  }
  return out
}

export interface GroupingOptions {
  title?: string
  duration?: number
}

export function groupFramesToProgram(
  frames: PoseFrame[],
  options: GroupingOptions = {},
): Program {
  const title = (options.title ?? '').trim() || 'Untitled Workout'

  const validFrames = frames
    .filter(f => f && Number.isFinite(f.time) && f.time >= 0)
    .slice()
    .sort((a, b) => a.time - b.time)

  // Deduplicate identical timestamps by keeping the later frame
  const dedupedFrames: PoseFrame[] = []
  for (const frame of validFrames) {
    const prev = dedupedFrames[dedupedFrames.length - 1]
    if (prev && Math.abs(prev.time - frame.time) < 1e-6) {
      dedupedFrames[dedupedFrames.length - 1] = frame
    } else {
      dedupedFrames.push(frame)
    }
  }

  const rawDuration =
    options.duration !== undefined &&
    Number.isFinite(options.duration) &&
    options.duration > 0
      ? options.duration
      : dedupedFrames.length > 0
        ? dedupedFrames[dedupedFrames.length - 1].time + 0.125
        : 0

  const duration = roundTime(rawDuration)

  if (dedupedFrames.length === 0) {
    return {
      title,
      duration,
      segments:
        duration > 0
          ? [
              {
                id: 'seg-1',
                kind: 'unknown',
                start: 0,
                end: duration,
                reps: [],
                target: 0,
                confidence: 0,
              },
            ]
          : [],
    }
  }

  const analysisFrames = normalizeVideoOrientation(dedupedFrames)
  const features: FrameFeatures[] = smoothTimelineFeatures(
    extractTimelineFeaturesFromNormalized(analysisFrames),
    1,
  )
  const labels = classifyTimelineFeatures(features)

  const initialRuns = buildInitialRuns(analysisFrames, labels, duration)
  const runs = debounceRuns(initialRuns, labels)

  // Convert runs into candidate segments with rep segmentation
  const rawCandidates: Candidate[] = runs.map((run, idx) => {
    const segFrames = analysisFrames.slice(run.startIdx, run.endIdx + 1)
    const segFeatures = features.slice(run.startIdx, run.endIdx + 1)
    const dur = run.end - run.start
    const hasPrev = idx > 0
    const hasNext = idx < runs.length - 1

    if (run.kind === 'exercise' && run.exercise) {
      if (run.exercise === 'plank') {
        if (dur < 1.2 && hasPrev && hasNext) {
          return {
            kind: 'transition',
            start: run.start,
            end: run.end,
            reps: [],
            target: 0,
            confidence: Math.min(0.7, run.confidence),
          }
        }
        return {
          kind: 'exercise',
          exercise: 'plank',
          start: run.start,
          end: run.end,
          reps: [],
          target: Math.max(1, Math.round(dur)),
          confidence: run.confidence,
        }
      }

      const reps = segmentRepetitions(
        segFrames,
        segFeatures,
        run.exercise,
        run.start,
        run.end,
      )

      if (reps.length === 0 && dur < 2.0 && hasPrev && hasNext) {
        return {
          kind: 'transition',
          start: run.start,
          end: run.end,
          reps: [],
          target: 0,
          confidence: Math.min(0.65, run.confidence),
        }
      }

      return {
        kind: 'exercise',
        exercise: run.exercise,
        start: run.start,
        end: run.end,
        reps,
        target: reps.length,
        confidence: run.confidence,
      }
    }

    if (run.kind === 'rest') {
      if (dur < 1.2 && hasPrev && hasNext) {
        return {
          kind: 'transition',
          start: run.start,
          end: run.end,
          reps: [],
          target: 0,
          confidence: Math.min(0.75, run.confidence),
        }
      }
      return {
        kind: 'rest',
        start: run.start,
        end: run.end,
        reps: [],
        target: Math.max(1, Math.round(dur)),
        confidence: run.confidence,
      }
    }

    // Short posture-change span with decent visibility between two exercises -> transition
    if (
      run.kind === 'unknown' &&
      dur < 1.8 &&
      run.usableRatio >= 0.65 &&
      hasPrev &&
      hasNext &&
      runs[idx - 1].kind === 'exercise' &&
      runs[idx + 1].kind === 'exercise' &&
      runs[idx - 1].exercise !== runs[idx + 1].exercise
    ) {
      return {
        kind: 'transition',
        start: run.start,
        end: run.end,
        reps: [],
        target: 0,
        confidence: Math.min(0.7, Math.max(0.45, run.confidence)),
      }
    }

    return {
      kind: 'unknown',
      start: run.start,
      end: run.end,
      reps: [],
      target: 0,
      confidence: Math.min(0.54, run.confidence),
    }
  })

  const candidates = joinSets(rawCandidates)

  // Mark isolated 1-rep preview before rest/transition + multi-rep set of the same exercise as demonstration
  for (let i = 0; i < candidates.length - 2; i++) {
    const curr = candidates[i]
    const mid = candidates[i + 1]
    const next = candidates[i + 2]
    if (
      curr.kind === 'exercise' &&
      curr.exercise &&
      curr.exercise !== 'plank' &&
      curr.reps.length === 1 &&
      curr.end - curr.start <= 4.0 &&
      (mid.kind === 'rest' || mid.kind === 'transition') &&
      next.kind === 'exercise' &&
      next.exercise === curr.exercise &&
      next.reps.length >= 2
    ) {
      curr.kind = 'demonstration'
    }
  }

  // Getting up from a push-up or down into one looks like a single squat or lunge. A lone short
  // rep right next to a different exercise is a posture change, not a set.
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    if (cand.kind !== 'exercise' || (cand.exercise !== 'squat' && cand.exercise !== 'lunge') ||
        cand.reps.length !== 1 || cand.end - cand.start >= 2.5) continue
    const nearOther = (from: number, dir: -1 | 1) => {
      let gap = 0
      for (let j = from; j >= 0 && j < candidates.length; j += dir) {
        const other = candidates[j]
        if (other.kind === 'exercise') return (other.exercise === 'pushup' || other.exercise === 'plank') && gap <= 2
        gap += other.end - other.start
        if (gap > 2) return false
      }
      return false
    }
    if (nearOther(i - 1, -1) || nearOther(i + 1, 1)) {
      candidates[i] = { kind: 'transition', start: cand.start, end: cand.end, reps: [], target: 0, confidence: Math.min(0.6, cand.confidence) }
    }
  }

  // Merge adjacent segments that ended up with identical non-exercise kind (e.g. consecutive unknowns or transitions)
  const merged: typeof candidates = []
  for (const cand of candidates) {
    const prev = merged[merged.length - 1]
    if (
      prev &&
      prev.kind === cand.kind &&
      prev.exercise === cand.exercise &&
      prev.kind !== 'exercise'
    ) {
      const durPrev = Math.max(0.01, prev.end - prev.start)
      const durCurr = Math.max(0.01, cand.end - cand.start)
      prev.end = cand.end
      prev.confidence =
        Math.round(
          ((prev.confidence * durPrev + cand.confidence * durCurr) /
            (durPrev + durCurr)) *
            1000,
        ) / 1000
      if (prev.kind === 'rest') {
        prev.target = Math.max(1, Math.round(prev.end - prev.start))
      }
    } else {
      merged.push({ ...cand })
    }
  }

  const segments: Segment[] = merged
    .filter(seg => seg.end > seg.start)
    .map((seg, i) => ({
      id: `seg-${i + 1}`,
      kind: seg.kind,
      ...(seg.exercise ? { exercise: seg.exercise } : {}),
      start: roundTime(seg.start),
      end: roundTime(seg.end),
      reps: seg.reps,
      target: seg.target,
      confidence: Math.max(0, Math.min(1, Math.round(seg.confidence * 1000) / 1000)),
    }))

  if (segments.length > 0) {
    segments[0].start = 0
    segments[segments.length - 1].end = duration
  }

  return {
    title,
    duration,
    segments,
  }
}
