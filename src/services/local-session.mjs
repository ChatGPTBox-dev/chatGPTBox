import Browser from 'webextension-polyfill'
import { isEqual } from 'lodash-es'
import { v4 as uuidv4 } from 'uuid'
import { initSession } from './init-session.mjs'
import { getUserConfig } from '../config/index.mjs'
import { applyApiModeListEdit } from '../popup/api-mode-config-utils.mjs'
import { getApiModesFromConfig } from '../utils/model-name-convert.mjs'
import {
  areProviderIdsEquivalent,
  getConfiguredCustomApiModesForSessionRecovery,
  getReferencedCustomProviderIdsFromSessions,
  isProviderReferencedByApiModes,
} from '../popup/sections/api-modes-provider-utils.mjs'
import {
  getSessionContentRevision,
  hashSessionContentRevision,
} from '../components/ConversationCard/session.mjs'
import { getGeminiContinuationRevision } from './apis/gemini-web-continuation.mjs'
import {
  getAllOpenAIProviders,
  getProviderById,
  resolveOpenAICompatibleRequest,
} from './apis/provider-registry.mjs'
import { canonicalizeSessionModelFields } from '../config/model-key-migrations.mjs'
import {
  buildProviderOverrideFinalConfigUpdate,
  resolveCommittedMigratedSessions,
  resolveCommittedOverrideSourceProvider,
} from '../popup/sections/general-provider-override-utils.mjs'
import {
  buildSelectedModeProviderSecretOverrideUpdate,
  createProviderSecretOverrideCommitSelectionSignature,
  resolveProviderSecretTargetId,
} from '../popup/sections/provider-secret-utils.mjs'
import { importDataIntoStorage } from '../popup/sections/import-data-cleanup.mjs'
import {
  getStagedImportTimestamp,
  isInternalStorageKey,
  LOCAL_SESSION_IMPORT_STORAGE_PREFIX,
  STAGED_IMPORT_MAX_AGE,
} from './storage-keys.mjs'

export const initDefaultSession = async () => {
  const config = await getUserConfig()
  return initSession({
    sessionName: new Date().toLocaleString(),
    modelName: config.modelName,
    apiMode: config.apiMode,
    autoClean: false,
    extraCustomModelName: config.customModelName,
  })
}

export const createSession = async (newSession) => {
  let currentSessions
  if (newSession) {
    const ret = await getSession(newSession.sessionId)
    currentSessions = ret.currentSessions
    if (ret.session)
      currentSessions[
        currentSessions.findIndex((session) => session.sessionId === newSession.sessionId)
      ] = newSession
    else currentSessions.unshift(newSession)
  } else {
    newSession = await initDefaultSession()
    currentSessions = await getSessions()
    currentSessions.unshift(newSession)
  }
  await Browser.storage.local.set({ sessions: currentSessions })
  return { session: newSession, currentSessions }
}

// A floating card may retry an archive after losing the write acknowledgement.
// Never expose the stored conversation list or overwrite an existing archive.
async function archiveSession(session) {
  if (
    !session ||
    typeof session !== 'object' ||
    Array.isArray(session) ||
    typeof session.sessionId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      session.sessionId,
    ) ||
    !Array.isArray(session.conversationRecords)
  )
    throw new Error('Invalid archive session')
  const currentSessions = await getSessions()
  if (!currentSessions.some((stored) => stored.sessionId === session.sessionId)) {
    currentSessions.unshift(session)
    await Browser.storage.local.set({ sessions: currentSessions })
  }
  return null
}

export const deleteSession = async (sessionId, expectedImportId = null) => {
  const currentSessions = await getSessions()
  const index = currentSessions.findIndex((session) => session.sessionId === sessionId)
  if (index === -1) return currentSessions
  // A restore may have reused the ID since the user confirmed deletion.
  if ((currentSessions[index].localSessionImportId ?? null) !== expectedImportId)
    throw new Error('Conversation changed before deletion')
  currentSessions.splice(index, 1)
  if (currentSessions.length > 0) {
    await Browser.storage.local.set({ sessions: currentSessions })
    return currentSessions
  }
  return await resetSessions()
}

