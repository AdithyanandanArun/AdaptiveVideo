export interface YouTubeVideoLink {
  videoId: string
  startSeconds: number
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

function parseTimestamp(value: string): number | null {
  if (/^\d+$/.test(value)) {
    const seconds = Number(value)
    return Number.isSafeInteger(seconds) && seconds <= 86_400 ? seconds : null
  }

  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value)
  if (!match || !match[1] && !match[2] && !match[3]) return null
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
  return Number.isSafeInteger(seconds) && seconds <= 86_400 ? seconds : null
}

function parseStart(url: URL): number | null {
  const queryValues = [...url.searchParams.getAll('start'), ...url.searchParams.getAll('t')]
  const fragment = url.hash.startsWith('#') ? new URLSearchParams(url.hash.slice(1)) : new URLSearchParams()
  const fragmentValues = [...fragment.getAll('start'), ...fragment.getAll('t')]
  if (queryValues.length + fragmentValues.length > 1) return null
  const value = queryValues[0] ?? fragmentValues[0]
  if (value === undefined) return 0
  return parseTimestamp(value)
}

export function parseYouTubeUrl(input: string): YouTubeVideoLink | null {
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return null

  let videoId: string | undefined
  if (host === 'youtu.be') {
    videoId = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1]
  } else if (url.pathname === '/watch') {
    const ids = url.searchParams.getAll('v')
    if (ids.length === 1) videoId = ids[0]
  } else {
    videoId = /^\/shorts\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1]
  }

  const startSeconds = parseStart(url)
  if (!videoId || !VIDEO_ID.test(videoId) || startSeconds === null) return null
  return { videoId, startSeconds }
}

export function buildYouTubeEmbedUrl({ videoId, startSeconds }: YouTubeVideoLink): string {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`)
  url.searchParams.set('controls', '1')
  url.searchParams.set('playsinline', '1')
  url.searchParams.set('rel', '0')
  if (startSeconds > 0) url.searchParams.set('start', String(startSeconds))
  return url.toString()
}

export function buildYouTubeWatchUrl({ videoId, startSeconds }: YouTubeVideoLink): string {
  const url = new URL('https://www.youtube.com/watch')
  url.searchParams.set('v', videoId)
  if (startSeconds > 0) url.searchParams.set('t', `${startSeconds}s`)
  return url.toString()
}
