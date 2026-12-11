import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import { buildYouTubeWatchUrl, parseYouTubeUrl } from '../src/youtube/links'

const run = promisify(execFile)
const MAX_FILE_BYTES = 250 * 1024 * 1024
const MP4_VIDEO = '[ext=mp4][vcodec^=avc1][height<=720]'
const FFMPEG_SETUP_ERROR = 'Install FFmpeg and add it to PATH to combine this video’s separate audio and video streams. Restart AdaptiveVideo and try again.'

function fail(response: ServerResponse, status: number, error: string) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify({ error }))
}

function reportsMissingFfmpeg({ stderr, stdout }: { stderr?: string; stdout?: string }) {
  return [stderr, stdout].some(text => text &&
    (/^(?:ERROR|WARNING): You have requested merging of multiple formats but ffmpeg is not installed\b/im.test(text) ||
      /^ERROR: (?:Postprocessing: )?(?:ffprobe and )?ffmpeg(?: and ffprobe)? (?:not found|is not installed)\b/im.test(text)))
}

function fromLocalApp(request: IncomingMessage) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')
  const protocol = 'encrypted' in request.socket && request.socket.encrypted ? 'https' : 'http'
  try {
    const url = new URL(`${protocol}://${request.headers.host}`)
    return local && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && request.headers.origin === url.origin
  } catch {
    return false
  }
}

async function readVideoLink(request: IncomingMessage) {
  let input = ''
  for await (const chunk of request.setEncoding('utf8').iterator({ destroyOnReturn: false })) {
    input += chunk
    if (input.length > 4096) {
      request.resume()
      return null
    }
  }
  try {
    const body = JSON.parse(input) as { url?: unknown } | null
    return typeof body?.url === 'string' ? parseYouTubeUrl(body.url) : null
  } catch {
    return null
  }
}

export function youtubeImportPlugin(): Plugin {
  let importing = false

  async function importVideo(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST')
      return fail(response, 405, 'Use Download and analyze from the YouTube workout page.')
    }
    if (!fromLocalApp(request)) return fail(response, 403, 'Open AdaptiveVideo on localhost to download a video.')
    if (importing) return fail(response, 409, 'Another YouTube download is running. Try again shortly.')
    const mime = request.headers['content-type']?.split(';')[0]
    if (mime !== 'application/json') return fail(response, 415, 'Send a YouTube video link as JSON.')

    importing = true
    const controller = new AbortController()
    const abort = () => controller.abort()
    response.once('close', abort)
    let directory: string | undefined
    try {
      const link = await readVideoLink(request)
      if (controller.signal.aborted) return
      if (!link) return fail(response, 400, 'Enter a valid YouTube video link.')
      directory = await mkdtemp(join(tmpdir(), 'adaptivevideo-youtube-'))
      const file = join(directory, 'workout.mp4')
      const output = await run(process.env.ADAPTIVEVIDEO_YTDLP_PATH || 'yt-dlp', [
        '--ignore-config', '--no-plugin-dirs', '--no-playlist', '--no-cache-dir', '--no-progress',
        '--no-js-runtimes', '--js-runtimes', `node:${process.execPath}`,
        '--no-wait-for-video', '--match-filters', '!is_live', '--fixup', 'never',
        '--socket-timeout', '15', '--retries', '1', '--max-filesize', String(MAX_FILE_BYTES),
        '--format', `best${MP4_VIDEO}/bestvideo${MP4_VIDEO}+bestaudio[ext=m4a]`,
        '--merge-output-format', 'mp4', '--output', file,
        '--', buildYouTubeWatchUrl({ ...link, startSeconds: 0 }),
      ], { signal: controller.signal, timeout: 180_000, maxBuffer: 128 * 1024 })
      const details = await stat(file).catch((failure: NodeJS.ErrnoException) => {
        // yt-dlp can leave separate streams on disk and exit without writing the merged MP4.
        if (failure.code === 'ENOENT' && reportsMissingFfmpeg(output)) return null
        throw failure
      })
      if (!details) return fail(response, 503, FFMPEG_SETUP_ERROR)
      if (details.size <= 0 || details.size > MAX_FILE_BYTES) {
        return fail(response, 422, 'Choose a video with a downloadable MP4 under 250 MB.')
      }
      response.writeHead(200, {
        'Content-Type': 'video/mp4', 'Content-Length': details.size,
        'Cache-Control': 'no-store',
      })
      await pipeline(createReadStream(file), response, { signal: controller.signal })
    } catch (error) {
      if (controller.signal.aborted || response.headersSent || response.destroyed) return
      const failure = error as NodeJS.ErrnoException & { killed?: boolean; stdout?: string; stderr?: string }
      if (failure.code === 'ENOENT' && failure.syscall?.startsWith('spawn')) {
        fail(response, 503, 'Install yt-dlp on this computer and add it to PATH, or set ADAPTIVEVIDEO_YTDLP_PATH to its executable. Restart AdaptiveVideo after changing PATH, then try again.')
      } else if (failure.killed) {
        fail(response, 504, 'The YouTube download timed out. Try a shorter clip.')
      } else if (reportsMissingFfmpeg(failure)) {
        fail(response, 503, FFMPEG_SETUP_ERROR)
      } else {
        fail(response, 502, 'YouTube did not provide a downloadable MP4. Try another authorized video or import an MP4.')
      }
    } finally {
      response.off('close', abort)
      try {
        if (directory) await rm(directory, { recursive: true, force: true })
      } finally {
        importing = false
      }
    }
  }

  function attach(server: ViteDevServer | PreviewServer) {
    server.middlewares.use((request, response, next) => {
      if (request.url !== '/api/youtube-import') return next()
      void importVideo(request, response).catch(error => {
        server.config.logger.error(`YouTube import cleanup failed: ${String(error)}`)
      })
    })
  }

  return {
    name: 'adaptivevideo-youtube-import',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}
