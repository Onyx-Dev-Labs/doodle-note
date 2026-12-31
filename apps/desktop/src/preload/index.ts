import { RECIPE_CHANNELS, type RecipesApi } from '../shared/recipes-api'
import {
  DICTATION_CANCEL_CHANNEL,
  DICTATION_APP_INFO_CHANNEL,
  DICTATION_CAPTURE_MOUSE_BUTTON_CHANNEL,
  DICTATION_SHORTCUT_RECORDING_CHANNEL,
  DICTATION_DICTIONARY_ADD_CHANNEL,
  DICTATION_DICTIONARY_CLEAR_LEARNED_CHANNEL,
  DICTATION_DICTIONARY_REMOVE_CHANNEL,
  DICTATION_COPY_LAST_CHANNEL,
  DICTATION_COPY_RECOVERY_CHANNEL,
  DICTATION_DISMISS_RECOVERY_CHANNEL,
  DICTATION_GET_STATUS_CHANNEL,
  DICTATION_OPEN_PRIVACY_CHANNEL,
  DICTATION_OPEN_SETTINGS_EVENT_CHANNEL,
  DICTATION_PASTE_LAST_CHANNEL,
  DICTATION_RUN_TRANSFORM_CHANNEL,
  DICTATION_UNDO_CHANGE_CHANNEL,
  DICTATION_VIEW_CHANGE_CHANNEL,
  DICTATION_REQUEST_PERMISSION_CHANNEL,
  DICTATION_SET_SETTINGS_CHANNEL,
  DICTATION_STATUS_EVENT_CHANNEL,
  DICTATION_TOGGLE_CHANNEL,
  DICTATION_VOICE_CANCEL_CHANNEL,
  DICTATION_VOICE_ENROLL_CHANNEL,
  DICTATION_VOICE_EVENT_CHANNEL,
  DICTATION_VOICE_FINISH_CHANNEL,
  DICTATION_VOICE_REMOVE_CHANNEL,
  type DictationApi,
  type DictationStatus,
  type VoiceEnrollEvent
} from '../shared/dictation-api'
import {
  SOURCES_SEARCH,
  SOURCES_CANCEL,
  SOURCES_RESOLVE,
  SOURCES_STATE,
  type SourcesApi
} from '../shared/source-api'
import {
  TEXT_IMPORT_PREVIEW,
  TEXT_IMPORT_COMMIT,
  TEXT_IMPORT_CANCEL,
  type TextImporterApi
} from '../shared/text-import-api'
import {
  STORAGE_STATUS_CHANNEL,
  STORAGE_RETRY_CHANNEL,
  STORAGE_PROGRESS_CHANNEL,
  type StorageProgress,
  STORAGE_CHOOSE_CHANNEL,
  STORAGE_CANCEL_CHANNEL,
  STORAGE_OPEN_CHANNEL,
  type StorageApi
} from '../shared/storage-api'
import {
  RECORDING_JOIN_RETRY_CHANNEL,
  RECORDING_JOIN_DISMISS_CHANNEL,
  RECORDING_REQUEST_CHANNEL,
  RECORDING_READY_CHANNEL,
  RECORDING_DELIVER_CHANNEL,
  RECORDING_ATTACH_CHANNEL,
  RECORDING_CANCEL_CHANNEL,
  RECORDING_STATE_CHANNEL,
  type RecordingApi,
  type RecordingStartRequest,
  type RecordingState
} from '../shared/recording-api'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  ENGINE_AUDIO_CHANNEL,
  ENGINE_BATCH_CONTROL_CHANNEL,
  ENGINE_BATCH_DATA_CHANNEL,
  ENGINE_BATCH_READ_CHANNEL,
  ENGINE_CAPTURE_CONTROL_CHANNEL,
  ENGINE_CAPTURE_STATUS_CHANNEL,
  ENGINE_EVENT_CHANNEL,
  ENGINE_LIST_DEVICES_CHANNEL,
  ENGINE_SET_INPUT_CHANNEL,
  ENGINE_TAP_SELFTEST_CHANNEL,
  ENGINE_START_CHANNEL,
  ENGINE_STOP_CHANNEL,
  ENGINE_SNAPSHOT_CHANNEL,
  type EngineCaptureControl,
  type EngineCaptureStatus,
  type EngineBatchControl,
  type EngineBatchMessage,
  type EngineApi,
  type EngineCommand,
  type EngineEvent,
  type EngineInputDevice,
  type EngineStartOptions,
  type EngineStartRequest
} from '../shared/engine-events'
import {
  AUDIO_CHANGED_CHANNEL,
  AUDIO_CLEAR_ALL_CHANNEL,
  AUDIO_DELETE_CHANNEL,
  AUDIO_LIST_CHANNEL,
  AUDIO_READ_CHANNEL,
  AUDIO_USAGE_CHANNEL,
  type AudioApi,
  type AudioFileData,
  type AudioPart,
  type AudioUsage
} from '../shared/audio-api'
import {
  IMPORT_AUDIO_CHANNEL,
  IMPORT_STATUS_CHANNEL,
  IMPORT_CANCEL_CHANNEL,
  IMPORT_RETRY_CHANNEL,
  IMPORT_PROGRESS_CHANNEL,
  IMPORT_RETRANSCRIBE_CHANNEL,
  type ImporterApi,
  type ImportProgress,
  type ImportResult,
  type RetranscribeResult
} from '../shared/import-api'
import {
  NOTES_ACTIVATE_MODEL_CHANNEL,
  NOTES_ASK_CHANNEL,
  NOTES_ASK_GLOBAL_CHANNEL,
  NOTES_ASK_GLOBAL_TOKEN_CHANNEL,
  NOTES_ASK_TOKEN_CHANNEL,
  NOTES_DOWNLOAD_PROGRESS_CHANNEL,
  NOTES_CANCEL_ENHANCE_CHANNEL,
  NOTES_ENHANCE_CHANNEL,
  NOTES_ENHANCE_PROGRESS_CHANNEL,
  NOTES_ENHANCE_TOKEN_CHANNEL,
  NOTES_GET_SETTINGS_CHANNEL,
  NOTES_GLOBAL_CHAT_CLEAR_CHANNEL,
  NOTES_GLOBAL_CHAT_GET_CHANNEL,
  NOTES_MODELS_CHANNEL,
  NOTES_CLOUD_MODELS_CHANNEL,
  type CloudModelsResult,
  type CloudProvider,
  NOTES_SET_SETTINGS_CHANNEL,
  NOTES_TEMPLATES_CHANNEL,
  type ActivateModelResult,
  type AskRequest,
  type AskResult,
  type AskTokenEvent,
  type DownloadProgressEvent,
  type EnhanceRequest,
  type EnhanceResult,
  type EnhanceProgressEvent,
  type EnhanceTokenEvent,
  type GlobalAskRequest,
  type GlobalAskResult,
  type GlobalAskTokenEvent,
  type GlobalChatEntry,
  type NotesApi,
  type NotesModelsResponse,
  type NotesSettingsUpdate,
  type NotesSettingsView,
  type NotesTemplateInfo
} from '../shared/notes-api'
import {
  MEETINGS_CHANGED_EVENT_CHANNEL,
  MEETINGS_DELETE_CHANNEL,
  MEETINGS_GET_CHANNEL,
  MEETINGS_LIST_CHANNEL,
  MEETINGS_SEARCH_CHANNEL,
  MEETINGS_UPSERT_CHANNEL,
  MEETINGS_SAVE_NOTES_CHANNEL,
  type MeetingTextPatch,
  type MeetingRecord,
  type MeetingSearchHit,
  type MeetingSummary,
  type MeetingUpsert,
  type MeetingsApi
} from '../shared/meetings-api'
import {
  FOLDERS_CREATE_CHANNEL,
  FOLDERS_DELETE_CHANNEL,
  FOLDERS_LIST_CHANNEL,
  FOLDERS_RENAME_CHANNEL,
  type FolderRecord,
  type FoldersApi
} from '../shared/folders-api'
import {
  AGENT_ACCESS_CONNECT_CLIENT_CHANNEL,
  AGENT_ACCESS_DISCONNECT_CLIENT_CHANNEL,
  AGENT_ACCESS_GET_CHANNEL,
  AGENT_ACCESS_SET_CHANNEL,
  type AgentAccessStatus,
  type IntegrationsApi,
  type McpClientId
} from '../shared/integrations-api'
import {
  UPDATE_CHECK_CHANNEL,
  UPDATE_CANCEL_CHANNEL,
  UPDATE_GET_STATE_CHANNEL,
  UPDATE_INSTALL_CHANNEL,
  UPDATE_STATE_EVENT_CHANNEL,
  type UpdateApi,
  type UpdateState
} from '../shared/update-api'
import { THEME_SET_SOURCE_CHANNEL, type ThemeApi, type ThemeSource } from '../shared/theme-api'
import {
  EXPORT_MEETING_CHANNEL,
  type ExporterApi,
  type ExportFormat,
  type ExportResult
} from '../shared/export-api'
import {
  WIZARD_PERMISSIONS_CHANNEL,
  WIZARD_PREFLIGHT_CHANNEL,
  WIZARD_PREFLIGHT_EVENT_CHANNEL,
  type WizardApi,
  type WizardPermissions,
  type WizardPreflightEvent,
  type WizardPreflightResult
} from '../shared/wizard-api'
import {
  DETECT_GET_STATE_CHANNEL,
  DETECT_MEETING_ENDED_CHANNEL,
  DETECT_SET_PREFS_CHANNEL,
  type DetectApi,
  type DetectPrefsUpdate,
  type DetectState
} from '../shared/detect-api'
import {
  MEDIA_SAVE_CHANNEL,
  type MediaApi,
  type MediaSaveRequest,
  type MediaSaveResult
} from '../shared/media-api'
import {
  SYNC_CONNECT_CHANNEL,
  SYNC_CANCEL_CONNECT_CHANNEL,
  SYNC_DISCONNECT_CHANNEL,
  SYNC_GET_STATUS_CHANNEL,
  SYNC_REMOTE_MCP_ELIGIBILITY_CHANNEL,
  SYNC_NOW_CHANNEL,
  SYNC_SHARE_CHANNEL,
  SYNC_SET_ENABLED_CHANNEL,
  SYNC_STATUS_EVENT_CHANNEL,
  type ShareResult,
  type SyncApi,
  type SyncStatus
} from '../shared/sync-api'
import {
  CALENDAR_ACCOUNT_CONNECT_CHANNEL,
  CALENDAR_ACCOUNT_REMOVE_CHANNEL,
  CALENDAR_AUTH_CANCEL_CHANNEL,
  CALENDAR_CONNECT_CHANNEL,
  CALENDAR_CONNECT_GOOGLE_CHANNEL,
  CALENDAR_DISCONNECT_CHANNEL,
  CALENDAR_DISCONNECT_GOOGLE_CHANNEL,
  CALENDAR_EVENTS_CHANNEL,
  CALENDAR_GET_STATE_CHANNEL,
  CALENDAR_REFRESH_CHANNEL,
  CALENDAR_DISMISS_PROMPT_CHANNEL,
  CALENDAR_SET_CONFIG_CHANNEL,
  CALENDAR_SET_PREFS_CHANNEL,
  CALENDAR_START_MEETING_CHANNEL,
  type CalendarApi,
  type CalendarConfigUpdate,
  type CalendarPrefsUpdate,
  type CalendarStartMeetingEvent,
  type CalendarState
} from '../shared/calendar-api'

