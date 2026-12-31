import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

export const WINDOWS_WHISPER_MODEL = 'sherpa-onnx-whisper-tiny.en'
const MODEL_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${WINDOWS_WHISPER_MODEL}.tar.bz2`
const ARCHIVE_SHA256 = '2bd6cf965c8bb3e068ef9fa2191387ee63a9dfa2a4e37582a8109641c20005dd'

export const WINDOWS_WHISPER_FILES = {
  'tiny.en-decoder.int8.onnx': 89_853_865,
  'tiny.en-encoder.int8.onnx': 12_937_772,
  'tiny.en-tokens.txt': 835_554
} as const

export function modelFilesMatch(
  dir: string,
  expected: Readonly<Record<string, number>> = WINDOWS_WHISPER_FILES
): boolean {
  return Object.entries(expected).every(([name, size]) => {
    try {
      const info = statSync(join(dir, name))
      return info.isFile() && info.size === size
    } catch {
      return false
    }
  })
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Keep partial bytes on disconnect, and never append a mismatched range. */
export async function downloadResumable(
  url: string,
  path: string,
  onProgress: (progress: number) => void,
  request: typeof fetch = fetch
): Promise<void> {
  const existing = existsSync(path) ? statSync(path).size : 0
  const abort = new AbortController()
  const timer = setTimeout(
    () => abort.abort(new Error('Speech model download stalled. Please retry.')),
    60_000
  )
  try {
    const headers: Record<string, string> = { 'Accept-Encoding': 'identity' }
    if (existing) headers.Range = `bytes=${existing}-`
    const response = await request(url, { headers, signal: abort.signal })
    if (response.status === 416 && existing) return // a complete archive is still verified below
    if ((response.status !== 200 && response.status !== 206) || !response.body) {
      throw new Error(`Model download failed (HTTP ${response.status}).`)
    }
    const resumed = response.status === 206
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '')
    if (
      resumed &&
      (!range ||
        Number(range[1]) !== existing ||
        Number(range[2]) + 1 !== Number(range[3]) ||
        Number(range[3]) <= existing)
    ) {
      throw new Error('The model server returned an invalid download range.')
    }
    const total = Number(resumed ? range?.[3] : response.headers.get('content-length'))
    let received = resumed ? existing : 0
    let lastPercent = -1
    const reader = response.body.getReader()
    async function* chunks(): AsyncGenerator<Uint8Array> {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        timer.refresh()
        received += value.length
        const percent = Math.floor((100 * received) / total)
        if (total > 0 && percent > lastPercent) {
          lastPercent = percent
          onProgress(Math.min(1, received / total))
        }
        yield value
      }
    }
    await pipeline(chunks(), createWriteStream(path, { flags: resumed ? 'a' : 'w' }), {
      signal: abort.signal
    })
    if (total && received !== total)
      throw new Error('Incomplete speech model download. Please retry.')
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

function extract(archive: string, destination: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const binary =
      process.platform === 'win32' && process.env.SystemRoot
        ? join(process.env.SystemRoot, 'System32', 'tar.exe')
        : 'tar'
    const tar = spawn(binary, ['-xjf', archive, '-C', destination], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 180_000
    })
    tar.on('error', reject)
    tar.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error('The speech model could not be unpacked.'))
    )
  })
}

interface PinnedModel {
  name: string
  url: string
  sha256: string
  files: Readonly<Record<string, number>>
  /** Files in the extracted directory that are not needed and not worth keeping. */
  discard?: readonly string[]
}

/**
 * Download, verify against a pinned digest, extract into a private staging
 * directory, check every file's size, and only then move it into place.
 */
async function ensurePinnedModel(
  model: PinnedModel,
  modelsDir: string,
  onProgress: (progress: number) => void
): Promise<string> {
  const target = join(modelsDir, model.name)
  if (modelFilesMatch(target, model.files)) return target

  mkdirSync(modelsDir, { recursive: true })
  const partial = join(modelsDir, `${model.name}.tar.bz2.partial`)
  // A previous run may have finished downloading before extraction was interrupted.
  if (!existsSync(partial) || (await sha256(partial)) !== model.sha256) {
    const resuming = existsSync(partial)
    await downloadResumable(model.url, partial, onProgress)
    if ((await sha256(partial)) !== model.sha256) {
      rmSync(partial, { force: true })
      if (resuming) await downloadResumable(model.url, partial, onProgress)
      if (!resuming || (await sha256(partial)) !== model.sha256) {
        rmSync(partial, { force: true })
        throw new Error('The downloaded speech model failed verification. Please try again.')
      }
    }
  }

  const staging = join(modelsDir, `.${model.name}-${randomUUID()}`)
  mkdirSync(staging, { recursive: true })
  try {
    await extract(partial, staging)
    const extracted = join(staging, model.name)
    if (!modelFilesMatch(extracted, model.files)) {
      throw new Error('The speech model is incomplete. Please try again.')
    }
    for (const name of model.discard ?? []) rmSync(join(extracted, name), { force: true })
    rmSync(target, { recursive: true, force: true })
    renameSync(extracted, target)
    rmSync(partial, { force: true })
    return target
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

/** Download, verify, and atomically install the int8 English final-pass model. */
export function ensureWindowsWhisperModel(
  modelsDir: string,
  onProgress: (progress: number) => void
): Promise<string> {
  return ensurePinnedModel(
    {
      name: WINDOWS_WHISPER_MODEL,
      url: MODEL_URL,
      sha256: ARCHIVE_SHA256,
      files: WINDOWS_WHISPER_FILES,
      discard: ['tiny.en-decoder.onnx', 'tiny.en-encoder.onnx']
    },
    modelsDir,
    onProgress
  )
}

export const WINDOWS_LIVE_MODEL = 'sherpa-onnx-streaming-zipformer-en-2023-06-26'
const LIVE_MODEL_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${WINDOWS_LIVE_MODEL}.tar.bz2`
const LIVE_ARCHIVE_SHA256 = '639e25b578e9e997131402199419c13a941f8e4e198e2da1ce57dbf5cf401282'

export const WINDOWS_LIVE_FILES = {
  'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx': 70_108_816,
  'decoder-epoch-99-avg-1-chunk-16-left-128.onnx': 2_093_080,
  'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx': 259_416,
  'tokens.txt': 5_048
} as const

/** Download, verify, and atomically install the streaming (live) transcription model. */
export function ensureWindowsLiveModel(
  modelsDir: string,
  onProgress: (progress: number) => void
): Promise<string> {
  return ensurePinnedModel(
    {
      name: WINDOWS_LIVE_MODEL,
      url: LIVE_MODEL_URL,
      sha256: LIVE_ARCHIVE_SHA256,
      files: WINDOWS_LIVE_FILES,
      // Unused variants and sample audio; the recognizer loads only the files above.
      discard: [
        'encoder-epoch-99-avg-1-chunk-16-left-128.onnx',
        'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx',
        'joiner-epoch-99-avg-1-chunk-16-left-128.onnx'
      ]
    },
    modelsDir,
    onProgress
  )
}
