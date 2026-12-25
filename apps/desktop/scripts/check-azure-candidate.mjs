import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { verifyWindowsRelease } from './verify-windows-candidate.mjs'

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const directory = fileURLToPath(new URL('../release/', import.meta.url))
await verifyWindowsRelease(directory, version, { artifactSigning: true })