const engineApi: EngineApi = {
  snapshot: (meetingId) => ipcRenderer.invoke(ENGINE_SNAPSHOT_CHANNEL, meetingId),
  start(command: EngineCommand, filePath?: string, opts?: EngineStartOptions): void {
    const request: EngineStartRequest = { command, filePath, opts }
    ipcRenderer.send(ENGINE_START_CHANNEL, request)
  },

  stop(): void {
    ipcRenderer.send(ENGINE_STOP_CHANNEL)
  },

  listInputDevices(): Promise<EngineInputDevice[]> {
    return ipcRenderer.invoke(ENGINE_LIST_DEVICES_CHANNEL) as Promise<EngineInputDevice[]>
  },

  setInputDevice(uid: string | null): void {
    ipcRenderer.send(ENGINE_SET_INPUT_CHANNEL, uid)
  },

  tapSelfTest(): Promise<{ ok: boolean; reason?: string }> {
    return ipcRenderer.invoke(ENGINE_TAP_SELFTEST_CHANNEL) as Promise<{
      ok: boolean
      reason?: string
    }>
  },

  onEvent(cb: (event: EngineEvent) => void): () => void {
    const listener = (_event: IpcRendererEvent, engineEvent: EngineEvent): void => {
      cb(engineEvent)
    }
    ipcRenderer.on(ENGINE_EVENT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(ENGINE_EVENT_CHANNEL, listener)
    }
  },

  onCaptureControl(cb: (control: EngineCaptureControl) => void): () => void {
    const listener = (_event: IpcRendererEvent, control: EngineCaptureControl): void => {
      cb(control)
    }
    ipcRenderer.on(ENGINE_CAPTURE_CONTROL_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(ENGINE_CAPTURE_CONTROL_CHANNEL, listener)
    }
  },

  sendAudio(sessionId: number, channel: string, samples: Float32Array): void {
    ipcRenderer.send(ENGINE_AUDIO_CHANNEL, { sessionId, channel, samples })
  },

  reportCaptureStatus(status: EngineCaptureStatus): void {
    ipcRenderer.send(ENGINE_CAPTURE_STATUS_CHANNEL, status)
  },

  onBatchControl(cb: (control: EngineBatchControl) => void): () => void {
    const listener = (_event: IpcRendererEvent, control: EngineBatchControl): void => {
      cb(control)
    }
    ipcRenderer.on(ENGINE_BATCH_CONTROL_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(ENGINE_BATCH_CONTROL_CHANNEL, listener)
    }
  },

  async readBatchAudio(jobId: string): Promise<ArrayBuffer> {
    const bytes = (await ipcRenderer.invoke(ENGINE_BATCH_READ_CHANNEL, jobId)) as Uint8Array
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  },

  sendBatchMessage(message: EngineBatchMessage): Promise<void> {
    return ipcRenderer.invoke(ENGINE_BATCH_DATA_CHANNEL, message) as Promise<void>
  }
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T): void => {
    cb(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const recipesApi: RecipesApi = {
  list: (meetingId) => ipcRenderer.invoke(RECIPE_CHANNELS.list, meetingId),
  save: (...args) => ipcRenderer.invoke(RECIPE_CHANNELS.save, ...args),
  run: (request) => ipcRenderer.invoke(RECIPE_CHANNELS.run, request),
  cancel: (identity) => ipcRenderer.invoke(RECIPE_CHANNELS.cancel, identity)
}

const notesApi: NotesApi = {
  templates(): Promise<NotesTemplateInfo[]> {
    return ipcRenderer.invoke(NOTES_TEMPLATES_CHANNEL) as Promise<NotesTemplateInfo[]>
  },

  models(): Promise<NotesModelsResponse> {
    return ipcRenderer.invoke(NOTES_MODELS_CHANNEL) as Promise<NotesModelsResponse>
  },

  activateModel(modelId: string): Promise<ActivateModelResult> {
    return ipcRenderer.invoke(NOTES_ACTIVATE_MODEL_CHANNEL, modelId) as Promise<ActivateModelResult>
  },

  cloudModels(provider: CloudProvider): Promise<CloudModelsResult> {
    return ipcRenderer.invoke(NOTES_CLOUD_MODELS_CHANNEL, provider) as Promise<CloudModelsResult>
  },

  getSettings(): Promise<NotesSettingsView> {
    return ipcRenderer.invoke(NOTES_GET_SETTINGS_CHANNEL) as Promise<NotesSettingsView>
  },

  setSettings(update: NotesSettingsUpdate): Promise<NotesSettingsView> {
    return ipcRenderer.invoke(NOTES_SET_SETTINGS_CHANNEL, update) as Promise<NotesSettingsView>
  },

  cancelEnhance(identity) {
    return ipcRenderer.invoke(NOTES_CANCEL_ENHANCE_CHANNEL, identity) as Promise<boolean>
  },

  enhance(input: EnhanceRequest): Promise<EnhanceResult> {
    return ipcRenderer.invoke(NOTES_ENHANCE_CHANNEL, input) as Promise<EnhanceResult>
  },

  ask(req: AskRequest): Promise<AskResult> {
    return ipcRenderer.invoke(NOTES_ASK_CHANNEL, req) as Promise<AskResult>
  },

  askGlobal(req: GlobalAskRequest): Promise<GlobalAskResult> {
    return ipcRenderer.invoke(NOTES_ASK_GLOBAL_CHANNEL, req) as Promise<GlobalAskResult>
  },

  getGlobalChat(): Promise<GlobalChatEntry[]> {
    return ipcRenderer.invoke(NOTES_GLOBAL_CHAT_GET_CHANNEL) as Promise<GlobalChatEntry[]>
  },

  clearGlobalChat(): Promise<void> {
    return ipcRenderer.invoke(NOTES_GLOBAL_CHAT_CLEAR_CHANNEL) as Promise<void>
  },

  onDownloadProgress(cb: (ev: DownloadProgressEvent) => void): () => void {
    return subscribe(NOTES_DOWNLOAD_PROGRESS_CHANNEL, cb)
  },

  onEnhanceToken(cb: (ev: EnhanceTokenEvent) => void): () => void {
    return subscribe(NOTES_ENHANCE_TOKEN_CHANNEL, cb)
  },

  onEnhanceProgress(cb: (ev: EnhanceProgressEvent) => void): () => void {
    return subscribe(NOTES_ENHANCE_PROGRESS_CHANNEL, cb)
  },

  onAskToken(cb: (ev: AskTokenEvent) => void): () => void {
    return subscribe(NOTES_ASK_TOKEN_CHANNEL, cb)
  },

  onGlobalAskToken(cb: (ev: GlobalAskTokenEvent) => void): () => void {
    return subscribe(NOTES_ASK_GLOBAL_TOKEN_CHANNEL, cb)
  }
}

const meetingsApi: MeetingsApi = {
  search(query: string): Promise<MeetingSearchHit[]> {
    return ipcRenderer.invoke(MEETINGS_SEARCH_CHANNEL, query) as Promise<MeetingSearchHit[]>
  },

  list(): Promise<MeetingSummary[]> {
    return ipcRenderer.invoke(MEETINGS_LIST_CHANNEL) as Promise<MeetingSummary[]>
  },

  get(id: string): Promise<MeetingRecord | null> {
    return ipcRenderer.invoke(MEETINGS_GET_CHANNEL, id) as Promise<MeetingRecord | null>
  },

  upsert(meeting: MeetingUpsert): Promise<MeetingRecord> {
    return ipcRenderer.invoke(MEETINGS_UPSERT_CHANNEL, meeting) as Promise<MeetingRecord>
  },

  saveNotes(patch: MeetingTextPatch): Promise<MeetingRecord> {
    return ipcRenderer.invoke(MEETINGS_SAVE_NOTES_CHANNEL, patch) as Promise<MeetingRecord>
  },

  delete(id: string): Promise<void> {
    return ipcRenderer.invoke(MEETINGS_DELETE_CHANNEL, id) as Promise<void>
  },
  onChanged(cb) {
    const listener = (): void => cb()
    ipcRenderer.on(MEETINGS_CHANGED_EVENT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(MEETINGS_CHANGED_EVENT_CHANNEL, listener)
    }
  }
}

const foldersApi: FoldersApi = {
  list(): Promise<FolderRecord[]> {
    return ipcRenderer.invoke(FOLDERS_LIST_CHANNEL) as Promise<FolderRecord[]>
  },

  create(name: string): Promise<FolderRecord> {
    return ipcRenderer.invoke(FOLDERS_CREATE_CHANNEL, name) as Promise<FolderRecord>
  },

  rename(id: string, name: string): Promise<FolderRecord | null> {
    return ipcRenderer.invoke(FOLDERS_RENAME_CHANNEL, id, name) as Promise<FolderRecord | null>
  },

  remove(id: string): Promise<void> {
    return ipcRenderer.invoke(FOLDERS_DELETE_CHANNEL, id) as Promise<void>
  }
}

const recordingApi: RecordingApi = {
  retryJoin: (requestId) => ipcRenderer.invoke(RECORDING_JOIN_RETRY_CHANNEL, requestId),
  dismissJoin: (requestId) => ipcRenderer.invoke(RECORDING_JOIN_DISMISS_CHANNEL, requestId),
  requestStart: (event) => ipcRenderer.invoke(RECORDING_REQUEST_CHANNEL, event),
  ready: (eligible) => ipcRenderer.invoke(RECORDING_READY_CHANNEL, eligible),
  attach: (requestId, meetingId) =>
    ipcRenderer.invoke(RECORDING_ATTACH_CHANNEL, requestId, meetingId),
  cancel: (requestId) => ipcRenderer.invoke(RECORDING_CANCEL_CHANNEL, requestId),
  onStart(cb) {
    const listener = (_event: IpcRendererEvent, request: RecordingStartRequest): void => cb(request)
    ipcRenderer.on(RECORDING_DELIVER_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(RECORDING_DELIVER_CHANNEL, listener)
    }
  },
  onState(cb) {
    const listener = (_event: IpcRendererEvent, state: RecordingState): void => cb(state)
    ipcRenderer.on(RECORDING_STATE_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(RECORDING_STATE_CHANNEL, listener)
    }
  }
}

const calendarApi: CalendarApi = {
  connectAccount: (provider, accountId) =>
    ipcRenderer.invoke(CALENDAR_ACCOUNT_CONNECT_CHANNEL, { provider, accountId }),
  removeAccount: (accountId) => ipcRenderer.invoke(CALENDAR_ACCOUNT_REMOVE_CHANNEL, accountId),
  cancelAuth: () => ipcRenderer.invoke(CALENDAR_AUTH_CANCEL_CHANNEL),
  getState(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_GET_STATE_CHANNEL) as Promise<CalendarState>
  },

  setConfig(config: CalendarConfigUpdate): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_SET_CONFIG_CHANNEL, config) as Promise<CalendarState>
  },

  setPrefs(update: CalendarPrefsUpdate): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_SET_PREFS_CHANNEL, update) as Promise<CalendarState>
  },

  connect(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_CONNECT_CHANNEL) as Promise<CalendarState>
  },

  disconnect(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_DISCONNECT_CHANNEL) as Promise<CalendarState>
  },

  connectGoogle(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_CONNECT_GOOGLE_CHANNEL) as Promise<CalendarState>
  },

  disconnectGoogle(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_DISCONNECT_GOOGLE_CHANNEL) as Promise<CalendarState>
  },

  refresh(): Promise<CalendarState> {
    return ipcRenderer.invoke(CALENDAR_REFRESH_CHANNEL) as Promise<CalendarState>
  },

  dismissPrompt(): Promise<void> {
    return ipcRenderer.invoke(CALENDAR_DISMISS_PROMPT_CHANNEL) as Promise<void>
  },

  onEvents(cb: (state: CalendarState) => void): () => void {
    return subscribe(CALENDAR_EVENTS_CHANNEL, cb)
  },

  onStartMeeting(cb: (ev: CalendarStartMeetingEvent) => void): () => void {
    return subscribe(CALENDAR_START_MEETING_CHANNEL, cb)
  }
}