export const getSession = async (sessionId) => {
  const currentSessions = await getSessions()
  return {
    session: currentSessions.find((session) => session.sessionId === sessionId),
    currentSessions,
  }
}

// A mounted panel can still hold the provider ID that existed before an
// override migration. Preserve the stored provider binding if the panel did
// not change its selection. A deliberate mode change remains authoritative.
function sameCustomModeRow(left, right) {
  return (
    left?.groupName === 'customApiModelKeys' &&
    right?.groupName === left.groupName &&
    (left.itemName ?? '') === (right.itemName ?? '') &&
    (left.customName ?? '') === (right.customName ?? '') &&
    Boolean(left.isCustom) === Boolean(right.isCustom) &&
    (left.customUrl ?? '') === (right.customUrl ?? '')
  )
}

export function reconcileStoredProviderMode(requestedMode, storedMode, baselineMode) {
  // Only an unchanged selection can adopt the committed binding. A different
  // explicit provider is not evidence of an override rollback.
  if (
    sameCustomModeRow(requestedMode, baselineMode) &&
    sameCustomModeRow(storedMode, baselineMode) &&
    (requestedMode.providerId ?? '') === (baselineMode.providerId ?? '') &&
    (storedMode.providerId ?? '') !== (baselineMode.providerId ?? '')
  ) {
    return storedMode
  }
  return requestedMode
}

function hasConfiguredProvider(config, providerId) {
  const normalizeId = (value) =>
    String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  const id = normalizeId(providerId)
  return Boolean(
    id &&
      getAllOpenAIProviders(config).some((provider) =>
        [provider.id, ...(provider.legacyProviderIds ?? [])].some(
          (candidate) => normalizeId(candidate) === id,
        ),
      ),
  )
}

export const updateSession = async (
  newSession,
  baselineMode,
  expectedRevision,
  writeMode = 'full',
  hashedRevision = false,
) => {
  const currentSessions = await getSessions()
  const index = currentSessions.findIndex((session) => session.sessionId === newSession.sessionId)
  if (index === -1) return currentSessions
  const stored = currentSessions[index]
  const sameImport =
    (newSession.localSessionImportId ?? null) === (stored.localSessionImportId ?? null)
  // Safety notices and stale writes must never replace a transcript edited in another panel.
  // Clearing is destructive and requires a matching baseline even when no revision was supplied.
  if (
    !sameImport ||
    writeMode === 'unsafe' ||
    ((writeMode === 'clear' || expectedRevision !== undefined) &&
      expectedRevision !==
        (hashedRevision
          ? await hashSessionContentRevision(getSessionContentRevision(stored))
          : getSessionContentRevision(stored)))
  ) {
    const incoming = getGeminiContinuationRevision(
      newSession.geminiWeb_conversation ?? newSession.bard_conversationObj,
    )
    const current = getGeminiContinuationRevision(
      stored.geminiWeb_conversation ?? stored.bard_conversationObj,
    )
    if (
      sameImport &&
      newSession.geminiWeb_conversationUnsafe === true &&
      incoming &&
      incoming === current &&
      stored.geminiWeb_conversationUnsafe !== true
    ) {
      currentSessions[index] = {
        ...stored,
        geminiWeb_conversationUnsafe: true,
        updatedAt: new Date().toISOString(),
      }
      await Browser.storage.local.set({ sessions: currentSessions })
    }
    return currentSessions
  }
  const apiMode = reconcileStoredProviderMode(newSession.apiMode, stored.apiMode, baselineMode)
  const incomingRevision = getGeminiContinuationRevision(
    newSession.geminiWeb_conversation ?? newSession.bard_conversationObj,
  )
  const preserveUnsafe =
    writeMode !== 'clear' &&
    stored.geminiWeb_conversationUnsafe === true &&
    (!incomingRevision ||
      incomingRevision ===
        getGeminiContinuationRevision(stored.geminiWeb_conversation ?? stored.bard_conversationObj))
  currentSessions[index] = {
    ...newSession,
    ...(stored.localSessionImportId ? { localSessionImportId: stored.localSessionImportId } : {}),
    ...(preserveUnsafe ? { geminiWeb_conversationUnsafe: true } : {}),
    ...(apiMode !== newSession.apiMode ? { apiMode } : {}),
    updatedAt: new Date().toISOString(),
  }
  await Browser.storage.local.set({ sessions: currentSessions })
  return currentSessions
}

