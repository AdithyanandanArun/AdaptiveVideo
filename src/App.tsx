import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowLeft, CircleAlert, History, LayoutGrid, LibraryBig, ShieldCheck, Upload, X } from './ui/ink-icons'
import { analyzeVideo, validateProgram } from './analysis'
import { Dashboard, PrivacyNote, RecentSessions, WorkoutLibrary } from './Dashboard'
import { asset, demoProgram, demoVideo } from './demo'
import { clearHistory, clearLibrary, deleteWorkout, listReports, listWorkouts, saveReport, saveWorkout } from './history/db'
import Report from './history/Report'
import Review from './review/Review'
import Studio from './studio/Studio'
import type { Program, SavedWorkout, SessionReport } from './types'
import { useWorkout } from './useWorkout'
import { PairingCamera, PairingControls } from './pairing'
import { cameraTokenFromHash } from './pairing/protocol'
import { personalizeProgram, readPreferences, storePreferences, type WorkoutPreferences } from './personalize'
import { ProgressOverview } from './progress'
import { buildYouTubeWatchUrl, type YouTubeVideoLink } from './youtube/links'
import { PaperTexture } from './ui/PaperTexture'
import { ProgressRing } from './ui/ProgressRing'
import { InkButton } from './ui/InkButton'
import { ThemeToggle } from './ui/ThemeToggle'
import { InkPlate } from './ui/InkPlate'
const YouTubeWorkout = lazy(() => import('./youtube').then(module => ({ default: module.YouTubeWorkout })))

type Page = 'home' | 'library' | 'history' | 'review' | 'studio' | 'report' | 'youtube'
type Source = { url: string; file: Blob; id: string }

const navigation = [
  { id: 'home', label: 'Dashboard', Icon: LayoutGrid },
  { id: 'library', label: 'Library', Icon: LibraryBig },
  { id: 'history', label: 'History', Icon: History },
] as const

