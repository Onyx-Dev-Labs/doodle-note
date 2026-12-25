// Run against a packaged app with synthetic speech and an isolated profile.
// Requires Playwright 1.62.1 (set DOODLE_PLAYWRIGHT_MODULE for an external install).
const { _electron } = require(process.env.DOODLE_PLAYWRIGHT_MODULE || 'playwright')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')

async function main() {
  const [executable, models, speech, expected] = process.argv.slice(2)
  if (!executable || !models || !speech || !expected) {
    throw new Error(
      'Usage: node smoke-windows-refinement.cjs <exe> <models-dir> <synthetic.wav> <expected phrase> [--interruptions] [--development] [--prepare-models] [--minutes=120]'
    )
  }
  const interruptions = process.argv.includes('--interruptions')
  const duration = process.argv.find((arg) => arg.startsWith('--minutes='))
  const minutes = duration ? Number(duration.slice('--minutes='.length)) : 0
  if (duration && (!Number.isInteger(minutes) || minutes < 1 || minutes > 240))
    throw new Error('Expected a whole number of minutes from 1 to 240')
  const recordMs = minutes ? minutes * 60000 : interruptions ? 17000 : 12000
  if (process.argv.includes('--prepare-models')) {
    require('tsx/cjs')
    const {
      ensureWindowsLiveModel,
      ensureWindowsWhisperModel
    } = require('../src/main/windows-whisper-model.ts')
    await ensureWindowsLiveModel(path.resolve(models), () => {})
    await ensureWindowsWhisperModel(path.resolve(models), () => {})
  }
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'doodlenote-release-qa-'))
  fs.cpSync(path.resolve(models), path.join(profile, 'asr-models'), { recursive: true })
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const development = process.argv.includes('--development')
  if (development) env.DOODLE_USER_DATA = profile
  const electron = await _electron.launch({
    executablePath: path.resolve(executable),
    args: [
      ...(development ? [path.resolve(__dirname, '..')] : []),
      `--user-data-dir=${profile}`,
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${path.resolve(speech)}${minutes ? '' : '%noloop'}`
    ],
    env,
    timeout: 60000
  })
  let monitor
  try {
    const actual = await electron.evaluate(({ app, BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows())
        window.webContents.setBackgroundThrottling(false)
      return {
        profile: app.getPath('userData'),
        version: app.getVersion(),
        packaged: app.isPackaged
      }
    })
    assert.equal(
      path.resolve(actual.profile),
      path.resolve(profile),
      'QA must use an isolated profile'
    )
    assert.equal(actual.packaged, !development, 'Unexpected application packaging mode')
    const page = await electron.firstWindow()
    await page.evaluate(() => {
      localStorage.setItem('doodle-setup-wizard-done', '1')
      localStorage.setItem('doodle-onboarding-done', '1')
    })
    await page.reload()
    await page.bringToFront()
    await page.locator('body').click({ position: { x: 400, y: 100 } })
    if (minutes) {
      const start = Date.now()
      const report = async () => {
        const kib = await electron.evaluate(({ app }) =>
          app.getAppMetrics().reduce((sum, proc) => sum + proc.memory.workingSetSize, 0)
        )
        console.log(
          `Elapsed ${Math.round((Date.now() - start) / 1000)}s. Combined Electron working sets ${Math.round(kib / 1024)} MiB.`
        )
      }
      await report()
      monitor = setInterval(() => void report().catch(() => {}), 60000)
    }
    if (interruptions) {
      // Exercise actual Electron powerMonitor handlers without putting the host to sleep.
      await page.exposeFunction('simulateSleep', async () => {
        await electron.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'))
        await new Promise((resolve) => setTimeout(resolve, 500))
        await electron.evaluate(({ powerMonitor }) => powerMonitor.emit('resume'))
      })
    }
    const { events, partials, lastCaptionMs } = await page.evaluate(
      async ({ interruptions, recordMs }) => {
        const ready = await window.wizard.runPreflight()
        if (!ready.ok) throw new Error('Live model preflight failed')
        let microphone
        if (interruptions) {
          const media = navigator.mediaDevices
          const acquire = media.getUserMedia.bind(media)
          media.getUserMedia = async (constraints) => {
            const stream = await acquire(constraints)
            microphone = stream.getAudioTracks()[0]
            return stream
          }
        }
        return new Promise((resolve, reject) => {
          const events = []
          const timeout = setTimeout(
            () => reject(new Error('Capture or refinement timed out')),
            recordMs * 2 + 120000
          )
          let partials = 0
          let lastCaptionMs = 0
          let startedAt = 0
          const unsubscribe = window.engine.onEvent((event) => {
            // A long meeting can emit thousands of growing partial transcripts.
            if (event.event === 'partial' && event.text?.trim()) {
              partials++
              lastCaptionMs = performance.now() - startedAt
            }
            if (
              ['status', 'audio', 'error', 'refined', 'exit', 'capture-finalized'].includes(
                event.event
              )
            )
              events.push(event)
            if (event.event === 'segments-replaced') events.push({ event: event.event })
            if (event.event === 'spawn-error') reject(new Error(event.message))
            if (event.event === 'ready' && event.mode === 'live') {
              startedAt = performance.now()
              if (interruptions) {
                setTimeout(() => {
                  microphone.stop()
                  microphone.dispatchEvent(new Event('ended'))
                }, 1200)
                setTimeout(() => window.simulateSleep().catch(reject), 4000)
              }
              setTimeout(() => window.engine.stop(), recordMs)
            }
            if (event.event === 'exit') {
              clearTimeout(timeout)
              unsubscribe()
              resolve({ events, partials, lastCaptionMs })
            }
          })
          window.engine.start('live', undefined, {
            source: 'mic',
            meetingId: 'synthetic-release-qa',
            persistAudio: true
          })
        })
      },
      { interruptions, recordMs }
    )
    if (interruptions) {
      const stages = events.filter((event) => event.event === 'status').map((event) => event.stage)
      assert.equal(stages.filter((stage) => stage === 'capture_reconnected').length, 2)
      assert.ok(stages.includes('capture_suspended'))
    }
    assert.ok(partials > 0, 'Live captions must be available')
    if (minutes) assert.ok(lastCaptionMs >= recordMs - 20000, 'Captions stopped before the end')
    const audio = events.filter((e) => e.event === 'audio')
    assert.equal(audio.length, 1, 'Exactly one recording must finalize')
    const { durationMs, path: wav } = audio[0]
    assert.ok(
      Math.abs(durationMs - recordMs) < Math.max(4000, recordMs * 0.01),
      'Unexpected recording duration'
    )
    assert.ok(
      Math.abs(fs.statSync(wav).size - 44 - durationMs * 32) <= 32,
      'Incomplete microphone WAV'
    )
    assert.equal(events.filter((e) => e.event === 'capture-finalized' && !e.error).length, 1)
    assert.equal(events.find((e) => e.event === 'exit')?.code, 0)
    console.log(`Recorded ${durationMs} ms and received ${partials} caption updates.`)
    assert.ok(
      events.some((event) => event.event === 'refined'),
      'Final refinement must execute'
    )
    assert.ok(
      events.some((event) => event.event === 'segments-replaced'),
      'Final transcript must replace provisional text'
    )
    assert.equal(events.filter((event) => event.event === 'error').length, 0)
    const text = events
      .filter((event) => event.event === 'refined')
      .flatMap((event) => event.transcripts.map((t) => t.text))
      .join(' ')
    assert.ok(
      text.toLowerCase().includes(expected.toLowerCase()),
      'Expected synthetic phrase must survive refinement'
    )
    const sessions = path.join(profile, 'sessions')
    const files = fs.readdirSync(sessions).filter((name) => name.endsWith('.json'))
    assert.equal(files.length, 1, 'Exactly one transcript must persist')
    const saved = JSON.parse(fs.readFileSync(path.join(sessions, files[0]), 'utf8'))
    assert.ok(
      saved.segments
        .map((s) => s.text)
        .join(' ')
        .toLowerCase()
        .includes(expected.toLowerCase()),
      'Saved transcript must contain the expected phrase'
    )
    if (minutes)
      assert.ok(saved.segments.at(-1).endMs > durationMs - 20000, 'Missing transcript ending')
    console.log(
      `${development ? 'Development' : 'Packaged'} Windows capture/refinement passed: ${actual.version}`
    )
    console.log(`Isolated QA evidence: ${profile}`)
  } finally {
    clearInterval(monitor)
    // Terminate only this test process tree, including native model workers.
    spawnSync('taskkill', ['/PID', String(electron.process().pid), '/T', '/F'], {
      windowsHide: true
    })
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
