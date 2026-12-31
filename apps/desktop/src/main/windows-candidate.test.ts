import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { createPackageFromFiles } from '@electron/asar'
import { Packager } from 'electron-builder'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  runSignaturePowerShell,
  verifyWindowsCandidate
} from '../../scripts/verify-windows-candidate.mjs'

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

test('Windows packaging rejects bundled Visual C++ files even inside dependencies and ASAR', async (t) => {
  const { default: afterPack } = await import('../../scripts/windows-runtime.cjs')
  const dir = mkdtempSync(join(tmpdir(), 'dn-runtime-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const appOutDir = join(dir, 'win-unpacked')
  const context = { appOutDir, electronPlatformName: 'win32' }
  await afterPack({ ...context, electronPlatformName: 'darwin' })
  const input = join(dir, 'input')
  const archive = join(appOutDir, 'resources', 'app.asar')
  mkdirSync(join(appOutDir, 'resources'), { recursive: true })
  for (const folder of ['out', 'node_modules', 'release-qa'])
    mkdirSync(join(input, folder), { recursive: true })
  writeFileSync(join(input, 'package.json'), '{}')
  const pack = (): ReturnType<typeof createPackageFromFiles> =>
    createPackageFromFiles(
      input,
      archive,
      readdirSync(input, { recursive: true, encoding: 'utf8' }).map((file) => join(input, file))
    )
  await pack()
  await assert.rejects(afterPack(context), /Unexpected Windows app archive.*release-qa/)
  rmSync(join(input, 'release-qa'), { recursive: true })
  await pack()
  const signed = { ...context, packager: { config: { forceCodeSigning: true } } }
  await afterPack(context)
  await afterPack(signed)
  const nested = join(appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'native')
  mkdirSync(nested, { recursive: true })
  for (const file of [
    join(appOutDir, 'MSVCP140.dll'),
    join(nested, 'vcruntime140.dll'),
    join(nested, 'VCRUNTIME140_1.DLL'),
    join(nested, 'vc_redist.x64.exe')
  ]) {
    writeFileSync(file, 'unexpected')
    await assert.rejects(afterPack(signed), /Bundled Visual C\+\+/)
    rmSync(file)
  }
  writeFileSync(join(input, 'node_modules', 'msvcp140_atomic_wait.dll'), 'unexpected')
  await pack()
  await assert.rejects(afterPack(context), /Bundled Visual C\+\+.*msvcp140_atomic_wait/)
})

test(
  'signature checks use the real Windows security module despite inherited PowerShell paths',
  { skip: process.platform !== 'win32' },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'dn-incompatible-modules-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const security = join(root, 'Microsoft.PowerShell.Security')
    mkdirSync(security)
    // Simulate PowerShell 7's incompatible module being found first by Windows PowerShell.
    writeFileSync(
      join(security, 'Microsoft.PowerShell.Security.psd1'),
      "@{ModuleVersion='7.0'; PowerShellVersion='7.0'; CmdletsToExport=@('Get-AuthenticodeSignature')}"
    )
    const env = { ...process.env, PSModulePath: root }
    const probe = `
      $ErrorActionPreference = 'Stop'
      $file = Join-Path $PSHOME 'powershell.exe'
      $signature = Get-AuthenticodeSignature -LiteralPath $file
      if ($signature.Path -ne $file -or $null -eq $signature.SignerCertificate) {
        throw 'No signature result'
      }
      if ($env:PSModulePath -like '*dn-incompatible-modules-*') { throw 'Inherited module path' }
    `
    runSignaturePowerShell(['-Command', probe], env)
    assert.equal(env.PSModulePath, root)
  }
)