// Compute the acknowledgement inside the same queued operation. A later
// storage read is useful for the sidebar, not for judging this write.
async function updateSessionWithReceipt(session, baselineMode, expectedRevision, writeMode) {
  const sessions = await updateSession(session, baselineMode, expectedRevision, writeMode, true)
  const saved = sessions.find((item) => item.sessionId === session.sessionId)
  return {
    matches: Boolean(
      saved &&
        getSessionContentRevision(saved) === getSessionContentRevision(session) &&
        (saved.modelName ?? null) === (session.modelName ?? null) &&
        isEqual(
          saved.apiMode ?? null,
          reconcileStoredProviderMode(session.apiMode, saved.apiMode, baselineMode) ?? null,
        ) &&
        (session.geminiWeb_conversationUnsafe !== true ||
          saved.geminiWeb_conversationUnsafe === true),
    ),
    apiMode: saved?.apiMode ?? null,
    unsafe: saved?.geminiWeb_conversationUnsafe === true,
  }
}

export const resetSessions = async () => {
  const currentSessions = [await initDefaultSession()]
  await Browser.storage.local.set({ sessions: currentSessions })
  return currentSessions
}

export const getSessions = async () => {
  const { sessions } = await Browser.storage.local.get('sessions')
  if (Array.isArray(sessions) && sessions.length > 0) {
    const migratedSessions = sessions.map(canonicalizeSessionModelFields)
    if (JSON.stringify(migratedSessions) !== JSON.stringify(sessions)) {
      await Browser.storage.local.set({ sessions: migratedSessions })
    }
    return migratedSessions
  }
  return await resetSessions()
}

async function loadStoredSessions() {
  const { sessions } = await Browser.storage.local.get('sessions')
  return Array.isArray(sessions) ? sessions : []
}

// Only migrate history that belonged to this account before the edit. Older sessions
// can retain a custom URL and key without a current provider ID.
function getOverrideSessions(sessions, config, selectedRequest) {
  const targetId = resolveProviderSecretTargetId(selectedRequest)
  const currentIds = new Set(config.customOpenAIProviders.map((provider) => provider.id))
  const owner = config.customOpenAIProviders.find((provider) => provider.id === targetId)
  const ownerIds = owner ? [owner.id, ...(owner.legacyProviderIds || [])] : []
  const endpoint = selectedRequest.requestUrl.replace(/\/+$/, '')
  const matches = []
  for (const [index, session] of sessions.entries()) {
    const mode = session?.apiMode
    if (mode?.groupName !== 'customApiModelKeys') continue
    if (currentIds.has(mode.providerId)) {
      if (mode.providerId !== targetId) continue
      if (!mode.apiKey) {
        matches.push({ index, session })
        continue
      }
    }
    const recovered = resolveOpenAICompatibleRequest(config, session)
    if (resolveProviderSecretTargetId(recovered) !== targetId) continue
    const savedUrl = String(mode.customUrl || recovered.requestUrl)
      .trim()
      .replace(/\/+$/, '')
    const savedKey = String(mode.apiKey || '').trim()
    const matchedById =
      ownerIds.some((id) => areProviderIdsEquivalent(id, mode.providerId)) &&
      recovered.apiKey === selectedRequest.apiKey
    if (
      !matchedById &&
      (savedUrl !== endpoint || (savedKey && savedKey !== selectedRequest.apiKey))
    )
      continue
    const apiMode = { ...mode, providerId: targetId }
    // Once the last configured mode leaves, an ignored inline key would otherwise become active again.
    if (matchedById && savedKey && savedKey !== recovered.apiKey) apiMode.apiKey = ''
    matches.push({ index, session: { ...session, apiMode }, matchedById })
  }
  return matches
}

