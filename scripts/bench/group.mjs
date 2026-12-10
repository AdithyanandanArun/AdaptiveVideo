import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const { chromium } = await import(pathToFileURL(resolve((process.env.ROOT ?? process.cwd()), 'node_modules/playwright/index.mjs')).href)
const base = 'http://127.0.0.1:5174'
let frames = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const fps = Number(process.argv[3] || 0)
if (fps) { const out = []; let last = -1; for (const f of frames) if (f.time - last >= 1 / fps - 0.02) { out.push(f); last = f.time } frames = out }
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' })
const page = await browser.newPage()
page.on('pageerror', e => console.error(e.message))
await page.route(base + '/__h__', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }))
await page.goto(base + '/__h__')
const segs = await page.evaluate(async ({ frames, duration }) => {
  const { groupFramesToProgram } = await import('/src/analysis/grouping.ts?t=' + Date.now())
  return groupFramesToProgram(frames, { title: 'x', duration }).segments.map(s => ({ kind: s.kind, ex: s.exercise, start: s.start, end: s.end, reps: s.reps.length, conf: s.confidence }))
}, { frames, duration: Number(process.argv[4] || frames.at(-1).time + 0.1) })
console.log('frames', frames.length)
for (const s of segs) console.log(s.start.toFixed(1).padStart(6), s.end.toFixed(1).padStart(6), s.kind.padEnd(13), (s.ex ?? '').padEnd(13), 'reps', s.reps, 'conf', s.conf)
await browser.close()
