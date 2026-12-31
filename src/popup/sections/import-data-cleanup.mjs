import { v4 as uuidv4 } from 'uuid'
import {
  canonicalizeApiMode,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
  canonicalizeSessionModelFields,
} from '../../config/model-key-migrations.mjs'
import {
  LEGACY_API_KEY_FIELD_BY_PROVIDER_ID,
  OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID,
} from '../../config/openai-provider-mappings.mjs'
import {
  CLEARED_TOKEN_SAVED_ON_KEY,
  RECOVERED_TOKEN_KEY,
  TOKEN_ENTRY_ID_KEY,
  queueTokenWrite,
} from '../../config/index.mjs'
import { getCustomOpenAIProviders } from '../../services/apis/provider-registry.mjs'
import { isInternalStorageKey } from '../../services/storage-keys.mjs'

const conflictingKeyPairs = [
  ['claudeApiKey', 'anthropicApiKey'],
  ['customClaudeApiUrl', 'customAnthropicApiUrl'],
]

const apiModeListKeys = ['activeApiModes', 'customApiModes', 'knownApiModeDefaultIds']
const apiModeSelectionKeys = ['modelName', 'apiMode']
const builtinProviderIds = new Set(Object.values(OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID))

function normalizeProviderId(value) {
  return typeof value === 'string'
    ? value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : ''
}

function getImportedProviderChatUrl(provider) {
  const [normalized] = getCustomOpenAIProviders({ customOpenAIProviders: [provider] })
  const url =
    normalized?.chatCompletionsUrl ||
    (normalized?.baseUrl ? `${normalized.baseUrl}${normalized.chatCompletionsPath}` : '')
  return url.trim().replace(/\/+$/, '')
}

