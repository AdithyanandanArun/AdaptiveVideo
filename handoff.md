# AdaptiveVideo handoff (2026-12-10)

## Run it

```sh
npm ci --include=dev
npm run dev            # Vite prints the URL. Use --port 5174 if your browser blocks the default.
npm test               # unit tests (vitest)
npm run test:e2e       # Playwright browser suite (builds and previews production)
```

For YouTube **Download and analyze**, open the app on localhost and install `yt-dlp` on the computer running AdaptiveVideo. Install an FFmpeg build with `ffprobe` and add it to `PATH` to support videos with separate audio and video streams. **Load video** and local MP4 imports work without these tools. See the [YouTube setup guide](README.md#youtube-workouts-optional) for platform commands and the `ADAPTIVEVIDEO_YTDLP_PATH` override.
Phone pairing needs the laptop opened at a trusted LAN HTTPS address. See `README.md` and `docs/verification.md`.

## What exists

The local MP4 or YouTube download goes through on-device MediaPipe pose analysis, then a reviewable timeline, then a camera workout with adaptive playback. Around that are personalization, coaching cues, progress history, QR phone camera pairing, voice commands, a BLE heart-rate monitor and manual YouTube embed mode. `IMPLEMENTATION.md` and `docs/verification.md` describe each area and its earlier test results.

## This session: fixed slow, wrong video analysis

The user reported that an imported video took a long time to analyze and the detected timeline was wrong. Benchmark: a 3.7-minute 720p composite of real stock clips (rest, 9 squats, about 20 jacks, 6 to 9 push-ups, rest).

| | Before | After |
|---|---|---|
| Analysis time, real Intel GPU (headed Chrome) | 112 s on CPU (headless) | **about 40 s** |
| Analysis time, headless CPU | 112 s | 116 s, at more than twice the sample density |
| Sample density on a 3.7 min video | 3.3 fps, gaps of 0.3 s and up, worse on longer videos | 5 fps, max gap at most 0.5 s |
| Squat set | 9 one-rep segments with rest between | 1 set, 9 reps |
| Push-up set | 9 fragments | 1 set, 7 to 8 reps (6 strict, 3 clipped at clip loops) |
| Jumping jacks | 1 set, 22 reps | 1 set, 22 reps |

Changes:

1. `src/analysis/index.ts` samples by playback, not by seeking. It plays the muted video in a hidden, attached element and samples decoded frames through `requestVideoFrameCallback`. Playback speed adapts to measured inference time (0.25× to 6×). The first inference runs before playback starts, which absorbs GPU warm-up. A hidden tab pauses playback. If playback can't start or stalls, it falls back to the old seek sampler for the remaining span. `sampleStepFor`: 8 fps up to 2 min, 5 fps for longer videos. The old 720-frame cap is gone; it made long videos too coarse to see reps.
2. `src/pose/mediapipe.ts` uses the GPU delegate when WebGL2 runs on real hardware (`hasHardwareWebGL`), and falls back to CPU on SwiftShader, llvmpipe or other software rasterizers, or when GPU initialization fails. On this laptop's Intel UHD, inference took about 25 ms per frame versus 53 ms on CPU. This applies to the live camera too, which should help the 15 FPS target, but that hasn't been measured.
3. `src/analysis/grouping.ts`:
   - `joinSets` merges segments of the same exercise separated by at most 8 s of rest, unknown or transition (`MAX_INTRASET_GAP_SEC`). Classification windows are 1.5 s wide, so the standing pause between slow reps used to read as rest.
   - A lone rep under 2.5 s within 2 s of a different exercise becomes a transition. This removes the fake squat produced by standing up from push-ups.
4. Tests in `src/analysis/__tests__/analysis.test.ts`:
   - slow reps with pauses stay one set (fails without `joinSets`)
   - a real rest still separates two sets
   - the playback sampler covers pacing, gap bounds, the seek fallback after a stall, and cleanup
5. `scripts/bench/bench.mjs <video.mp4>` runs the real analyzer in Chrome against a running dev server (`BASE`, default `http://127.0.0.1:5174`) and prints elapsed time, sampling gaps and segments. Set `HEADED=1` to use the real GPU and `DUMP=frames.json` to save the pose frames. `scripts/bench/group.mjs frames.json [fps] [duration]` reruns only the grouping on saved frames, which takes seconds. Both expect `/usr/bin/google-chrome-stable`.

Verification status: `npx tsc --noEmit` is clean and **352/352 unit tests pass**. The long benchmark was run several times (results above).

## Not verified yet (do these next)

- [ ] **Short reference clips after the change.** Rerun the squat, push-up and jumping-jack clips (expected 3, 2 and 10 reps) through `scripts/bench/bench.mjs`. The regression run was interrupted. The clips were in `/tmp/adaptivevideo-fixtures/`, which is temporary. Sources are in `docs/verification.md`.
- [ ] **Playwright browser suite** (`npm run test:e2e`). It wasn't rerun after these changes. Watch for the production worker using GPU detection inside the worker (`OffscreenCanvas`).
- [ ] **Firefox and Zen.** The user's browser is Zen, which is Firefox-based. The playback sampler (`requestVideoFrameCallback` needs Firefox 132+) and the GPU delegate have only been checked in Chrome.
- [ ] **The user's actual YouTube video.** It hasn't been reproduced, and we don't know which link was used. Ask for it. Likely remaining failure modes in real YouTube workouts:
  - exercises outside the 5 supported (squat, push-up, jumping jack, lunge, plank) show as `unknown`
  - camera cuts and close-ups
  - multiple people (`numPoses: 1`)
  - text overlays and picture-in-picture
- [ ] **Speed on long videos.** About 7× real time on the Intel GPU means a 20-minute video still takes about 3 minutes. Options:
  - analyze only the part the user picks
  - show an ETA in the analyzing dialog
  - cache results per video hash
- [ ] Live camera FPS with the GPU delegate. The earlier measurement was 10 to 13 FPS on CPU against a 15 FPS target.
- [ ] Physical phone, webcam, microphone and watch trials, plus a volunteer comparison. These are still blocked on hardware and people. See `docs/verification.md`.
