# AdaptiveVideo — Complete Development Plan

**Working name:** AdaptiveVideo (alternative: TempoSync)  
**Tagline:** Your workout. Your pace. Your instructor adapts.

> Hackathon implementation blueprint for a two-person team and a 12-hour build. All sample data, ratings, and performance targets in this document are illustrative or proposed, not achieved results. Novelty has not been comprehensively verified.

## 1. Product vision

Traditional workout videos are static. Every viewer receives the same exercise duration, repetition speed, recovery time, and difficulty, regardless of physical capabilities.

AdaptiveVideo introduces a real-time interaction layer between the user and existing workout content. The instructor's video dynamically responds to the user's physical movements using computer vision, adaptive playback, and exercise-aware synchronization.

The long-term goal is to make ordinary workout videos behave like interactive personal trainers. The MVP requires only a phone or laptop with a camera and screen; no smartwatch or special sensors are needed.

| Traditional workout | AdaptiveVideo |
|---|---|
| Fixed pace | Dynamic pace |
| Fixed repetitions | Personalized repetitions |
| Fixed recovery | Adjustable recovery |
| User follows instructor | Instructor adapts to user |

## 2. Core features and priorities

| Feature | Priority | Hackathon MVP |
|---|---|---|
| Local video import | P0 | Yes |
| Automatic workout segmentation | P0 | Yes, supported exercises |
| Instructor pose analysis | P0 | Yes |
| Live user pose tracking | P0 | Yes |
| Automatic repetition counting | P0 | Yes |
| Dynamic playback synchronization | P0 | Yes |
| Automatic exercise transitions | P0 | Yes |
| Personalized repetition targets | P0 | Yes |
| Responsive phone and laptop UI | P0 | Yes |
| Adaptive recovery | P1 | Yes |
| Voice commands | P1 | If time permits |
| Workout performance analysis | P1 | Yes |
| Exercise technique feedback | P1 | Basic |
| Phone-to-laptop pairing | P2 | Optional |
| Smartwatch integration | P2 | Future |
| Arbitrary YouTube integration | P2 | Future |
| Automatic exercise substitutions | P2 | Future |

P0 means indispensable. Complete P0 before attempting optional features.

## 3. Complete user journey

1. **Import workout video:** Upload an MP4 or choose an existing licensed/self-recorded workout.
2. **Automatic video analysis:** Identify exercise segments, repetitions, demonstrations, and recovery periods.
3. **Review generated workout:** Confirm automatically detected exercises and correct uncertain segments.
4. **Personalization:** Choose difficulty, preferred tempo, repetition targets, and rest duration.
5. **Camera calibration:** Check body visibility, camera angle, tracking confidence, and available movement space.
6. **Start adaptive workout:** Instructor playback responds to the user's movements in real time.
7. **Adaptive recovery and transitions:** Move between exercises according to actual progress and user readiness.
8. **Workout report:** Review repetitions, workout duration, consistency, and playback adaptations.

## 4. User interface and experience

Design a premium sports application using charcoal backgrounds, warm white typography, electric lime accents, rounded panels, and subtle motion effects.

### Main screens

- **Dashboard:** Workout library, recent sessions, and quick start.
- **Workout analyzer:** Editable exercise timeline with detected repetitions and confidence indicators.
- **Live workout studio:** Instructor video, live camera preview, synchronization indicator, and exercise progress.
- **Performance report:** Repetition statistics, personalized training progress, and workout consistency.

### Live workout interface

```text
┌─────────────────────────────────────────────────────────────┐
│ ADAPTIVEVIDEO                                  LIVE SESSION │
│ EXERCISE 02 / 05                                      08:24 │
│ Bodyweight squats                                           │
├────────────────────────────┬────────────────────────────────┤
│                            │                                │
│      Instructor video      │       Your camera preview      │
│                            │       + skeletal overlay       │
│     Playback speed 0.75x   │       Tracking active          │
├────────────────────────────┴────────────────────────────────┤
│ ADAPTIVE SYNC — Matching your tempo                         │
│ Repetitions: 12/20     Tempo: 4.0s     Playback: 0.75x        │
│ Progress: [##################............]                 │
│                   Previous | Pause | Next                   │
│ UP NEXT: Recovery · 30 seconds                              │
└─────────────────────────────────────────────────────────────┘
```

