import type { PoseFrame } from '../types'

export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 7],
  [0, 4], [4, 5], [5, 6], [6, 8],
  [9, 10],
  [11, 12],
  [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
]

const MIN_VISIBILITY = 0.35

export function clearSkeleton(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
}

export function drawSkeleton(canvas: HTMLCanvasElement, frame: PoseFrame): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const aspect = Number.isFinite(frame.aspectRatio) && frame.aspectRatio > 0 ? frame.aspectRatio : 16 / 9
  const targetWidth =
    canvas.clientWidth > 0
      ? canvas.clientWidth
      : canvas.width > 0
        ? canvas.width
        : Math.round(480 * aspect)
  const targetHeight =
    canvas.clientHeight > 0
      ? canvas.clientHeight
      : canvas.height > 0
        ? canvas.height
        : Math.max(1, Math.round(targetWidth / aspect))

  if (canvas.width !== targetWidth) canvas.width = targetWidth
  if (canvas.height !== targetHeight) canvas.height = targetHeight

  ctx.clearRect(0, 0, canvas.width, canvas.height)

  const landmarks = frame.landmarks
  if (!landmarks || landmarks.length === 0) return
  const width = Math.min(targetWidth, targetHeight * aspect)
  const height = width / aspect
  const left = (targetWidth - width) / 2
  const top = (targetHeight - height) / 2

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(149, 176, 255, 0.95)'

  ctx.beginPath()
  for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
    const a = landmarks[startIdx]
    const b = landmarks[endIdx]
    if (!a || !b || a.visibility < MIN_VISIBILITY || b.visibility < MIN_VISIBILITY) {
      continue
    }
    ctx.moveTo(left + a.x * width, top + a.y * height)
    ctx.lineTo(left + b.x * width, top + b.y * height)
  }
  ctx.stroke()

  ctx.fillStyle = '#f5f1e5'
  ctx.strokeStyle = '#2a2118'
  ctx.lineWidth = 1.5

  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i]
    if (!lm || lm.visibility < MIN_VISIBILITY) continue
    const radius = i <= 10 ? 3 : 4.5
    ctx.beginPath()
    ctx.arc(left + lm.x * width, top + lm.y * height, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}
