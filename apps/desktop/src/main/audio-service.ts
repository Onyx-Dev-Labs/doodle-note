import { resolveLibraryPath, type LibraryPath } from './library-path'
import { libraryIpc } from './library-ipc'
import { spawn } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { protocol } from 'electron'
import {
  AUDIO_CHANGED_CHANNEL,
  AUDIO_CLEAR_ALL_CHANNEL,
  AUDIO_DELETE_CHANNEL,
  AUDIO_LIST_CHANNEL,
  AUDIO_READ_CHANNEL,
  AUDIO_USAGE_CHANNEL,
  type AudioFileData,
  type AudioPart,
  type AudioUsage
} from '../shared/audio-api'
import type { EngineAudioEvent } from '../shared/engine-events'
import { incompleteWinWav, isWinCheckpointDir, mergeWinSession } from './win-audio-recorder'
import { batchChannelsForPart } from './import-channels'
import { AUDIO_FILES, importedPlaybackFilename, playbackMime } from './import-media'

export { IMPORTABLE_EXTENSIONS } from './import-media'

/** The merged audio file present in a session dir, if any. */
function audioFileIn(dir: string): string | null {
  for (const name of AUDIO_FILES) {
    if (existsSync(join(dir, name))) return name
  }
  return null
}

/** Meeting ids are desktop-minted UUIDs; session dirs are epoch-ms stamps. */
const SAFE_MEETING_ID = /^[A-Za-z0-9-]+$/
const SAFE_SESSION_DIR = /^\d+$/

/**
 * Owns saved meeting audio: userData/audio/<meetingId>/<sessionEpochMs>/audio.m4a.
 *
 * The engine writes crash-safe checkpoint chunks into the session directory
 * while recording and merges them into audio.m4a on a clean stop. This service
 * hands out session directories, records part metadata when the engine reports
 * a merge, recovers orphaned checkpoint directories after a crash (same merge,
 * run via `engine merge-audio`), serves files to the renderer over the
 * doodle-audio:// protocol (with Range support — <audio> seeking needs it),
 * and deletes recordings with their meeting.
 *
 * Everything here is local-only: no path under baseDir is ever synced.
 */
export class AudioService {
  /** Session dir handed to the engine for the active capture, if any. */
  private activeSessionDir: string | null = null

  private get baseDir(): string {
    return resolveLibraryPath(this.baseDirSource)
  }

  constructor(
    private readonly baseDirSource: LibraryPath,
    private readonly engineBinary: string,
    private readonly assertAvailable: () => void = () => {},
    private readonly broadcast: (channel: string, payload: unknown) => void = () => {}
  ) {}

  registerIpc(): void {
    libraryIpc.handle(AUDIO_LIST_CHANNEL, (_event, meetingId: unknown) =>
      this.list(String(meetingId ?? ''))
    )
    libraryIpc.handle(AUDIO_READ_CHANNEL, (_event, url: unknown, offset: unknown) =>
      this.readPart(String(url ?? ''), offset)
    )
    libraryIpc.handle(AUDIO_DELETE_CHANNEL, (_event, meetingId: unknown) =>
      this.deleteFor(String(meetingId ?? ''))
    )
    libraryIpc.handle(AUDIO_CLEAR_ALL_CHANNEL, () => this.clearAll())
    libraryIpc.handle(AUDIO_USAGE_CHANNEL, () => this.usage())
  }

  /** Bound each IPC copy, including multi-hour WAVs. Omitted offsets keep
   * compatibility with existing callers that request the entire part. */
  async readPart(url: string, offset?: unknown): Promise<AudioFileData | null> {
    const resolved = this.resolvePartUrl(url)
    if (
      !resolved ||
      (offset !== undefined &&
        (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0))
    )
      return null
    try {
      const file = await open(resolved.path, 'r')
      try {
        const totalBytes = (await file.stat()).size
        if (offset === undefined)
          return { bytes: await file.readFile(), totalBytes, mime: resolved.mime }
        if (offset >= totalBytes) return null
        const buffer = Buffer.alloc(Math.min(4 * 1024 * 1024, totalBytes - offset))
        const { bytesRead } = await file.read(buffer, 0, buffer.length, offset)
        return bytesRead
          ? { bytes: buffer.subarray(0, bytesRead), totalBytes, mime: resolved.mime }
          : null
      } finally {
        await file.close()
      }
    } catch {
      return null
    }
  }

