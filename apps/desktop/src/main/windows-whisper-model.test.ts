import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { modelFilesMatch } from './windows-whisper-model'

test('modelFilesMatch requires every file at its exact expected size', () => {
  const root = mkdtempSync(join(tmpdir(), 'doodlenote-whisper-test-'))
  const model = join(root, 'model')
  mkdirSync(model)
  try {
    writeFileSync(join(model, 'encoder.onnx'), Buffer.alloc(3))
    writeFileSync(join(model, 'decoder.onnx'), Buffer.alloc(4))
    const expected = { 'encoder.onnx': 3, 'decoder.onnx': 4 }
    assert.equal(modelFilesMatch(model, expected), true)
    writeFileSync(join(model, 'decoder.onnx'), Buffer.alloc(5))
    assert.equal(modelFilesMatch(model, expected), false)
    rmSync(join(model, 'encoder.onnx'))
    assert.equal(modelFilesMatch(model, expected), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a tokens-only live model is incomplete and directories cannot masquerade as files', async (t) => {
  const { WINDOWS_LIVE_FILES } = await import('./windows-whisper-model')
  const dir = mkdtempSync(join(tmpdir(), 'model-incomplete-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'tokens.txt'), Buffer.alloc(5048))
  assert.ok(WINDOWS_LIVE_FILES)
  assert.equal(modelFilesMatch(dir, WINDOWS_LIVE_FILES), false)
  mkdirSync(join(dir, 'folder'))
  const { statSync } = await import('node:fs')
  assert.equal(modelFilesMatch(dir, { folder: statSync(join(dir, 'folder')).size }), false)
})

test('downloads resume at the exact offset, reject bad ranges, and replace partials if Range is ignored', async (t) => {
  const { downloadResumable } = await import('./windows-whisper-model')
  const { readFileSync } = await import('node:fs')
  const root = mkdtempSync(join(tmpdir(), 'model-resume-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'archive.partial')
  writeFileSync(path, 'abc')
  const url = 'https://example.test/speech'
  const progress: number[] = []
  const report = (n: number): void => {
    progress.push(n)
  }
  await assert.rejects(
    downloadResumable(
      url,
      path,
      report,
      async () => new Response('z', { status: 206, headers: { 'content-range': 'bytes 1-1/2' } })
    ),
    /range/i
  )
  assert.equal(readFileSync(path, 'utf8'), 'abc')
  await downloadResumable(url, path, report, async (_url, options) => {
    assert.equal(new Headers(options?.headers).get('range'), 'bytes=3-')
    return new Response('def', {
      status: 206,
      headers: { 'content-range': 'bytes 3-5/6', 'content-length': '3' }
    })
  })
  assert.equal(readFileSync(path, 'utf8'), 'abcdef')
  assert.equal(progress.at(-1), 1)
  await downloadResumable(url, path, report, async () => new Response('new'))
  assert.equal(readFileSync(path, 'utf8'), 'new')
})
