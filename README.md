# AdaptiveVideo

AdaptiveVideo is a local-first workout studio. Import a workout video, review its exercise timeline, and train with instructor playback that reacts to your movement.

## Quick start

### Prerequisites

- [Git](https://git-scm.com/downloads)
- [Node.js 22.12 or newer](https://nodejs.org/en/download), using a supported LTS release. Node 24.x is recommended.
- npm, which is included with Node.js

YouTube downloads are an optional feature and need extra local tools; they are not needed for the app, embedded YouTube playback, manual tracking, or local MP4 import. See [YouTube download requirements](#youtube-workouts-optional) if you want **Download and analyze**.

Check the installed versions with `git --version`, `node --version`, and `npm --version`.

### Install and launch

```sh
git clone https://github.com/AdithyanandanArun/AdaptiveVideo.git
cd AdaptiveVideo
npm ci --include=dev
npm run dev
```

The install copies MediaPipe's WASM files into the app's public assets. Keep the terminal running and open the URL Vite prints (normally [http://localhost:5173](http://localhost:5173)). Press **Ctrl+C** in that terminal to stop the server.

In Windows PowerShell, if script execution policy blocks `npm` or `npx`, use `npm.cmd` or `npx.cmd` instead.

### Try it right away

On the dashboard, choose **Try the demo**. It plays the bundled instructor clip with simulated movement, so you can see how playback adapts. Pause and resume, then choose **End workout** to see a report. The demo needs no camera permission or video import.

## Launch demo

The 48-second walkthrough shows MP4 import, rep editing, adaptive playback, portrait and landscape framing, and a saved session. The camera portion uses prerecorded footage.

https://github.com/user-attachments/assets/8c3b1e1b-219a-427c-996e-bb182ff566b4

## Use your own video

1. On the dashboard, choose **Import a video** and select a local MP4 containing one instructor. Keep their full body in frame. Side views suit squats, push-ups, lunges, and planks; a front view works well for jumping jacks.
2. In **Workout analyzer**, review the detected timeline. Label or remove unknown spans and adjust boundaries, targets, or recovery. To change all rep sets at once, use **Set reps for all sets** and **Apply to all**; timed holds and recovery stay as set.
3. Choose **Save workout** if you want to reopen the video and timeline from **Library**, then choose **Continue**. In calibration, set your preferred tempo and workout mode. **Personalized Mode** adjusts targets and rest. **Technique Mode** slows the instructor and provides basic movement cues with the camera.
4. For adaptive tracking, choose **Enable camera**, check your framing, and select **Count with camera**. To train without a camera, choose **Manual count** and use **Count rep**. You can pause, replay a demonstration, slow the instructor, skip a segment, or take extra rest.
5. Finish or choose **End workout** to see the report. Find saved sessions and progress in **History**. Delete saved videos from **Library**.

The bundled squat clip is an edited excerpt of [Daytime Workout of a Woman by KATRIN BOLOVTSOVA](https://www.pexels.com/video/daytime-workout-of-a-woman-7117089/), used under the [Pexels license](https://www.pexels.com/license/). The dashboard artwork was generated with ImageGen.

## Build and preview

Create and serve a production build locally:

```sh
npm run build
npm run preview
```

Open the preview URL printed in the terminal (normally [http://localhost:4173](http://localhost:4173)). Camera access requires `localhost` or HTTPS. See [LAN phone camera with HTTPS](#lan-phone-camera-with-https) for pairing two devices.

The production build can be installed from supported browsers. After the service worker finishes caching the interface, model, WASM, and demo clip, local MP4 workouts and the demo can run offline. YouTube playback and downloads still need internet access.

For static hosting such as Vercel, select **Vite**, use Node 24.x, set the build command to `npm run build`, and publish `dist`. The hosted build supports local video and built-in camera workouts over HTTPS. The included YouTube download endpoint is localhost-only, and phone pairing needs a separate relay.

## Optional features

- **Phone camera:** Open AdaptiveVideo on a trusted HTTPS address reachable by both devices. In Calibration, choose **Pair a phone camera**, scan the one-use QR code, and allow camera access on the phone. Start the workout once the phone sees you, and keep its camera page in the foreground. Frames stay on the phone; the relay forwards counts, phase, confidence, and hold state.
- **Voice commands:** Turn them on inside the studio to pause, slow down, replay, take more rest, skip, or resume. A compatible browser may send microphone audio to its speech service.
- **Wearable:** Connect a device broadcasting the Bluetooth Heart Rate Service in a browser with Web Bluetooth. Readings appear for the live session. Native Apple Watch and Wear OS apps are separate from this browser connection.

### YouTube workouts (optional)

On the dashboard or in **Library**, choose **Open YouTube workout** and paste a link. **Load video** opens the embedded YouTube player with a manual rep or hold tracker and needs no extra tools. **Download and analyze** imports the clip for timeline editing and adaptive playback.

- **yt-dlp** is required to download the video.
- **FFmpeg** is required when YouTube provides separate audio and video streams that must be merged. For reliable downloads, install an FFmpeg build that includes both `ffmpeg` and `ffprobe`.

Downloads only work when AdaptiveVideo runs on localhost via `npm run dev` or `npm run preview`. Hosted deployments cannot use this local download endpoint. Install a current yt-dlp release and FFmpeg (which includes ffprobe) using the official [yt-dlp installation guide](https://github.com/yt-dlp/yt-dlp/wiki/Installation) and [FFmpeg download page](https://ffmpeg.org/download.html).

Windows (using [winget](https://learn.microsoft.com/windows/package-manager/winget/)):

```powershell
winget install --id yt-dlp.yt-dlp -e
winget install --id Gyan.FFmpeg -e
```

macOS (using [Homebrew](https://brew.sh/)):

```sh
brew install yt-dlp ffmpeg
```

Debian or Ubuntu (other Linux distributions can use their FFmpeg package and follow the [yt-dlp install guide](https://github.com/yt-dlp/yt-dlp/wiki/Installation)):

```sh
sudo apt install ffmpeg pipx
pipx install 'yt-dlp[default]'
pipx ensurepath
```

For pip or pipx installs, `yt-dlp[default]` includes the `yt-dlp-ejs` package used for YouTube extraction. If your package manager's build omits EJS, use a current official yt-dlp executable that bundles it or the pipx command above. AdaptiveVideo uses the same Node.js executable that runs the server. See the [yt-dlp EJS guide](https://github.com/yt-dlp/yt-dlp/wiki/EJS) for details.

After installing, open a new terminal so its `PATH` is refreshed. Verify both tools before starting AdaptiveVideo:

```sh
yt-dlp --version
ffmpeg -version
ffprobe -version
```

If yt-dlp is not on `PATH`, set `ADAPTIVEVIDEO_YTDLP_PATH` to its executable path before starting the server. For example, in macOS/Linux:

```sh
ADAPTIVEVIDEO_YTDLP_PATH="$HOME/.local/bin/yt-dlp" npm run dev
```

In Windows PowerShell:

```powershell
$env:ADAPTIVEVIDEO_YTDLP_PATH = 'C:\path\to\yt-dlp.exe'
npm run dev
```

If you installed tools or changed `PATH` while the server was running, stop it with **Ctrl+C** and start it again from the refreshed terminal.

The app accepts compatible H.264 MP4 files up to 250 MB and removes its temporary server copy after handing the file to the browser. Download only videos you are authorized to download. For your own uploads, export an MP4 from YouTube Studio and import it as a local video instead. See [YouTube's Terms of Service](https://www.youtube.com/t/terms) and [YouTube Studio export instructions](https://support.google.com/youtube/answer/56100).

### LAN phone camera with HTTPS

Connect both devices to the same network. On the computer, run `npm run build` first. Use a TLS certificate trusted by both devices and valid for the LAN hostname or IP you will open. Replace the example paths before starting the preview server.

macOS / Linux:

```sh
ADAPTIVEVIDEO_TLS_CERT=/path/to/cert.pem ADAPTIVEVIDEO_TLS_KEY=/path/to/key.pem npm run preview -- --host 0.0.0.0
```

Windows PowerShell:

```powershell
$env:ADAPTIVEVIDEO_TLS_CERT = 'C:\path\to\cert.pem'
$env:ADAPTIVEVIDEO_TLS_KEY = 'C:\path\to\key.pem'
npm run preview -- --host 0.0.0.0
```

On the computer, open `https://<computer-LAN-address>:4173` using the port printed by Vite. Then choose **Pair a phone camera** in Calibration and scan the code. Both devices must reach the same HTTPS origin. Vite dev and preview provide the `/api/pairing` WebSocket relay. A custom deployment can attach the relay exported by [`server/pairing.ts`](server/pairing.ts) to a Node HTTP server behind a TLS proxy.

## Troubleshooting

- **The default port is already in use:** open the URL Vite actually prints.
- **Camera permission is unavailable:** use `localhost` or trusted HTTPS, and allow camera access in your browser's site settings. Plain HTTP on a LAN address won't work.
- **The pose model or demo clip does not load:** rerun `npm ci --include=dev` from the repo root and restart the server. For preview, rebuild with `npm run build` first.
- **YouTube download reports a missing tool:** confirm the app is open at a `localhost` address, and run `yt-dlp --version`, `ffmpeg -version`, and `ffprobe -version` in the same terminal environment used to start it. Install the missing tool and restart the server. If yt-dlp is installed outside `PATH`, set `ADAPTIVEVIDEO_YTDLP_PATH` as described above.
- **A YouTube download fails although the tools are installed:** update yt-dlp using its [official installation guide](https://github.com/yt-dlp/yt-dlp/wiki/Installation), check its [EJS/runtime guide](https://github.com/yt-dlp/yt-dlp/wiki/EJS), and try again. YouTube changes can temporarily break extraction; if it still fails, use **Load video** for embedded manual tracking or import an authorized local MP4.
- **Tracking is unreliable:** use a supported movement and camera angle, keep one person fully visible, and avoid occlusion or editing cuts. Use manual counting when needed.

## Developer checks

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Set `PLAYWRIGHT_CHROME_CHANNEL=chrome` to use an installed Google Chrome for the browser suite.

## Data and tracking

Camera frames are processed by [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) and discarded. IndexedDB stores workout files you explicitly save, their timelines, and session summaries. Workout preferences are stored in this browser. Local video workouts run without an account or server API.

Saved data is specific to the browser profile and site address. Switching hostnames, ports, or between HTTP and HTTPS opens a separate store.

Exercise recognition uses heuristic landmark checks. Confidence values are estimates. Unsupported camera angles, occlusion, editing cuts, multiple people, and small subjects can make results unreliable. Technique cues relate to tracking and movement signals. Use them alongside your own judgment.

A [recorded demo backup](docs/demo-backup.webm) and the [verification notes](docs/verification.md) cover the tested demo and exercise clips. See [IMPLEMENTATION.md](IMPLEMENTATION.md) for the phased plan and [plan.md](plan.md) for the product blueprint.
