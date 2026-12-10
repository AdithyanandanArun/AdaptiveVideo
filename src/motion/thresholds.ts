// Depth 0 is the neutral position, 1 is the full range of the exercise.
export const motionThresholds = {
  visibility: 0.5,
  enter: 0.15,
  exit: 0.08,
  valid: 0.5,
  reverse: 0.1,
  minRepSeconds: 0.35,
  minPhaseSeconds: 0.1,
  maxRepSeconds: 10,
  graceSeconds: 0.5,
  plankHipDegrees: 160,
  plankHorizontalSin: 0.5,
} as const
