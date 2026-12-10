import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = (process.env.ROOT ?? process.cwd())
const { chromium } = await import(pathToFileURL(resolve(root, 'node_modules/playwright/index.mjs')).href)
const base = process.env.BASE ?? 'http://127.0.0.1:5174'
const path = process.argv[2]
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable', args: process.env.HEADED ? ['--autoplay-policy=no-user-gesture-required'] : ['--disable-gpu','--autoplay-policy=no-user-gesture-required'], headless: !process.env.HEADED })
const page = await browser.newPage()
page.on('pageerror', e => console.error('pageerror', e.message))
page.on('console', m => { if (m.type() === 'error' || m.text().startsWith('[bench]')) console.error(m.text()) })
await page.route(base + '/__fixture__.mp4', r => r.fulfill({ path, contentType: 'video/mp4' }))
await page.route(base + '/__h__', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>h</title><body></body>' }))
let last = -1
await page.exposeFunction('noteProgress', v => { const p = Math.floor(v * 10); if (p !== last) { last = p; console.error('progress', p * 10 + '%', new Date().toISOString().slice(11,19)) } })
await page.goto(base + '/__h__')
const res = await page.evaluate(async () => {
  const { analyzeVideo } = await import('/src/analysis/index.ts')
  const blob = await (await fetch('/__fixture__.mp4')).blob()
  const url = URL.createObjectURL(blob)
  const t0 = performance.now()
  const { createPoseDetector } = await import('/src/pose/index.ts')
  const frames = []
  const createDetector = async () => { const d = await createPoseDetector(); return { close: () => d.close(), detect: async (v, t) => { const f = await d.detect(v, t); frames.push(f); return f } } }
  const program = await analyzeVideo({ url, title: 'bench', signal: new AbortController().signal, onProgress: f => { void window.noteProgress(f) } }, { createDetector })
  window.__frames = frames
  return { frames, elapsed: (performance.now() - t0) / 1000, segments: program.segments.map(s => ({ kind: s.kind, ex: s.exercise, start: s.start, end: s.end, reps: s.reps.length, target: s.target, conf: s.confidence })) }
})
if (process.env.DUMP) (await import('node:fs')).writeFileSync(process.env.DUMP, JSON.stringify(res.frames))
{ const g = res.frames.slice(1).map((f,i)=>[f.time-res.frames[i].time, f.time]).sort((a,b)=>b[0]-a[0]).slice(0,3); console.log('frames', res.frames.length, 'top gaps', JSON.stringify(g.map(x=>x.map(n=>+n.toFixed(2))))) }
console.log('elapsed', res.elapsed.toFixed(1), 's')
for (const s of res.segments) console.log(s.start.toFixed(1).padStart(6), s.end.toFixed(1).padStart(6), s.kind.padEnd(13), (s.ex ?? '').padEnd(13), 'reps', s.reps, 'conf', s.conf)
await browser.close()
