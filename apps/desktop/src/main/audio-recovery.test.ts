import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { WinSessionRecorder } from './win-audio-recorder'

// Recovery only needs the filesystem. Keep Electron IPC out of host Node.
const require = createRequire(import.meta.url)
const loader = require('node:module') as { _load: (id: string, ...args: unknown[]) => unknown }
const load = loader._load
loader._load = (id, ...args) => (id === 'electron' ? {} : load(id, ...args))
const { AudioService } = require('./audio-service') as typeof import('./audio-service')
loader._load = load

test('startup recovery leaves active capture alone while recovering a crashed session', async () => {
  const root = mkdtempSync(join(tmpdir(), 'audio-recovery-test-'))
  const service = new AudioService(root, '')
  const activeDir = service.beginSession('active-meeting')!
  const active = new WinSessionRecorder(activeDir)
  const orphanDir = join(root, 'crashed-meeting', '1000')
  const orphan = new WinSessionRecorder(orphanDir)
  try {
    active.write('mic', new Float32Array(16000).fill(0.2))
    orphan.write('mic', new Float32Array(16000).fill(0.1))
    orphan.abort()
    await service.recoverOrphans()
    assert.equal(existsSync(join(activeDir, 'audio.wav')), false)
    assert.equal(existsSync(join(activeDir, 'checkpoints', 'mic-000001.f32')), true)
    assert.equal(service.list('crashed-meeting').length, 1)
    active.write('mic', new Float32Array(16000).fill(0.3))
    const saved = await active.finish()
    assert.equal(saved?.durationMs, 2000)
  } finally {
    active.abort()
    orphan.abort()
    rmSync(root, { recursive: true, force: true })
  }
})

test('startup repairs a legacy truncated WAV from checkpoints and restores duration', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'audio-repair-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'meeting', '1000')
  const recorder = new WinSessionRecorder(dir)
  recorder.write('mic', new Float32Array(160000).fill(0.4))
  recorder.abort()
  const path = join(dir, 'audio.wav')
  const broken = Buffer.alloc(131116)
  broken.write('RIFF')
  broken.writeUInt32LE(320036, 4)
  broken.write('WAVE', 8)
  broken.writeUInt32LE(320000, 40)
  writeFileSync(path, broken)
  const service = new AudioService(root, '')
  await service.recoverOrphans()
  assert.equal(service.list('meeting')[0]?.durationMs, 10000)
  const wav = readFileSync(path)
  assert.equal(wav.length, 320044)
  assert.equal(wav.readInt16LE(320042), 13107)
  assert.equal(existsSync(join(dir, 'checkpoints')), false)
  await service.recoverOrphans()
  assert.deepEqual(readFileSync(path), wav)
})

test('startup never replaces a longer playable fragment with fewer recovered samples', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'audio-short-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'meeting', '1000')
  const recorder = new WinSessionRecorder(dir)
  recorder.write('mic', new Float32Array(16000))
  recorder.abort()
  const path = join(dir, 'audio.wav')
  const fragment = Buffer.alloc(131116)
  fragment.write('RIFF')
  fragment.writeUInt32LE(320036, 4)
  fragment.write('WAVE', 8)
  writeFileSync(path, fragment)
  await new AudioService(root, '').recoverOrphans()
  assert.equal(readFileSync(path).length, 131116)
  assert.ok(existsSync(join(dir, 'checkpoints', 'mic-000001.f32')))
})

test('large WAV playback reads bounded slices and rejects invalid offsets', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'audio-play-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const service = new AudioService(root, '')
  const dir = service.beginSession('large')!
  const recorder = new WinSessionRecorder(dir)
  recorder.write('mic', new Float32Array(16000))
  await recorder.finish()
  const part = service.list('large')[0]!
  const first = await service.readPart(part.url, 0)
  assert.equal(first?.totalBytes, 32044)
  assert.equal((await service.readPart(part.url, 32040))?.bytes.length, 4)
  assert.equal(await service.readPart(part.url, -1), null)
  assert.equal(await service.readPart(part.url, 32044), null)
})
