import { test } from 'node:test'
import assert from 'node:assert/strict'
import { windowsNotesRuntimeIssue } from './windows-notes-runtime'

test('other platforms never probe Windows libraries', () => {
  assert.equal(
    windowsNotesRuntimeIssue('darwin', () => assert.fail()),
    undefined
  )
})

test('each required DLL must load and a fresh check detects repairs without a restart', () => {
  const required = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']
  const installed = new Set(required)
  const check = (): string | undefined =>
    windowsNotesRuntimeIssue('win32', (name) => installed.has(name))
  for (const name of required) {
    installed.delete(name)
    assert.equal(check(), 'missing')
    installed.add(name)
    assert.equal(check(), undefined)
  }
})

test('a probe failure is distinct from a missing runtime', () => {
  assert.equal(
    windowsNotesRuntimeIssue('win32', () => {
      throw new Error('probe failed')
    }),
    'check-failed'
  )
})

test(
  'the Windows system loader can probe the real host',
  { skip: process.platform !== 'win32' },
  () => {
    assert.notEqual(windowsNotesRuntimeIssue(), 'check-failed')
  }
)