const syncApi: SyncApi = {
  getRemoteMcpEligibility(): Promise<boolean> {
    return ipcRenderer.invoke(SYNC_REMOTE_MCP_ELIGIBILITY_CHANNEL) as Promise<boolean>
  },
  reader(request: unknown): Promise<unknown> {
    return ipcRenderer.invoke('sync:reader', request)
  },
  share(meetingId: string): Promise<ShareResult> {
    return ipcRenderer.invoke(SYNC_SHARE_CHANNEL, meetingId) as Promise<ShareResult>
  },

  getStatus(): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_GET_STATUS_CHANNEL) as Promise<SyncStatus>
  },

  connect(): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_CONNECT_CHANNEL) as Promise<SyncStatus>
  },

  cancelConnect(): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_CANCEL_CONNECT_CHANNEL) as Promise<SyncStatus>
  },

  disconnect(): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_DISCONNECT_CHANNEL) as Promise<SyncStatus>
  },

  setEnabled(enabled: boolean): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_SET_ENABLED_CHANNEL, enabled) as Promise<SyncStatus>
  },

  syncNow(): Promise<SyncStatus> {
    return ipcRenderer.invoke(SYNC_NOW_CHANNEL) as Promise<SyncStatus>
  },

  onStatus(cb: (status: SyncStatus) => void): () => void {
    return subscribe(SYNC_STATUS_EVENT_CHANNEL, cb)
  }
}

