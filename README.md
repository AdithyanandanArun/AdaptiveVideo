# AdaptiveVideo

AdaptiveVideo is a local-first workout studio. Import a workout video, review its exercise timeline, and train with instructor playback that reacts to your movement.

## Launch demo

This 48-second walkthrough shows MP4 import, rep editing, adaptive playback, portrait and landscape framing, and a saved session. The camera demo uses prerecorded footage.

https://github.com/user-attachments/assets/8c3b1e1b-219a-427c-996e-bb182ff566b4

## Run locally

Use Node 22.12 or newer and npm.

```sh
npm ci --include=dev
npm run dev
```

Open the URL printed by Vite. Camera access requires localhost or HTTPS. To try the app on a phone, serve the production build over HTTPS.

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Set `PLAYWRIGHT_CHROME_CHANNEL=chrome` for the browser suite to use an installed Google Chrome. The production app can be installed from supported browsers. After the first successful load, its service worker caches the interface, pose model, WASM, and demonstration video.

## Run a workout

1. Import a local MP4 with a single instructor in frame. For the clearest results, keep their full body visible. Side views suit squats, push-ups, lunges, and planks. Use a front view for jumping jacks.
2. Review the detected timeline. Unknown spans need a label or can be left out of the workout. Edit boundaries, rep or hold targets, and recovery before continuing. Use **Save workout** to keep the source video and timeline on this device.
3. Choose a preferred tempo and a workout mode during calibration. **Personalized Mode** scales rep or hold targets and rest. **Technique Mode** slows the instructor and shows basic movement cues with a local camera. Choose the squat substitution if your workout contains jumping jacks.
4. Enable the camera and check the framing and angle estimates. The studio keeps the instructor video in its original proportions and adjusts your camera pane for upright or floor positions. Clear the space around you. Manual counting is available on the same screen.
5. Pause, replay a demonstration, slow the instructor, skip, or take extra rest. If the camera loses you, regain tracking and resume.
6. Review the report and progress trends in **History**. You can clear history or delete saved workout videos from **Library**.

## Optional inputs

- **Phone camera.** Open AdaptiveVideo on a trusted HTTPS address reachable from both devices. In Calibration, choose **Pair a phone camera**, scan the one-use QR code, then allow camera access on the phone. Start with the phone camera once it sees you. Keep the camera page in the foreground. Camera frames stay on the phone and the relay forwards counts, phase, confidence, and hold state.
- **Voice commands.** Turn them on inside the studio to pause, slow down, replay, take more rest, skip, or resume. A compatible browser may send microphone audio to its speech service.
- **Wearable.** Connect a device broadcasting the Bluetooth Heart Rate Service in a browser with Web Bluetooth. Readings appear in the studio for the live session. Native Apple Watch and Wear OS apps are separate from this browser connection.
- **YouTube.** Open YouTube workout from the dashboard or library and paste a video link. **Load video** opens the standard YouTube player and manual tracker. **Download and analyze** imports the whole clip into workout analysis, timeline review, camera tracking, and adaptive playback.

To use **Download and analyze**, install [yt-dlp](https://github.com/yt-dlp/yt-dlp/wiki/Installation) and open AdaptiveVideo on localhost with `npm run dev` or `npm run preview`. The server looks for `yt-dlp` on `PATH`. Set `ADAPTIVEVIDEO_YTDLP_PATH` to use an explicit executable. FFmpeg is needed when YouTube serves separate video and audio tracks. The app accepts compatible H.264 MP4 files up to 250 MB and removes the temporary server copy after handing it to the browser. Use this action for videos authorized for automated download. For your own uploads, YouTube Studio also provides MP4 export for manual import. [YouTube Terms of Service](https://www.youtube.com/t/terms) · [YouTube Studio export](https://support.google.com/youtube/answer/56100)

For a LAN phone trial, use a certificate trusted by both devices and issued for the hostname or IP address in the pairing link. Run the built app with this command.

```sh
ADAPTIVEVIDEO_TLS_CERT=/path/to/cert.pem ADAPTIVEVIDEO_TLS_KEY=/path/to/key.pem \
  npm run preview -- --host 0.0.0.0
```

Open the LAN HTTPS address on the laptop before generating the code. A deployment with phone pairing needs a same-origin WebSocket endpoint at `/api/pairing`. Vite dev and preview attach the included relay, and `server/pairing.ts` exports it for a Node HTTP server behind a TLS proxy. A static deployment supports local camera and manual workouts.

## Repeatable demo

Choose **Try the demo** on the dashboard. The demo plays a real instructor clip and feeds a clearly labeled simulated workout into the same playback controller. Watch the instructor slow down as the simulation moves at a different pace. Pause and resume, then complete or end the workout to see the report. The demo runs without camera permission.

A [recorded backup](docs/demo-backup.webm) and the [verification notes](docs/verification.md) cover the tested demo and exercise clips.

The bundled squat clip is an edited excerpt of [Daytime Workout of a Woman by KATRIN BOLOVTSOVA](https://www.pexels.com/video/daytime-workout-of-a-woman-7117089/), used under the [Pexels license](https://www.pexels.com/license/). The dashboard artwork was generated with ImageGen.

## Data and tracking

Camera frames are processed by [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) and discarded. IndexedDB stores workout files you explicitly save, their timelines, and session summaries. Workout preferences are stored in this browser. Local video workouts run without an account or a server API.

Exercise recognition uses heuristic landmark checks. Confidence values are estimates. Unsupported camera angles, occlusion, editing cuts, multiple people, and small subjects can make results unreliable. Technique cues relate to tracking and movement signals. Use them alongside your own judgment.

See [IMPLEMENTATION.md](IMPLEMENTATION.md) for the phased plan and [plan.md](plan.md) for the product blueprint.
