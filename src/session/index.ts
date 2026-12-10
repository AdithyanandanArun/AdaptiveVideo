import type { ExerciseResult, Movement, Program, Repetition, Segment, SessionReport } from '../types'

export interface SessionState {
  status: 'active' | 'paused' | 'tracking-lost' | 'recovery' | 'complete'
  index: number
  count: number
  remaining: number
  rate: number
  playing: boolean
  seekTo: number | null
  seekId: number
  adaptive: boolean
  message: string
  elapsed: number
  tempo: number | null
  resting?: boolean
  replaying?: boolean
  matchingMovement?: boolean
  seekFailed?: boolean
}

export type SessionEvent =
  | { type: 'tick'; now: number; videoTime: number; seeking?: boolean; movement?: Movement }
  | { type: 'pause' | 'resume' | 'skip' | 'previous' | 'rest' | 'extend' | 'ready' | 'count' | 'finish' | 'replay' | 'slow'; now: number }
  | { type: 'adaptive'; enabled: boolean; now: number }

// Tuning values. Rates and phases are unitless; times are milliseconds unless noted.
const RATE_MIN = 0.5
const RATE_MAX = 1.5
const RATE_GAIN = 0.5 // rate change per unit of phase error outside the deadband
const PHASE_DEADBAND = 0.1 // phase cycles
const RATE_SMOOTHING = 0.3 // EMA weight for each tick's rate correction
const RATE_DEADBAND = 0.02 // ignore corrections smaller than this
const PERIOD_SMOOTHING = 0.3 // EMA weight for each completed user rep
const MIN_PERIOD = 0.3 // seconds; shorter reps are noise
const MAX_PERIOD = 20 // seconds; longer gaps are not reps
const CONFIDENCE_MIN = 0.5
const LOSS_MS = 1000 // untracked for this long = tracking lost
const STALL_MS = 6000 // no completed rep for this long = user stopped
const SEEK_TIMEOUT_MS = 1000 // ignore stale video times this long after a seek
const SEEK_TOLERANCE = 0.3 // seconds; video time close enough to a seek target
const REST_EXTENSION = 15 // seconds added by "extend"