async function commitProviderOverride(intent) {
  if (
    !intent ||
    typeof intent.providerId !== 'string' ||
    !intent.providerId ||
    typeof intent.apiKey !== 'string'
  )
    throw new Error('Invalid provider override configuration')
  // Recompute the override from the current configuration, never from a popup's stale maps.
  const sessions = await loadStoredSessions()
  const config = await getUserConfig()
  const { committedSelectedProviderRequest, overrideSourceProvider } =
    resolveCommittedOverrideSourceProvider(config, intent.providerId)
  if (
    !overrideSourceProvider ||
    resolveProviderSecretTargetId(committedSelectedProviderRequest) !== intent.providerId ||
    committedSelectedProviderRequest?.requestUrl !== intent.requestUrl ||
    createProviderSecretOverrideCommitSelectionSignature(intent.providerId, config.apiMode) !==
      intent.selectionSignature
  )
    throw new Error('Provider selection changed before commit')
  const matches = getOverrideSessions(sessions, config, committedSelectedProviderRequest)
  const boundSessions = matches.map(({ session }) => session)
  const { configUpdate, sessionMigration, cleanupCandidateProviderId } =
    buildSelectedModeProviderSecretOverrideUpdate(
      config,
      intent.providerId,
      intent.apiKey,
      overrideSourceProvider,
      config.customOpenAIProviders,
      boundSessions,
    )
  // Pin URL-only history before a split. ID matches also need the old key
  // cleared when reverting the last mode that used the connection.
  const sessionsToMigrate = matches.map(({ index, session, matchedById }) =>
    configUpdate.customOpenAIProviders || (sessionMigration && matchedById)
      ? session
      : sessions[index],
  )
  const result = await resolveCommittedMigratedSessions(
    async () => ({ ok: true, sessions: sessionsToMigrate }),
    sessionMigration,
  )
  if (!result?.ok || !Array.isArray(result.migratedSessions)) {
    throw new Error('Could not migrate provider override sessions')
  }
  const migratedSessions = sessions.slice()
  matches.forEach(({ index }, i) => {
    migratedSessions[index] = result.migratedSessions[i]
  })
  const finalConfigUpdate = buildProviderOverrideFinalConfigUpdate(
    cleanupCandidateProviderId,
    config,
    configUpdate,
    migratedSessions,
  )
  if (Object.keys(finalConfigUpdate).length === 0)
    throw new Error('Provider override produced no config update')
  const sessionsChanged = migratedSessions.some((session, index) => session !== sessions[index])
  // A provider binding and the configuration it references must be written together.
  await Browser.storage.local.set({
    ...finalConfigUpdate,
    ...(sessionsChanged ? { sessions: migratedSessions } : {}),
  })
  return finalConfigUpdate
}

