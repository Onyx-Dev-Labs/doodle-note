import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { EngineEvent } from '../shared/engine-events'

class Worker extends EventEmitter {
  messages: { t: string }[] = []
  postMessage(data: { t: string }): void {
    this.messages.push(data)
  }
  kill(): void {
    this.emit('exit')
  }
  send(event: object): void {
    this.emit('message', { t: 'event', event })
  }
}
let worker: Worker
let profile: string
const require = createRequire(import.meta.url)
const loader = require('node:module') as { _load: (id: string, ...args: unknown[]) => unknown }
const load = loader._load
loader._load = (id, ...args) =>
  id === 'electron'
    ? {
        app: { getPath: () => profile },
        utilityProcess: { fork: () => (worker = new Worker()) }
      }
    : load(id, ...args)
const { WinEngineHost } = require('./engine-host-win') as typeof import('./engine-host-win')
loader._load = load

function setup(t: TestContext): {
  host: InstanceType<typeof WinEngineHost>
  events: EngineEvent[]
  dir: string
  start: () => void
  stop: () => Promise<void>
} {
  profile = mkdtempSync(join(tmpdir(), 'recording-safety-'))
  const host = new WinEngineHost(() => {})
  const events: EngineEvent[] = []
  const terminal = new EventEmitter()
  host.onEvent((event) => {
    events.push(event)
    if (event.event === 'exit') terminal.emit('exit')
  })
  host.startServe()
  t.after(() => {
    host.dispose()
    rmSync(profile, { recursive: true, force: true })
  })
  const dir = join(profile, 'session')
  function start(): void {
    worker.send({ event: 'status', stage: 'serve_ready' })
    host.start('live', undefined, { audioDir: dir })
    host.captureStatus({ type: 'ready', sessionId: 1 })
  }
  async function stop(): Promise<void> {
    const end = once(terminal, 'exit')
    host.stop()
    host.captureStatus({ type: 'drained', sessionId: 1 })
    worker.send({ event: 'done' })
    await end
  }
  return { host, events, dir, start, stop }
}

test('failed model setup retries once for concurrent waiters and clears stale failure', async (t) => {
  const { host } = setup(t)
  const first = host.preflight()
  worker.send({ event: 'error', message: 'offline' })
  assert.equal((await first).ok, false)
  const retry = Promise.all([host.preflight(), host.preflight()])
  assert.equal(worker.messages.filter((m) => m.t === 'init').length, 2)
  worker.send({ event: 'status', stage: 'serve_ready' })
  assert.ok((await retry).every((r) => r.ok))
  assert.equal((await host.preflight()).ok, true)
})

test('disk failure warns during capture, keeps live transcription and skips partial refinement', async (t) => {
  const { host, start, stop, events, dir } = setup(t)
  start()
  host.pushAudio(1, 'mic', new Float32Array(16000))
  mkdirSync(join(dir, 'checkpoints', 'system-000001.f32'))
  host.pushAudio(1, 'system', new Float32Array(16000))
  assert.ok(events.some((e) => e.event === 'error' && /system/i.test(e.message)))
  assert.ok(
    events.some(
      (e) => e.event === 'status' && e.stage === 'audio_save_failed' && e.channel === 'system'
    )
  )
  assert.equal(worker.messages.filter((m) => m.t === 'audio').length, 2)
  rmSync(join(dir, 'checkpoints', 'system-000001.f32'), { recursive: true })
  host.setFinalRefiner(async () => ({ segments: [], audioSeconds: 1 }))
  await stop()
  assert.ok(events.some((e) => e.event === 'audio'))
  assert.ok(!events.some((e) => e.event === 'status' && e.stage === 'refining_transcript'))
})

test('failed publication gives recovery guidance and keeps checkpoints', async (t) => {
  const { host, start, stop, events, dir } = setup(t)
  start()
  host.pushAudio(1, 'mic', new Float32Array(16000))
  mkdirSync(join(dir, 'audio.wav'))
  await stop()
  assert.ok(events.some((e) => e.event === 'error' && /restart|reopen/i.test(e.message)))
  assert.ok(existsSync(join(dir, 'checkpoints', 'mic-000001.f32')))
  assert.ok(!events.some((e) => e.event === 'audio'))
})

test('abandoned temporary audio is removed on profile startup without touching saved recordings', (t) => {
  const { host, dir } = setup(t)
  const id = createHash('sha256').update(profile).digest('hex').slice(0, 16)
  const abandoned = join(profile, 'doodlenote-asr-' + id + '-abc123')
  mkdirSync(abandoned, { recursive: true })
  writeFileSync(join(abandoned, 'audio.wav'), 'private')
  mkdirSync(dir)
  const next = new WinEngineHost(() => {})
  host.dispose()
  next.startServe()
  try {
    assert.equal(existsSync(abandoned), false)
    assert.equal(existsSync(dir), true)
  } finally {
    next.dispose()
  }
})

test('close waits for saved audio and the end of refinement, repeated Stop cannot restart draining', async (t) => {
  const { host, start, events } = setup(t)
  start()
  host.pushAudio(1, 'mic', new Float32Array(16000))
  let finish!: () => void
  const started = new Promise<void>((resolve) => {
    host.setFinalRefiner(async () => {
      resolve()
      await new Promise<void>((done) => {
        finish = done
      })
      return { segments: [], audioSeconds: 1 }
    })
  })
  const closing = host.stopAndWait()
  host.captureStatus({ type: 'drained', sessionId: 1 })
  worker.send({ event: 'done' })
  await started
  host.stop()
  host.captureStatus({ type: 'drained', sessionId: 1 })
  assert.equal(worker.messages.filter((m) => m.t === 'stop').length, 1)
  assert.equal(host.running, true)
  finish()
  assert.equal(await closing, true)
  assert.ok(events.some((e) => e.event === 'audio'))
  assert.equal(host.running, false)
})

test('closing after an audio write error leaves the meeting open for review', async (t) => {
  const { host, start, dir } = setup(t)
  start()
  mkdirSync(dir)
  writeFileSync(join(dir, 'checkpoints'), 'blocked')
  host.pushAudio(1, 'mic', new Float32Array(16000))
  const closing = host.stopAndWait()
  host.captureStatus({ type: 'drained', sessionId: 1 })
  worker.send({ event: 'done' })
  assert.equal(await closing, false)
})

test('power events only target a capturing session, never a session draining after Stop', (t) => {
  const { host, start } = setup(t)
  const changes: unknown[] = []
  host.onEvent((event) => {
    if (event.event === 'status') changes.push(event.stage)
  })
  start()
  host.setSuspended(true)
  host.setSuspended(false)
  host.stop()
  host.setSuspended(false)
  assert.deepEqual(changes, ['capture_suspended', 'capture_reconnecting'])
})

test('a native crash during setup settles preflight and allows a fresh worker on retry', async (t) => {
  const { host } = setup(t)
  const old = worker
  const initial = host.preflight()
  old.emit('exit', 1)
  const result = await Promise.race([initial, Promise.resolve(null)])
  assert.equal(result?.ok, false)
  const retry = host.preflight()
  assert.notEqual(worker, old)
  worker.send({ event: 'status', stage: 'serve_ready' })
  assert.equal((await retry).ok, true)
})