The sample metrics above are illustrative.

On mobile, the instructor video should occupy most of the screen with a small camera preview. On desktop, both feeds can be displayed side by side. Prioritize large, easily readable information because users may be several feet away from their screens. Keep pause and skip controls accessible, make motion optional, and provide clear tracking-loss indicators.

## 5. Technical architecture

Use a local-first Progressive Web App to support phones and laptops without separate native applications.

```mermaid
flowchart TD
    A[Local workout video] --> C[Video analysis engine]
    B[Live phone or laptop camera] --> D[Live tracking engine]
    C --> E[Instructor timeline: reps, phases, timestamps]
    D --> F[User movement state: reps, tempo, confidence]
    E --> G[Adaptive synchronization engine]
    F --> G
    G --> H[Workout session controller]
    H --> I[Responsive workout interface]
    H --> J[Adaptive media player]
    H --> K[Local session history]
```

### Technology stack

| Layer | Technology |
|---|---|
| Application | React + Vite + TypeScript |
| Styling | Tailwind CSS |
| Animations | Motion |
| Computer vision | MediaPipe Pose Landmarker |
| Video processing | HTML5 Video + Canvas |
| Background processing | Web Workers |
| State management | Zustand |
| Persistent storage | IndexedDB + Dexie |
| Analytics | Recharts |
| Testing | Vitest + Playwright |
| Deployment | Vercel or Cloudflare Pages |
| Optional AI | Multimodal model for exercise labeling |

MediaPipe supports 33 body landmarks and image/video processing. For the web, process live camera frames in video mode with monotonically increasing timestamps. Use the published API and check actual browser/device compatibility early.

A traditional backend is not necessary for the core MVP. This reduces development time, network latency, hosting costs, and privacy concerns. Self-host model and WASM assets where feasible.

## 6. Workout video analysis engine

Transform an uploaded video into a machine-readable workout program.

### Stage A — Frame extraction

Load the uploaded video into a hidden video element, then sample frames at approximately 5–10 FPS initially. Increase the sampling rate for faster exercises where necessary.

Process each frame through MediaPipe to extract body landmarks. Store resulting coordinates and timestamps rather than creating duplicate video files. Ensure the video has actually sought to the requested time before processing its frame; skip invalid or low-confidence frames.

### Stage B — Feature extraction

Convert raw coordinates into body-relative movement features:

- Knee and elbow angles.
- Hip and shoulder angles.
- Torso inclination.
- Relative limb positions.
- Normalized movement velocity.
- Movement symmetry.
- Landmark visibility confidence.

Normalization helps account for body proportions, camera distance, and image resolution. Camera viewpoint still matters; do not claim view-invariant accuracy.

### Stage C — Exercise recognition

Initially support five exercises.

| Exercise | Primary detection mechanism |
|---|---|
| Squats | Hip and knee flexion |
| Push-ups | Elbow flexion and torso position |
| Jumping jacks | Arm elevation and ankle separation |
| Lunges | Asymmetric knee and hip movement |
| Planks | Sustained horizontal body position |

Use rolling motion windows and rule-based classifiers for the MVP. A trained temporal classification model can be introduced later.

Unknown or ambiguous exercises must be marked unsupported rather than incorrectly classified. Distinguish active exercise, demonstration, rest, transition, and unknown segments when possible. Provide a timeline editor for correcting labels, timestamps, rep targets, and rest periods.

### Stage D — Repetition segmentation

Each detected repetition receives a starting timestamp, ending timestamp, and intermediate movement-phase boundaries.

Example squat cycle:

```mermaid
flowchart LR
    A[Standing] --> B[Descending]
    B --> C[Bottom]
    C --> D[Ascending]
    D --> E[Standing: rep complete]
```

Illustrative knee-angle trajectory (not a prescribed technique):

| Time | Knee angle |
|---|---:|
| 0 s | 170° |
| 0.5 s | 150° |
| 1 s | 110° |
| 1.5 s | 85° |
| 2 s | 110° |
| 2.5 s | 150° |
| 3 s | 170° |

### Stage E — Generate the workout program

Example data structure (abbreviated repetitions array):

