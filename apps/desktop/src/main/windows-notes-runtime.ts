import type { WindowsNotesRuntimeIssue } from '../shared/notes-api'

// These are the imports of the x64 llama CPU backend. Probe the system copy
// only, never the working directory or PATH. Cache the bindings, not the result.
const required = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']
let probe: ((name: string) => boolean) | undefined

function systemLibraryLoads(name: string): boolean {
  if (!probe) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const kernel = (require('koffi') as typeof import('koffi')).load('kernel32.dll')
    const load = kernel.func(
      'void *LoadLibraryExW(const char16_t *name, void *file, uint32_t flags)'
    )
    const release = kernel.func('int FreeLibrary(void *module)')
    const LOAD_LIBRARY_SEARCH_SYSTEM32 = 0x800
    probe = (dll) => {
      const handle = load(dll, null, LOAD_LIBRARY_SEARCH_SYSTEM32)
      if (!handle) return false
      release(handle)
      return true
    }
  }
  return probe(name)
}

export function windowsNotesRuntimeIssue(
  platform = process.platform,
  canLoad = systemLibraryLoads
): WindowsNotesRuntimeIssue | undefined {
  if (platform !== 'win32') return
  try {
    return required.every(canLoad) ? undefined : 'missing'
  } catch (error) {
    console.warn('[notes] Could not check the Windows runtime', error)
    return 'check-failed'
  }
}

export function requireNotesRuntime(): void {
  const issue = windowsNotesRuntimeIssue()
  if (issue === 'missing')
    throw new Error(
      'On-device notes need Microsoft Visual C++ (x64). Open Settings → Notes model to install or repair it.'
    )
  if (issue)
    throw new Error('Could not check Microsoft Visual C++ (x64). Retry in Settings → Notes model.')
}