// Settings writes from other popup instances share the same queue as provider migrations.
async function savePopupConfig(configUpdate, expectedConfig = {}, apiModeEdit) {
  if (
    !configUpdate ||
    typeof configUpdate !== 'object' ||
    Array.isArray(configUpdate) ||
    Object.keys(configUpdate).some((key) => key === 'sessions' || isInternalStorageKey(key))
  ) {
    throw new Error('Invalid popup configuration')
  }
  if (
    apiModeEdit ||
    Object.keys(expectedConfig).length > 0 ||
    Object.hasOwn(configUpdate, 'customOpenAIProviders')
  ) {
    const config = await getUserConfig()
    // Full provider/list snapshots have no safe merge for conflicting changes.
    // Explicit row edits, however, can be reapplied to the latest mode list.
    if (Object.entries(expectedConfig).some(([key, value]) => !isEqual(config[key], value))) {
      throw new Error('Settings changed before commit')
    }
    if (apiModeEdit) {
      configUpdate = { ...configUpdate, ...applyApiModeListEdit(config, apiModeEdit) }
      const replacement = apiModeEdit.replacement
      if (
        ['add', 'replace'].includes(apiModeEdit.kind) &&
        replacement?.groupName === 'customApiModelKeys' &&
        replacement.providerId &&
        !getProviderById({ ...config, ...configUpdate }, replacement.providerId)
      ) {
        throw new Error('Provider selection changed before commit')
      }
    }
    if (Object.hasOwn(configUpdate, 'customOpenAIProviders')) {
      const previousProviders = config.customOpenAIProviders ?? []
      const nextProviders = configUpdate.customOpenAIProviders
      if (!Array.isArray(nextProviders)) throw new Error('Invalid popup configuration')
      const removed = previousProviders.filter(
        (provider) => !nextProviders.some((next) => next.id === provider.id),
      )
      if (removed.length) {
        const nextConfig = { ...config, ...configUpdate }
        const modes = getApiModesFromConfig(nextConfig)
        const referencedModes = [...modes, nextConfig.apiMode].filter(Boolean)
        const recoveryModes = getConfiguredCustomApiModesForSessionRecovery(
          modes,
          nextConfig.apiMode,
        )
        const referencedProviders = getReferencedCustomProviderIdsFromSessions(
          await loadStoredSessions(),
          previousProviders,
          recoveryModes,
        )
        if (
          removed.some(
            ({ id }) =>
              isProviderReferencedByApiModes(id, referencedModes) ||
              referencedProviders.includes(id),
          )
        )
          throw new Error('This provider is still used by other API modes or saved conversations')
      }
    }
  }
  await Browser.storage.local.set(configUpdate)
  return configUpdate
}

async function importLocalData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid backup file')
  }
  // A restore replaces the session lifecycle even if its transcript and remote IDs match.
  if (Array.isArray(data.sessions)) {
    const localSessionImportId = uuidv4()
    data = {
      ...data,
      sessions: data.sessions.map((session) => ({ ...session, localSessionImportId })),
    }
  }
  // Include normalization, existing-secret reads and writes in the same queue.
  try {
    await importDataIntoStorage(Browser.storage.local, data)
    return null
  } catch (error) {
    if (!error?.backupImportApplied) throw error
    console.warn(
      '[background] Backup was imported, but legacy settings cleanup failed:',
      error.cause,
    )
    return { cleanupFailed: true }
  }
}

async function cleanupStagedImports(now = Date.now()) {
  const keys =
    typeof Browser.storage.local.getKeys === 'function'
      ? await Browser.storage.local.getKeys()
      : Object.keys(await Browser.storage.local.get(null))
  const expired = keys.filter((key) => {
    if (!key.startsWith(LOCAL_SESSION_IMPORT_STORAGE_PREFIX)) return false
    const createdAt = getStagedImportTimestamp(key)
    // UUID-only keys are from the older staging format and cannot be consumed.
    return createdAt === null || now - createdAt >= STAGED_IMPORT_MAX_AGE
  })
  if (expired.length > 0) await Browser.storage.local.remove(expired)
}

export function cleanupAbandonedStagedImports() {
  return runLocalSessionOperation('cleanupStagedImports')
}

async function importStagedLocalData(key) {
  const now = Date.now()
  const createdAt = getStagedImportTimestamp(key)
  if (createdAt === null || now - createdAt >= STAGED_IMPORT_MAX_AGE) {
    throw new Error('Invalid backup staging key')
  }
  // Also collect abandoned keys if the browser has not restarted.
  await cleanupStagedImports(now).catch((error) =>
    console.warn('[background] Staged backup cleanup failed:', error),
  )
  const { [key]: data } = await Browser.storage.local.get(key)
  await Browser.storage.local.remove(key)
  return importLocalData(data)
}

