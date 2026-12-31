// Local notes use the user's system runtime. Never ship a copy from the build
// host or a transitive dependency, even in a signed candidate.
const { readdirSync } = require('node:fs')
const { join } = require('node:path')

function rejectRuntime(name, directory) {
  if (
    /^(?:msvcp|vcruntime|concrt|vcomp|vcamp|vccorlib)140\w*\.dll$/i.test(name) ||
    /^vc_?redist[\w.-]*\.(?:exe|msi)$/i.test(name) ||
    /^Microsoft\.VC\d+\..*\.msm$/i.test(name)
  )
    throw new Error(`Bundled Visual C++ runtime: ${join(directory, name)}`)
}

function checkArchive(files, directory) {
  for (const [name, entry] of Object.entries(files)) {
    rejectRuntime(name, directory)
    if (entry.files) checkArchive(entry.files, join(directory, name))
  }
}

function checkDirectory(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    rejectRuntime(entry.name, directory)
    if (entry.isDirectory()) checkDirectory(join(directory, entry.name))
  }
}

function verifyWindowsPackage(appOutDir) {
  const { getRawHeader } = require('@electron/asar')
  const { header } = getRawHeader(join(appOutDir, 'resources', 'app.asar'))
  const expected = ['node_modules', 'out', 'package.json']
  const entries = Object.keys(header.files)
  if (entries.length !== expected.length || entries.some((name) => !expected.includes(name)))
    throw new Error(`Unexpected Windows app archive contents: ${entries.join(', ')}`)
  checkArchive(header.files, 'app.asar')
  checkDirectory(appOutDir)
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName === 'win32') verifyWindowsPackage(context.appOutDir)
}
module.exports.verifyWindowsPackage = verifyWindowsPackage
