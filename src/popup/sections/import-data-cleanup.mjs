import { v4 as uuidv4 } from 'uuid'
import {
  canonicalizeApiMode,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
  canonicalizeSessionModelFields,
} from '../../config/model-key-migrations.mjs'
import { LEGACY_API_KEY_FIELD_BY_PROVIDER_ID } from '../../config/openai-provider-mappings.mjs'
import {
  CLEARED_TOKEN_SAVED_ON_KEY,
  RECOVERED_TOKEN_KEY,
  TOKEN_ENTRY_ID_KEY,
  queueTokenWrite,
} from '../../config/index.mjs'
import { isInternalStorageKey } from '../../services/storage-keys.mjs'

const conflictingKeyPairs = [
  ['claudeApiKey', 'anthropicApiKey'],
  ['customClaudeApiUrl', 'customAnthropicApiUrl'],
]

const apiModeListKeys = ['activeApiModes', 'customApiModes', 'knownApiModeDefaultIds']
const apiModeSelectionKeys = ['modelName', 'apiMode']

function normalizeProviderId(value) {
  return typeof value === 'string'
    ? value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : ''
}

async function preserveExistingBuiltinSecrets(storageArea, data, normalizedData) {
  if (
    !Object.hasOwn(data, 'customOpenAIProviders') ||
    Object.hasOwn(data, 'providerSecrets') ||
    !Array.isArray(data.customOpenAIProviders) ||
    typeof storageArea.get !== 'function'
  ) {
    return
  }

  const importedProviderIds = new Set(
    data.customOpenAIProviders.map((provider) => normalizeProviderId(provider?.id)).filter(Boolean),
  )
  const relevantProviderIds = [...importedProviderIds].filter((providerId) =>
    Object.hasOwn(LEGACY_API_KEY_FIELD_BY_PROVIDER_ID, providerId),
  )
  if (relevantProviderIds.length === 0) return

  const legacyKeys = relevantProviderIds.map(
    (providerId) => LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId],
  )
  const stored = await storageArea.get([
    'completedBuiltinProviderIdMigrations',
    'customOpenAIProviders',
    'providerSecrets',
    ...legacyKeys,
  ])
  const completedMigrations = new Set(
    Array.isArray(stored.completedBuiltinProviderIdMigrations)
      ? stored.completedBuiltinProviderIdMigrations.map(normalizeProviderId).filter(Boolean)
      : [],
  )
  const existingProviderIds = new Set(
    (Array.isArray(stored.customOpenAIProviders) ? stored.customOpenAIProviders : [])
      .map((provider) => normalizeProviderId(provider?.id))
      .filter(Boolean),
  )
  const existingProviderSecrets =
    stored.providerSecrets && typeof stored.providerSecrets === 'object'
      ? stored.providerSecrets
      : {}

  for (const providerId of relevantProviderIds) {
    const legacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId]
    if (
      completedMigrations.has(providerId) &&
      !existingProviderIds.has(providerId) &&
      Object.hasOwn(existingProviderSecrets, providerId)
    ) {
      normalizedData[legacyKey] = existingProviderSecrets[providerId]
    }
  }
}

function invalidateImportedGeminiContinuation(session) {
  const fields = [
    'geminiWeb_conversation',
    'bard_conversationObj',
    'geminiWeb_retryConversation',
    'geminiWeb_previousConversation',
  ]
  const hasContinuation = fields.some((key) => {
    const conversation = session?.[key]
    return (
      ['c', 'r', 'rc'].some((id) => Boolean(conversation?.[id])) ||
      (Array.isArray(conversation?.metadata) && conversation.metadata.some(Boolean))
    )
  })
  return hasContinuation ? { ...session, geminiWeb_conversationUnsafe: true } : session
}

export function prepareExportData(data) {
  // The continuation ledger belongs to the live browser profile, not a backup.
  return Object.fromEntries(Object.entries(data).filter(([key]) => !isInternalStorageKey(key)))
}