// All extension pages and content scripts use the background's single queue.
// Reads that initialize/migrate the list must be serialized with writes as well.
const sessionOperations = {
  createSession,
  archiveSession,
  importLocalData,
  importStagedLocalData,
  deleteSession,
  getSession,
  getSessions,
  resetSessions,
  updateSession,
  updateSessionWithReceipt,
  commitProviderOverride,
  savePopupConfig,
  cleanupStagedImports,
  resolveStoredProviderContext,
}
let sessionQueue = Promise.resolve()

export function runLocalSessionOperation(operation, args = []) {
  if (!Object.hasOwn(sessionOperations, operation) || !Array.isArray(args)) {
    return Promise.reject(new Error('Invalid local session operation'))
  }
  const result = sessionQueue.then(() => sessionOperations[operation](...args))
  sessionQueue = result.catch(() => {})
  return result
}

// Content scripts need only the write-only archive operation. Full session
// management and backup import are reserved for extension-owned documents.
export async function handleLocalSessionMessage(data, sender) {
  const extensionRoot = Browser.runtime.getURL('').replace(/\/?$/, '/')
  const senderUrl = sender?.url || sender?.documentUrl || sender?.origin
  const isExtensionPage =
    typeof senderUrl === 'string' &&
    (senderUrl === extensionRoot.slice(0, -1) || senderUrl.startsWith(extensionRoot))
  const sameExtension = Boolean(sender?.id) && sender.id === Browser.runtime.id
  if (!sameExtension && (sender?.id || !isExtensionPage)) return { ok: false }
  if (!isExtensionPage && data?.operation !== 'archiveSession') return { ok: false }
  if (['resolveStoredProviderContext', 'cleanupStagedImports'].includes(data?.operation))
    return { ok: false }
  if (data?.operation === 'archiveSession' && data?.args?.length !== 1) return { ok: false }

  try {
    const operation =
      data?.operation === 'updateSession' ? 'updateSessionWithReceipt' : data?.operation
    const value = await runLocalSessionOperation(operation, data?.args)
    // The storage snapshot can exceed Chromium's runtime message size limit.
    // Extension pages read it directly after the queued operation completes.
    if (data.operation === 'createSession') return { ok: true, value: value.session.sessionId }
    if (['getSessions', 'getSession', 'deleteSession', 'resetSessions'].includes(data.operation)) {
      return { ok: true, value: null }
    }
    return { ok: true, value }
  } catch (error) {
    console.error('[background] Local session operation failed:', error)
    return { ok: false }
  }
}

// Used by the background port listener without importing the session queue into content scripts.
export function resolveStoredProviderMode(session, baselineMode) {
  return runLocalSessionOperation('resolveStoredProviderContext', [session, baselineMode])
}

async function resolveStoredProviderContext(session, baselineMode) {
  const config = await getUserConfig()
  // Request routing needs only the selected record, not a full-list migration.
  const storedSession = canonicalizeSessionModelFields(
    (await loadStoredSessions()).find((item) => item?.sessionId === session.sessionId),
  )
  if (
    !storedSession ||
    (session.localSessionImportId ?? null) !== (storedSession.localSessionImportId ?? null)
  )
    throw new Error('This conversation changed elsewhere. Reopen it before sending a request.')
  const apiMode = reconcileStoredProviderMode(session.apiMode, storedSession.apiMode, baselineMode)
  if (
    apiMode?.groupName === 'customApiModelKeys' &&
    apiMode.providerId &&
    apiMode.providerId !== storedSession.apiMode?.providerId &&
    !hasConfiguredProvider(config, apiMode.providerId)
  ) {
    throw new Error('This conversation changed elsewhere. Reopen it before sending a request.')
  }
  const revision = getGeminiContinuationRevision(
    session.geminiWeb_conversation ?? session.bard_conversationObj,
  )
  return {
    config,
    apiMode,
    ...(revision &&
    storedSession.geminiWeb_conversationUnsafe === true &&
    revision ===
      getGeminiContinuationRevision(
        storedSession.geminiWeb_conversation ?? storedSession.bard_conversationObj,
      )
      ? { geminiWeb_conversationUnsafe: true }
      : {}),
  }
}
