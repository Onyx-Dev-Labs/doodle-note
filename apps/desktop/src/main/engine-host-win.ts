import { join } from 'node:path'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { app, utilityProcess, type UtilityProcess } from 'electron'
import {
  ENGINE_CAPTURE_CONTROL_CHANNEL,
  type EngineCaptureStatus,
  type EngineCommand,
  type EngineEvent,
  type EngineSidecarEvent,
  type EngineStartOptions
} from '../shared/engine-events'
import type { EngineEventListener } from './engine-process'
import { WinSessionRecorder } from './win-audio-recorder'
import type { WizardPreflightEvent, WizardPreflightResult } from '../shared/wizard-api'
import type { BatchProgress, BatchTranscription } from './import-logic'
import { ImportCanceledError } from './import-jobs'

const RESTART_DELAY_MS = 3_000
const CAPTURE_DRAIN_TIMEOUT_MS = 2_000

/**
 * Windows counterpart of EngineProcess: drives the sherpa-onnx engine
 * (engine-win.ts) as a persistent utilityProcess. Audio is captured in the
 * renderer (Chromium mic + WASAPI loopback) and forwarded here via
 * pushAudio; capture start/stop is signalled to the renderer over
 * ENGINE_CAPTURE_CONTROL_CHANNEL. Event flow matches EngineProcess exactly
 * (started/ready/…/done + a synthesized exit), so everything downstream is
 * platform-blind.
 */
export class WinEngineHost {
  private child: UtilityProcess | null = null
  private ready = false
  private sessionActive = false
  private captureState: 'idle' | 'starting' | 'capturing' | 'draining' | 'finishing' | 'refining' =
    'idle'
  private nextSessionId = 0
  private activeSessionId: number | null = null
  private workerStarted = false
  private drainTimer: NodeJS.Timeout | null = null
  private workerFinishTimer: NodeJS.Timeout | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private disposed = false
  private sessionFailed = false
  private cleanedTemp = false
  private readonly listeners = new Set<EngineEventListener>()
  private readonly warmupListeners = new Set<(event: WizardPreflightEvent) => void>()
  private readonly warmupWaiters = new Set<(result: WizardPreflightResult) => void>()
  private lastWarmupEvent: WizardPreflightEvent = { stage: 'models' }
  private warmupResult: WizardPreflightResult | null = null
  private inputDevice: string | undefined
  private activeChannels: string[] = []
  /** Tees renderer PCM frames to disk when the session persists audio. */
  private recorder: WinSessionRecorder | null = null
  private ephemeralAudioDir: string | null = null
  private finalRefiner:
    | ((
        path: string,
        onProgress?: (progress: BatchProgress) => void
      ) => Promise<BatchTranscription>)
    | null = null

  constructor(private readonly broadcast: (channel: string, payload: unknown) => void) {}