export function prepareImportData(data) {
  // Never overwrite the live ledger with entries from an older backup.
  const normalizedData = prepareExportData(data)
  const keysToRemove = []
  const importsCompleteProviderState =
    Object.hasOwn(data, 'customOpenAIProviders') && Object.hasOwn(data, 'providerSecrets')

  if (
    importsCompleteProviderState &&
    !Object.hasOwn(data, 'completedBuiltinProviderIdMigrations')
  ) {
    normalizedData.completedBuiltinProviderIdMigrations = []
  }

  if (apiModeListKeys.some((key) => Object.hasOwn(data, key))) {
    for (const key of apiModeListKeys) {
      if (!Object.hasOwn(data, key)) normalizedData[key] = null
    }
    for (const key of apiModeSelectionKeys) {
      if (!Object.hasOwn(data, key)) keysToRemove.push(key)
    }
  }

  for (const [legacyKey, anthropicKey] of conflictingKeyPairs) {
    const hasLegacyKey = Object.hasOwn(data, legacyKey)
    const hasAnthropicKey = Object.hasOwn(data, anthropicKey)

    if (hasLegacyKey && !hasAnthropicKey) {
      normalizedData[anthropicKey] = data[legacyKey]
      keysToRemove.push(legacyKey)
    } else if (hasAnthropicKey && !hasLegacyKey) {
      normalizedData[legacyKey] = data[anthropicKey]
      keysToRemove.push(legacyKey)
    }
  }

  // An imported ChatGPT Web token entry replaces the cached one, so a recovery record tied to the
  // old entry must not apply to it; a record in the backup file itself is never restored.
  if (Object.hasOwn(data, 'accessToken') || Object.hasOwn(data, 'tokenSavedOn')) {
    normalizedData[TOKEN_ENTRY_ID_KEY] = uuidv4()
    normalizedData[RECOVERED_TOKEN_KEY] = null
    normalizedData[CLEARED_TOKEN_SAVED_ON_KEY] = null
  }

  if (Object.hasOwn(normalizedData, 'modelName')) {
    normalizedData.modelName = canonicalizeModelKey(normalizedData.modelName)
  }
  if (Object.hasOwn(normalizedData, 'apiMode')) {
    normalizedData.apiMode = canonicalizeApiMode(normalizedData.apiMode)
  }
  if (Array.isArray(normalizedData.customApiModes)) {
    normalizedData.customApiModes = normalizedData.customApiModes.map(canonicalizeApiMode)
  }
  if (Array.isArray(normalizedData.activeApiModes)) {
    normalizedData.activeApiModes = canonicalizeModelKeyArray(normalizedData.activeApiModes)
  }
  if (Array.isArray(normalizedData.knownApiModeDefaultIds)) {
    normalizedData.knownApiModeDefaultIds = canonicalizeModelKeyArray(
      normalizedData.knownApiModeDefaultIds
        .filter((modelName) => typeof modelName === 'string')
        .map((modelName) => modelName.trim())
        .filter(Boolean),
    )
  }
  if (Array.isArray(normalizedData.sessions)) {
    normalizedData.sessions = normalizedData.sessions.map((session) =>
      invalidateImportedGeminiContinuation(canonicalizeSessionModelFields(session)),
    )
  }

  return { normalizedData, keysToRemove }
}

export async function importDataIntoStorage(storageArea, data) {
  const { normalizedData, keysToRemove } = prepareImportData(data)

  const write = async () => {
    await preserveExistingBuiltinSecrets(storageArea, data, normalizedData)
    await storageArea.set(normalizedData)
  }
  if (Object.hasOwn(normalizedData, TOKEN_ENTRY_ID_KEY)) await queueTokenWrite(write)
  else await write()

  if (keysToRemove.length > 0) {
    try {
      await storageArea.remove(keysToRemove)
    } catch (cause) {
      const error = new Error('Backup imported, but some old settings could not be removed.', {
        cause,
      })
      error.backupImportApplied = true
      throw error
    }
  }
}