```json
{
  "title": "Full Body Workout",
  "duration": 180,
  "segments": [
    {
      "type": "exercise",
      "exercise": "squat",
      "startTime": 10,
      "endTime": 55,
      "targetReps": 15,
      "confidence": 0.94,
      "repetitions": [
        {
          "start": 10,
          "bottom": 11.5,
          "end": 13
        }
      ]
    },
    {
      "type": "rest",
      "startTime": 55,
      "endTime": 75,
      "duration": 20
    }
  ]
}
```

This is equivalent to compiling a video into an executable workout. For timed exercises, include a target duration rather than a repetition target. Validate all segment boundaries and treat confidence as a heuristic unless calibrated.

## 7. Real-time movement tracking engine

Continuously capture camera frames. Aim for approximately 15–30 processed FPS on suitable devices, with lower-resolution and lower-frequency fallbacks for slower phones.

```mermaid
flowchart TD
    A[Camera frame] --> B[Pose estimation]
    B --> C[Landmark confidence check]
    C --> D[Temporal smoothing]
    D --> E[Joint angle calculation]
    E --> F[Exercise state detection]
    F --> G[Repetition counting]
    G --> H[Playback controller]
```

### Exercise state machines

Rather than asking an AI model whether the user completed a repetition on every frame, implement deterministic movement state machines.

For squats:

```text
STANDING
    ↓
DESCENDING
    ↓
BOTTOM
    ↓
ASCENDING
    ↓
STANDING → REP + 1
```

A repetition counts only when the complete movement sequence is detected. Apply threshold hysteresis, minimum phase durations, and confidence checks to prevent double counting. Thresholds should be configurable and tested across users rather than treated as universal definitions of correct form.

### Joint-angle calculation

For three landmarks A, B, and C, calculate the angle at B:

$$
\theta = \cos^{-1}\left(\frac{(A-B)\cdot(C-B)}{\lVert A-B\rVert\lVert C-B\rVert}\right)
$$

Clamp the cosine argument to [-1, 1], guard against near-zero vector magnitudes, and avoid mixing image-space axes with incompatible scaling.

### Runtime behavior

Use a monotonic timestamp and an explicit movement state. Drop stale frames rather than accumulating inference requests. Smooth landmark data to reduce jitter but keep latency low. Reset incomplete rep state after sustained tracking loss; do not count movements when confidence is insufficient.

## 8. Adaptive synchronization engine

**This is the primary product differentiator and most important engineering component.**

Implement three levels of synchronization.

### Level 1 — Repetition synchronization

The instructor cannot advance to the next exercise until the user reaches their personalized target or explicitly skips it.

If the instructor finishes first, the player pauses at a suitable boundary or repeats a completed repetition segment. If the user finishes first, advance safely to the next rest or transition segment.

### Level 2 — Tempo synchronization

Calculate the user's recent average repetition duration.

$$
r=\frac{T_{\text{instructor}}}{T_{\text{user}}}
$$

Here, r is the requested playback rate. If the instructor takes three seconds per squat and the user takes four seconds, the video plays at approximately 0.75×.

Examples:

| Instructor rep duration | User rep duration | Requested rate |
|---|---|---|
| 3 s | 3 s | 1.00× |
| 3 s | 4 s | 0.75× |
| 3 s | 2 s | 1.50× |
| 3 s | 8 s | 0.375× (clamped to MVP minimum 0.5×) |

Clamp the requested rate to a configurable range, initially 0.5×–1.5×. Smooth changes using an exponential moving average of recent valid rep durations. When the rate limit is reached, use boundary pauses to compensate. The HTML media API supports playback-rate adjustments, pausing, and seeking.

### Level 3 — Movement-phase synchronization

Compare the current phase of the user's movement with the instructor's phase, not only the completed repetition counts.

If the instructor is standing while the user is still descending, the engine recognizes that they are out of phase.

```mermaid
flowchart LR
    A[User repetition phase] --> C[Phase error]
    B[Instructor phase at video timestamp] --> C
    C --> D[Bounded feedback controller]
    E[Recent user and instructor tempo] --> D
    D --> F[Smoothed playback rate]
    D --> G[Boundary pause or seek]
    F --> B
    G --> B
```

