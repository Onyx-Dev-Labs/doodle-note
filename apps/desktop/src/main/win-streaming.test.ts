import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync, truncateSync, readFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WinSessionRecorder } from './win-audio-recorder'
import { readRecordingFormat, streamRecording, WhisperWindows } from './win-streaming'

test('decode a full window as soon as it arrives and keep the last partial window exactly once', () => {
  const windows: number[][] = []
  const audio = new WhisperWindows((samples) => windows.push([...samples]), 4)
  audio.push(Float32Array.of(1, 2, 3))
  audio.push(Float32Array.of(4, 5, 6, 7, 8, 9))
  assert.deepEqual(windows, [
    [1, 2, 3, 4],
    [5, 6, 7, 8]
  ])
  audio.finish()
  audio.finish()
  assert.deepEqual(windows.at(-1), [9])
  assert.equal(windows.length, 3)
  assert.equal(audio.samples, 9)
})

test('saved split PCM is read in bounded blocks with channel order and final samples intact', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'doodle-pcm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rec = new WinSessionRecorder(dir)
  rec.write('system', new Float32Array(64001).fill(-0.5))
  await rec.finish()
  const file = join(dir, 'audio.wav')
  const format = await readRecordingFormat(file)
  assert.ok(format)
  assert.equal(format.frames, 64001)
  const frames = { mic: 0, system: 0 }
  const buffers = new Set<ArrayBufferLike>()
  for await (const { channel, samples } of streamRecording(file, format)) {
    buffers.add(samples.buffer)
    assert.ok(samples.length <= 32000)
    assert.equal(samples.at(-1), channel === 'mic' ? 0 : -16383 / 32768)
    frames[channel] += samples.length
  }
  assert.deepEqual(frames, { mic: 64001, system: 64001 })
  assert.equal(buffers.size, 1, 'reuse the acknowledged PCM buffer across channels and blocks')
  truncateSync(file, 512)
  await assert.rejects(async () => {
    for await (const block of streamRecording(file, format)) assert.ok(block)
  })
  writeFileSync(file, 'not a WAV')
  assert.equal(await readRecordingFormat(file), null)
})

// Opt in because extending the fixture may reserve 660 MiB on some filesystems.
if (process.env.DOODLE_LONG_AUDIO_TEST === '1') {
  test('three-hour split recording streams past 512 MiB with both channel endings intact', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'doodle-long-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const rec = new WinSessionRecorder(dir)
    rec.write('system', Float32Array.of(0))
    await rec.finish()
    const path = join(dir, 'audio.wav')
    const frames = 3 * 3600 * 16000 + 17
    const header = readFileSync(path).subarray(0, 44)
    header.writeUInt32LE(frames * 4 + 36, 4)
    header.writeUInt32LE(frames * 4, 40)
    const file = await open(path, 'w')
    try {
      await file.write(header)
      await file.write(Buffer.from([0, 64, 0, 32]), 0, 4, 44 + frames * 4 - 4)
    } finally {
      await file.close()
    }
    const format = await readRecordingFormat(path)
    assert.ok(format)
    const baseline = process.memoryUsage().rss
    let peak = baseline
    const counts = { mic: 0, system: 0 }
    const last = { mic: 0, system: 0 }
    const channels = { mic: windowFor('mic'), system: windowFor('system') }
    function windowFor(channel: 'mic' | 'system'): WhisperWindows {
      return new WhisperWindows((samples) => {
        assert.ok(samples.length <= 25 * 16000)
        counts[channel]++
        last[channel] = samples.at(-1)!
      })
    }
    for await (const { channel, samples } of streamRecording(path, format)) {
      channels[channel].push(samples)
      peak = Math.max(peak, process.memoryUsage().rss)
    }
    for (const channel of Object.values(channels)) {
      channel.finish()
      assert.equal(channel.samples, frames)
    }
    t.diagnostic(
      `PCM reader and windowing peak RSS growth: ${((peak - baseline) / 1048576).toFixed(1)} MiB`
    )
    assert.deepEqual(counts, { mic: 433, system: 433 })
    assert.deepEqual(last, { mic: 0.5, system: 0.25 })
  })
}
