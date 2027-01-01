import { open } from 'node:fs/promises'
import type { EngineChannel } from '../shared/engine-events'
import { WINDOWS_ASR_SAMPLE_RATE as rate } from './engine-win-finalize'

interface RecordingFormat {
  frames: number
  channels: EngineChannel[]
}

/** Fast path only for the canonical 44-byte 16 kHz WAV written by WinSessionRecorder.
 * Other containers and WAV layouts still go through Chromium. */
export async function readRecordingFormat(path: string): Promise<RecordingFormat | null> {
  const file = await open(path, 'r')
  try {
    const header = Buffer.alloc(44)
    if (
      (await file.read(header, 0, 44, 0)).bytesRead !== 44 ||
      header.toString('ascii', 0, 4) !== 'RIFF' ||
      header.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
      header.readUInt32LE(16) !== 16 ||
      header.readUInt16LE(20) !== 1 ||
      header.readUInt32LE(24) !== rate ||
      header.readUInt16LE(34) !== 16 ||
      header.toString('ascii', 36, 40) !== 'data'
    )
      return null
    const count = header.readUInt16LE(22)
    const bytes = header.readUInt32LE(40)
    if (
      (count !== 1 && count !== 2) ||
      header.readUInt16LE(32) !== 2 * count ||
      header.readUInt32LE(28) !== rate * 2 * count ||
      !bytes ||
      bytes % (2 * count) !== 0 ||
      header.readUInt32LE(4) !== bytes + 36 ||
      (await file.stat()).size !== bytes + 44
    )
      return null
    return { frames: bytes / (2 * count), channels: count === 1 ? ['mic'] : ['mic', 'system'] }
  } finally {
    await file.close()
  }
}

/** Each yielded view is valid until the next iteration. Wait for the worker's
 * acknowledgment before reusing the same buffer for the next channel or block. */
export async function* streamRecording(
  path: string,
  format: RecordingFormat
): AsyncGenerator<{ channel: EngineChannel; samples: Float32Array }> {
  const file = await open(path, 'r')
  const stride = format.channels.length * 2
  const block = Buffer.allocUnsafe(2 * rate * stride)
  const pcm = new Float32Array(2 * rate)
  try {
    for (let frame = 0; frame < format.frames; frame += 2 * rate) {
      const frames = Math.min(2 * rate, format.frames - frame)
      let offset = 0
      while (offset < frames * stride) {
        const { bytesRead } = await file.read(
          block,
          offset,
          frames * stride - offset,
          44 + frame * stride + offset
        )
        if (!bytesRead) throw new Error('Recording ended before all samples were read.')
        offset += bytesRead
      }
      for (const [index, channel] of format.channels.entries()) {
        const samples = frames === pcm.length ? pcm : pcm.subarray(0, frames)
        for (let n = 0; n < frames; n++)
          samples[n] = block.readInt16LE(n * stride + index * 2) / 32768
        yield { channel, samples }
      }
    }
  } finally {
    await file.close()
  }
}

/** A hard cut can split the last word or digit. Look back at most three
 * seconds for 160 ms of quiet, leaving some padding on either side. */
function whisperBoundary(samples: Float32Array): number {
  const pause = Math.round(rate * 0.16)
  const earliest = Math.max(samples.length - 3 * rate, Math.ceil(samples.length / 2))
  let quiet = 0
  for (let i = samples.length - 1; i >= earliest; i--) {
    quiet = Math.abs(samples[i]!) < 0.005 ? quiet + 1 : 0
    if (quiet === pause) {
      return i + pause === samples.length ? samples.length : i + Math.floor(pause / 2)
    }
  }
  return samples.length
}

/** Sherpa consumes each window synchronously. Retain only the unfinished tail. */
export class WhisperWindows {
  private readonly buffer: Float32Array
  private used = 0
  samples = 0
  constructor(
    private readonly decode: (samples: Float32Array) => void,
    size = 25 * rate
  ) {
    if (!Number.isInteger(size) || size <= 0) throw new Error('Invalid Whisper window size')
    this.buffer = new Float32Array(size)
  }
  push(input: Float32Array): void {
    this.samples += input.length
    for (let start = 0; start < input.length;) {
      const n = Math.min(this.buffer.length - this.used, input.length - start)
      this.buffer.set(input.subarray(start, start + n), this.used)
      this.used += n
      start += n
      if (this.used === this.buffer.length) {
        const end = whisperBoundary(this.buffer)
        this.decode(this.buffer.subarray(0, end))
        this.buffer.copyWithin(0, end)
        this.used -= end
      }
    }
  }
  finish(): void {
    if (this.used) this.decode(this.buffer.subarray(0, this.used))
    this.used = 0
  }
}
