import assert from 'node:assert/strict'
import { test } from 'node:test'

test('a microphone permission result cannot reopen capture after Stop', async () => {
  let resolveMicrophone!: (stream: MediaStream) => void
  const microphone = new Promise<MediaStream>((resolve) => {
    resolveMicrophone = resolve
  })
  let stoppedTracks = 0
  const stream = {
    getTracks: () => [{ stop: () => stoppedTracks++ }],
    getAudioTracks: () => [{}],
    getVideoTracks: () => [],
    removeTrack: () => {}
  } as unknown as MediaStream
  const contexts: Array<{ closed: boolean }> = []
  const statuses: Array<{ type: string; sessionId: number }> = []

  class TestAudioContext {
    destination = {}
    closed = false

    constructor() {
      contexts.push(this)
    }

    async close(): Promise<void> {
      this.closed = true
    }
  }

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: () => microphone } }
  })
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    value: TestAudioContext
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      engine: {
        sendAudio: () => undefined,
        reportCaptureStatus(status: { type: string; sessionId: number }) {
          statuses.push(status)
        }
      }
    }
  })

  const { startWinCapture, stopWinCapture } = await import('./win-capture')
  const starting = startWinCapture(7, ['mic'])
  stopWinCapture(7)
  resolveMicrophone(stream)
  await starting

  assert.equal(stoppedTracks, 1)
  assert.equal(contexts.length, 0)
  assert.deepEqual(statuses, [{ type: 'drained', sessionId: 7 }])
})

class AudioNodeStub {
  connect = (): void => undefined
  disconnect = (): void => undefined
}
class ContextStub {
  destination = {}
  audioWorklet = { addModule: async () => {} }
  createMediaStreamSource(): AudioNodeStub {
    return new AudioNodeStub()
  }
  close = (): Promise<void> => Promise.resolve()
}

test('ready, PCM, and drained acknowledgements preserve renderer IPC order', async () => {
  const events: string[] = []
  let stoppedTracks = 0
  const track = new EventTarget()
  const stream = {
    getTracks: () => [{ stop: () => stoppedTracks++ }],
    getAudioTracks: () => [track]
  } as unknown as MediaStream
  type Message = { data: string | Float32Array }
  let deliver!: (message: Message) => void
  Object.defineProperty(globalThis, 'AudioWorkletNode', {
    configurable: true,
    value: class extends AudioNodeStub {
      port = {
        set onmessage(handler: (message: Message) => void) {
          deliver = handler
        },
        postMessage: () =>
          queueMicrotask(() => {
            deliver({ data: new Float32Array([0.25]) })
            deliver({ data: 'drained' })
          }),
        close: () => undefined
      }
    }
  })

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => stream } }
  })
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    value: ContextStub
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      engine: {
        sendAudio(sessionId: number) {
          events.push(`audio:${sessionId}`)
        },
        reportCaptureStatus(status: { type: string; sessionId: number }) {
          events.push(`${status.type}:${status.sessionId}`)
        }
      }
    }
  })

  const { startWinCapture, stopWinCapture } = await import('./win-capture')
  await startWinCapture(8, ['mic'])
  deliver({ data: new Float32Array([0.5]) })
  await stopWinCapture(8)
  deliver({ data: new Float32Array([0.75]) })
  assert.deepEqual(events, ['ready:8', 'audio:8', 'audio:8', 'drained:8'])
  assert.equal(stoppedTracks, 1)
})

test('Stop cancels a pending reconnect and ignores late callbacks from the old microphone', async () => {
  const track = new EventTarget()
  const stream = { getTracks: () => [], getAudioTracks: () => [track] } as unknown as MediaStream
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => stream } }
  })
  const statuses: string[] = []
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      engine: {
        reportCaptureStatus: ({ type }: { type: string }) => statuses.push(type)
      }
    }
  })
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: ContextStub })
  Object.defineProperty(globalThis, 'AudioWorkletNode', {
    configurable: true,
    value: class extends AudioNodeStub {
      port = {
        postMessage: () => queueMicrotask(() => this.port.onmessage?.({ data: 'drained' })),
        onmessage: null as null | ((event: { data: string }) => void),
        close: () => undefined
      }
    }
  })
  const { startWinCapture, stopWinCapture } = await import('./win-capture')
  await startWinCapture(43, ['mic'])
  track.dispatchEvent(new Event('ended'))
  await stopWinCapture(43)
  track.dispatchEvent(new Event('ended'))
  assert.deepEqual(statuses, ['ready', 'reconnecting', 'drained'])
})

