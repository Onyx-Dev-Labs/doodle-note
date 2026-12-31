import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { createPackageFromFiles } from '@electron/asar'
import { Packager } from 'electron-builder'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { verifyWindowsCandidate } from '../../scripts/verify-windows-candidate.mjs'

test('only the Azure candidate signs, using production fuses and the approved publisher', async () => {
  const projectDir = fileURLToPath(new URL('../../', import.meta.url))
  async function config(name: string): Promise<Packager['config']> {
    const builder = new Packager({ projectDir, config: join(projectDir, name) })
    await builder.validateConfig()
    return builder.config
  }
  const standard = await config('electron-builder.yml')
  const qa = await config('electron-builder.ci.yml')
  const signed = await config('electron-builder.azure.yml')
  assert.equal(qa.win?.azureSignOptions, undefined)
  assert.equal(standard.win?.azureSignOptions, undefined)
  assert.equal(signed.forceCodeSigning, true)
  assert.equal(signed.electronFuses?.enableNodeCliInspectArguments, false)
  assert.deepEqual(signed.win?.files, standard.win?.files)
  assert.deepEqual(signed.win?.target, [{ target: 'nsis', arch: ['x64'] }])
  assert.deepEqual(signed.win?.azureSignOptions, {
    publisherName: 'Onyx Dev Labs LLC',
    endpoint: 'https://eus.codesigning.azure.net/',
    codeSigningAccountName: 'onyx-doodlenote-signing',
    certificateProfileName: 'doodlenote-windows',
    fileDigest: 'SHA256',
    timestampDigest: 'SHA256',
    timestampRfc3161: 'http://timestamp.acs.microsoft.com'
  })
})

test('Windows release requires the exact installer, blockmap, version and matching feed hashes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dn-candidate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const version = '1.0.2'
  const file = 'DoodleNote-1.0.2-setup.exe'
  const hash = createHash('sha512').update('exe').digest('base64')
  const manifest = `version: ${version}
files:
  - url: ${file}
    sha512: ${hash}
    size: 3
path: ${file}
sha512: ${hash}
`
  const check = (): Promise<void> => verifyWindowsCandidate(dir, version)
  const writeFeed = (value: string): void => writeFileSync(join(dir, 'latest.yml'), value)
  writeFileSync(join(dir, file), 'exe')
  writeFeed(manifest)
  await assert.rejects(check, /blockmap/)
  writeFileSync(join(dir, file + '.blockmap'), 'map')
  await check()
  for (const invalid of [
    manifest.replace(version, '1.0.20'),
    manifest.replace(file, 'other.exe'),
    manifest.replace('path: ' + file, 'path: other.exe'),
    manifest.replace(hash, 'wrong'),
    manifest.replace('size: 3', 'size: 2'),
    manifest + 'path: other.exe'
  ]) {
    writeFeed(invalid)
    await assert.rejects(check)
  }
  writeFeed(manifest)
  writeFileSync(join(dir, file), 'bad')
  await assert.rejects(check, /hash/i)
})

test('the Windows runtime hook requires a complete x64 set and leaves other platforms untouched', async (t) => {
  const { default: afterPack } = await import('../../scripts/windows-runtime.cjs')
  const dir = mkdtempSync(join(tmpdir(), 'dn-runtime-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const context = { appOutDir: dir, electronPlatformName: 'win32' }
  const source = join(dir, 'missing')
  await afterPack({ ...context, electronPlatformName: 'darwin' }, source)
  const input = join(dir, 'input')
  const archive = join(dir, 'resources', 'app.asar')
  mkdirSync(join(dir, 'resources'))
  for (const folder of ['out', 'node_modules', 'release-qa'])
    mkdirSync(join(input, folder), { recursive: true })
  writeFileSync(join(input, 'package.json'), '{}')
  await createPackageFromFiles(
    input,
    archive,
    readdirSync(input).map((file) => join(input, file))
  )
  await assert.rejects(afterPack(context, source), /Unexpected Windows app archive.*release-qa/)
  rmSync(join(input, 'release-qa'), { recursive: true })
  await createPackageFromFiles(
    input,
    archive,
    readdirSync(input).map((file) => join(input, file))
  )
  await assert.rejects(afterPack(context, source), /msvcp140/i)
  const signed = { ...context, packager: { config: { forceCodeSigning: true } } }
  await assert.rejects(afterPack(signed, ''), /DOODLENOTE_VC_REDIST_DIR/)
  for (const name of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'])
    writeFileSync(join(dir, name), 'invalid executable')
  await assert.rejects(afterPack(context, dir), /x64/i)
})