Use a simple feedback controller with a deadband to prevent constant playback-speed fluctuations. A future version may use online Dynamic Time Warping for complex motion sequences.

A suggested implementation:

```text
base_rate = instructor_rep_duration / smoothed_user_rep_duration
phase_error = user_phase - instructor_phase
requested_rate = clamp(base_rate + k * phase_error, 0.5, 1.5)
applied_rate = smooth_and_limit_rate_change(requested_rate)

if tracking_lost or manually_paused:
    pause()
elif target_reached:
    transition_to_recovery_at_safe_boundary()
elif instructor_segment_finished:
    loop_repetition_or_wait_at_boundary()
else:
    set_playback_rate(applied_rate)
```

Phase values must refer to corresponding reps, handle cycle wraparound, and use confidence gating. Prefer stable synchronization over chasing every frame. Larger seek corrections should occur only at suitable repetition boundaries, with cooldowns to avoid seek oscillation.

### Synchronization rules

| Situation | System response |
|---|---|
| User slightly slower | Gradually reduce playback speed |
| User slightly faster | Gradually increase playback speed |
| User stops | Pause at an appropriate boundary |
| Instructor finishes first | Loop or wait |
| User finishes first | Advance to recovery |
| User leaves camera view | Pause and request repositioning |
| Tracking confidence drops | Suspend automatic rep counting |
| User requests rest | Pause and start recovery |

Avoid aggressive playback-speed changes mid-repetition. They may create distracting or unnatural demonstrations. Preserve audio pitch when supported, provide clear status feedback, and allow the user to turn adaptive playback off.

## 9. Intelligent workout controller

The workout operates through a central session state machine.

```mermaid
flowchart TD
    A[Import video] --> B[Analyze workout]
    B --> C[Review and personalize]
    C --> D[Camera calibration]
    D --> E[Active exercise]
    E --> F{Target completed?}
    F -->|No| G[Adapt playback]
    G --> E
    F -->|Yes| H[Recovery]
    H --> I{Workout completed?}
    I -->|No| E
    I -->|Yes| J[Session report]
    E -->|Tracking lost| K[Safe pause]
    K -->|Tracking restored and user ready| E
    E -->|Manual pause| L[Paused]
    L -->|Resume| E
```

The controller prevents conflicts between automatic playback decisions, manual controls, recovery timers, and exercise transitions.

Explicit manual pause and skip actions have priority. Timed exercises count valid hold time rather than reps. Rest duration is user-configurable, and the user can extend recovery or resume when ready. Do not infer physiological readiness from the camera alone.

## 10. Adaptive workout modes

### Sync Mode

Preserve the instructor's workout structure while adapting video playback to the user's natural pace.

### Personalized Mode

Modify repetition targets, exercise durations, and recovery intervals according to user-selected difficulty.

### Technique Mode

Prioritize controlled movement, repetition quality, and repeatable demonstrations instead of workout speed. Basic camera-based feedback is not a professional technique assessment.

**Prioritize Sync Mode during the hackathon.**

## 11. Hardware support

| Capability | Phone | Laptop |
|---|---|---|
| Workout video playback | Yes | Yes |
| Camera-based tracking | Front camera | Webcam |
| Rep counting | Yes | Yes |
| Adaptive playback | Yes | Yes |
| Local video analysis | Performance dependent | Yes, performance dependent |
| Voice controls | Browser dependent | Browser dependent |
| Workout analytics | Yes | Yes |

Camera access requires permission and a secure browser context such as HTTPS or localhost. On a phone, use HTTPS rather than an insecure LAN address. Test front-camera placement, landscape layout, inline playback, and the ability to run camera capture while displaying video. A stable surface and enough space for the exercise are sufficient; no custom hardware is needed.

### Optional dual-device mode

Scan a QR code displayed on the laptop using the phone.

The laptop becomes the workout display while the phone runs pose estimation and transmits movement-state information. Only joint coordinates, repetition counts, and synchronization events need to be transmitted. Raw camera footage can remain on the phone.

Use a WebSocket relay or WebRTC data channel with a short-lived pairing token. This improves camera-placement flexibility, but should not delay the core MVP.

### Optional voice commands

