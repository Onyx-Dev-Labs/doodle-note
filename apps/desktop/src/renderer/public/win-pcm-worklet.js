/* eslint-disable @typescript-eslint/explicit-function-return-type -- AudioWorklet loads plain JS */
// Loaded from the renderer's own origin, including file:// in packaged builds.
class WinPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(1024)
    this.used = 0
    this.stopped = false
    this.port.onmessage = ({ data }) => {
      if (data !== 'stop' || this.stopped) return
      this.stopped = true
      if (this.used) this.port.postMessage(this.block.slice(0, this.used))
      this.port.postMessage('drained')
    }
  }

  process(inputs) {
    if (this.stopped) return false
    const samples = inputs[0]?.[0]
    if (!samples) return true
    for (let offset = 0; offset < samples.length;) {
      const n = Math.min(samples.length - offset, this.block.length - this.used)
      this.block.set(samples.subarray(offset, offset + n), this.used)
      this.used += n
      offset += n
      if (this.used === this.block.length) {
        this.port.postMessage(this.block)
        this.used = 0
      }
    }
    // Leave the output silent. The destination keeps capture running.
    return true
  }
}
registerProcessor('win-pcm', WinPcmProcessor)
