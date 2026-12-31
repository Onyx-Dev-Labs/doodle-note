import { useState } from 'react'
import type { NotesModelsResponse, WindowsNotesRuntimeIssue } from '../../shared/notes-api'

export function WindowsRuntimeNotice({
  issue,
  onCheck
}: {
  issue: WindowsNotesRuntimeIssue
  onCheck: (response: NotesModelsResponse) => void
}): React.JSX.Element {
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')

  async function recheck(): Promise<void> {
    setChecking(true)
    setMessage('')
    try {
      const response = await window.notes.models()
      onCheck(response)
      if (response.windowsRuntimeIssue === 'missing')
        setMessage(
          'Still unavailable. Finish installing or repairing the runtime, then check again.'
        )
      else if (response.windowsRuntimeIssue) setMessage('Check failed. Try restarting DoodleNote.')
    } catch {
      setMessage('Could not check this computer. Please try again.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="runtime-notice">
      <strong>Set up on-device notes</strong>
      <p>
        {issue === 'missing'
          ? 'Download Microsoft Visual C++ (x64), run the installer, then check again.'
          : 'DoodleNote couldn’t check Microsoft Visual C++ (x64). Try checking again.'}{' '}
        You can still record and transcribe meetings.
      </p>
      <div className="model-action">
        {issue === 'missing' && (
          <a href="https://aka.ms/vc14/vc_redist.x64.exe" target="_blank" rel="noreferrer">
            Download from Microsoft
          </a>
        )}
        <button type="button" disabled={checking} onClick={() => void recheck()}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <div role="status">{message}</div>
    </div>
  )
}