  /** Validate a doodle-audio:// part URL; null unless it maps to a real file. */
  private resolvePartUrl(raw: string): { path: string; mime: string } | null {
    this.assertAvailable()
    let url: URL
    try {
      url = new URL(raw)
    } catch {
      return null
    }
    if (url.protocol !== 'doodle-audio:') return null
    const meetingId = url.host
    const [, session, file] = url.pathname.split('/')
    if (
      !SAFE_MEETING_ID.test(meetingId) ||
      !SAFE_SESSION_DIR.test(session ?? '') ||
      !file ||
      !(AUDIO_FILES as readonly string[]).includes(file)
    ) {
      return null
    }
    const path = join(this.baseDir, meetingId, session as string, file)
    if (!existsSync(path)) return null
    return { path, mime: playbackMime(file) }
  }

  /** Call after app ready (protocol.handle requires it). */
  registerProtocol(): void {
    protocol.handle('doodle-audio', (request) => {
      this.assertAvailable()
      const respond = (response: Response): Response => {
        if (process.env.DOODLE_AUDIO_DEBUG) {
          console.log(
            `[doodle-audio] ${request.method} ${request.url} range=${request.headers.get('range')} -> ` +
              `${response.status} cr=${response.headers.get('content-range')} cl=${response.headers.get('content-length')}`
          )
        }
        return response
      }
      // doodle-audio://<meetingId>/<sessionEpochMs>/<supported playback file>
      const url = new URL(request.url)
      const meetingId = url.host
      const [, session, file] = url.pathname.split('/')
      if (
        !SAFE_MEETING_ID.test(meetingId) ||
        !SAFE_SESSION_DIR.test(session ?? '') ||
        !file ||
        !(AUDIO_FILES as readonly string[]).includes(file)
      ) {
        return respond(new Response('bad audio path', { status: 400 }))
      }
      const path = join(this.baseDir, meetingId, session as string, file)
      if (!existsSync(path)) {
        return respond(new Response('not found', { status: 404 }))
      }

      // Always a 200 with the FULL file, never 206/Range — twice burned:
      //  1. Readable.toWeb streams close early under GC (random mid-play
      //     PIPELINE_ERROR_READ);
      //  2. Correct 206 slices get spliced wrong by protocol.handle's media
      //     glue — Chromium reads 64KiB of the first response, re-requests
      //     from 65536, and the demuxer dies at the boundary (~3.6s in).
      // Without Accept-Ranges Chromium buffers the whole (local, small)
      // resource up front and every seek is served from its own cache.
      let body: Buffer
      try {
        body = readFileSync(path)
      } catch {
        return respond(new Response('read failed', { status: 500 }))
      }
      return respond(
        new Response(body as unknown as BodyInit, {
          headers: {
            'Content-Type': playbackMime(file),
            'Content-Length': String(body.length)
          }
        })
      )
    })
  }

  /**
   * A fresh session directory for a live capture into this meeting; the
   * engine creates it (and its checkpoints/) on first write.
   */
  beginSession(meetingId: string): string | null {
    this.assertAvailable()
    if (!SAFE_MEETING_ID.test(meetingId)) return null
    const dir = join(this.baseDir, meetingId, String(Date.now()))
    this.activeSessionDir = dir
    return dir
  }

  /**
   * The engine merged the active session's audio — persist the part metadata
   * next to the file so list() can report timing without probing the audio.
   */
  onAudioSaved(event: EngineAudioEvent): void {
    this.assertAvailable()
    const dir = this.activeSessionDir
    this.activeSessionDir = null
    if (!dir || audioFileIn(dir) === null) return
    this.writePartMeta(dir, event.startEpochMs ?? 0, event.durationMs)
  }