| Command | Action |
|---|---|
| Pause | Pause workout |
| Slow down | Reduce instructor speed |
| Show me again | Replay demonstration |
| More rest | Extend recovery |
| Skip this | Advance to next exercise |
| Ready | Resume workout |

Voice recognition is browser-dependent and may rely on external services. Disclose that where relevant and keep manual controls available.

## 12. Privacy and safety

By default, camera footage is processed locally, never uploaded or recorded. Workout history is stored on the user's device, with controls to clear saved information.

- Ordinary cameras cannot reliably measure physiological exhaustion.
- Pose estimation is not medical or professional fitness assessment.
- Incorrect tracking must not automatically increase workout intensity.
- Users can pause, skip, or override every automated decision.
- Request camera and optional microphone permissions explicitly, stop streams when no longer needed, and avoid retaining raw camera frames.
- Never force a target to completion. If tracking fails or the user feels uncomfortable, pause or stop.

## 13. Project structure

```text
adaptive-video/
├── public/
│   ├── models/
│   ├── wasm/
│   └── demo-workouts/
├── src/
│   ├── components/
│   │   ├── player/
│   │   ├── camera/
│   │   ├── skeleton/
│   │   ├── timeline/
│   │   └── analytics/
│   ├── engines/
│   │   ├── pose/
│   │   ├── classification/
│   │   ├── repetitions/
│   │   ├── synchronization/
│   │   └── session/
│   ├── exercises/
│   │   ├── squat.ts
│   │   ├── pushup.ts
│   │   ├── jumping-jack.ts
│   │   ├── lunge.ts
│   │   └── plank.ts
│   ├── workers/
│   │   ├── pose.worker.ts
│   │   └── analysis.worker.ts
│   ├── stores/
│   ├── hooks/
│   ├── pages/
│   ├── database/
│   ├── types/
│   └── utils/
├── tests/
├── README.md
├── plan.md
└── package.json
```

Keep the computer vision engine independent of the UI. This allows both team members and their coding agents to work simultaneously without constantly modifying the same files. Define shared types for segment metadata, user movement state, tracking confidence, and playback commands before splitting development.

## 14. Twelve-hour development schedule

Divide responsibilities between core engineering and product engineering.

| Time | Core engineering (person 1) | Product engineering (person 2) |
|---|---|---|
| 0–2 h | Pose engine and camera tracking | UI foundation |
| 2–4 h | Rep detection | Video player |
| 4–6 h | Video analyzer | Workout screens and timeline editor |
| 6–8 h | Synchronization engine | Analytics and recovery controls |
| 8–9 h | Integration | Integration |
| 9–10 h | Mobile/desktop testing | Responsive polish |
| 10–12 h | Feature freeze, testing, demo | Feature freeze, presentation |

| Deadline | Expected outcome |
|---|---|
| Hour 2 | Working camera pose tracking and UI foundation |
| Hour 4 | Reliable rep counter and video player |
| Hour 6 | Automatic analysis of supported workout clips |
| Hour 8 | Complete adaptive workout experience |
| Hour 9 | Mobile and desktop testing |
| Hour 10 | Feature freeze |
| Hour 12 | Finished presentation and tested demonstration |

If automatic multi-exercise segmentation proves unreliable by hour six, fall back to automatically analyzing individual exercise clips with editable transition boundaries. Do not sacrifice synchronization. Start with squats, then add push-ups and jumping jacks; add lunges and planks only if the first three are reliable.

## 15. Testing and performance targets

Collect measurable results rather than relying on visual polish alone.

| Metric | MVP target |
|---|---|
| Rep-count accuracy | At least 95% on supported test clips |
| Motion-to-feedback latency | Under 200 ms on reference devices |
| Live pose tracking | 15+ FPS on reference devices |
| Synchronization error | Under 0.5 s during steady repetitions |
| Camera loss recovery | No false rep counts in controlled tests |
| Cloud GPU requirement | None |
| Supported exercises | 3–5 |
| Required external equipment | None |

These are engineering targets, not achieved measurements. Record device, browser, model configuration, sample size, and test conditions. Measure repetition errors against manually annotated ground truth and phase error against corresponding instructor and user movement events.

### Comparative experiment

Ask consenting volunteers to perform the same suitable workout twice: once with a conventional video player and once with AdaptiveVideo. Vary the order to reduce learning and fatigue bias. Allow rest between sessions and allow anyone to stop.

