import { describe, expect, it } from 'vitest'
import { buildYouTubeEmbedUrl, parseYouTubeUrl } from './links'

describe('parseYouTubeUrl', () => {
  it('accepts watch links with a timestamp', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=1m30s'))
      .toEqual({ videoId: 'M7lc1UVf-VE', startSeconds: 90 })
  })

  it('accepts Shorts and share links on their exact YouTube hosts', () => {
    expect(parseYouTubeUrl('https://m.youtube.com/shorts/M7lc1UVf-VE'))
      .toEqual({ videoId: 'M7lc1UVf-VE', startSeconds: 0 })
    expect(parseYouTubeUrl('https://youtu.be/M7lc1UVf-VE?si=share-token&t=42s'))
      .toEqual({ videoId: 'M7lc1UVf-VE', startSeconds: 42 })
    expect(parseYouTubeUrl('https://youtu.be/M7lc1UVf-VE#t=1h2m3s'))
      .toEqual({ videoId: 'M7lc1UVf-VE', startSeconds: 3723 })
  })

  it('rejects unsafe, ambiguous, and unsupported URLs', () => {
    for (const input of [
      'http://youtube.com/watch?v=M7lc1UVf-VE',
      'https://youtube.com.evil.example/watch?v=M7lc1UVf-VE',
      'https://youtube.com@evil.example/watch?v=M7lc1UVf-VE',
      'https://youtube.com:8443/watch?v=M7lc1UVf-VE',
      'https://youtube.com/embed/M7lc1UVf-VE',
      'https://youtube.com/watch?v=bad',
      'https://youtube.com/watch?v=M7lc1UVf-VE&v=M7lc1UVf-VE',
      'https://youtube.com/watch?v=M7lc1UVf-VE&t=20&start=30',
      'https://youtube.com/watch?v=M7lc1UVf-VE&t=999999',
    ]) expect(parseYouTubeUrl(input)).toBeNull()
  })

  it('builds the standard-controls privacy-enhanced embed URL without autoplay', () => {
    const embed = new URL(buildYouTubeEmbedUrl({ videoId: 'M7lc1UVf-VE', startSeconds: 90 }))
    expect(embed.origin).toBe('https://www.youtube-nocookie.com')
    expect(embed.pathname).toBe('/embed/M7lc1UVf-VE')
    expect(embed.searchParams.get('controls')).toBe('1')
    expect(embed.searchParams.get('start')).toBe('90')
    expect(embed.searchParams.has('autoplay')).toBe(false)
  })
})