const mediaApi: MediaApi = {
  save(request: MediaSaveRequest): Promise<MediaSaveResult> {
    return ipcRenderer.invoke(MEDIA_SAVE_CHANNEL, request) as Promise<MediaSaveResult>
  }
}

const themeApi: ThemeApi = {
  setSource(source: ThemeSource): void {
    ipcRenderer.send(THEME_SET_SOURCE_CHANNEL, source)
  }
}

const updateApi: UpdateApi = {
  getState(): Promise<UpdateState> {
    return ipcRenderer.invoke(UPDATE_GET_STATE_CHANNEL) as Promise<UpdateState>
  },

  check(): Promise<UpdateState> {
    return ipcRenderer.invoke(UPDATE_CHECK_CHANNEL) as Promise<UpdateState>
  },

  cancel(): Promise<void> {
    return ipcRenderer.invoke(UPDATE_CANCEL_CHANNEL) as Promise<void>
  },

  install(): Promise<void> {
    return ipcRenderer.invoke(UPDATE_INSTALL_CHANNEL) as Promise<void>
  },

  onState(cb: (state: UpdateState) => void): () => void {
    return subscribe(UPDATE_STATE_EVENT_CHANNEL, cb)
  }
}

const detectApi: DetectApi = {
  getState(): Promise<DetectState> {
    return ipcRenderer.invoke(DETECT_GET_STATE_CHANNEL) as Promise<DetectState>
  },

  setPrefs(update: DetectPrefsUpdate): Promise<DetectState> {
    return ipcRenderer.invoke(DETECT_SET_PREFS_CHANNEL, update) as Promise<DetectState>
  },

  onMeetingEnded(cb: () => void): () => void {
    return subscribe(DETECT_MEETING_ENDED_CHANNEL, cb)
  }
}

