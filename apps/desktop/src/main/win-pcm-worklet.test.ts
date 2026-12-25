import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

test('audio thread flushes a partial block exactly once before acknowledging Stop', () => {
  const messages: Array<Float32Array | string> = []
  const port = {
    postMessage: (value: Float32Array | string) => messages.push(structuredClone(value)),
    onmessage: null as null | ((event: { data: string }) => void)
  }
  let processor!: { process(inputs: Float32Array[][]): boolean }
  runInNewContext(readFileSync(join(__dirname, '../renderer/public/win-pcm-worklet.js'), 'utf8'), {
    AudioWorkletProcessor: class {
      port = port
    },
    registerProcessor: (_name: string, Processor: new () => typeof processor) => {
      processor = new Processor()
    }
  })
  for (let i = 0; i < 11; i++) processor.process([[new Float32Array(128).fill(i)]])
  assert.ok(port.onmessage)
  port.onmessage({ data: 'stop' })
  processor.process([[new Float32Array(128).fill(12)]])
  assert.equal(messages.at(-1), 'drained')
  const samples = messages.slice(0, -1).flatMap((block) => Array.from(block as Float32Array))
  assert.equal(samples.length, 1408)
  assert.equal(samples[0], 0)
  assert.equal(samples.at(-1), 10)
})