  list(meetingId: string): AudioPart[] {
    this.assertAvailable()
    if (!SAFE_MEETING_ID.test(meetingId)) return []
    const meetingDir = join(this.baseDir, meetingId)
    let sessions: string[]
    try {
      sessions = readdirSync(meetingDir).filter((name) => SAFE_SESSION_DIR.test(name))
    } catch {
      return []
    }
    const parts: AudioPart[] = []
    for (const session of sessions.sort()) {
      const dir = join(meetingDir, session)
      const file = audioFileIn(dir)
      if (file === null) continue
      let startEpochMs = Number(session)
      let durationMs = 0
      try {
        const meta = JSON.parse(readFileSync(join(dir, 'part.json'), 'utf8')) as {
          startEpochMs?: number
          durationMs?: number
        }
        // The engine's epoch (first captured frame) beats the dir stamp
        // (session start request) — it's what transcript times align to.
        if (typeof meta.startEpochMs === 'number' && meta.startEpochMs > 0) {
          startEpochMs = meta.startEpochMs
        }
        if (typeof meta.durationMs === 'number') durationMs = meta.durationMs
      } catch {
        // part.json is best-effort; the dir stamp is close enough to seek by.
      }
      parts.push({
        url: `doodle-audio://${meetingId}/${session}/${file}`,
        startEpochMs,
        durationMs
      })
    }
    return parts
  }

  /**
   * Register an imported recording as a meeting's playback part: copied
   * (never moved — it's the user's file) into a fresh session dir. Returns
   * false when the extension isn't importable.
   */
  addImportedPart(meetingId: string, sourcePath: string, durationMs: number): boolean {
    this.assertAvailable()
    if (!SAFE_MEETING_ID.test(meetingId)) return false
    const filename = importedPlaybackFilename(sourcePath)
    if (filename === null) return false
    const epoch = Date.now()
    const dir = join(this.baseDir, meetingId, String(epoch))
    try {
      mkdirSync(dir, { recursive: true })
      copyFileSync(sourcePath, join(dir, filename))
      this.writePartMeta(dir, epoch, durationMs, 'mixed')
      return true
    } catch (err) {
      console.error('[audio] failed to store imported audio:', err)
      rmSync(dir, { recursive: true, force: true })
      return false
    }
  }

  /** Parts with filesystem paths — for re-transcription, not the renderer. */
  listPaths(
    meetingId: string
  ): Array<{ path: string; startEpochMs: number; channels: 'mixed' | 'split' }> {
    return this.list(meetingId).map((part) => {
      const url = new URL(part.url)
      const [, session, file] = url.pathname.split('/')
      return {
        path: join(this.baseDir, url.host, session as string, file as string),
        startEpochMs: part.startEpochMs,
        channels: batchChannelsForPart(join(this.baseDir, url.host, session as string))
      }
    })
  }

  deleteFor(meetingId: string): void {
    this.assertAvailable()
    if (!SAFE_MEETING_ID.test(meetingId)) return
    rmSync(join(this.baseDir, meetingId), { recursive: true, force: true })
  }

  clearAll(): void {
    this.assertAvailable()
    rmSync(this.baseDir, { recursive: true, force: true })
  }

  usage(): AudioUsage {
    this.assertAvailable()
    let totalBytes = 0
    let meetingCount = 0
    let meetings: string[]
    try {
      meetings = readdirSync(this.baseDir)
    } catch {
      return { totalBytes: 0, meetingCount: 0 }
    }
    for (const meeting of meetings) {
      const parts = this.list(meeting)
      if (parts.length === 0) continue
      meetingCount += 1
      for (const session of readdirSync(join(this.baseDir, meeting))) {
        const file = audioFileIn(join(this.baseDir, meeting, session))
        if (file === null) continue // orphan — counted by recovery, not usage
        try {
          totalBytes += statSync(join(this.baseDir, meeting, session, file)).size
        } catch {
          // vanished between scan and stat
        }
      }
    }
    return { totalBytes, meetingCount }
  }

