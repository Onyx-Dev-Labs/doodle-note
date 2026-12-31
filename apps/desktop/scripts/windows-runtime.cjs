// electron-builder afterPack hook. Only use an explicitly provided, licensed
// Visual Studio redist directory. Never gather DLLs from PATH or another app.
const { execFileSync } = require('node:child_process')
const { copyFileSync, lstatSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const runtimeFiles = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']

function verifyAppArchive(appOutDir) {
  const { getRawHeader } = require('@electron/asar')
  const { header } = getRawHeader(join(appOutDir, 'resources', 'app.asar'))
  const expected = ['node_modules', 'out', 'package.json']
  const entries = Object.keys(header.files)
  if (entries.length !== expected.length || entries.some((name) => !expected.includes(name)))
    throw new Error(`Unexpected Windows app archive contents: ${entries.join(', ')}`)
}

function verifyRuntime(directory) {
  for (const name of runtimeFiles) {
    const file = join(directory, name)
    if (!lstatSync(file).isFile()) throw new Error(`Expected a regular file for ${name}`)
    const bytes = readFileSync(file)
    const header = bytes.length >= 64 ? bytes.readUInt32LE(60) : 0
    if (
      !header ||
      header + 6 > bytes.length ||
      bytes.toString('ascii', 0, 2) !== 'MZ' ||
      bytes.readUInt32LE(header) !== 0x4550 ||
      bytes.readUInt16LE(header + 4) !== 0x8664
    )
      throw new Error(`Expected a Windows x64 runtime DLL for ${name}`)
  }
  if (process.platform !== 'win32')
    throw new Error('Verify Microsoft runtime signatures on Windows.')
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
    $ErrorActionPreference = 'Stop'
    foreach ($file in ($env:DOODLE_CRT_FILES -split ',')) {
      $sig = Get-AuthenticodeSignature -LiteralPath (Join-Path $env:DOODLE_CRT_PATH $file)
      if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') {
        throw "Missing valid Microsoft signature on $file"
      }
    }
  `
    ],
    {
      env: { ...process.env, DOODLE_CRT_PATH: directory, DOODLE_CRT_FILES: runtimeFiles.join(',') },
      stdio: 'inherit'
    }
  )
}

module.exports = async function afterPack(context, source = process.env.DOODLENOTE_VC_REDIST_DIR) {
  if (context.electronPlatformName !== 'win32') return
  verifyAppArchive(context.appOutDir)
  if (!source) {
    if (context.packager?.config?.forceCodeSigning)
      throw new Error('Set DOODLENOTE_VC_REDIST_DIR before signing the Windows build.')
    console.warn(
      'Local notes require the Microsoft Visual C++ x64 Redistributable on this QA build.'
    )
    return
  }
  verifyRuntime(source)
  for (const name of runtimeFiles) copyFileSync(join(source, name), join(context.appOutDir, name))
  verifyRuntime(context.appOutDir)
}
module.exports.verifyRuntime = verifyRuntime
module.exports.verifyAppArchive = verifyAppArchive
