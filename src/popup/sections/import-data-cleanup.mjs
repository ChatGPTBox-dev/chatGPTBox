import { v4 as uuidv4 } from 'uuid'
import {
  CLEARED_TOKEN_SAVED_ON_KEY,
  prepareConfigMigration,
  readConfigForMigration,
  RECOVERED_TOKEN_KEY,
  runConfigMigration,
  TOKEN_ENTRY_ID_KEY,
} from '../../config/index.mjs'
import {
  canonicalizeApiModeSettings,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
  canonicalizeSessionModelFields,
  getRetiredBingModesWithKeys,
  hasActiveBingModel,
  hasRetiredBingSelection,
  isWebFallbackPreset,
  mergeUnresolvedBingProviderSecrets,
} from '../../config/model-key-migrations.mjs'
import { LEGACY_API_KEY_FIELD_BY_PROVIDER_ID } from '../../config/openai-provider-mappings.mjs'
import {
  isInternalStorageKey,
  PROVIDER_CONFIG_KEYS,
  RETIRED_BING_STORAGE_KEYS,
} from '../../services/storage-keys.mjs'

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
  const backup = Object.fromEntries(
    Object.entries(data).filter(
      ([key]) => !isInternalStorageKey(key) && !RETIRED_BING_STORAGE_KEYS.includes(key),
    ),
  )
  // An export can race the upgrade cleanup. Never copy retired session data.
  if (Array.isArray(backup.sessions))
    backup.sessions = backup.sessions.map(canonicalizeSessionModelFields)
  return backup
}

function importsToken(data) {
  return Object.hasOwn(data, 'accessToken') || Object.hasOwn(data, 'tokenSavedOn')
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

  // Only the first config read sees the retained presets on a partial
  // restore. Keep the original selection until it can be matched to them.
  const importsModeList = apiModeListKeys.some((key) => Object.hasOwn(data, key))
  const deferSelection = !importsModeList && hasRetiredBingSelection(data)
  const modes = canonicalizeApiModeSettings(data)
  // Resolve keyed rows only after the device's keys and clears are available.
  const hasRetiredKeys = getRetiredBingModesWithKeys(data).length > 0
  if (deferSelection) normalizedData.apiMode = data.apiMode ?? null
  else if (modes.apiMode && (!hasRetiredKeys || !data.apiMode))
    normalizedData.apiMode = modes.apiMode
  if (!hasRetiredKeys && Array.isArray(modes.customApiModes)) {
    normalizedData.customApiModes = modes.customApiModes
  }

  if (importsModeList) {
    for (const key of apiModeListKeys) {
      if (!Object.hasOwn(data, key)) normalizedData[key] = null
    }
    for (const key of apiModeSelectionKeys) {
      if (!Object.hasOwn(normalizedData, key)) keysToRemove.push(key)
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
  if (importsToken(data)) {
    normalizedData[TOKEN_ENTRY_ID_KEY] = uuidv4()
    normalizedData[RECOVERED_TOKEN_KEY] = null
    normalizedData[CLEARED_TOKEN_SAVED_ON_KEY] = null
  }

  if (!deferSelection && Object.hasOwn(normalizedData, 'modelName')) {
    normalizedData.modelName = canonicalizeModelKey(normalizedData.modelName)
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
    normalizedData.sessions = normalizedData.sessions.map(invalidateImportedGeminiContinuation)
  }

  return { normalizedData, keysToRemove }
}

export function importDataIntoStorage(storageArea, data) {
  return runConfigMigration(() => applyImport(storageArea, data), {
    writesToken: importsToken(data),
  })
}

async function applyImport(storageArea, data) {
  const { normalizedData, keysToRemove } = prepareImportData(data)

  await preserveExistingBuiltinSecrets(storageArea, data, normalizedData)

  const importsRecovery = Object.hasOwn(normalizedData, 'unresolvedBingProviderSecrets')
  const replacesModes =
    Object.hasOwn(normalizedData, 'customApiModes') || Object.hasOwn(normalizedData, 'apiMode')
  const replacesSecrets = Object.hasOwn(normalizedData, 'providerSecrets')
  const replacesProviders = PROVIDER_CONFIG_KEYS.some((key) => Object.hasOwn(normalizedData, key))
  if (replacesModes || replacesProviders || importsRecovery) {
    const saved = await readConfigForMigration(storageArea)
    // An import can precede the first upgrade read. Include the keys of
    // replaced rows, but resolve them only after applying the backup's
    // selection, live modes and provider credentials to the retained data.
    const retiredModes = getRetiredBingModesWithKeys(normalizedData)
    const pending = replacesModes || replacesProviders ? getRetiredBingModesWithKeys(saved) : []
    if (importsRecovery) {
      normalizedData.unresolvedBingProviderSecrets = mergeUnresolvedBingProviderSecrets(
        saved.unresolvedBingProviderSecrets,
        normalizedData.unresolvedBingProviderSecrets,
      )
    }
    // Resolve keyed rows while imports are serialized. Leaving them for a
    // popup reload could overwrite recovery entries from the next restore.
    const activatesWeb = hasActiveBingModel(data.activeApiModes)
    if (
      retiredModes.length ||
      pending.length ||
      (activatesWeb && isWebFallbackPreset(normalizedData.apiMode))
    ) {
      const options = { ...saved, ...normalizedData }
      // Read retained conversation URLs only for a pending custom address change.
      if (
        !Object.hasOwn(data, 'sessions') &&
        Object.hasOwn(data, 'customModelApiUrl') &&
        pending.some((mode) => normalizeProviderId(mode.providerId) === 'legacy-custom-default')
      ) {
        options.sessions = (await storageArea.get('sessions')).sessions
      }
      // Keep the original activation signal until the Web row and its
      // selection have been reconciled, just as on a direct upgrade.
      if (activatesWeb) options.activeApiModes = data.activeApiModes
      for (const key of keysToRemove) delete options[key]
      // Keep device recovery entries before imported ones in either order
      // of the first upgrade and the restore.
      if (pending.length)
        options.unresolvedBingProviderSecrets = saved.unresolvedBingProviderSecrets
      const { payload, storageKeysToRemove } = prepareConfigMigration(options, {
        retiredModes,
        replacesSecrets,
        sourceProfiles: [saved, data],
        // A mode-only import can also change a generated provider's URL.
        replacedProfile: replacesProviders || pending.length ? saved : undefined,
        replacesProviders,
      })
      if (pending.length && importsRecovery && payload.unresolvedBingProviderSecrets) {
        payload.unresolvedBingProviderSecrets = mergeUnresolvedBingProviderSecrets(
          payload.unresolvedBingProviderSecrets,
          normalizedData.unresolvedBingProviderSecrets,
        )
      }
      Object.assign(normalizedData, payload)
      keysToRemove.push(...storageKeysToRemove)
    }
  }

  await storageArea.set(normalizedData)

  // A previous upgrade may have failed to remove the local Bing token.
  try {
    await storageArea.remove([...keysToRemove, ...RETIRED_BING_STORAGE_KEYS])
  } catch (cause) {
    const error = new Error('Backup imported, but some old settings could not be removed.', {
      cause,
    })
    error.backupImportApplied = true
    throw error
  }
}