  /**
   * Post-crash recovery: any session directory still holding checkpoints but
   * no merged audio.m4a belongs to a session that never finished. Run the
   * engine's merge on each — the same code path a clean stop uses. Sequential
   * and off the critical launch path; failures leave the checkpoints in place
   * for the next launch to retry.
   */
  async recoverOrphans(): Promise<void> {
    this.assertAvailable()
    const baseDir = this.baseDir
    const orphans: Array<{ dir: string; meetingId: string }> = []
    let meetings: string[]
    try {
      meetings = readdirSync(baseDir)
    } catch {
      return // no audio dir yet
    }
    for (const meeting of meetings) {
      if (!SAFE_MEETING_ID.test(meeting)) continue
      let sessions: string[]
      try {
        sessions = readdirSync(join(baseDir, meeting))
      } catch {
        continue
      }
      for (const session of sessions) {
        if (!SAFE_SESSION_DIR.test(session)) continue
        const dir = join(baseDir, meeting, session)
        // The delayed startup scan can run after the user begins recording.
        // Its open checkpoints belong to the live host, not crash recovery.
        if (dir === this.activeSessionDir) continue
        const checkpoints = join(dir, 'checkpoints')
        const file = audioFileIn(dir)
        if (file) {
          if (file !== 'audio.wav' || !isWinCheckpointDir(checkpoints)) continue
          try {
            if (incompleteWinWav(join(dir, file))) orphans.push({ dir, meetingId: meeting })
          } catch {
            // The file may be locked. Never replace audio we cannot inspect.
          }
          continue
        }
        let chunkCount = 0
        try {
          chunkCount = readdirSync(checkpoints).length
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue
        }
        if (chunkCount === 0) {
          // No merged audio and no chunk data: a session that never captured
          // a frame (permissions denied, instant stop). Just tidy up —
          // leaving it would re-attempt "recovery" on every launch.
          rmSync(dir, { recursive: true, force: true })
          continue
        }
        orphans.push({ dir, meetingId: meeting })
      }
    }
    for (const { dir, meetingId } of orphans) {
      this.assertAvailable()
      if (this.baseDir !== baseDir) return
      if (dir === this.activeSessionDir) continue
      console.log('[audio] recovering crashed session:', dir)
      // Windows sessions checkpoint raw PCM (merged in-process); macOS
      // sessions checkpoint CAF (merged by the Swift engine binary).
      const saved = isWinCheckpointDir(join(dir, 'checkpoints'))
        ? await mergeWinSession(dir).catch(() => null)
        : existsSync(this.engineBinary)
          ? await this.mergeWithEngine(dir)
          : null
      if (saved) {
        // Startup runs inside libraryActivity, so relocation waits for recovery.
        // Still fail closed if storage disappears or the owner changes mid-merge.
        this.assertAvailable()
        if (this.baseDir !== baseDir) return
        if (audioFileIn(dir) === null) continue
        if (!this.writePartMeta(dir, saved.startEpochMs ?? 0, saved.durationMs)) continue
        this.broadcast(AUDIO_CHANGED_CHANNEL, { meetingId })
        console.log('[audio] recovered', `${Math.round(saved.durationMs / 1000)}s`, 'of audio')
      }
    }
  }

  /** Run `engine merge-audio --dir <dir>` and parse its audio event. */
  private mergeWithEngine(
    dir: string
  ): Promise<{ durationMs: number; startEpochMs?: number } | null> {
    return new Promise((resolve) => {
      let child: ReturnType<typeof spawn>
      try {
        child = spawn(this.engineBinary, ['merge-audio', '--dir', dir], {
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch {
        resolve(null)
        return
      }
      let out = ''
      let settled = false
      const finish = (result: EngineAudioEvent | null): void => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        resolve(result)
      }
      // Merges run at disk speed; even hours-long sessions finish well inside this.
      const timeout = setTimeout(() => {
        child.kill('SIGKILL')
        finish(null)
      }, 120_000)
      child.stdout?.setEncoding('utf8')
      child.stdout?.on('data', (chunk: string) => {
        out += chunk
      })
      child.stderr?.setEncoding('utf8')
      child.stderr?.on('data', (chunk: string) => {
        const line = chunk.trim()
        if (line.length > 0) console.error(`[audio recover] ${line}`)
      })
      child.on('error', () => finish(null))
      child.on('close', () => {
        for (const line of out.split('\n')) {
          try {
            const parsed = JSON.parse(line) as EngineAudioEvent
            if (parsed.event === 'audio' && typeof parsed.durationMs === 'number') {
              finish(parsed)
              return
            }
          } catch {
            // not the audio line
          }
        }
        finish(null)
      })
    })
  }

  private writePartMeta(
    dir: string,
    startEpochMs: number,
    durationMs: number,
    channels: 'mixed' | 'split' = 'split'
  ): boolean {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'part.json'), JSON.stringify({ startEpochMs, durationMs, channels }))
      return true
    } catch (err) {
      console.error('[audio] failed to write part metadata:', err)
      if (channels === 'mixed') throw err
      return false
    }
  }
}