function videoDuration(url: string, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const timeout = window.setTimeout(() => finish(new Error('The video metadata did not load.')), 12_000)
    const onAbort = () => finish(signal.reason)
    function finish(error?: unknown) {
      clearTimeout(timeout)
      signal.removeEventListener('abort', onAbort)
      const duration = video.duration
      video.onloadedmetadata = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
      if (error) reject(error)
      else if (Number.isFinite(duration) && duration > 0) resolve(duration)
      else reject(new Error('This file has no finite video duration.'))
    }
    if (signal.aborted) {
      finish(signal.reason)
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    video.preload = 'metadata'
    video.onloadedmetadata = () => finish()
    video.onerror = () => finish(new Error('This browser could not read the video. Try an MP4 with H.264 encoding.'))
    video.src = url
  })
}

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export default function App() {
  const [cameraToken, setCameraToken] = useState(() => cameraTokenFromHash(location.hash))
  useEffect(() => {
    const update = () => setCameraToken(cameraTokenFromHash(location.hash))
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return <>
    <PaperTexture />
    {cameraToken ? <>
      <PairingCamera key={cameraToken} token={cameraToken} />
      <div className="companion-appearance"><ThemeToggle /></div>
    </> : <WorkoutApp />}
  </>
}

function WorkoutApp() {
  const [page, setPage] = useState<Page>('home')
  const [source, setSource] = useState<Source>()
  const [program, setProgram] = useState<Program>()
  const [preferences, setPreferences] = useState(readPreferences)
  const [workouts, setWorkouts] = useState<SavedWorkout[]>([])
  const [reports, setReports] = useState<SessionReport[]>([])
  const [currentReport, setCurrentReport] = useState<SessionReport>()
  const [youtubeReplayUrl, setYouTubeReplayUrl] = useState<string>()
  const [busy, setBusy] = useState<{ title: string; progress: number }>()
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<{ title: string; run: () => Promise<void> }>()
  const fileInput = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const previousPage = useRef(page)
  const currentUrl = useRef('')
  const loading = useRef<AbortController | null>(null)
  const autoDemo = useRef(false)
  const savedReport = useRef<string | undefined>(undefined)
  const sessionProgram = useMemo(() => program && personalizeProgram(program, preferences), [program, preferences])
  const workout = useWorkout(sessionProgram, page === 'studio', preferences)

  const refresh = useCallback(async () => {
    const [library, history] = await Promise.all([listWorkouts(), listReports()])
    setWorkouts(library)
    setReports(history)
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- refresh reads IndexedDB before updating state.
    void refresh().catch(() => setError('Saved workouts could not be loaded from this browser.'))
  }, [refresh])

  useEffect(() => () => {
    loading.current?.abort()
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current)
  }, [])

  useEffect(() => {
    if (previousPage.current === page) return
    previousPage.current = page
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [page])

  useEffect(() => {
    if (page === 'studio' && autoDemo.current && program && source) {
      autoDemo.current = false
      workout.start('demo')
    }
  }, [page, program, source, workout])

  const finishReport = useCallback((report: SessionReport) => {
    if (savedReport.current === report.id) return
    savedReport.current = report.id
    setCurrentReport(report)
    setPage('report')
    void saveReport(report).then(refresh).catch(() => {
      setError('The session is open, but this browser could not save it to history.')
    })
  }, [refresh])

  const completed = workout.report
  useEffect(() => {
    if (completed) finishReport({ ...completed, workoutId: source?.id })
  }, [completed, finishReport, source?.id])

  function updatePreferences(next: WorkoutPreferences) {
    setPreferences(next)
    storePreferences(next)
  }

  function replaceSource(file: Blob, id: string = crypto.randomUUID()) {
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current)
    currentUrl.current = URL.createObjectURL(file)
    const next = { url: currentUrl.current, file, id }
    setSource(next)
    return next
  }

  function go(next: Page) {
    if (page === 'studio' || page === 'report') workout.reset()
    if (next === 'youtube') setYouTubeReplayUrl(undefined)
    setError('')
    setNotice('')
    setPage(next)
  }

  function startLoading(title: string) {
    loading.current?.abort()
    const controller = new AbortController()
    loading.current = controller
    setBusy({ title, progress: 0 })
    setError('')
    setNotice('')
    return controller
  }

  function endLoading(controller: AbortController) {
    if (loading.current === controller) {
      loading.current = null
      setBusy(undefined)
    }
  }

  function cancelLoading() {
    loading.current?.abort()
    loading.current = null
    setBusy(undefined)
  }

  async function importVideo(input: File | YouTubeVideoLink) {
    const isUpload = input instanceof File
    const controller = startLoading(isUpload ? 'Analyzing your video' : 'Downloading from YouTube')
    let url: string | undefined
    try {
      let file: File
      if (isUpload) {
        file = input
      } else {
        const response = await fetch(`${import.meta.env.BASE_URL}api/youtube-import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: buildYouTubeWatchUrl({ ...input, startSeconds: 0 }) }),
          signal: controller.signal,
        })
        if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'video/mp4') {
          const failure = await response.json().catch(() => null) as { error?: unknown } | null
          throw new Error(typeof failure?.error === 'string' ? failure.error
            : 'YouTube downloads need the local AdaptiveVideo server. Open the app with npm run dev or import an MP4.')
        }
        const total = Number(response.headers.get('Content-Length'))
        let received = 0
        let percentReported = 0
        const download = response.body && total > 0
          ? new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
              transform(chunk, stream) {
                received += chunk.byteLength
                const percent = Math.min(100, Math.floor(received / total * 100))
                if (!controller.signal.aborted && percent > percentReported) {
                  percentReported = percent
                  setBusy({ title: 'Downloading from YouTube', progress: percent / 100 })
                }
                stream.enqueue(chunk)
              },
            })))
          : response
        file = new File([await download.blob()], `YouTube - ${input.videoId}.mp4`, { type: 'video/mp4' })
        controller.signal.throwIfAborted()
        setBusy({ title: 'Analyzing your video', progress: 0 })
      }
      url = URL.createObjectURL(file)
      const title = file.name.replace(/\.[^.]+$/, '').trim() || 'Imported workout'
      let next: Program
      try {
        next = await analyzeVideo({
          url, title, signal: controller.signal,
          onProgress: progress => {
            if (!controller.signal.aborted) setBusy({ title: 'Analyzing your video', progress })
          },
        })
      } catch (analysisError) {
        if (controller.signal.aborted) return
        const duration = await videoDuration(url, controller.signal)
        controller.signal.throwIfAborted()
        setNotice(`Automatic analysis could not finish. ${message(analysisError, '')} Label the segment to continue.`)
        next = {
          title, duration,
          segments: [{ id: 'manual-segment', kind: 'unknown', start: 0, end: duration, reps: [], target: 0, confidence: 0 }],
        }
      }
      if (controller.signal.aborted) return
      if (!next.segments.some(segment => segment.kind === 'exercise')) {
        setNotice(previous => previous || 'No supported exercise was recognized. Pick the exercise for this clip in the timeline, or try a shorter clip with the instructor in view.')
      }
      workout.reset()
      replaceSource(file)
      setProgram(next)
      setPage('review')
    } catch (readError) {
      if (!controller.signal.aborted) setError(message(readError, 'The video could not be imported.'))
    } finally {
      if (url) URL.revokeObjectURL(url)
      endLoading(controller)
    }
  }

  async function openDemo() {
    const controller = startLoading('Loading the sample workout')
    try {
      const response = await fetch(asset(demoVideo), { signal: controller.signal })
      if (!response.ok) throw new Error('The sample video is unavailable.')
      const file = await response.blob()
      const url = URL.createObjectURL(file)
      try {
        const duration = await videoDuration(url, controller.signal)
        if (controller.signal.aborted) return
        workout.reset()
        autoDemo.current = true
        replaceSource(file)
        setProgram(demoProgram(duration))
        setPage('studio')
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch (demoError) {
      if (!controller.signal.aborted) setError(message(demoError, 'The demo could not start.'))
    } finally {
      endLoading(controller)
    }
  }

  function openSaved(saved: SavedWorkout) {
    go('review')
    replaceSource(saved.file, saved.id)
    setProgram(saved.program)
  }

  async function saveCurrentWorkout() {
    if (!program || !source || validateProgram(program) || saving) return
    setSaving(true)
    setError('')
    try {
      await saveWorkout({ id: source.id, program, file: source.file, updatedAt: Date.now() })
      await refresh()
      setNotice('Workout saved to this device.')
    } catch {
      setError('The workout could not be saved. Check your browser’s available storage.')
    } finally {
      setSaving(false)
    }
  }

  function openReport(report: SessionReport) {
    workout.reset()
    setCurrentReport(report)
    go('report')
  }

  function replay() {
    if (currentReport?.youtubeUrl) {
      go('youtube')
      setYouTubeReplayUrl(currentReport.youtubeUrl)
    } else if (currentReport?.mode === 'demo') {
      void openDemo()
    } else if (source && source.id === currentReport?.workoutId) {
      workout.reset()
      go('studio')
    } else {
      const saved = workouts.find(item => item.id === currentReport?.workoutId)
      if (saved) openSaved(saved)
      else {
        go('library')
        setNotice('This video is no longer open or saved. Import it again to repeat the workout.')
      }
    }
  }

  const chooseFile = () => fileInput.current?.click()
  const demo = () => { void openDemo() }
  const reviewError = program ? validateProgram(program) ?? '' : ''
  const pairingIndex = workout.state?.index ?? sessionProgram?.segments.findIndex(segment => segment.kind === 'exercise') ?? -1
  const pairingExercise = sessionProgram?.segments[pairingIndex]?.exercise
  const pairingState = workout.state?.status
  const pairingTracking = !workout.state || ((pairingState === 'active' || pairingState === 'tracking-lost') && !workout.state.replaying)
  const library = <WorkoutLibrary workouts={workouts} onImport={chooseFile} onDemo={demo} onOpen={openSaved}
    onClear={page === 'library' ? () => setConfirm({
      title: 'Delete all saved workouts from this device?',
      run: async () => {
        await clearLibrary()
        await refresh()
      },
    }) : undefined} onDelete={item => {
    setConfirm({
      title: `Delete ${item.program.title} from this device?`,
      run: async () => {
        await deleteWorkout(item.id)
        await refresh()
      },
    })
  }} />
  const history = (all: boolean) => <RecentSessions reports={all ? reports : reports.slice(0, 3)} onOpen={openReport} showClear={all} onClear={() => {
    setConfirm({
      title: 'Clear all session history on this device?',
      run: async () => {
        await clearHistory()
        await refresh()
      },
    })
  }} />

  return (
    <div className="app-sheet" data-page={page}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="app-header">
        <div className="shell app-header-inner">
          <button className="brand" type="button" onClick={() => go('home')} aria-label="AdaptiveVideo dashboard">
            <InkPlate registered><Activity size={21} strokeWidth={2} /></InkPlate>
            <span className="brand-label"><strong>AdaptiveVideo</strong><small>Workout log</small></span>
          </button>
          <div className="masthead-actions">
            {page === 'studio'
              ? <><ThemeToggle /><InkButton className="header-action" aria-label="Exit studio" onClick={() => go('home')}><ArrowLeft aria-hidden="true" size={17} /><span>Exit studio</span></InkButton></>
              : <InkButton className="header-action" aria-label="Import video" onClick={chooseFile}><Upload size={17} aria-hidden="true" /><span>Import video</span></InkButton>}
          </div>
        </div>
      </header>
      <input ref={fileInput} type="file" accept="video/*,.mp4" className="visually-hidden" tabIndex={-1}
        aria-label="Choose workout video" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void importVideo(file)
        }} />

      <main className="shell app-main" id="main" ref={main} tabIndex={-1}>
        {(error || (page === 'studio' && workout.mediaError)) && <div className="notice notice-error" role="alert">
          <CircleAlert aria-hidden="true" size={18} /><span>{error || workout.mediaError}</span>
          {error && <button aria-label="Dismiss error" className="notice-close" onClick={() => setError('')}><X size={17} /></button>}
        </div>}
        {notice && <div className="notice" role="status"><Activity aria-hidden="true" size={17} /><span>{notice}</span>
          <button aria-label="Dismiss message" className="notice-close" onClick={() => setNotice('')}><X size={17} /></button>
        </div>}

        {page === 'home' && <Dashboard onImport={chooseFile} onDemo={demo} onYouTube={() => go('youtube')}>{library}{history(false)}<PrivacyNote /></Dashboard>}
        {page === 'library' && <div className="simple-page">{library}
          <div><button className="button button-quiet" onClick={() => go('youtube')}>Open YouTube workout</button></div>
          <PrivacyNote /></div>}
        {page === 'history' && <div className="simple-page"><ProgressOverview reports={reports} />{history(true)}<PrivacyNote /></div>}
        {page === 'youtube' && <Suspense fallback={<p role="status">Opening YouTube workout…</p>}>
          <YouTubeWorkout initialUrl={youtubeReplayUrl} onDownload={importVideo} onExit={() => go('home')} onComplete={finishReport} />
        </Suspense>}
        {page === 'review' && program && source && <Review program={program} onChange={setProgram} videoUrl={source.url}
          onBack={() => go('library')} onSave={() => { void saveCurrentWorkout() }}
          onStart={() => { if (!reviewError) { workout.reset(); go('studio') } }} error={reviewError} saving={saving} />}
        {page === 'studio' && sessionProgram && source && <Studio program={sessionProgram} videoUrl={source.url} mode={workout.mode}
          state={workout.state} videoRef={workout.videoRef} cameraRef={workout.camera.videoRef} canvasRef={workout.camera.canvasRef}
          cameraStatus={workout.camera.status} cameraError={workout.camera.error} visible={workout.visible}
          cameraOrientation={workout.cameraOrientation}
          preferences={preferences} onPreferences={updatePreferences} coaching={workout.coaching}
          phoneActive={workout.phoneActive} phoneVisible={workout.phoneVisible}
          pairing={<PairingControls exercise={pairingExercise}
            targetKey={`${pairingIndex}:${pairingState === 'tracking-lost' ? 'reacquiring' : pairingTracking ? 'tracking' : 'idle'}:${pairingExercise ?? 'none'}`}
            active={pairingTracking}
            onMovement={workout.receivePhoneMovement} />}
          onRetry={workout.requestCamera} onStart={workout.start} onEvent={workout.dispatch}
          onExit={() => go(workout.state ? 'home' : 'review')} />}
        {page === 'report' && currentReport && <Report report={currentReport} onHome={() => go('home')} onReplay={replay} />}
      </main>

      <footer className="shell app-footer">
        <span><ShieldCheck size={17} aria-hidden="true" /> On-device pose analysis</span>
        <span className="footer-wordmark">AdaptiveVideo</span>
      </footer>

      {page !== 'studio' && <div className="dock-rail">
        <nav className="app-nav" aria-label="Main navigation">
          {navigation.map(({ id, label, Icon }) => (
            <button type="button" className="dock-entry" key={id} onClick={() => go(id)}
              aria-current={page === id ? 'page' : undefined}>
              <InkPlate><Icon size={19} /></InkPlate><span>{label}</span>
            </button>
          ))}
          <ThemeToggle dock />
        </nav>
      </div>}

      {busy && <AppDialog title={busy.title} onCancel={cancelLoading}>
        <div className="processing-meter">
          <ProgressRing value={busy.progress || undefined} label="Video processing progress" />
          <span aria-hidden="true">{busy.progress ? `${Math.round(busy.progress * 100)}%` : 'Preparing…'}</span>
        </div>
        <p>{busy.title === 'Downloading from YouTube' ? 'Downloading a copy for analysis on this computer.' : 'Processing runs on this device. Longer videos can take a moment.'}</p>
        <InkButton onClick={cancelLoading}>Cancel</InkButton>
      </AppDialog>}
      {confirm && <AppDialog title={confirm.title} onCancel={() => setConfirm(undefined)}>
        <div className="dialog-actions">
          <InkButton onClick={() => setConfirm(undefined)}>Cancel</InkButton>
          <InkButton variant="primary" onClick={() => {
            setConfirm(undefined)
            void confirm.run().catch(() => setError('Local data could not be removed.'))
          }}>Confirm</InkButton>
        </div>
      </AppDialog>}
    </div>
  )
}

function AppDialog({ title, children, onCancel }: {
  title: string
  children: React.ReactNode
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} className="app-dialog" aria-labelledby="dialog-title"
    onCancel={event => { event.preventDefault(); onCancel() }}>
    <InkButton className="icon-button app-dialog-close" aria-label="Close dialog"
      onClick={onCancel}><X size={17} aria-hidden="true" /></InkButton>
    <h2 id="dialog-title">{title}</h2>
    {children}
  </dialog>
}
