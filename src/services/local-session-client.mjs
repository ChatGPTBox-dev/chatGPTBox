import Browser from 'webextension-polyfill'
import { v4 as uuidv4 } from 'uuid'
import { LOCAL_SESSION_IMPORT_STORAGE_PREFIX } from './storage-keys.mjs'
import { hashSessionContentRevision } from '../components/ConversationCard/session.mjs'

async function requestLocalSession(operation, ...args) {
  const response = await Browser.runtime.sendMessage({
    type: 'LOCAL_SESSION',
    data: { operation, args },
  })
  if (response?.error === 'AMBIGUOUS_PROVIDER_RESTORE')
    throw new Error(
      'Import canceled. Check provider addresses and API keys before importing a partial backup.',
    )
  if (response?.ok !== true) throw new Error('Could not access local conversations')
  return response.value
}

// The background acknowledges writes and initialization before the extension page
// reads the latest storage snapshot. No full-history runtime response is needed.
async function readSessions() {
  const { sessions } = await Browser.storage.local.get('sessions')
  if (!Array.isArray(sessions) || sessions.length === 0) {
    await requestLocalSession('getSessions')
    const initialized = await Browser.storage.local.get('sessions')
    if (!Array.isArray(initialized.sessions) || initialized.sessions.length === 0)
      throw new Error('Could not access local conversations')
    return initialized.sessions
  }
  return sessions
}

async function requestSessions(operation, ...args) {
  await requestLocalSession(operation, ...args)
  return readSessions()
}

export async function createSession(session) {
  if (session !== undefined) return requestLocalSession('archiveSession', session)
  const sessionId = await requestLocalSession('createSession')
  const currentSessions = await readSessions()
  const created = currentSessions.find((item) => item.sessionId === sessionId)
  if (!created) throw new Error('Could not access local conversations')
  return { session: created, currentSessions }
}

export async function importLocalData(data) {
  // Store locally rather than transferring an arbitrarily large backup as a runtime message.
  const key = LOCAL_SESSION_IMPORT_STORAGE_PREFIX + Date.now() + ':' + uuidv4()
  try {
    await Browser.storage.local.set({ [key]: data })
    return await requestLocalSession('importStagedLocalData', key)
  } finally {
    await Browser.storage.local.remove(key).catch(() => {})
  }
}

// A committed deletion/reset must not be reported as an unsuccessful mutation
// merely because the subsequent storage snapshot is unavailable.
async function mutateSessions(operation, ...args) {
  await requestLocalSession(operation, ...args)
  return readSessions().catch((error) => {
    console.warn('[IndependentPanel] Failed to refresh conversations:', error)
    return null
  })
}

export const deleteSession = (sessionId, expectedImportId = null) =>
  mutateSessions('deleteSession', sessionId, expectedImportId)
export async function getSession(sessionId) {
  const currentSessions = await requestSessions('getSession', sessionId)
  return { session: currentSessions.find((item) => item.sessionId === sessionId), currentSessions }
}
export const getSessions = () => requestSessions('getSessions')
export const resetSessions = () => mutateSessions('resetSessions')
// An explicit null revision means there is no trusted baseline, not an unguarded full write.
export async function updateSession(session, baselineMode, expectedRevision, writeMode = 'full') {
  const receipt = await requestLocalSession(
    'updateSession',
    session,
    baselineMode ?? null,
    ...(expectedRevision === undefined && writeMode === 'full'
      ? []
      : [await hashSessionContentRevision(expectedRevision ?? null), writeMode]),
  )
  if (typeof receipt?.matches !== 'boolean') throw new Error('Could not access local conversations')
  // A failed refresh must not turn a committed write into an apparent failure.
  const currentSessions = await readSessions().catch((error) => {
    console.warn('[IndependentPanel] Failed to refresh conversations:', error)
    return null
  })
  return { receipt, currentSessions }
}

export const commitProviderOverride = (intent) =>
  requestLocalSession('commitProviderOverride', intent)
export const savePopupConfig = (value, expectedConfig, apiModeEdit) =>
  requestLocalSession('savePopupConfig', value, expectedConfig ?? {}, apiModeEdit ?? null)
