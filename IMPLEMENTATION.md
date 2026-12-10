# AdaptiveVideo implementation plan

The hackathon MVP follows the scope and priorities in [plan.md](plan.md). Build and verify one path from a local MP4 to the session report. Each phase has an observable exit check.

| Phase | Work | Exit check |
| --- | --- | --- |
| 1. Foundation | Scaffold React, TypeScript and Vite. Set up Tailwind, a responsive layout, and shared program, pose, and session types. Bundle the model, WASM, and app shell for same-origin use. | A fresh install builds, serves, and opens on a narrow and a wide viewport. |
| 2. Pose and motion | Load MediaPipe for instructor and camera input. Apply visibility checks, smoothing, and exercise-specific thresholds. Start with squat, push-up, and jumping jack. Add lunge and timed plank. | Controlled landmark sequences complete the intended movement exactly once. A partial movement or sustained tracking loss cannot add a rep. The camera releases its stream when leaving. |
| 3. Import and review | Decode local video, sample sought frames, group detected repetitions into segments, and mark uncertain spans for review. Provide editable labels, boundaries, durations, and targets. | A new supported clip produces an editable timeline. Invalid boundaries prevent starting. Cancel returns the user to a usable screen. |
| 4. Adaptive studio | Calibrate the camera. Update playback rate from measured tempo and phase, honor manual pause, handle tracking loss, repeat or hold at boundaries, and advance through recovery. Provide explicit manual and demonstration modes. | A slower input slows playback, capture loss pauses, and reaching the target or skipping advances. Rest can be extended or ended early. |
| 5. Library and reports | Save imported workouts and session summaries in IndexedDB. Show reps or timed holds, elapsed time, and playback adaptations. Support deletion and clearing history. | A refresh preserves saved data. Clearing stored data removes it. Raw camera frames never enter storage. |
| 6. Integration and demo | Verify production build, exercise logic, file import, timeline edit, playback, reports, responsive layout, and offline reload. Document device and browser limits and prepare a repeatable demo. | Automated checks pass and the demo reproduces the end-to-end flow. Record measured results and list physical-device checks separately. |

## Expansion phases

| Phase | Work | Exit check |
| --- | --- | --- |
| 7. Workout settings | Preferred tempo, Personalized Mode, Technique Mode, replay and squat substitution for jumping jacks. | Verify the selected rate and target in the studio. Replay preserves reps and returns to the prior position. |
| 8. Camera and progress | Check body framing and camera angle. Show basic pose cues and long-term progress from saved sessions. | Check known poses and viewport sizes. Save a report and verify the history metrics. |
| 9. Optional inputs | Pair a phone by QR. Add browser speech recognition, BLE heart rate and YouTube with manual tracking. | Exercise the real relay with two browsers. Test speech and BLE commands with API doubles. Verify YouTube URL validation and report persistence. |
| 10. Independent validation | Compare the session engine with 1× playback and measure the browser's pose pipeline. Record which device and participant trials have evidence. | Run the invariant suite, comparative model, production build and browser suite. Publish measured results and remaining trials. |

See [verification notes](docs/verification.md) for the automated and physical-device evidence.