const integrationsApi: IntegrationsApi = {
  getAgentAccess(): Promise<AgentAccessStatus> {
    return ipcRenderer.invoke(AGENT_ACCESS_GET_CHANNEL) as Promise<AgentAccessStatus>
  },

  setAgentAccess(enabled: boolean): Promise<AgentAccessStatus> {
    return ipcRenderer.invoke(AGENT_ACCESS_SET_CHANNEL, enabled) as Promise<AgentAccessStatus>
  },

  connectClient(id: McpClientId): Promise<AgentAccessStatus> {
    return ipcRenderer.invoke(AGENT_ACCESS_CONNECT_CLIENT_CHANNEL, id) as Promise<AgentAccessStatus>
  },

  disconnectClient(id: McpClientId): Promise<AgentAccessStatus> {
    return ipcRenderer.invoke(
      AGENT_ACCESS_DISCONNECT_CLIENT_CHANNEL,
      id
    ) as Promise<AgentAccessStatus>
  }
}

const textImporterApi: TextImporterApi = {
  preview: () => ipcRenderer.invoke(TEXT_IMPORT_PREVIEW),
  commit: (token) => ipcRenderer.invoke(TEXT_IMPORT_COMMIT, token),
  cancel: (token) => ipcRenderer.invoke(TEXT_IMPORT_CANCEL, token)
}

