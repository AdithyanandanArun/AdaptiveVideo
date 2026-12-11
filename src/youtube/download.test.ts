import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { youtubeImportPlugin } from '../../server/youtube-import'

describe('local YouTube download endpoint', () => {
  let root: string
  let server: ViteDevServer
  let origin: string
  const videoId = 'AdaptiveVe1'

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'adaptivevideo-download-test-'))
    server = await createServer({
      root, configFile: false, plugins: [youtubeImportPlugin()],
      server: { host: '127.0.0.1', hmr: false, watch: null },
    })
    await server.listen(0)
    origin = server.resolvedUrls!.local[0].replace(/\/$/, '')
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await server?.close()
    if (root) await rm(root, { recursive: true, force: true })
  })

  function download(url: string, sender = origin, signal?: AbortSignal) {
    return fetch(`${origin}/api/youtube-import`, {
      method: 'POST',
      headers: { Origin: sender, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    })
  }

  it('rejects another site and an unsupported URL before starting a download', async () => {
    expect((await download(`https://youtu.be/${videoId}`, 'http://other.example')).status).toBe(403)
    expect((await download(`https://youtube.com.other.example/watch?v=${videoId}`)).status).toBe(400)
  })

  it('reports a missing yt-dlp executable to the browser', async () => {
    vi.stubEnv('ADAPTIVEVIDEO_YTDLP_PATH', join(root, 'missing-yt-dlp'))
    const response = await download(`https://youtu.be/${videoId}`)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/Install yt-dlp.*ADAPTIVEVIDEO_YTDLP_PATH/) })
  })

  it.skipIf(process.platform === 'win32').each([
    { code: 1, diagnostic: 'ERROR: Postprocessing: ffprobe and ffmpeg not found. Please install or provide the path using --ffmpeg-location' },
    { code: 0, diagnostic: "WARNING: You have requested merging of multiple formats but ffmpeg is not installed. The formats won't be merged" },
  ])('reports missing FFmpeg when yt-dlp exits with code $code', async ({ code, diagnostic }) => {
    const downloader = join(root, 'mock-yt-dlp-no-ffmpeg')
    await writeFile(downloader, `#!/usr/bin/env node
console.error(${JSON.stringify(diagnostic)})
process.exit(${code})
`, { mode: 0o755 })
    vi.stubEnv('ADAPTIVEVIDEO_YTDLP_PATH', downloader)

    const response = await download(`https://youtu.be/${videoId}`)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/^Install FFmpeg/i) })
  })

  it.skipIf(process.platform === 'win32')('passes a canonical watch URL to the local process and streams its result', async () => {
    const downloader = join(root, 'mock-yt-dlp')
    await writeFile(downloader, `#!/usr/bin/env node
const { writeFileSync } = require('node:fs')
const args = process.argv.slice(2)
if (!args.includes('--ignore-config') || args.at(-2) !== '--') process.exit(2)
writeFileSync(args[args.indexOf('--output') + 1], args.at(-1))
`, { mode: 0o755 })
    vi.stubEnv('ADAPTIVEVIDEO_YTDLP_PATH', downloader)
    const response = await download(`https://youtu.be/${videoId}?t=45`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('video/mp4')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.text()).toBe(`https://www.youtube.com/watch?v=${videoId}`)
  })

  it.skipIf(process.platform === 'win32')('stops the downloader and removes its temporary files after cancellation', async () => {
    const downloader = join(root, 'slow-yt-dlp')
    const marker = join(root, 'download-directory')
    await writeFile(downloader, `#!/usr/bin/env node
const { writeFileSync } = require('node:fs')
const { dirname } = require('node:path')
const args = process.argv.slice(2)
writeFileSync(${JSON.stringify(marker)}, dirname(args[args.indexOf('--output') + 1]))
setInterval(() => {}, 1000)
`, { mode: 0o755 })
    vi.stubEnv('ADAPTIVEVIDEO_YTDLP_PATH', downloader)
    const controller = new AbortController()
    const pending = download(`https://youtu.be/${videoId}`, origin, controller.signal).catch(error => error)
    try {
      const directory = await vi.waitFor(() => readFile(marker, 'utf8'))
      controller.abort()
      expect(await pending).toMatchObject({ name: 'AbortError' })
      await vi.waitFor(() => expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' }))
    } finally {
      controller.abort()
      await pending
    }
  })
})
