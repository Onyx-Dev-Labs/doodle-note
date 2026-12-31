import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import runtime from './windows-runtime.cjs'
import { load, JSON_SCHEMA } from 'js-yaml'

/** Validate exactly the payload electron-updater will request, before any upload. */
export async function verifyWindowsCandidate(directory, version) {
  const installer = `DoodleNote-${version}-setup.exe`
  const names = [installer, installer + '.blockmap', 'latest.yml']
  for (const name of names) {
    const info = await lstat(join(directory, name))
    if (!info.isFile() || !info.size) throw new Error(`Invalid Windows artifact: ${name}`)
  }
  const feed = load(await readFile(join(directory, 'latest.yml'), 'utf8'), { schema: JSON_SCHEMA })
  if (
    feed?.version !== version ||
    feed.path !== installer ||
    !Array.isArray(feed.files) ||
    feed.files.length !== 1 ||
    feed.files[0]?.url !== installer
  )
    throw new Error('Windows update manifest does not match this version and installer.')
  const hash = createHash('sha512')
  let size = 0
  for await (const chunk of createReadStream(join(directory, installer))) {
    hash.update(chunk)
    size += chunk.length
  }
  const digest = hash.digest('base64')
  if (feed.sha512 !== digest || feed.files[0].sha512 !== digest || feed.files[0].size !== size)
    throw new Error('Windows installer hash or size does not match the update manifest.')
}

export async function verifyWindowsRelease(directory, version, { artifactSigning = false } = {}) {
  await verifyWindowsCandidate(directory, version)
  runtime.verifyWindowsPackage(join(directory, 'win-unpacked'))
  const script = fileURLToPath(new URL('./verify-windows-signature.ps1', import.meta.url))
  const args = ['-File', script]
  if (artifactSigning) args.push('-ArtifactSigning')
  runSignaturePowerShell(args)
}

export function runSignaturePowerShell(args, env = process.env) {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', ...args], {
    stdio: 'inherit',
    // GitHub Actions runs pwsh 7. With Node in between, powershell.exe inherits
    // incompatible modules. Let Windows PowerShell rebuild its own search path.
    env: Object.fromEntries(
      Object.entries(env).filter(([key]) => key.toLowerCase() !== 'psmodulepath')
    )
  })
}