const importerApi: ImporterApi = {
  getStatus(): Promise<ImportProgress | null> {
    return ipcRenderer.invoke(IMPORT_STATUS_CHANNEL) as Promise<ImportProgress | null>
  },
  cancel(jobId: string): Promise<ImportProgress | null> {
    return ipcRenderer.invoke(IMPORT_CANCEL_CHANNEL, jobId) as Promise<ImportProgress | null>
  },
  retry(jobId: string): Promise<ImportResult> {
    return ipcRenderer.invoke(IMPORT_RETRY_CHANNEL, jobId) as Promise<ImportResult>
  },
  importAudio(): Promise<ImportResult> {
    return ipcRenderer.invoke(IMPORT_AUDIO_CHANNEL) as Promise<ImportResult>
  },

  retranscribe(meetingId: string): Promise<RetranscribeResult> {
    return ipcRenderer.invoke(IMPORT_RETRANSCRIBE_CHANNEL, meetingId) as Promise<RetranscribeResult>
  },

  onProgress(cb: (progress: ImportProgress) => void): () => void {
    return subscribe(IMPORT_PROGRESS_CHANNEL, cb)
  }
}

const exporterApi: ExporterApi = {
  exportMeeting(meetingId: string, format: ExportFormat): Promise<ExportResult> {
    return ipcRenderer.invoke(EXPORT_MEETING_CHANNEL, meetingId, format) as Promise<ExportResult>
  }
}

