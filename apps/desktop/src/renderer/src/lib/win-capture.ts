import type { EngineInputDevice } from '../../../shared/engine-events'
import { mapWindowsInputDevices } from '../../../shared/win-audio-utils'

/**
 * Windows audio capture lives in the renderer so Chromium can provide the
 * microphone and WASAPI loopback streams. Every asynchronous operation is
 * scoped to a main-process session id. That keeps a late permission result or
 * microphone switch from reviving an old capture after Stop.
 */

interface ChannelCapture {
  channel: string
  stream: MediaStream
  context: AudioContext
  source: MediaStreamAudioSourceNode
  processor: AudioWorkletNode
  drain: () => Promise<void>
  ended: () => void
  closed: boolean
}

let suspended = false
interface Recovery {
  attempt: number
  timer?: ReturnType<typeof setTimeout>
}
const recovering = new Map<string, Recovery>()
let draining = false
let captures: ChannelCapture[] = []
let pendingStreams: MediaStream[] = []
let activeInputDevice: string | undefined
let activeSessionId: number | null = null
let sessionGeneration = 0
let switchGeneration = 0

function microphoneConstraints(inputDevice?: string): MediaTrackConstraints {
  return {
    ...(inputDevice && inputDevice !== 'default' ? { deviceId: { exact: inputDevice } } : {}),
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
  }
}

function current(sessionId: number, generation: number): boolean {
  return activeSessionId === sessionId && sessionGeneration === generation
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}

async function systemStream(): Promise<MediaStream> {
  const display = await navigator.mediaDevices.getDisplayMedia({
    audio: true,
    video: { width: 2, height: 2, frameRate: 1 }
  })
  for (const track of display.getVideoTracks()) {
    track.stop()
    display.removeTrack(track)
  }
  if (!display.getAudioTracks().length) {
    stopStream(display)
    throw new Error('System audio loopback is unavailable on this machine')
  }
  return display
}

function clearRecovery(channel: string): void {
  clearTimeout(recovering.get(channel)?.timer)
  recovering.delete(channel)
}

function cancelRecovery(): void {
  for (const channel of recovering.keys()) clearRecovery(channel)
}

// Keep the healthy channel running. A selected microphone is always requested
// by exact id, so unplugging a headset cannot silently open another microphone.
function reconnect(capture: ChannelCapture, sessionId: number, generation: number): void {
  const { channel } = capture
  if (draining || suspended || !current(sessionId, generation) || !captures.includes(capture))
    return
  if (!recovering.size) window.engine.reportCaptureStatus({ type: 'reconnecting', sessionId })
  const recovery: Recovery = recovering.get(channel) ?? { attempt: 0 }
  recovering.set(channel, recovery)
  stopCapture(capture)
  const valid = (): boolean =>
    current(sessionId, generation) &&
    !draining &&
    !suspended &&
    recovering.get(channel) === recovery
  async function retry(): Promise<void> {
    if (!valid()) return
    const attempt = ++recovery.attempt
    if (attempt > 4) {
      clearRecovery(channel)
      const device = channel === 'mic' ? 'microphone' : 'system audio'
      window.engine.reportCaptureStatus({
        type: 'error',
        sessionId,
        message: `Could not reconnect ${device}. Saving available audio. Check the device and resume recording.`
      })
      return
    }
    const ownsAttempt = (): boolean => valid() && recovery.attempt === attempt
    // Bound both permission/device acquisition and the wait for the first PCM.
    recovery.timer = setTimeout(() => {
      void retry()
    }, 4000)
    try {
      const stream =
        channel === 'mic'
          ? await navigator.mediaDevices.getUserMedia({
              audio: microphoneConstraints(activeInputDevice)
            })
          : await systemStream()
      if (!ownsAttempt()) {
        stopStream(stream)
        return
      }
      const next = await pump(stream, channel, sessionId, generation)
      if (!ownsAttempt()) {
        stopCapture(next)
        return
      }
      try {
        connectCapture(next)
      } catch (error) {
        stopCapture(next)
        throw error
      }
      const old = captures.find((item) => item.channel === channel)!
      stopCapture(old)
      captures = captures.map((item) => (item === old ? next : item))
    } catch {
      if (!ownsAttempt()) return
      clearTimeout(recovery.timer)
      recovery.timer = setTimeout(() => {
        void retry()
      }, attempt * 1000)
    }
  }
  clearTimeout(recovery.timer)
  void retry()
}