Measure manual playback interactions, completed repetitions, movement synchronization error, and perceived usability.

Hypothetical example (replace with measured results):

| Metric | Traditional video | AdaptiveVideo |
|---|---:|---:|
| Manual pauses | 8 | 1 |
| Rewinds | 4 | 0 |
| Missed reps | 7 | 1 |

Test normal pace, deliberately slower/faster pace, interruption, tracking loss, invalid camera angle, rest extension, skipping, repeated segments, and end-of-video behavior. Unit-test rep state transitions and the controller with synthetic timelines; use Playwright for the UI where practical.

## 16. Hackathon demonstration strategy

Target a three-minute presentation.

**0:00–0:30 — Establish the problem.** Show an ordinary workout video. The instructor completes repetitions faster than the participant, forcing them to pause or rewind.

**0:30–1:00 — Introduce AdaptiveVideo.** Import a short workout video and show the automatically generated exercise timeline.

**1:00–2:00 — The wow moment.** Perform squats slowly. The instructor slows down. Increase your tempo within a comfortable range. The instructor adapts again. Stop exercising. The video pauses at a suitable boundary. Complete the chosen target and demonstrate an automatic transition.

**2:00–2:30 — Demonstrate portability.** Show the same functionality running on a smartphone without additional hardware.

**2:30–3:00 — Present results.** Show actual comparative measurements, explain the synchronization algorithm, and finish with the product vision.

Optional stronger demonstration: two people following the same original clip on separate devices, with independent instructor playback rates and recovery periods.

Have a short, locally available, licensed or self-recorded clip and a clearly labeled backup recording of a successful run in case camera permissions, connectivity, or venue lighting disrupt the live demonstration.

## 17. Post-hackathon expansion

| Phase | Expansion |
|---|---|
| Phase 1 | Adaptive uploaded workout videos |
| Phase 2 | Improved motion recognition and exercise coverage |
| Phase 3 | Apple Watch and Wear OS integration |
| Phase 4 | Multi-user workouts with independent pacing |
| Phase 5 | Creator SDK for existing fitness platforms |
| Phase 6 | Personalized exercise substitutions |
| Phase 7 | Adaptive fitness content marketplace |

The creator SDK could ultimately be the most commercially interesting component. Existing fitness platforms could integrate the synchronization technology without rebuilding their entire content libraries.

YouTube support needs separate consideration. Its developer policies restrict downloading and modifying audiovisual content and certain playback-gating behaviors. For now, use locally uploaded, self-recorded, or properly licensed videos. Do not assume the ability to access embedded video frames or modify third-party content.

## 18. Final project assessment

| Criterion | Provisional rating |
|---|---|
| Real-world usefulness | A+ |
| Demo potential | S |
| Technical depth | A+ |
| Ease of adoption | S |
| 12-hour feasibility | A− |
| Originality | B+ |
| **Overall concept potential** | **A+** |

These are subjective concept ratings, not verified novelty or winning-probability assessments. Compared with RaceForge, AdaptiveVideo requires less external infrastructure, is easier to demonstrate indoors, and provides an immediate visual response to the user's actions.

**Build a genuine adaptive video engine, not a rep counter with a video player beside it.** Reliable movement-phase synchronization, automatic video analysis, and a premium interface are the priorities.

## Technical references

- [MediaPipe Pose Landmarker for Web](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js)
- [HTMLMediaElement playbackRate](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate)
- [MediaDevices getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Web Workers API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API)
- [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies)

## Definition of done

- [ ] Import a new supported workout video and generate an editable timeline.
- [ ] Calibrate a phone or laptop camera and recognize at least three supported exercises reliably in controlled tests.
- [ ] Count user repetitions and align instructor playback with user tempo and movement phase.
- [ ] Demonstrate safe pause, loop, recovery, and next-exercise transitions.
- [ ] Work on a single phone or single laptop without additional sensors.
- [ ] Provide a polished responsive interface and a session report.
- [ ] Document measured results, device limitations, and any manual steps.
- [ ] Keep camera footage local by default and provide manual overrides.
- [ ] Prepare a repeatable live demo, with a clearly labeled backup recording.