const wizardApi: WizardApi = {
  runPreflight(): Promise<WizardPreflightResult> {
    return ipcRenderer.invoke(WIZARD_PREFLIGHT_CHANNEL) as Promise<WizardPreflightResult>
  },

  getPermissions(): Promise<WizardPermissions> {
    return ipcRenderer.invoke(WIZARD_PERMISSIONS_CHANNEL) as Promise<WizardPermissions>
  },

  onPreflightEvent(cb: (ev: WizardPreflightEvent) => void): () => void {
    return subscribe(WIZARD_PREFLIGHT_EVENT_CHANNEL, cb)
  }
}

const audioApi: AudioApi = {
  onChanged: (cb) => subscribe(AUDIO_CHANGED_CHANNEL, cb),
  list(meetingId: string): Promise<AudioPart[]> {
    return ipcRenderer.invoke(AUDIO_LIST_CHANNEL, meetingId) as Promise<AudioPart[]>
  },

  read(url: string, offset?: number): Promise<AudioFileData | null> {
    return ipcRenderer.invoke(AUDIO_READ_CHANNEL, url, offset) as Promise<AudioFileData | null>
  },

  deleteFor(meetingId: string): Promise<void> {
    return ipcRenderer.invoke(AUDIO_DELETE_CHANNEL, meetingId) as Promise<void>
  },

  clearAll(): Promise<void> {
    return ipcRenderer.invoke(AUDIO_CLEAR_ALL_CHANNEL) as Promise<void>
  },

  usage(): Promise<AudioUsage> {
    return ipcRenderer.invoke(AUDIO_USAGE_CHANNEL) as Promise<AudioUsage>
  }
}

