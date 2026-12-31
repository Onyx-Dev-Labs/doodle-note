import type { EngineStatusEvent } from '../../../shared/engine-events'

interface CaptureStatusState {
  captureId?: string
  savedAudioFailures?: import('@repo/meetings-store/types').SavedAudioFailures
  phase: 'idle' | 'starting' | 'recording' | 'finishing' | 'ended'
  statusText: string
  transcribing: boolean
}

/** Only deliberate lifecycle copy belongs in the recorder, never raw engine diagnostics. */
export function applyCaptureStatus<T extends CaptureStatusState>(
  state: T,
  ev: EngineStatusEvent
): T {
  if (state.phase === 'idle' || state.phase === 'ended') return state
  if (ev.captureId && ev.captureId !== state.captureId) return state
  switch (ev.stage) {
    case 'audio_save_failed':
      return ev.channel === 'mic' || ev.channel === 'system'
        ? { ...state, savedAudioFailures: { ...state.savedAudioFailures, [ev.channel]: true } }
        : state
    case 'capture_suspended':
    case 'capture_reconnecting':
    case 'capture_reconnected':
      if (state.phase !== 'recording') return state
      return {
        ...state,
        statusText:
          ev.stage === 'capture_suspended'
            ? 'Audio paused during sleep'
            : ev.stage === 'capture_reconnecting'
              ? 'Reconnecting audio… Some speech may be missed.'
              : ''
      }
    case 'requesting_permission': {
      if (state.phase !== 'starting') return state
      const permission =
        ev.permission === 'microphone'
          ? 'microphone'
          : ev.permission === 'system_audio' || ev.permission === 'screen_system_audio'
            ? 'system audio'
            : 'recording'
      return { ...state, statusText: `Allow ${permission} access to start recording…` }
    }
    case 'permission_granted': // Compatibility with older sidecars; authorization is not readiness.
    case 'starting_capture':
      return state.phase === 'starting' ? { ...state, statusText: 'Starting…' } : state
    case 'loading_models':
    case 'serve_loading_models':
    case 'extracting_model':
      return state.phase === 'starting'
        ? { ...state, statusText: 'Preparing transcription…' }
        : state
    case 'downloading_model':
      return state.phase === 'starting'
        ? { ...state, statusText: 'Downloading transcription model…' }
        : state
    case 'transcribing':
      return {
        ...state,
        transcribing: true,
        statusText: state.phase === 'starting' ? 'Starting…' : state.statusText
      }
    case 'finishing':
    case 'saving_audio':
      return { ...state, phase: 'finishing', statusText: 'Finishing up…' }
    case 'refining_transcript':
      return { ...state, phase: 'finishing', statusText: 'Improving transcript locally…' }
    default:
      return state
  }
}