function remapImportedProviderReferences(data, renames) {
  const findMatches = (rawId) => {
    const exactMatches = renames.filter((rename) => rename.rawId === rawId)
    return exactMatches.length
      ? exactMatches
      : renames.filter((rename) => rename.originalId === normalizeProviderId(rawId))
  }
  const remapSource = (value) => {
    const rawId = typeof value?.sourceProviderId === 'string' ? value.sourceProviderId.trim() : ''
    if (!rawId) return value
    const matches = findMatches(rawId)
    return matches.length === 1 ? { ...value, sourceProviderId: matches[0].id } : value
  }
  const remapMode = (mode) => {
    if (mode?.groupName !== 'customApiModelKeys') return mode
    const nextMode = remapSource(mode)
    const rawId = typeof mode.providerId === 'string' ? mode.providerId.trim() : ''
    const matches = findMatches(rawId)
    const customUrl =
      typeof mode.customUrl === 'string' ? mode.customUrl.trim().replace(/\/+$/, '') : ''
    if (matches.length === 1 && customUrl && matches[0].chatUrl !== customUrl) {
      const urlMatches = data.customOpenAIProviders.filter(
        (provider) =>
          (normalizeProviderId(provider?.id) === normalizeProviderId(rawId) ||
            (Array.isArray(provider?.legacyProviderIds) &&
              provider.legacyProviderIds
                .map(normalizeProviderId)
                .includes(normalizeProviderId(rawId)))) &&
          getImportedProviderChatUrl(provider) === customUrl,
      )
      // A binding overrides customUrl. Use a matching existing alias, or let the normal
      // URL migration create an independent provider instead of rebinding through the old ID.
      return { ...nextMode, providerId: urlMatches.length === 1 ? urlMatches[0].id : '' }
    }
    const matchingUrls = customUrl ? matches.filter((rename) => rename.chatUrl === customUrl) : []
    const rename =
      matches.length === 1 ? matches[0] : matchingUrls.length === 1 ? matchingUrls[0] : null
    return rename ? { ...nextMode, providerId: rename.id } : nextMode
  }

  data.customOpenAIProviders = data.customOpenAIProviders.map(remapSource)
  if (Array.isArray(data.customApiModes)) data.customApiModes = data.customApiModes.map(remapMode)
  if (Object.hasOwn(data, 'apiMode')) data.apiMode = remapMode(data.apiMode)
  if (Array.isArray(data.sessions)) {
    data.sessions = data.sessions.map((session) => {
      const apiMode = remapMode(session?.apiMode)
      return apiMode === session?.apiMode ? session : { ...session, apiMode }
    })
  }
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
    builtinProviderIds.has(providerId),
  )
  if (relevantProviderIds.length === 0) return

  const legacyKeys = relevantProviderIds
    .map((providerId) => LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId])
    .filter(Boolean)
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
  const usedProviderIds = new Set([
    ...builtinProviderIds,
    ...existingProviderIds,
    ...importedProviderIds,
    ...Object.keys(existingProviderSecrets).map(normalizeProviderId),
    ...[
      ...(Array.isArray(stored.customOpenAIProviders) ? stored.customOpenAIProviders : []),
      ...data.customOpenAIProviders,
    ]
      .flatMap((provider) =>
        Array.isArray(provider?.legacyProviderIds) ? provider.legacyProviderIds : [],
      )
      .map(normalizeProviderId)
      .filter(Boolean),
  ])
  const providerIdRenames = []
  const claimedStoredProviderIds = new Set()
  const storedProviders = Array.isArray(stored.customOpenAIProviders)
    ? stored.customOpenAIProviders
    : []

  for (const providerId of relevantProviderIds) {
    const legacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId]
    if (
      completedMigrations.has(providerId) &&
      !existingProviderIds.has(providerId) &&
      Object.hasOwn(existingProviderSecrets, providerId)
    ) {
      if (legacyKey) {
        normalizedData[legacyKey] = existingProviderSecrets[providerId]
        continue
      }

      // Reserve a separate slot before migration can mistake the built-in key for a custom key.
      normalizedData.providerSecrets ??= { ...existingProviderSecrets }
      normalizedData.customOpenAIProviders = normalizedData.customOpenAIProviders.map(
        (provider, index) => {
          if (normalizeProviderId(provider?.id) !== providerId) return provider
          const chatUrl = getImportedProviderChatUrl(provider)
          const matchingProviders = chatUrl
            ? storedProviders.filter(
                (value) =>
                  Array.isArray(value?.legacyProviderIds) &&
                  value.legacyProviderIds.map(normalizeProviderId).includes(providerId) &&
                  getImportedProviderChatUrl(value) === chatUrl,
              )
            : []
          const reusableProvider = matchingProviders.length === 1 ? matchingProviders[0] : null
          const reusableId = normalizeProviderId(reusableProvider?.id)
          const canReuse =
            reusableId &&
            reusableProvider.id.trim() === reusableId &&
            !builtinProviderIds.has(reusableId) &&
            !claimedStoredProviderIds.has(reusableId) &&
            storedProviders.filter((value) => normalizeProviderId(value?.id) === reusableId)
              .length === 1 &&
            !data.customOpenAIProviders.some(
              (value, otherIndex) =>
                otherIndex !== index &&
                [
                  normalizeProviderId(value?.id),
                  ...(Array.isArray(value?.legacyProviderIds)
                    ? value.legacyProviderIds.map(normalizeProviderId)
                    : []),
                ].includes(reusableId),
            )
          let id = canReuse ? reusableId : ''
          if (id) {
            claimedStoredProviderIds.add(id)
          } else {
            let suffix = 2
            while (usedProviderIds.has(`${providerId}-${suffix}`)) suffix += 1
            id = `${providerId}-${suffix}`
            normalizedData.providerSecrets[id] = ''
          }
          usedProviderIds.add(id)
          providerIdRenames.push({
            rawId: provider.id.trim(),
            originalId: providerId,
            id,
            chatUrl,
          })
          return {
            ...provider,
            id,
            legacyProviderIds: [
              ...(canReuse && Array.isArray(reusableProvider.legacyProviderIds)
                ? reusableProvider.legacyProviderIds.filter(
                    (alias) =>
                      !data.customOpenAIProviders.some(
                        (value, otherIndex) =>
                          otherIndex !== index &&
                          [
                            normalizeProviderId(value?.id),
                            ...(Array.isArray(value?.legacyProviderIds)
                              ? value.legacyProviderIds.map(normalizeProviderId)
                              : []),
                          ].includes(normalizeProviderId(alias)),
                      ),
                  )
                : []),
              ...(Array.isArray(provider.legacyProviderIds) ? provider.legacyProviderIds : []),
              providerId,
            ],
          }
        },
      )
    }
  }
  if (providerIdRenames.length > 0)
    remapImportedProviderReferences(normalizedData, providerIdRenames)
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