export function setWinCaptureSuspended(sessionId: number, pause: boolean): void {
  if (activeSessionId !== sessionId || draining || !captures.length) return
  suspended = pause
  switchGeneration++
  cancelRecovery()
  for (const capture of captures) {
    if (pause) stopCapture(capture)
    else reconnect(capture, sessionId, sessionGeneration)
  }
}

export async function startWinCapture(
  sessionId: number,
  channels: string[],
  inputDevice?: string
): Promise<void> {
  cancelCapture()
  const generation = ++sessionGeneration
  activeSessionId = sessionId
  activeInputDevice = inputDevice
  const acquired: Array<{ channel: string; stream: MediaStream }> = []
  const prepared: ChannelCapture[] = []

  try {
    if (channels.includes('mic')) {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: microphoneConstraints(inputDevice)
      })
      if (!current(sessionId, generation)) {
        stopStream(mic)
        return
      }
      pendingStreams.push(mic)
      acquired.push({ channel: 'mic', stream: mic })
    }

    if (channels.includes('system')) {
      const display = await systemStream()
      if (!current(sessionId, generation)) {
        stopStream(display)
        return
      }
      pendingStreams.push(display)
      acquired.push({ channel: 'system', stream: display })
    }

    if (!current(sessionId, generation)) return
    for (const { channel, stream } of acquired) {
      const capture = await pump(stream, channel, sessionId, generation)
      prepared.push(capture)
      if (!current(sessionId, generation)) {
        for (const item of prepared) stopCapture(item)
        return
      }
    }
    for (const capture of prepared) connectCapture(capture)
    captures = prepared
    pendingStreams = []
    window.engine.reportCaptureStatus({ type: 'ready', sessionId })
  } catch (error) {
    for (const capture of prepared) stopCapture(capture)
    if (!current(sessionId, generation)) return
    pendingStreams = pendingStreams.filter(
      (stream) => !prepared.some((capture) => capture.stream === stream)
    )
    cancelCapture()
    window.engine.reportCaptureStatus({
      type: 'error',
      sessionId,
      message: error instanceof Error ? error.message : 'Audio capture failed to start'
    })
  }
}

/** Wire a stream into a 16 kHz AudioContext and ship PCM frames to main. */
async function pump(
  stream: MediaStream,
  channel: string,
  sessionId: number,
  generation: number
): Promise<ChannelCapture> {
  const context = new AudioContext({ sampleRate: 16000 })
  try {
    await context.audioWorklet.addModule('./win-pcm-worklet.js')
    const source = context.createMediaStreamSource(stream)
    const processor = new AudioWorkletNode(context, 'win-pcm', {
      channelCount: 1,
      channelCountMode: 'explicit',
      outputChannelCount: [1]
    })
    const ended = (): void => {
      const capture = captures.find((item) => item.stream === stream)
      if (capture && !capture.closed) reconnect(capture, sessionId, generation)
    }
    processor.onprocessorerror = ended
    let acknowledge: (() => void) | undefined
    processor.port.onmessage = ({ data }) => {
      if (data === 'drained') {
        acknowledge?.()
      } else if (
        current(sessionId, generation) &&
        !suspended &&
        captures.some((c) => c.stream === stream && !c.closed) &&
        data instanceof Float32Array
      ) {
        if (recovering.has(channel)) {
          clearRecovery(channel)
          if (!recovering.size)
            window.engine.reportCaptureStatus({ type: 'reconnected', sessionId })
        }
        window.engine.sendAudio(sessionId, channel, data)
        // One missing stream must not pull its later speech ahead of its peer.
        for (const missing of recovering.keys()) {
          window.engine.sendAudio(sessionId, missing, new Float32Array(data.length))
        }
      }
    }
    const drain = (): Promise<void> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (current(sessionId, generation))
            window.engine.reportCaptureStatus({
              type: 'error',
              sessionId,
              message: 'Audio capture timed out. The last part of the recording may be missing.'
            })
          resolve()
        }, 1000)
        acknowledge = () => {
          clearTimeout(timer)
          resolve()
        }
        processor.port.postMessage('stop')
      })
    return { channel, stream, context, source, processor, drain, ended, closed: false }
  } catch (error) {
    void context.close().catch(() => {})
    stopStream(stream)
    throw error
  }
}

