// Installs software. Only run on a disposable GitHub-hosted Windows runner.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  createReadStream,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { buildWindowsBetaManifests } from './windows-beta-manifest.mjs'
import { runSignaturePowerShell, verifyWindowsCandidate } from './verify-windows-candidate.mjs'

const require = createRequire(import.meta.url)
const target = require('../package.json').version
const scenario = process.argv[2]
const env = process.env
assert.equal(process.platform, 'win32')
assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(env.GITHUB_REPOSITORY, 'Onyx-Dev-Labs/doodle-note')
assert.equal(env.GITHUB_REF, 'refs/heads/main')
assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
assert.ok(['clean', 'upgrade'].includes(scenario))

const root = join(env.LOCALAPPDATA, 'Programs', 'desktop')
const exe = join(root, 'DoodleNote.exe')
const config = join(root, 'resources', 'app-update.yml')
const profile = join(env.APPDATA, 'desktop')
for (const dir of [
  root,
  profile,
  join(env.APPDATA, 'DoodleNote'),
  join(env.LOCALAPPDATA, 'desktop-updater')
]) {
  assert.ok(!existsSync(dir), 'Expected a fresh runner with no DoodleNote installation or profile')
}

function verifySignature(file, version) {
  runSignaturePowerShell(
    [
      '-Command',
      [
        "$ErrorActionPreference = 'Stop'",
        '. ./apps/desktop/scripts/windows-signature-policy.ps1',
        '$tool = Get-ChildItem "C:/Program Files (x86)/Windows Kits/10/bin/*/x64/signtool.exe" | Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1',
        'Assert-DoodleNoteSignatures -Files @($env:QA_BINARY) -SignTool $tool.FullName -ArtifactSigning',
        'if ((Get-Item -LiteralPath $env:QA_BINARY).VersionInfo.FileVersion -ne $env:QA_VERSION) { throw "Unexpected file version" }',
        '(Get-FileHash -LiteralPath $env:QA_BINARY).Hash'
      ].join('\n')
    ],
    { ...env, QA_BINARY: file, QA_VERSION: version }
  )
}

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function artifact(folder) {
  const dir = join(env.RUNNER_TEMP, folder)
  const installers = readdirSync(dir).filter((name) => name.endsWith('.exe'))
  assert.equal(installers.length, 1)
  const name = installers[0]
  const version = /^DoodleNote-(\d+\.\d+\.\d+)-setup\.exe$/.exec(name)?.[1]
  assert.ok(version, 'Expected a versioned Windows x64 installer')
  await verifyWindowsCandidate(dir, version)
  const file = join(dir, name)
  verifySignature(file, version)
  return { version, file, name, manifest: readFileSync(join(dir, 'latest.yml'), 'utf8') }
}

const candidate = await artifact('candidate')
assert.equal(candidate.version, target)
const upgrade = scenario === 'upgrade'
const first = upgrade ? await artifact('baseline') : candidate
if (upgrade)
  assert.ok(
    first.version.localeCompare(target, 'en', { numeric: true }) < 0,
    'Expected an older baseline'
  )

execFileSync(first.file, ['/S'], { timeout: 120000 })
verifySignature(exe, first.version)

// Only redirect the feed on this disposable runner. Retain publisher verification.
const original = readFileSync(config, 'utf8')
const publicFeed = 'https://www.doodlenote.ai/updates'
assert.ok(original.includes('url: ' + publicFeed) && original.includes('Onyx Dev Labs LLC'))
const [beta] = buildWindowsBetaManifests(candidate.manifest, candidate.name)
const installerPath = '/' + candidate.name.replace('-setup.exe', '-beta-setup.exe')
let downloads = 0
let checks = 0
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  if (path === '/beta.yml') {
    checks++
    return res.end(beta.body)
  }
  // No old blockmap. Exercise the full download path.
  if (path !== installerPath) return res.writeHead(404).end()
  downloads++
  res.writeHead(200, { 'Content-Length': statSync(candidate.file).size })
  if (downloads === 1) return res.write(Buffer.alloc(1)) // hold the first response for Cancel
  const stream = createReadStream(candidate.file)
  res.on('close', () => stream.destroy())
  stream.pipe(res)
})

async function waitFor(description, predicate, timeout = 60000) {
  const deadline = Date.now() + timeout
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + description)
    await delay(200)
  }
}

server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  writeFileSync(config, original.replace(publicFeed, 'http://127.0.0.1:' + server.address().port))
  const child = spawn(exe, ['--use-fake-device-for-media-stream'], {
    env: { ...env, DOODLE_DEBUG_PORT: '0' },
    stdio: 'ignore'
  })
  child.unref()
  const portFile = join(profile, 'DevToolsActivePort')
  await waitFor('packaged app', () => existsSync(portFile))
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0])
  const { chromium } = require(env.DOODLE_PLAYWRIGHT_MODULE)
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
  const context = browser.contexts()[0]
  const mainPage = () =>
    context.pages().find((page) => page.url().includes('/out/renderer/index.html'))
  await waitFor('main window', mainPage)
  const page = mainPage()
  await page.waitForFunction(() => !!window.updates)
  assert.equal(
    await page.evaluate(async () => (await window.updates.getState()).currentVersion),
    first.version
  )
  await page.evaluate(() => {
    localStorage.setItem('doodle-setup-wizard-done', '1')
    localStorage.setItem('doodle-onboarding-done', '1')
  })
  await page.reload()
  await page.locator('.nav-item').filter({ hasText: 'Settings' }).click()
  await page.getByText('DoodleNote v' + first.version, { exact: true }).waitFor()
  if (!upgrade) {
    await page.waitForFunction(
      async () => (await window.updates.getState()).status === 'up-to-date'
    )
    assert.equal(downloads, 0)
    await page.evaluate(() => window.close()).catch(() => {})
  } else {
    await waitFor('first download', () => downloads === 1)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('Cancel download').click()
    await button('Retry update').click()
    const restart = button('Restart to update')
    await restart.waitFor({ timeout: 90000 })
    assert.equal((await page.evaluate(() => window.updates.getState())).latestVersion, target)
    assert.ok(downloads >= 2)
    const pending = join(env.LOCALAPPDATA, 'desktop-updater', 'pending')
    const cached = readdirSync(pending).filter((name) => name.endsWith('.exe'))
    assert.equal(cached.length, 1)
    assert.equal(
      await sha256(join(pending, cached[0])),
      await sha256(candidate.file),
      'Updater must install the exact signed candidate'
    )
    await restart.click()
    const log = join(profile, 'updates.log')
    await waitFor(
      'automatic relaunch at ' + target,
      () =>
        readFileSync(log, 'utf8')
          .split('\n')
          .slice(0, -1) // Ignore an incomplete last record while the new app starts.
          .some((line) => {
            const entry = JSON.parse(line)
            return entry.event === 'launch' && entry.version === target && entry.pid !== child.pid
          }),
      150000
    )
    assert.ok(readFileSync(config, 'utf8').includes('url: ' + publicFeed))
    verifySignature(exe, target)
  }
  assert.ok(checks > 0)
  console.log('PASS', scenario, first.version, 'to', target, { checks, downloads })
} finally {
  server.closeAllConnections()
  server.close()
  await browser?.close()
}