function captureFixture(): {
  tracks: EventTarget[]
  ids: unknown[]
  statuses: string[]
  frames: string[]
  ports: readonly unknown[]
  send: (index: number) => void
} {
  const tracks: EventTarget[] = []
  const ids: unknown[] = []
  const statuses: string[] = []
  const frames: string[] = []
  const ports: Array<{ onmessage: ((event: { data: string | Float32Array }) => void) | null }> = []
  const stream = (): MediaStream => {
    const track = new EventTarget()
    tracks.push(track)
    return {
      getTracks: () => [],
      getVideoTracks: () => [],
      getAudioTracks: () => [track]
    } as unknown as MediaStream
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async ({ audio }: { audio: MediaTrackConstraints }) => {
          ids.push(audio.deviceId)
          return stream()
        },
        getDisplayMedia: async () => stream()
      }
    }
  })
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: ContextStub })
  Object.defineProperty(globalThis, 'AudioWorkletNode', {
    configurable: true,
    value: class extends AudioNodeStub {
      port = {
        onmessage: null as ((event: { data: string | Float32Array }) => void) | null,
        close: () => undefined,
        postMessage: () => queueMicrotask(() => this.port.onmessage?.({ data: 'drained' }))
      }
      constructor() {
        super()
        ports.push(this.port)
      }
    }
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      engine: {
        reportCaptureStatus: ({ type }: { type: string }) => statuses.push(type),
        sendAudio: (_id: number, channel: string, data: Float32Array) =>
          frames.push(channel + ':' + data[0])
      }
    }
  })
  const send = (i: number): void => ports[i]!.onmessage?.({ data: Float32Array.of(1) })
  return { tracks, ids, statuses, frames, ports, send }
}

test('reconnect uses the same microphone, preserves system timing, and wake replaces stale streams', async () => {
  const { startWinCapture, stopWinCapture, setWinCaptureSuspended } = await import('./win-capture')
  const { tracks, ids, statuses, frames, ports, send } = captureFixture()
  await startWinCapture(44, ['mic', 'system'], 'headset')
  try {
    tracks[0]!.dispatchEvent(new Event('ended'))
    send(1)
    assert.deepEqual(frames, ['system:1', 'mic:0'])
    await new Promise((resolve) => setImmediate(resolve))
    send(2)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(ids, [{ exact: 'headset' }, { exact: 'headset' }])
    assert.deepEqual(statuses, ['ready', 'reconnecting', 'reconnected'])
    send(0)
    assert.deepEqual(frames, ['system:1', 'mic:0', 'mic:1'])
    setWinCaptureSuspended(44, true)
    send(1)
    assert.equal(frames.length, 3)
    setWinCaptureSuspended(44, false)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(ports.length, 5)
    send(3)
    send(4)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(statuses.at(-1), 'reconnected')
  } finally {
    await stopWinCapture(44)
  }
})

test('a late automatic reconnect cannot replace a manually selected microphone', async () => {
  const { startWinCapture, stopWinCapture, switchWinInputDevice } = await import('./win-capture')
  const { tracks, statuses, frames, send } = captureFixture()
  await startWinCapture(45, ['mic'], 'old')
  try {
    const acquire = navigator.mediaDevices.getUserMedia
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    navigator.mediaDevices.getUserMedia = async (options) => {
      navigator.mediaDevices.getUserMedia = acquire
      await gate
      return acquire(options)
    }
    tracks[0]!.dispatchEvent(new Event('ended'))
    await switchWinInputDevice(45, 'new')
    release()
    await new Promise((resolve) => setImmediate(resolve))
    send(1)
    assert.deepEqual(frames, ['mic:1'])
    assert.deepEqual(statuses, ['ready', 'reconnecting', 'switch-complete', 'reconnected'])
  } finally {
    await stopWinCapture(45)
  }
})

test('a stalled device times out after four attempts and reports a single save request', async (t) => {
  const { startWinCapture, stopWinCapture } = await import('./win-capture')
  const { tracks, statuses } = captureFixture()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await startWinCapture(46, ['mic'])
  try {
    let attempts = 0
    navigator.mediaDevices.getUserMedia = () => {
      attempts++
      return new Promise(() => {})
    }
    tracks[0]!.dispatchEvent(new Event('ended'))
    for (let i = 0; i < 5; i++) t.mock.timers.tick(4000)
    assert.equal(attempts, 4)
    assert.deepEqual(statuses, ['ready', 'reconnecting', 'error'])
  } finally {
    await stopWinCapture(46)
  }
})