export function createSession(program: Program, options: {
  mode: SessionReport['mode']
  adaptive: boolean
  now: number
  preferredTempo?: number | null
  technique?: boolean
}) {
  const { mode } = options
  const segments = program.segments
  const playable = segments.flatMap((seg, i) => (seg.end > seg.start ? [i] : []))
  const preferredTempo = options.preferredTempo && Number.isFinite(options.preferredTempo) && options.preferredTempo > 0
    ? options.preferredTempo : null

  const counts = new Map<string, number>()
  const holdMs = new Map<string, number>()

  let active = -1 // index into segments; -1 when past the last playable segment
  let curT = 0
  let lastT = 0
  let seekId = 0
  let seekTo: number | null = null
  let seekPending: { target: number; deadline: number } | null = null
  let failedSeek: number | null = null
  let adaptive = options.adaptive
  let paused = false
  let finished = false
  let lost = false
  let waiting = false // parked at a rep boundary until the user completes a rep
  let pendingAdvance = false // target reached; leave at the next rep boundary
  let untrackedSince: number | null = null
  let lastNow = options.now
  let elapsedMs = 0
  let lastMovementReps: number | null = null
  let userPhase: number | null = null
  let matchingMovement = true
  let userPeriod: number | null = null
  let lastRepAt = options.now
  let rate = 1
  let countedRate = 1
  let loops = 0 // rest clip repeats within the active rest segment
  let restExtraSec = 0
  let breakMs = 0
  let adaptations = 0
  let playbackMs = 0
  let playbackRateMs = 0
  let speedLimit = options.technique ? 0.8 : RATE_MAX
  let replay: { end: number; returnTo: number; returnPaused: boolean } | null = null

  const isTimed = (s: Segment) => s.kind === 'exercise' && s.exercise === 'plank'
  const isCounted = (s: Segment) => s.kind === 'exercise' && !isTimed(s)
  const countOf = (s: Segment) => counts.get(s.id) ?? 0
  const isComplete = () => finished || active < 0
  const resting = () => breakMs > 0 || segments[active]?.kind === 'rest'
  const playing = () => !isComplete() && !paused && (replay !== null || (!lost && !waiting && breakMs === 0))
  const fixedRate = (segment?: Segment) => {
    const rep = segment?.reps[0]
    return rep && preferredTempo !== null ? (rep.end - rep.start) / preferredTempo : 1
  }
  const playbackRate = () => replay ? Math.min(0.65, speedLimit)
    : resting() ? 1 : Math.max(RATE_MIN, Math.min(speedLimit, adaptive ? rate : fixedRate(segments[active])))
  const restElapsed = (s: Segment) => curT - s.start + loops * (s.end - s.start)
  const restLeft = (s: Segment) => Math.max(0, s.target + restExtraSec - restElapsed(s))

  function crossed(from: number, to: number, reps: Repetition[]): boolean {
    return reps.some(r => r.end > from && r.end <= to)
  }

  function learnPeriod(rep: Repetition) {
    const p = rep.end - rep.start
    if (p < MIN_PERIOD || p > MAX_PERIOD) return
    userPeriod = userPeriod === null ? p : userPeriod + PERIOD_SMOOTHING * (p - userPeriod)
  }

  function phaseError(t: number, rep: Repetition): number {
    if (userPhase === null || t < rep.start || t >= rep.end) return 0
    const phase = t < rep.bottom
      ? 0.5 * (t - rep.start) / (rep.bottom - rep.start)
      : 0.5 + 0.5 * (t - rep.bottom) / (rep.end - rep.bottom)
    let d = userPhase - phase
    d -= Math.round(d)
    const excess = Math.abs(d) - PHASE_DEADBAND
    return excess <= 0 ? 0 : Math.sign(d) * excess
  }

  function activate(index: number, now: number) {
    if (index === active) return
    active = index
    pendingAdvance = false
    waiting = false
    loops = 0
    restExtraSec = 0
    breakMs = 0
    userPeriod = null
    userPhase = null
    matchingMovement = true
    lastMovementReps = null
    untrackedSince = null
    lost = false
    rate = Math.max(RATE_MIN, Math.min(speedLimit, fixedRate(segments[index])))
    countedRate = rate
    lastRepAt = now
  }

  function seek(target: number, now: number) {
    seekId++
    seekTo = target
    seekPending = { target, deadline: now + SEEK_TIMEOUT_MS }
    failedSeek = null
    curT = target
    lastT = target
  }

  function endReplay(now: number) {
    if (!replay) return
    const { returnTo, returnPaused } = replay
    replay = null
    paused = returnPaused
    lastMovementReps = null
    lastRepAt = now
    seek(returnTo, now)
  }

  function jump(index: number, now: number) {
    activate(index, now)
    seek(segments[index].start, now)
  }

  function advanceFrom(index: number, now: number) {
    const next = playable.find(i => i > index)
    if (next === undefined) finished = true
    else jump(next, now)
  }

  // Called when the active segment's end is crossed while playing. Returns true if it issued a seek.
  function leave(now: number) {
    const s = segments[active]
    if (s.kind === 'rest') {
      if (restElapsed(s) < s.target + restExtraSec) {
        loops++
        seek(s.start, now)
        return
      }
    } else if (s.kind === 'exercise' && countOf(s) < s.target) {
      // Instructor finished first: replay the last completed rep (or the whole hold).
      adaptations++
      seek(s.reps.at(-1)?.start ?? s.start, now)
      return
    }
    advanceFrom(active, now)
  }

  // Runs while playing inside the active segment.
  function within(now: number) {
    const s = segments[active]
    if (s.kind === 'rest') {
      if (restElapsed(s) >= s.target + restExtraSec) advanceFrom(active, now)
      return
    }
    if (s.kind !== 'exercise') return

    if (countOf(s) >= s.target) pendingAdvance = true
    if (pendingAdvance) {
      if (isTimed(s) || s.reps.length === 0 || crossed(lastT, curT, s.reps)) advanceFrom(active, now)
      return
    }
    if (isTimed(s) || !adaptive || s.target <= 0) return

    const reps = s.reps
    let k = 0
    for (let i = 0; i < reps.length; i++) if (reps[i].start <= curT) k = i
    const rep = reps[k]
    const period = rep ? rep.end - rep.start : (s.end - s.start) / s.target
    const pacingPeriod = userPeriod === null ? preferredTempo
      : preferredTempo === null ? userPeriod : (2 * userPeriod + preferredTempo) / 3
    const baseRate = pacingPeriod !== null && period > 0 ? period / pacingPeriod : 1
    const correction = !rep || s.sourceExercise ? 0 : RATE_GAIN * phaseError(curT, rep)
    const requested = baseRate + correction
    const limited = requested < RATE_MIN

    // Rate limit reached or user stopped: park at the boundary instead of drifting.
    if (crossed(lastT, curT, reps) && (!matchingMovement || limited || now - lastRepAt > STALL_MS)) {
      waiting = true
      adaptations++
      return
    }

    const target = Math.min(speedLimit, Math.max(RATE_MIN, requested))
    if (Math.abs(target - rate) >= RATE_DEADBAND) rate += RATE_SMOOTHING * (target - rate)
    if (Math.abs(rate - countedRate) >= 0.05) {
      adaptations++
      countedRate = rate
    }
  }

  // Movement handling. Counting only happens while playing; otherwise reps are rebased so nothing is credited later.
  function sense(now: number, dt: number, m: Movement | undefined) {
    userPhase = null
    const s = segments[active]
    if (!s || s.kind !== 'exercise' || isComplete()) return
    if (mode === 'manual' && !isTimed(s)) return
    if (mode !== 'manual' && (!m?.tracked || m.confidence < CONFIDENCE_MIN)) {
      if (paused) return
      untrackedSince ??= now
      if (now - untrackedSince >= LOSS_MS) lost = true
      return
    }
    untrackedSince = null
    const prev = lastMovementReps
    if (m) lastMovementReps = m.reps
    matchingMovement = m?.matching !== false
    if (!matchingMovement) return
    userPhase = m?.phase ?? null

    if (paused || lost || resting()) return

    if (isTimed(s)) {
      // Holds only accrue while the tracker sees a valid hold, and gaps in ticks are not holds.
      if ((m?.hold || mode === 'manual') && dt <= LOSS_MS) {
        const ms = (holdMs.get(s.id) ?? 0) + dt
        holdMs.set(s.id, ms)
        counts.set(s.id, Math.floor(ms / 1000))
      }
      return
    }
    if (m && prev !== null && m.reps > prev) {
      counts.set(s.id, Math.min(s.target, countOf(s) + (m.reps - prev)))
      lastRepAt = now
      waiting = false
      if (m.lastRep) learnPeriod(m.lastRep)
    }
  }

  function tick(now: number, dt: number, videoTime: number, seeking: boolean, movement?: Movement) {
    if (breakMs > 0) {
      if (!paused) breakMs = Math.max(0, breakMs - dt)
      lastRepAt = now
      return
    }
    if (seekPending) {
      const { target, deadline } = seekPending
      if (seeking || Math.abs(videoTime - target) > SEEK_TOLERANCE) {
        if (now < deadline) return
        failedSeek = target
        seekPending = null
        paused = true
        return
      }
      seekPending = null
    }
    if (seeking) return
    if (!replay) sense(now, dt, movement)

    lastT = curT
    curT = videoTime
    if (finished) return
    if (replay) {
      if (playing() && curT >= replay.end) endReplay(now)
      return
    }
    if (!playing()) return
    if (curT >= segments[active].end) {
      leave(now)
      return
    }
    within(now)
  }

  function getState(): SessionState {
    const s = active >= 0 ? segments[active] : undefined
    const complete = isComplete() || !s
    const count = s && !complete ? countOf(s) : 0
    const target = s?.target ?? 0

    let status: SessionState['status'] = 'active'
    if (complete) status = 'complete'
    else if (paused) status = 'paused'
    else if (resting()) status = 'recovery'
    else if (lost && !replay) status = 'tracking-lost'

    let message = ''
    const remaining = complete ? 0 : breakMs > 0 ? Math.ceil(breakMs / 1000)
      : s!.kind === 'rest' ? Math.ceil(restLeft(s!)) : Math.max(0, target - count)
    if (complete) message = 'Workout complete'
    else if (failedSeek !== null) message = 'Video could not reach this segment. Press resume to retry.'
    else if (paused) message = 'Paused'
    else if (resting()) message = `${remaining} s left`
    else if (replay) message = 'Watching the demonstration'
    else if (lost) message = 'Step back into view, then resume'
    else if (s!.kind === 'exercise') {
      message = !matchingMovement ? 'Match the instructor’s exercise'
        : waiting ? 'Waiting for your rep' : isTimed(s!) ? `${count}/${target} s` : `${count}/${target}`
    } else {
      message = s!.kind === 'demonstration' ? 'Watch the demonstration'
        : s!.kind === 'transition' ? 'Transition' : 'Follow along'
    }

    return {
      status,
      index: complete ? segments.length : active,
      count,
      remaining,
      matchingMovement,
      seekFailed: failedSeek !== null,
      rate: playbackRate(),
      playing: playing(),
      seekTo,
      seekId,
      adaptive,
      message,
      elapsed: elapsedMs / 1000,
      tempo: s && !complete && isCounted(s) && userPeriod !== null ? 60 / userPeriod : null,
      resting: !complete && resting(),
      replaying: replay !== null,
    }
  }

  function dispatch(event: SessionEvent): SessionState {
    const now = Math.max(event.now, lastNow)
    const dt = now - lastNow
    if (!paused && !isComplete()) elapsedMs += dt
    if (playing() && !resting() && dt <= LOSS_MS) {
      playbackMs += dt
      playbackRateMs += dt * playbackRate()
    }
    lastNow = now

    switch (event.type) {
      case 'tick':
        tick(now, dt, event.videoTime, event.seeking ?? false, event.movement)
        break

      case 'pause':
        if (!finished) {
          paused = true
          if (!lost) untrackedSince = null
        }
        break

      case 'resume':
        if (finished) break
        if (failedSeek !== null) seek(failedSeek, now)
        paused = false
        waiting = false
        lastRepAt = now
        // Stays tracking-lost until the camera sees the user again.
        if (untrackedSince === null) lost = false
        break

      case 'skip':
        endReplay(now)
        if (active >= 0) advanceFrom(active, now)
        break

      case 'previous': {
        const prev = [...playable].reverse().find(i => i < active)
        if (prev === undefined) break
        endReplay(now)
        // Going back means redoing that segment, so its progress restarts.
        counts.delete(segments[prev].id)
        holdMs.delete(segments[prev].id)
        jump(prev, now)
        break
      }

      case 'rest': {
        if (isComplete() || resting()) break
        endReplay(now)
        breakMs = 20_000
        waiting = false
        break
      }

      case 'ready':
        paused = false
        lastRepAt = now
        if (breakMs > 0) breakMs = 0
        else if (active >= 0 && segments[active].kind === 'rest') advanceFrom(active, now)
        break

      case 'extend':
        if (breakMs > 0) breakMs += REST_EXTENSION * 1000
        else if (active >= 0 && segments[active].kind === 'rest') restExtraSec += REST_EXTENSION
        break

      case 'count': {
        const s = active >= 0 ? segments[active] : undefined
        if (mode === 'manual' && s && playing() && !replay && isCounted(s)) {
          counts.set(s.id, Math.min(s.target, countOf(s) + 1))
          lastRepAt = now
        }
        break
      }

      case 'finish':
        finished = true
        paused = false
        replay = null
        seekPending = null
        break

      case 'adaptive':
        adaptive = event.enabled
        if (!adaptive) rate = playbackRate()
        break

      case 'slow': {
        const nextLimit = Math.max(RATE_MIN, Math.min(speedLimit, playbackRate()) - 0.15)
        if (nextLimit < speedLimit) adaptations++
        speedLimit = nextLimit
        rate = Math.min(rate, speedLimit)
        break
      }

      case 'replay': {
        if (replay) {
          endReplay(now)
          break
        }
        const s = segments[active]
        if (isComplete() || resting() || !s || (s.kind !== 'exercise' && s.kind !== 'demonstration')) break
        const nearest = s.reps.find(rep => rep.end > curT) ?? s.reps.at(-1)
        replay = { end: nearest?.end ?? s.end, returnTo: curT, returnPaused: paused }
        paused = false
        seek(nearest?.start ?? s.start, now)
        break
      }
    }

    return getState()
  }

  function report(now: number): SessionReport {
    const t = Math.max(now, lastNow)
    const elapsed = elapsedMs + (paused || isComplete() ? 0 : t - lastNow)
    const duration = elapsed / 1000
    const results: ExerciseResult[] = segments
      .filter(seg => seg.kind === 'exercise' && seg.exercise)
      .map(seg => ({
        segmentId: seg.id,
        exercise: seg.exercise!,
        count: countOf(seg),
        target: seg.target,
        skipped: countOf(seg) < seg.target,
      }))
    const reps = results.filter(result => result.exercise !== 'plank').reduce((sum, result) => sum + result.count, 0)

    return {
      id: `session-${options.now}`,
      title: program.title,
      startedAt: options.now,
      duration,
      mode,
      results,
      averageRate: duration > 0 ? reps / (duration / 60) : 0,
      averagePlaybackRate: playbackMs > 0 ? playbackRateMs / playbackMs : undefined,
      adaptations,
    }
  }

  // A new session seeks to the first playable segment.
  if (playable.length > 0) jump(playable[0], options.now)
  else active = -1

  return { getState, dispatch, report }
}