  onEvent(listener: EngineEventListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get sessionId(): number | null {
    return this.activeSessionId
  }

  get running(): boolean {
    return this.sessionActive
  }

  setFinalRefiner(
    refiner: (
      path: string,
      onProgress?: (progress: BatchProgress) => void
    ) => Promise<BatchTranscription>
  ): void {
    this.finalRefiner = refiner
  }

  /** Fork the engine and load models (call once, after app ready). */
  startServe(): void {
    if (this.child || this.disposed) return
    // Single-instance ownership is per profile. Only sweep this profile's
    // abandoned temp sessions, once, before any new recording can start.
    if (!this.cleanedTemp) {
      this.cleanedTemp = true
      try {
        const temp = app.getPath('temp')
        const prefix = this.tempPrefix()
        for (const entry of readdirSync(temp, { withFileTypes: true })) {
          if (
            entry.isDirectory() &&
            entry.name.startsWith(prefix) &&
            /^[a-zA-Z0-9]{6}$/.test(entry.name.slice(prefix.length))
          ) {
            this.deleteTemp(join(temp, entry.name))
          }
        }
      } catch {
        console.warn('[win-audio] Could not check for abandoned temporary recordings')
      }
    }
    const child = utilityProcess.fork(join(__dirname, 'engine-win.js'), [], {
      serviceName: 'doodlenote-engine'
    })
    this.child = child
    this.ready = false

    child.on('message', (message: unknown) => {
      if (this.child !== child) return
      const data = message as { t?: string; event?: Record<string, unknown> }
      if (data.t !== 'event' || !data.event) return
      this.handleEngineEvent(data.event)
    })
    child.on('exit', () => {
      if (this.child !== child) return
      const bootFailed = !this.ready && !this.disposed
      this.child = null
      this.ready = false
      if (bootFailed) {
        const message = 'The transcription engine stopped during setup. Try setup again.'
        this.finishWarmup(
          { ok: false, micGranted: false, screenGranted: false, error: message },
          { stage: 'error', message }
        )
        return
      }
      this.warmupResult = null
      this.emitWarmup({ stage: 'models' })
      if (this.sessionActive) {
        const sessionId = this.activeSessionId
        this.sessionActive = false
        this.captureState = 'idle'
        this.activeSessionId = null
        this.workerStarted = false
        if (this.drainTimer) clearTimeout(this.drainTimer)
        this.drainTimer = null
        if (this.workerFinishTimer) clearTimeout(this.workerFinishTimer)
        this.workerFinishTimer = null
        if (sessionId !== null) this.stopCaptureInRenderer(sessionId)
        // Engine crashed mid-session: keep the checkpoint chunks on disk —
        // next launch's orphan recovery merges them.
        this.recorder?.abort()
        this.recorder = null
        this.removeEphemeralAudio()
        this.emit({ event: 'exit', code: null, signal: 'SIGTERM' })
      }
      if (!this.disposed) {
        this.restartTimer = setTimeout(() => this.startServe(), RESTART_DELAY_MS)
        this.restartTimer.unref()
      }
    })

    this.initialize()
  }

  private initialize(): void {
    this.warmupResult = null
    this.emitWarmup({ stage: 'models' })
    this.child?.postMessage({ t: 'init', modelsDir: join(app.getPath('userData'), 'asr-models') })
  }

  private handleEngineEvent(event: Record<string, unknown>): void {
    if (event.event === 'status' && event.stage === 'serve_ready') {
      this.ready = true
      this.finishWarmup({ ok: true, micGranted: false, screenGranted: false }, { stage: 'ready' })
      return
    }
    if (!this.ready && !this.sessionActive) {
      if (event.event === 'download' && typeof event.progress === 'number') {
        this.emitWarmup({ stage: 'download', progress: event.progress })
      } else if (
        event.event === 'status' &&
        (event.stage === 'downloading_model' ||
          event.stage === 'extracting_model' ||
          event.stage === 'serve_loading_models')
      ) {
        this.emitWarmup(
          event.stage === 'downloading_model'
            ? { stage: 'download', progress: 0 }
            : { stage: 'models' }
        )
      } else if (event.event === 'error') {
        const message = String(event.message ?? 'Windows transcription engine failed to start')
        this.finishWarmup(
          { ok: false, micGranted: false, screenGranted: false, error: message },
          { stage: 'error', message }
        )
      }
    }
    // Model download/boot progress is host-side noise, not session traffic.
    if (!this.sessionActive) return
    if (event.event === 'done') {
      if (this.workerFinishTimer) clearTimeout(this.workerFinishTimer)
      this.workerFinishTimer = null
      void this.completeSession()
      return
    }
    this.emit(event as unknown as EngineSidecarEvent)
  }

  private async completeSession(): Promise<void> {
    if (!this.sessionActive || this.captureState === 'refining') return
    this.captureState = 'refining'
    if (this.drainTimer) clearTimeout(this.drainTimer)
    this.drainTimer = null
    const sessionId = this.activeSessionId
    if (sessionId !== null) this.stopCaptureInRenderer(sessionId)
    const current = (): boolean => !this.disposed && this.activeSessionId === sessionId
    const recorder = this.recorder
    this.recorder = null
    let audioPath: string | null = null
    try {
      const saved = await recorder?.finish()
      if (!current()) return
      if (saved && recorder) {
        audioPath = join(recorder.dir, 'audio.wav')
        if (!this.ephemeralAudioDir) {
          this.emit({
            event: 'audio',
            path: audioPath,
            durationMs: saved.durationMs,
            startEpochMs: saved.startEpochMs
          })
        }
      }
    } catch (error) {
      if (!current()) return
      console.error('[win-audio] merge failed:', error)
      this.emit({
        event: 'error',
        message: this.ephemeralAudioDir
          ? 'Could not prepare audio for refinement. The live transcript was kept.'
          : 'Could not finish saving audio. Check disk space and permissions, then reopen DoodleNote to retry recovery.'
      })
    }

    if (audioPath && !recorder?.incomplete && this.finalRefiner && current()) {
      try {
        const refinementPath = audioPath
        this.emit({ event: 'status', stage: 'refining_transcript' })
        const result = await this.finalRefiner(refinementPath, (progress) => {
          if (!current()) return
          if (progress.stage === 'downloading_model') {
            this.emit({ event: 'download', progress: progress.progress ?? 0 })
          } else if (progress.stage === 'transcribing') {
            this.emit({ event: 'status', stage: 'refining_transcript' })
          }
        })
        if (!current()) return
        const transcripts = (['mic', 'system'] as const).flatMap((channel) => {
          const text = result.segments
            .filter((segment) => segment.channel === channel && !segment.echo)
            .sort((a, b) => a.startMs - b.startMs)
            .map((segment) => segment.text.trim())
            .filter(Boolean)
            .join(' ')
          return text ? [{ channel, text, audioSeconds: result.audioSeconds }] : []
        })
        if (transcripts.length > 0) this.emit({ event: 'refined', transcripts })
      } catch {
        if (!current()) return
        console.error('[win-asr] final refinement failed')
        this.emit({
          event: 'error',
          message: 'High-accuracy refinement could not finish; the live transcript was kept.'
        })
      }
    }

    if (!current()) return
    this.removeEphemeralAudio()
    this.sessionActive = false
    this.captureState = 'idle'
    this.activeSessionId = null
    this.workerStarted = false
    this.emit({ event: 'done' })
    this.emit({ event: 'exit', code: 0, signal: null })
  }

  start(command: EngineCommand, filePath?: string, opts: EngineStartOptions = {}): void {
    if (command !== 'live') {
      this.emit({
        event: 'spawn-error',
        message: `The "${command}" engine command is not available on Windows.`
      })
      return
    }
    if (this.warmupResult?.ok === false) {
      if (this.child) this.initialize()
      else this.startServe()
      this.emit({
        event: 'spawn-error',
        message:
          'Speech setup failed. Retrying now. Check your connection and try recording again in a moment.'
      })
      return
    }
    if (!this.child || !this.ready) {
      this.emit({
        event: 'spawn-error',
        message:
          'The transcription engine is still starting up (first run downloads the speech model — watch the Dev console for progress). Try again in a moment.'
      })
      return
    }
    if (this.sessionActive) {
      this.emit({
        event: 'spawn-error',
        message: 'The previous recording is still finishing. Try again in a moment.'
      })
      return
    }
    const source = opts.source ?? 'both'
    const channels = [
      source === 'mic' || source === 'both' ? 'mic' : null,
      source === 'system' || source === 'both' ? 'system' : null
    ].filter((c): c is string => c !== null)

    this.sessionActive = true
    this.sessionFailed = false
    this.captureState = 'starting'
    this.activeSessionId = ++this.nextSessionId
    this.workerStarted = false
    this.activeChannels = channels
    this.inputDevice = opts.inputDevice
    this.emit({ event: 'started', command, filePath, binaryPath: 'sherpa-onnx (in-process)' })
    try {
      this.ephemeralAudioDir = opts.audioDir
        ? null
        : mkdtempSync(join(app.getPath('temp'), this.tempPrefix()))
      this.recorder = new WinSessionRecorder(
        opts.audioDir ?? this.ephemeralAudioDir!,
        (channel) => {
          if (opts.audioDir && (channel === 'mic' || channel === 'system')) {
            this.emit({ event: 'status', stage: 'audio_save_failed', channel })
          }
          const label = channel === 'mic' ? 'microphone' : 'system'
          this.emit({
            event: 'error',
            message: `Could not save ${label} audio. Check disk space and permissions. Live transcription will continue.`
          })
        }
      )
    } catch {
      this.emit({
        event: 'error',
        message:
          'Temporary audio is unavailable. Check disk space and permissions. Only the live transcript will be kept.'
      })
    }
    this.broadcast(ENGINE_CAPTURE_CONTROL_CHANNEL, {
      action: 'start',
      sessionId: this.activeSessionId,
      channels,
      ...(this.inputDevice ? { inputDevice: this.inputDevice } : {})
    })
  }

  /** Keep the renderer alive through capture drain, merge and final transcription. */
  stopAndWait(): Promise<boolean> {
    if (!this.sessionActive) return Promise.resolve(true)
    return new Promise((resolve) => {
      const unsubscribe = this.onEvent((event) => {
        if (event.event !== 'exit') return
        unsubscribe()
        resolve(event.code === 0 && !this.sessionFailed)
      })
      this.stop()
    })
  }

  stop(): void {
    if (!this.sessionActive || !this.child || this.activeSessionId === null) return
    if (this.captureState !== 'capturing' && this.captureState !== 'starting') return
    this.captureState = 'draining'
    this.stopCaptureInRenderer(this.activeSessionId)
    this.drainTimer = setTimeout(() => {
      if (this.captureState !== 'draining') return
      this.emit({
        event: 'error',
        message: 'Audio capture did not finish draining in time; finalizing available audio.'
      })
      this.finishAfterCaptureDrain()
    }, CAPTURE_DRAIN_TIMEOUT_MS)
    this.drainTimer.unref()
  }

  private finishAfterCaptureDrain(): void {
    if (!this.sessionActive || this.captureState !== 'draining' || !this.child) return
    if (this.drainTimer) clearTimeout(this.drainTimer)
    this.drainTimer = null
    this.captureState = 'finishing'
    if (this.workerStarted) {
      this.child.postMessage({ t: 'stop', sessionId: this.activeSessionId })
    } else {
      this.handleEngineEvent({ event: 'done' })
      return
    }
    this.workerFinishTimer = setTimeout(() => {
      if (this.sessionActive && this.captureState === 'finishing' && this.child) {
        this.child.kill() // exit handler synthesizes the session end
      }
    }, 15_000)
    this.workerFinishTimer.unref()
  }

  /** Renderer capture frames land here (via ENGINE_AUDIO_CHANNEL). */
  pushAudio(sessionId: number, channel: string, samples: Float32Array): void {
    if (
      !this.sessionActive ||
      !this.child ||
      !this.workerStarted ||
      sessionId !== this.activeSessionId ||
      (this.captureState !== 'capturing' && this.captureState !== 'draining')
    ) {
      return
    }
    this.recorder?.write(channel, samples)
    this.child.postMessage({ t: 'audio', sessionId, channel, samples })
  }

  /** Renderer capture lifecycle acknowledgements and actionable errors. */
  captureStatus(status: EngineCaptureStatus): void {
    if (!status || typeof status.sessionId !== 'number' || typeof status.type !== 'string') return
    if (!this.sessionActive || status.sessionId !== this.activeSessionId) return
    if (status.type === 'ready' && this.captureState === 'starting' && this.child) {
      this.captureState = 'capturing'
      this.workerStarted = true
      this.child.postMessage({
        t: 'start',
        sessionId: status.sessionId,
        channels: this.activeChannels
      })
      return
    }
    if (status.type === 'drained' && this.captureState === 'draining') {
      this.finishAfterCaptureDrain()
      return
    }
    if (status.type === 'reconnecting' || status.type === 'reconnected') {
      if (this.captureState === 'capturing')
        this.emit({
          event: 'status',
          stage: status.type === 'reconnecting' ? 'capture_reconnecting' : 'capture_reconnected'
        })
      return
    }
    if (status.type === 'switch-error') {
      this.emit({ event: 'error', message: `Could not switch microphones: ${status.message}` })
      return
    }
    if (status.type === 'error') {
      this.emit({ event: 'error', message: status.message })
      this.stop()
    }
  }

  setSuspended(suspended: boolean): void {
    if (this.captureState !== 'capturing' || this.activeSessionId === null) return
    this.emit({ event: 'status', stage: suspended ? 'capture_suspended' : 'capture_reconnecting' })
    this.broadcast(ENGINE_CAPTURE_CONTROL_CHANNEL, {
      action: suspended ? 'suspend' : 'resume',
      sessionId: this.activeSessionId
    })
  }

  /** Windows renderer owns microphone capture, so device switches are sent there. */
  setInputDevice(uid: string | null): void {
    this.inputDevice = uid ?? undefined
    if (!this.sessionActive || !this.activeChannels.includes('mic')) return
    this.broadcast(ENGINE_CAPTURE_CONTROL_CHANNEL, {
      action: 'switch-input',
      sessionId: this.activeSessionId,
      ...(this.inputDevice ? { inputDevice: this.inputDevice } : {})
    })
  }

  /** Cancel only this wait; the shared engine keeps warming up for other consumers. */
  preflight(
    onEvent?: (event: WizardPreflightEvent) => void,
    signal?: AbortSignal
  ): Promise<WizardPreflightResult> {
    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        if (onEvent) this.warmupListeners.delete(onEvent)
        this.warmupWaiters.delete(finish)
        signal?.removeEventListener('abort', abort)
      }
      const finish = (result: WizardPreflightResult): void => {
        cleanup()
        resolve(result)
      }
      const abort = (): void => {
        cleanup()
        reject(new ImportCanceledError())
      }
      if (signal?.aborted) {
        abort()
        return
      }
      if (this.warmupResult?.ok === false) {
        if (this.child) this.initialize()
        else this.startServe()
      }
      this.warmupWaiters.add(finish)
      if (onEvent) this.warmupListeners.add(onEvent)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        onEvent?.(this.lastWarmupEvent)
        if (this.warmupResult) finish(this.warmupResult)
      } catch (error) {
        cleanup()
        reject(error)
      }
    })
  }

  private emitWarmup(event: WizardPreflightEvent): void {
    this.lastWarmupEvent = event
    for (const listener of this.warmupListeners) listener(event)
  }

  private finishWarmup(result: WizardPreflightResult, event: WizardPreflightEvent): void {
    this.warmupResult = result
    this.emitWarmup(event)
    for (const resolve of this.warmupWaiters) resolve(result)
    this.warmupWaiters.clear()
  }

  private stopCaptureInRenderer(sessionId: number): void {
    this.broadcast(ENGINE_CAPTURE_CONTROL_CHANNEL, { action: 'stop', sessionId })
  }

  private tempPrefix(): string {
    const profile = createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 16)
    return `doodlenote-asr-${profile}-`
  }

  private deleteTemp(dir: string): void {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      console.warn('[win-audio] Temporary recording cleanup deferred until next launch')
    }
  }

  private removeEphemeralAudio(): void {
    if (!this.ephemeralAudioDir) return
    this.deleteTemp(this.ephemeralAudioDir)
    this.ephemeralAudioDir = null
  }

  dispose(): void {
    this.disposed = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    if (this.drainTimer) clearTimeout(this.drainTimer)
    if (this.workerFinishTimer) clearTimeout(this.workerFinishTimer)
    // Quit mid-recording: chunks stay for next-launch recovery.
    this.recorder?.abort()
    this.recorder = null
    this.removeEphemeralAudio()
    this.child?.kill()
    this.child = null
    this.listeners.clear()
    this.warmupListeners.clear()
    this.warmupWaiters.clear()
  }

  private emit(event: EngineEvent): void {
    if (event.event === 'error') this.sessionFailed = true
    for (const listener of this.listeners) listener(event)
  }
}
