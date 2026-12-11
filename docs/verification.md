# MVP verification

## Exercise counts on prerecorded footage

A person manually counted complete movements from timestamped contact sheets. The analyzer and the live tracker were then run against the same landmarks extracted by MediaPipe Pose Landmarker Lite in Chrome 158 on an Intel Core i7-13620H. The source video was sampled at about 8 FPS. The live result is a replay through the camera movement engine.

| Exercise | Complete reps by hand | Analyzer reps | Live tracker reps |
| --- | ---: | ---: | ---: |
| Bodyweight squat | 3 | 3 | 3 |
| Push-up | 2 | 2 | 2 |
| Jumping jack | 10 | 10 | 10 |

The accelerated squat clip bundled with the app also returned 3 reps in both paths. It uses the same source footage and is excluded from the three-clip total. The push-up and jumping jack sources begin mid-repetition. Both paths excluded those incomplete movements. Replay checks also covered starting a squat clip at a neutral position and starting it mid-descent.

These measurements describe the selected clips. Physical-device tracking accuracy, motion-to-feedback latency, steady-state synchronization error, and battery use still need a separate device trial.

- [Squat source, KATRIN BOLOVTSOVA](https://www.pexels.com/video/daytime-workout-of-a-woman-7117089/)
- [Push-up source](https://www.pexels.com/video/video-of-man-doing-push-ups-exercises-4812839/)
- [Jumping jack source](https://www.pexels.com/video/woman-doing-jumping-jacks-5025960/)

## Browser demo

The [backup recording](demo-backup.webm) shows a successful Chrome run with simulated user movement. The instructor starts at 1.00×, drops to 0.81×, holds position when paused, resumes, enters recovery, and completes both sets with four counted reps. The recording is 28 seconds.

For a live presentation, open the dashboard and import the bundled squat clip. Show the detected exercise timeline and change a target. Open the studio and calibrate with the camera, or choose the labeled demo to show repeatable pace changes, pause, recovery, and a session report without camera access.

## Responsive layout

Chrome checks at 375 × 812 and 844 × 390 CSS pixels verified the dashboard and live studio with reduced motion enabled. Both layouts fit the viewport without horizontal overflow and kept visible buttons at least 44 CSS pixels tall.

## Workout modes and device inputs

The expansion adds locally saved tempo preferences, Personalized and Technique modes, a squat substitution for jumping jacks, camera framing and viewing-angle estimates, and progress from personal reports. Technique replay suspends counting while the instructor demonstrates and returns to the prior video position.

The browser tests exercise two separate contexts through the real WebSocket relay with the bundled squat clip as the phone camera. Speech recognition and Bluetooth use API doubles. The YouTube check verifies link validation, the standard privacy-enhanced iframe configuration, and the locally saved manual report. Camera-angle and margin estimates indicate what the camera sees. The participant checks the exercise area.

The **Download and analyze** browser tests stub the download response, so running them does not require a live YouTube download or local media tools. To try the real workflow, follow the [YouTube setup guide](../README.md#youtube-workouts-optional): run AdaptiveVideo on localhost with `yt-dlp` installed and FFmpeg available to merge separate streams.

The production build, 370 Vitest checks, and 18 Playwright tests passed. A trusted loopback test also loaded the built app over HTTPS and obtained a pairing code over WSS. Mingle's browser verified local import, calibration, 0.80× Technique Mode, 0.65× demonstration replay, saved progress and the YouTube interface.

### Recorded-camera throughput

Headless Chrome 158.0.8127.88 ran the production CPU worker on an Intel Core i7-13620H. The bundled 338 × 640, 24 FPS clip provided the stream. After calibration, the browser sampled 63 pose results across about 4.9 seconds. The pipeline averaged **12.7 pose results per second**, below the 15 FPS goal. The **95th percentile was 99 ms** from pose sample submission to the next animation frame after the worker result. That interval excludes physical capture time. It measures the prerecorded browser path through pose feedback.

On a separate AMD Ryzen 7 250 with headless Chrome 158.0.8127.109, the same recorded stream compared the original display-refresh polling with sampling on [presented video frames](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback). Both builds used the same local MediaPipe Lite model and production worker. Each range below covers repeat runs on that machine.

| Chrome configuration | Original pose results/sec | Updated pose results/sec | Original p95 | Updated p95 |
| --- | ---: | ---: | ---: | ---: |
| Default, 3 runs | 18.0 | 18.2–19.0 | 13.7–20.5 ms | 13.9–27.5 ms |
| `--disable-gpu`, 2 runs | 15.3 | 18.3–18.4 | 33.0 ms | 33.1–48.3 ms |

The GPU-disabled run gained about 20% in pose throughput; feedback latency did not consistently improve. The benchmark still excludes physical capture time. The animation-frame fallback also counted a squat from the recorded stream in a browser test with video-frame callbacks disabled. Physical-device coverage and model accuracy are not established by these runs. [MediaPipe’s web guide](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/web_js) explains why the synchronous inference calls run in a worker.

## Synthetic comparison with conventional video

An independent test harness runs the production session controller and two 1× video models against the same scripted squat timings. The clip contains six instructor reps at 3 seconds per rep. The unassisted player runs at 1× and pauses for a scripted interruption. In the assisted condition, the user also pauses and resumes whenever an instructor rep finishes before the matching user rep. Phase error is the shortest distance between the two repetition phases multiplied by the instructor period. It includes warmup and reacquisition samples.

| Script | Adaptive credited / actions / mean phase error | Fixed 1× credited / actions / mean phase error | Fixed with catch-up credited / actions / mean phase error |
| --- | --- | --- | --- |
| Matched 3 s | 6/6 · 0 · 0.00 s | 6/6 · 0 · 0.00 s | 6/6 · 0 · 0.00 s |
| User at 4 s | 6/6 · 0 · 0.47 s | 4/6 · 0 · 0.75 s | 6/6 · 12 · 0.37 s |
| User at 2 s | 6/6 · 0 · 1.05 s | 6/6 · 0 · 0.75 s | 6/6 · 0 · 0.75 s |
| User at 6 s | 6/6 · 0 · 0.27 s | 3/6 · 0 · 0.75 s | 6/6 · 12 · 0.75 s |
| Matched with 4 s away | 6/6 · 1 · 0.38 s | 6/6 · 2 · 0.00 s | 6/6 · 2 · 0.00 s |
| User at 4 s with 3 s away | 6/6 · 1 · 0.58 s | 4/6 · 2 · 0.75 s | 6/6 · 14 · 0.37 s |

The phase error exceeds the 0.5 s goal in some conditions. In the fast script, the 1.5× cap prevents the instructor from catching up after the startup lag. If the camera misses a completed rep at the start of a tracking interruption, the controller requires another visible rep or a manual skip. The simulation measures engine behavior with scripted users and instant seeks. Physical-device timing and perceived usability require separate trials.

Run this command to reproduce the table.

```sh
ADAPTIVEVIDEO_PRINT_COMPARISON=1 npm test -- tests/comparison/comparison.test.ts
```

## Physical-device and participant protocol

1. Record device model, browser version, camera resolution, orientation, light and test exercise. With consent, use a short set of independently counted reps. Include a slower set and a brief exit from the frame. Test the laptop webcam, then repeat with the phone camera over the trusted HTTPS pairing URL. Confirm that leaving the studio or disconnecting releases the camera.
2. Timestamp annotated movement events and corresponding instructor or feedback events from the same clock, using a second display capture or a high-frame-rate recording with consent. Report rep-count errors, median and 95th-percentile motion-to-feedback latency, pose frames per second and matching phase-event error. Separate phone relay latency from on-device inference where timestamps permit.
3. In a paired comparison, have volunteers try the same suitable workout with the conventional player and AdaptiveVideo. Vary the order, allow rest and withdrawal, and record manual playback actions, completed reps, timing error and a short usability rating. Keep the camera and workout conditions consistent.
4. For live voice and wearable checks, use an opted-in microphone and a device advertising the standard BLE Heart Rate Service. Check microphone teardown, reconnects and lost sensor contact.

Physical phone, webcam movement, microphone, smartwatch and volunteer trials are pending.