function connectCapture(capture: ChannelCapture): void {
  for (const track of capture.stream.getAudioTracks()) {
    if (track.readyState === 'ended') throw new Error('Audio device disconnected during setup.')
    track.addEventListener('ended', capture.ended)
  }
  capture.source.connect(capture.processor)
  capture.processor.connect(capture.context.destination)
}

export async function listWinInputDevices(): Promise<EngineInputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return mapWindowsInputDevices(devices)
}

/** Replace only the microphone stream; system loopback keeps flowing. */
export async function switchWinInputDevice(sessionId: number, inputDevice?: string): Promise<void> {
  const microphone = (): ChannelCapture | undefined => captures.find((c) => c.channel === 'mic')
  if (suspended || draining || activeSessionId !== sessionId || !microphone()) return
  if (inputDevice === activeInputDevice && !recovering.has('mic')) {
    window.engine.reportCaptureStatus({ type: 'switch-complete', sessionId })
    return
  }
  const generation = sessionGeneration
  const attempt = ++switchGeneration
  try {
    const replacement = await navigator.mediaDevices.getUserMedia({
      audio: microphoneConstraints(inputDevice)
    })
    if (!current(sessionId, generation) || switchGeneration !== attempt) {
      stopStream(replacement)
      return
    }
    const next = await pump(replacement, 'mic', sessionId, generation)
    // An automatic retry may have completed while the user was switching.
    const currentCapture = microphone()
    if (
      !current(sessionId, generation) ||
      switchGeneration !== attempt ||
      draining ||
      !currentCapture
    ) {
      stopCapture(next)
      return
    }
    try {
      connectCapture(next)
    } catch (error) {
      stopCapture(next)
      throw error
    }
    stopCapture(currentCapture)
    captures = captures.map((capture) => (capture === currentCapture ? next : capture))
    activeInputDevice = inputDevice
    if (recovering.has('mic')) {
      // Invalidate outstanding acquisitions. Keep padding until the chosen
      // microphone delivers PCM, with a fresh timeout if it stays silent.
      clearRecovery('mic')
      recovering.set('mic', {
        attempt: 0,
        timer: setTimeout(() => reconnect(next, sessionId, generation), 4000)
      })
    }
    window.engine.reportCaptureStatus({ type: 'switch-complete', sessionId })
  } catch (error) {
    if (!current(sessionId, generation) || switchGeneration !== attempt) return
    window.engine.reportCaptureStatus({
      type: 'switch-error',
      sessionId,
      message: error instanceof Error ? error.message : 'Could not switch microphones'
    })
  }
}

function stopCapture(capture: ChannelCapture): void {
  if (capture.closed) return
  capture.closed = true
  for (const track of capture.stream.getAudioTracks())
    track.removeEventListener('ended', capture.ended)
  capture.processor.port.close()
  capture.source.disconnect()
  capture.processor.disconnect()
  stopStream(capture.stream)
  void capture.context.close().catch(() => {})
}

function cancelCapture(): void {
  draining = false
  suspended = false
  cancelRecovery()
  sessionGeneration++
  switchGeneration++
  for (const capture of captures) stopCapture(capture)
  for (const stream of pendingStreams) stopStream(stream)
  captures = []
  pendingStreams = []
  activeInputDevice = undefined
  activeSessionId = null
}

export async function stopWinCapture(sessionId: number): Promise<void> {
  if (activeSessionId === sessionId) {
    if (draining) return
    draining = true
    cancelRecovery()
    switchGeneration++
    const generation = sessionGeneration
    if (captures.length) await Promise.all(captures.filter((c) => !c.closed).map((c) => c.drain()))
    if (!current(sessionId, generation)) return
    cancelCapture()
  }
  // IPC messages from one renderer arrive at main in send order. Once this
  // acknowledgement arrives, all PCM sent before disconnection has arrived.
  window.engine.reportCaptureStatus({ type: 'drained', sessionId })
}