const dictationApi: DictationApi = {
  getStatus: () => ipcRenderer.invoke(DICTATION_GET_STATUS_CHANNEL),
  setSettings: (update) => ipcRenderer.invoke(DICTATION_SET_SETTINGS_CHANNEL, update),
  toggle: () => ipcRenderer.invoke(DICTATION_TOGGLE_CHANNEL),
  cancel: () => ipcRenderer.invoke(DICTATION_CANCEL_CHANNEL),
  pasteLast: () => ipcRenderer.invoke(DICTATION_PASTE_LAST_CHANNEL),
  copyLast: () => ipcRenderer.invoke(DICTATION_COPY_LAST_CHANNEL),
  runTransform: (id) => ipcRenderer.invoke(DICTATION_RUN_TRANSFORM_CHANNEL, id),
  viewLastChange: () => ipcRenderer.invoke(DICTATION_VIEW_CHANGE_CHANNEL),
  undoLastChange: () => ipcRenderer.invoke(DICTATION_UNDO_CHANGE_CHANNEL),
  requestPermission: (pane) => ipcRenderer.invoke(DICTATION_REQUEST_PERMISSION_CHANNEL, pane),
  setShortcutRecording: (active) =>
    ipcRenderer.invoke(DICTATION_SHORTCUT_RECORDING_CHANNEL, active),
  captureMouseButton: () => ipcRenderer.invoke(DICTATION_CAPTURE_MOUSE_BUTTON_CHANNEL),
  getAppInfo: (bundleIds) => ipcRenderer.invoke(DICTATION_APP_INFO_CHANNEL, bundleIds),
  addDictionaryEntry: (entry) => ipcRenderer.invoke(DICTATION_DICTIONARY_ADD_CHANNEL, entry),
  removeDictionaryEntry: (id) => ipcRenderer.invoke(DICTATION_DICTIONARY_REMOVE_CHANNEL, id),
  clearLearnedEntries: () => ipcRenderer.invoke(DICTATION_DICTIONARY_CLEAR_LEARNED_CHANNEL),
  enrollVoice: () => ipcRenderer.invoke(DICTATION_VOICE_ENROLL_CHANNEL),
  finishVoiceEnroll: () => ipcRenderer.invoke(DICTATION_VOICE_FINISH_CHANNEL),
  cancelVoiceEnroll: () => ipcRenderer.invoke(DICTATION_VOICE_CANCEL_CHANNEL),
  removeVoice: () => ipcRenderer.invoke(DICTATION_VOICE_REMOVE_CHANNEL),
  onVoiceEvent: (callback) => {
    const listener = (_event: IpcRendererEvent, event: VoiceEnrollEvent): void => callback(event)
    ipcRenderer.on(DICTATION_VOICE_EVENT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(DICTATION_VOICE_EVENT_CHANNEL, listener)
    }
  },
  copyRecovery: (gen) => ipcRenderer.invoke(DICTATION_COPY_RECOVERY_CHANNEL, gen),
  dismissRecovery: (gen) => ipcRenderer.invoke(DICTATION_DISMISS_RECOVERY_CHANNEL, gen),
  openPrivacySettings: (pane) => ipcRenderer.invoke(DICTATION_OPEN_PRIVACY_CHANNEL, pane),
  onStatus: (callback) => {
    const listener = (_event: IpcRendererEvent, status: DictationStatus): void => callback(status)
    ipcRenderer.on(DICTATION_STATUS_EVENT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(DICTATION_STATUS_EVENT_CHANNEL, listener)
    }
  },
  onOpenSettings: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on(DICTATION_OPEN_SETTINGS_EVENT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(DICTATION_OPEN_SETTINGS_EVENT_CHANNEL, listener)
    }
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('dictation', dictationApi)
    contextBridge.exposeInMainWorld('storage', {
      status: () => ipcRenderer.invoke(STORAGE_STATUS_CHANNEL),
      retry: () => ipcRenderer.invoke(STORAGE_RETRY_CHANNEL),
      onProgress: (callback) => {
        const listener = (_event: Electron.IpcRendererEvent, progress: StorageProgress): void =>
          callback(progress)
        ipcRenderer.on(STORAGE_PROGRESS_CHANNEL, listener)
        return () => {
          ipcRenderer.removeListener(STORAGE_PROGRESS_CHANNEL, listener)
        }
      },
      choose: () => ipcRenderer.invoke(STORAGE_CHOOSE_CHANNEL),
      cancel: () => ipcRenderer.invoke(STORAGE_CANCEL_CHANNEL),
      open: () => ipcRenderer.invoke(STORAGE_OPEN_CHANNEL)
    } satisfies StorageApi)
    contextBridge.exposeInMainWorld('engine', engineApi)
    contextBridge.exposeInMainWorld('notes', notesApi)
    contextBridge.exposeInMainWorld('recipes', recipesApi)
    contextBridge.exposeInMainWorld('meetings', meetingsApi)
    contextBridge.exposeInMainWorld('sources', {
      cancel: () => ipcRenderer.invoke(SOURCES_CANCEL),
      search: (query, limit) => ipcRenderer.invoke(SOURCES_SEARCH, query, limit),
      resolve: (anchor) => ipcRenderer.invoke(SOURCES_RESOLVE, anchor),
      state: () => ipcRenderer.invoke(SOURCES_STATE)
    } satisfies SourcesApi)
    contextBridge.exposeInMainWorld('folders', foldersApi)
    contextBridge.exposeInMainWorld('calendar', calendarApi)
    contextBridge.exposeInMainWorld('recording', recordingApi)
    contextBridge.exposeInMainWorld('sync', syncApi)
    contextBridge.exposeInMainWorld('media', mediaApi)
    contextBridge.exposeInMainWorld('detect', detectApi)
    contextBridge.exposeInMainWorld('themeNative', themeApi)
    contextBridge.exposeInMainWorld('updates', updateApi)
    contextBridge.exposeInMainWorld('integrations', integrationsApi)
    contextBridge.exposeInMainWorld('audio', audioApi)
    contextBridge.exposeInMainWorld('importer', importerApi)
    contextBridge.exposeInMainWorld('textImporter', textImporterApi)
    contextBridge.exposeInMainWorld('wizard', wizardApi)
    contextBridge.exposeInMainWorld('exporter', exporterApi)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (defined in index.d.ts)
  window.engine = engineApi
  // @ts-ignore (defined in index.d.ts)
  window.notes = notesApi
  // @ts-ignore (defined in index.d.ts)
  window.meetings = meetingsApi
  // @ts-ignore (defined in index.d.ts)
  window.folders = foldersApi
  // @ts-ignore (defined in index.d.ts)
  window.calendar = calendarApi
  // @ts-ignore (defined in index.d.ts)
  window.recording = recordingApi
  // @ts-ignore (defined in index.d.ts)
  window.sync = syncApi
  // @ts-ignore (defined in index.d.ts)
  window.media = mediaApi
  // @ts-ignore (defined in index.d.ts)
  window.detect = detectApi
  // @ts-ignore (defined in index.d.ts)
  window.themeNative = themeApi
  // @ts-ignore (defined in index.d.ts)
  window.updates = updateApi
  // @ts-ignore (defined in index.d.ts)
  window.integrations = integrationsApi
  // @ts-ignore (defined in index.d.ts)
  window.audio = audioApi
  // @ts-ignore (defined in index.d.ts)
  window.importer = importerApi
  Object.assign(window, { textImporter: textImporterApi })
  // @ts-ignore (defined in index.d.ts)
  window.wizard = wizardApi
  // @ts-ignore (defined in index.d.ts)
  window.exporter = exporterApi
  Object.assign(window, { dictation: dictationApi })
}
