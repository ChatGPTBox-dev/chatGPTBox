import {
  getApiModesFromConfig,
  reconcileMaterializedApiModeDefaults,
} from '../utils/model-name-convert.mjs'
import {
  LEGACY_API_KEY_FIELD_BY_PROVIDER_ID,
  LEGACY_SECRET_KEY_TO_PROVIDER_ID,
  OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID as API_MODE_GROUP_TO_PROVIDER_ID,
} from './openai-provider-mappings.mjs'
import {
  canonicalizeApiMode,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
} from './model-key-migrations.mjs'

// Provider IDs added after custom providers became configurable need one-time secret migration.
const NEWLY_RESERVED_BUILTIN_PROVIDER_IDS = new Set(['xai', 'nvidia-nim', 'mistral'])
function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeProviderId(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizeEndpointUrlForCompare(value) {
  return normalizeText(value).replace(/\/+$/, '')
}

function ensureLeadingSlash(value, fallback = '') {
  const normalized = normalizeText(value)
  if (!normalized) return fallback
  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

function getProviderChatCompletionsUrlForCompare(provider) {
  const directUrl = normalizeEndpointUrlForCompare(provider?.chatCompletionsUrl)
  if (directUrl) return directUrl

  let baseUrl = normalizeEndpointUrlForCompare(provider?.baseUrl)
  const path = ensureLeadingSlash(provider?.chatCompletionsPath)
  if (!baseUrl || !path) return ''
  const usesDefaultV1Paths =
    path === '/v1/chat/completions' &&
    ensureLeadingSlash(provider?.completionsPath) === '/v1/completions'
  if (!normalizeText(provider?.completionsUrl) && usesDefaultV1Paths) {
    baseUrl = baseUrl.replace(/\/v1$/i, '')
  }
  return normalizeEndpointUrlForCompare(`${baseUrl}/${path.replace(/^\/+/, '')}`)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function areStringRecordValuesEqual(leftRecord, rightRecord) {
  const leftIsRecord = isPlainObject(leftRecord)
  const rightIsRecord = isPlainObject(rightRecord)
  if (!leftIsRecord || !rightIsRecord) {
    return !leftIsRecord && !rightIsRecord && leftRecord === rightRecord
  }
  const left = leftRecord
  const right = rightRecord
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.hasOwn(right, key)) return false
    if (normalizeText(left[key]) !== normalizeText(right[key])) return false
  }
  return true
}

function ensureUniqueProviderId(providerIdSet, preferredId) {
  let id = preferredId || 'custom-provider'
  let suffix = 2
  while (providerIdSet.has(id)) {
    id = `${preferredId || 'custom-provider'}-${suffix}`
    suffix += 1
  }
  return id
}

function getLegacyProviderIds(value, currentProviderId = '') {
  const normalizedCurrentProviderId = normalizeProviderId(currentProviderId)
  return Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map(normalizeProviderId)
        .filter((providerId) => providerId && providerId !== normalizedCurrentProviderId),
    ),
  )
}

function addLegacyProviderId(target, providerId) {
  const normalizedProviderId = normalizeProviderId(providerId)
  if (!target || !normalizedProviderId) return false
  const legacyProviderIds = getLegacyProviderIds(target.legacyProviderIds, target.providerId)
  if (
    normalizedProviderId === normalizeProviderId(target.providerId) ||
    legacyProviderIds.includes(normalizedProviderId)
  ) {
    return false
  }
  target.legacyProviderIds = [...legacyProviderIds, normalizedProviderId]
  return true
}

function normalizeCustomProviderForStorage(provider, index, providerIdSet) {
  if (!provider || typeof provider !== 'object') return null
  const originalRawId = normalizeText(provider.id)
  const originalId = normalizeProviderId(provider.id)
  const sourceProviderOriginalRawId = normalizeText(provider.sourceProviderId)
  const sourceProviderId = normalizeProviderId(provider.sourceProviderId)
  const preferredId = originalId || `custom-provider-${index + 1}`
  const id = ensureUniqueProviderId(providerIdSet, preferredId)
  providerIdSet.add(id)
  const legacyProviderIds = getLegacyProviderIds(
    [...(Array.isArray(provider.legacyProviderIds) ? provider.legacyProviderIds : []), originalId],
    id,
  )
  const chatCompletionsPath = ensureLeadingSlash(
    provider.chatCompletionsPath,
    '/v1/chat/completions',
  )
  const completionsPath = ensureLeadingSlash(provider.completionsPath, '/v1/completions')
  const normalizedLegacyProviderIds = legacyProviderIds.length > 0 ? legacyProviderIds : undefined
  const storageShapeChanged =
    (normalizeText(provider.chatCompletionsPath) || '/v1/chat/completions') !==
      chatCompletionsPath ||
    (normalizeText(provider.completionsPath) || '/v1/completions') !== completionsPath ||
    JSON.stringify(provider.legacyProviderIds) !== JSON.stringify(normalizedLegacyProviderIds)
  return {
    originalId,
    originalRawId,
    sourceProviderOriginalId: sourceProviderId,
    sourceProviderOriginalRawId,
    storageShapeChanged,
    provider: {
      id,
      name: normalizeText(provider.name) || `Custom Provider ${index + 1}`,
      baseUrl: normalizeText(provider.baseUrl),
      chatCompletionsPath,
      completionsPath,
      chatCompletionsUrl: normalizeText(provider.chatCompletionsUrl),
      completionsUrl: normalizeText(provider.completionsUrl),
      enabled: provider.enabled !== false,
      allowLegacyResponseField: provider.allowLegacyResponseField !== false,
      ...(sourceProviderId ? { sourceProviderId } : {}),
      ...(normalizedLegacyProviderIds ? { legacyProviderIds: normalizedLegacyProviderIds } : {}),
    },
  }
}

export function migrateUserConfig(options, defaultConfig, defaultApiModeIds) {
  const migrated = { ...options }
  let dirty = false
  const storageKeysToRemove = []

  const hasCanonicalVideoSwitch = typeof migrated.videoTranscriptionEnabled === 'boolean'
  const hasLegacyVideoSwitch = typeof migrated.bilibiliVideoTranscriptionEnabled === 'boolean'
  if (!hasCanonicalVideoSwitch) {
    migrated.videoTranscriptionEnabled = hasLegacyVideoSwitch
      ? migrated.bilibiliVideoTranscriptionEnabled
      : defaultConfig.videoTranscriptionEnabled
    dirty = true
  }
  if ('bilibiliVideoTranscriptionEnabled' in migrated) {
    storageKeysToRemove.push('bilibiliVideoTranscriptionEnabled')
    dirty = true
  }

  if (migrated.customChatGptWebApiUrl === 'https://chat.openai.com') {
    migrated.customChatGptWebApiUrl = 'https://chatgpt.com'
    dirty = true
  }

  const canonicalModelName = canonicalizeModelKey(migrated.modelName)
  if (canonicalModelName !== migrated.modelName) {
    migrated.modelName = canonicalModelName
    dirty = true
  }

  const activeApiModesForCanonicalization =
    Array.isArray(migrated.activeApiModes) &&
    migrated.activeApiModes.some(
      (modelName) =>
        typeof modelName !== 'string' || !modelName.trim() || modelName !== modelName.trim(),
    )
      ? migrated.activeApiModes
          .filter((modelName) => typeof modelName === 'string')
          .map((modelName) => modelName.trim())
          .filter(Boolean)
      : migrated.activeApiModes
  const canonicalActiveApiModes = canonicalizeModelKeyArray(activeApiModesForCanonicalization)
  if (canonicalActiveApiModes !== migrated.activeApiModes) {
    migrated.activeApiModes = canonicalActiveApiModes
    dirty = true
  }

  const hasProviderSecretsRecord = isPlainObject(migrated.providerSecrets)
  const providerSecrets = hasProviderSecretsRecord ? { ...migrated.providerSecrets } : {}
  if (!hasProviderSecretsRecord) {
    dirty = true
  }
  const providerSecretSnapshot = { ...providerSecrets }
  for (const [legacyKey, providerId] of Object.entries(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
    const legacyKeyValue = normalizeText(migrated[legacyKey])
    const hasProviderSecret = Object.hasOwn(providerSecrets, providerId)
    if (legacyKeyValue && !hasProviderSecret) {
      providerSecrets[providerId] = legacyKeyValue
      dirty = true
    }
  }
  const completedBuiltinProviderIdMigrations = new Set(
    Array.isArray(migrated.completedBuiltinProviderIdMigrations)
      ? migrated.completedBuiltinProviderIdMigrations.map(normalizeProviderId).filter(Boolean)
      : [],
  )
  const currentBuiltinProviderIdCollisions = new Set(
    (Array.isArray(migrated.customOpenAIProviders) ? migrated.customOpenAIProviders : [])
      .map((provider) => normalizeProviderId(provider?.id))
      .filter((providerId) => NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(providerId)),
  )
  const pendingBuiltinProviderIdMigrations = new Set(
    [...NEWLY_RESERVED_BUILTIN_PROVIDER_IDS].filter(
      (providerId) =>
        !completedBuiltinProviderIdMigrations.has(providerId) ||
        currentBuiltinProviderIdCollisions.has(providerId),
    ),
  )

  const builtinProviderIds = new Set(
    Object.values(API_MODE_GROUP_TO_PROVIDER_ID)
      .map((providerId) => normalizeText(providerId))
      .filter((providerId) => providerId),
  )
  const providerIdSet = new Set(builtinProviderIds)
  const providerIdRenameLookup = new Map()
  const providerIdRenames = []
  const rawCustomOpenAIProviders = Array.isArray(migrated.customOpenAIProviders)
    ? migrated.customOpenAIProviders
    : []
  const legacyCustomProviderIds = new Set(
    rawCustomOpenAIProviders
      .map((provider) => normalizeProviderId(provider?.id))
      .filter((providerId) => providerId),
  )
  const normalizedProviderResults = rawCustomOpenAIProviders
    .map((provider, index) => normalizeCustomProviderForStorage(provider, index, providerIdSet))
    .filter((result) => result && result.provider)
  const unchangedProviderIds = new Set(
    normalizedProviderResults
      .filter(
        ({ originalId, provider }) => originalId && originalId === normalizeProviderId(provider.id),
      )
      .map(({ provider }) => normalizeProviderId(provider.id))
      .filter((id) => id),
  )
  const customOpenAIProviders = normalizedProviderResults.map(
    ({ originalId, originalRawId, sourceProviderOriginalRawId, storageShapeChanged, provider }) => {
      if (storageShapeChanged) {
        dirty = true
      }
      if (normalizeText(originalRawId) !== normalizeText(provider.id)) {
        dirty = true
      }
      if (originalId && originalId !== provider.id) {
        providerIdRenames.push({ oldId: originalId, oldRawId: originalRawId, newId: provider.id })
        if (!providerIdRenameLookup.has(originalId) && !unchangedProviderIds.has(originalId)) {
          providerIdRenameLookup.set(originalId, provider.id)
        }
        dirty = true
      }
      if (
        normalizeText(sourceProviderOriginalRawId) &&
        normalizeText(sourceProviderOriginalRawId) !== normalizeText(provider.sourceProviderId)
      ) {
        dirty = true
      }
      return provider
    },
  )
  for (const provider of customOpenAIProviders) {
    for (const legacyProviderId of getLegacyProviderIds(provider.legacyProviderIds)) {
      providerIdSet.add(legacyProviderId)
    }
  }
  if (!Array.isArray(migrated.customOpenAIProviders)) dirty = true
  const hasCanonicalProviderIdCollision = (providerId) =>
    normalizedProviderResults.filter(({ originalId }) => originalId === providerId).length > 1
  const resolveRenamedProviderId = (providerId, providerIdRaw, customUrl) => {
    const providerIdCandidates = normalizedProviderResults.filter(
      ({ originalId }) => originalId === providerId,
    )
    if (providerIdCandidates.length > 1) {
      const normalizedProviderIdRaw = normalizeText(providerIdRaw)
      const rawIdMatches = providerIdCandidates.filter(
        ({ originalRawId }) => normalizeText(originalRawId) === normalizedProviderIdRaw,
      )
      if (rawIdMatches.length === 1) {
        return rawIdMatches[0].provider.id
      }
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (normalizedCustomUrl) {
        const matchingProviderIds = providerIdCandidates
          .filter(
            ({ provider }) =>
              getProviderChatCompletionsUrlForCompare(provider) === normalizedCustomUrl,
          )
          .map(({ provider }) => provider.id)
        if (matchingProviderIds.length === 1) {
          return matchingProviderIds[0]
        }
      }
      return undefined
    }
    const renamedProviderId = providerIdRenameLookup.get(providerId)
    if (renamedProviderId) return renamedProviderId
    if (!NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(providerId)) return undefined

    const legacyProviderIdMatches = customOpenAIProviders.filter((provider) =>
      getLegacyProviderIds(provider.legacyProviderIds).includes(providerId),
    )
    if (legacyProviderIdMatches.length !== 1 || legacyProviderIdMatches[0].enabled === false) {
      return undefined
    }
    return legacyProviderIdMatches[0].id
  }

  for (const {
    sourceProviderOriginalId,
    sourceProviderOriginalRawId,
    provider,
  } of normalizedProviderResults) {
    const currentSourceProviderId = normalizeProviderId(provider?.sourceProviderId)
    if (!currentSourceProviderId) {
      continue
    }
    const renamedSourceProviderByRawId = providerIdRenames.find(
      ({ oldRawId }) =>
        normalizeText(oldRawId) &&
        normalizeText(oldRawId) === normalizeText(sourceProviderOriginalRawId),
    )
    const renamedSourceProviderId =
      (renamedSourceProviderByRawId && !unchangedProviderIds.has(sourceProviderOriginalId)
        ? renamedSourceProviderByRawId.newId
        : '') ||
      (!builtinProviderIds.has(sourceProviderOriginalId)
        ? providerIdRenameLookup.get(sourceProviderOriginalId)
        : '')
    if (renamedSourceProviderId && currentSourceProviderId !== renamedSourceProviderId) {
      provider.sourceProviderId = renamedSourceProviderId
      dirty = true
    }
  }

  const rawProviderSecretIdsToDelete = new Set()
  const builtinProviderSecretIdsToDelete = new Map()
  for (const {
    oldId: oldProviderId,
    oldRawId: oldRawProviderId,
    newId: newProviderId,
  } of providerIdRenames) {
    if (oldProviderId === newProviderId) continue
    if (!legacyCustomProviderIds.has(oldProviderId)) continue
    const hasRawIdSecret = Object.hasOwn(providerSecretSnapshot, oldRawProviderId)
    const hasNormalizedIdSecret = Object.hasOwn(providerSecretSnapshot, oldProviderId)
    const hasDistinctRawId = oldRawProviderId !== oldProviderId
    const usesBuiltinSecretSlot = builtinProviderIds.has(oldProviderId)
    const isPendingBuiltinProviderIdMigration =
      usesBuiltinSecretSlot && pendingBuiltinProviderIdMigrations.has(oldProviderId)
    const hasMultipleProviderIdRenames =
      normalizedProviderResults.filter(({ originalId }) => originalId === oldProviderId).length > 1
    const hasUniqueCanonicalRawIdOwner =
      normalizedProviderResults.filter(
        ({ originalId, originalRawId }) =>
          originalId === oldProviderId && originalRawId === oldProviderId,
      ).length === 1
    const rawIdSecret = hasRawIdSecret ? providerSecretSnapshot[oldRawProviderId] : undefined
    const normalizedIdSecret = hasNormalizedIdSecret
      ? providerSecretSnapshot[oldProviderId]
      : undefined
    const rawSecretValue = normalizeText(rawIdSecret)
    const normalizedSecretValue = normalizeText(normalizedIdSecret)
    const builtinLegacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[oldProviderId]
    const builtinLegacySecret = builtinLegacyKey ? normalizeText(migrated[builtinLegacyKey]) : ''
    const normalizedSecretBelongsToBuiltin =
      isPendingBuiltinProviderIdMigration &&
      builtinLegacySecret &&
      builtinLegacySecret === normalizeText(normalizedIdSecret)
    if (hasDistinctRawId && hasRawIdSecret && !unchangedProviderIds.has(oldProviderId)) {
      rawProviderSecretIdsToDelete.add(oldRawProviderId)
    }
    if (
      !usesBuiltinSecretSlot &&
      hasMultipleProviderIdRenames &&
      hasUniqueCanonicalRawIdOwner &&
      !hasDistinctRawId &&
      hasRawIdSecret
    ) {
      rawProviderSecretIdsToDelete.add(oldProviderId)
    }
    let hasOldSecret = false
    let oldSecret
    let usesNormalizedBuiltinSecretSlot = false
    if (
      hasDistinctRawId &&
      hasRawIdSecret &&
      (hasMultipleProviderIdRenames ||
        !isPendingBuiltinProviderIdMigration ||
        !hasNormalizedIdSecret ||
        normalizedSecretBelongsToBuiltin ||
        rawSecretValue)
    ) {
      hasOldSecret = true
      oldSecret =
        !usesBuiltinSecretSlot && rawIdSecret === '' && hasNormalizedIdSecret
          ? normalizedIdSecret
          : rawIdSecret
    } else if (
      isPendingBuiltinProviderIdMigration &&
      hasNormalizedIdSecret &&
      !normalizedSecretBelongsToBuiltin &&
      (!hasMultipleProviderIdRenames || !hasUniqueCanonicalRawIdOwner || !hasDistinctRawId) &&
      (normalizedSecretValue || !rawSecretValue)
    ) {
      hasOldSecret = true
      oldSecret = normalizedIdSecret
      usesNormalizedBuiltinSecretSlot = true
    } else if (
      !usesBuiltinSecretSlot &&
      (!hasMultipleProviderIdRenames || !hasDistinctRawId) &&
      (hasRawIdSecret || hasNormalizedIdSecret)
    ) {
      hasOldSecret = true
      oldSecret =
        hasRawIdSecret && rawIdSecret !== ''
          ? rawIdSecret
          : hasNormalizedIdSecret
          ? normalizedIdSecret
          : rawIdSecret
    }
    if (
      hasOldSecret &&
      (!Object.hasOwn(providerSecrets, newProviderId) ||
        providerSecrets[newProviderId] !== oldSecret)
    ) {
      providerSecrets[newProviderId] = oldSecret
      dirty = true
    }
    if (
      usesNormalizedBuiltinSecretSlot ||
      (isPendingBuiltinProviderIdMigration &&
        hasNormalizedIdSecret &&
        !normalizedSecretBelongsToBuiltin &&
        !normalizedSecretValue &&
        rawSecretValue)
    ) {
      builtinProviderSecretIdsToDelete.set(oldProviderId, normalizedIdSecret)
    }
  }
  for (const providerId of rawProviderSecretIdsToDelete) {
    if (Object.hasOwn(providerSecrets, providerId)) {
      delete providerSecrets[providerId]
      dirty = true
    }
  }
  for (const [providerId, migratedCustomSecret] of builtinProviderSecretIdsToDelete) {
    const legacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId]
    const builtinLegacySecret = legacyKey ? normalizeText(migrated[legacyKey]) : ''
    if (builtinLegacySecret && builtinLegacySecret !== normalizeText(migratedCustomSecret)) {
      if (providerSecrets[providerId] !== builtinLegacySecret) {
        providerSecrets[providerId] = builtinLegacySecret
        dirty = true
      }
      continue
    }
    if (Object.hasOwn(providerSecrets, providerId)) {
      delete providerSecrets[providerId]
      dirty = true
    }
    if (legacyKey && normalizeText(migrated[legacyKey])) {
      migrated[legacyKey] = ''
      dirty = true
    }
  }
  for (const providerId of NEWLY_RESERVED_BUILTIN_PROVIDER_IDS) {
    completedBuiltinProviderIdMigrations.add(providerId)
  }
  const completedBuiltinProviderIdMigrationList = [...completedBuiltinProviderIdMigrations]
  if (
    JSON.stringify(migrated.completedBuiltinProviderIdMigrations) !==
    JSON.stringify(completedBuiltinProviderIdMigrationList)
  ) {
    migrated.completedBuiltinProviderIdMigrations = completedBuiltinProviderIdMigrationList
    dirty = true
  }

  const activeCustomProviderIds = new Set(
    customOpenAIProviders.map((provider) => normalizeText(provider?.id)).filter(Boolean),
  )

  for (const { originalRawId, provider } of normalizedProviderResults) {
    const rawProviderId = normalizeText(originalRawId)
    const normalizedProviderId = normalizeText(provider?.id)
    if (!rawProviderId || !normalizedProviderId || rawProviderId === normalizedProviderId) continue
    if (builtinProviderIds.has(normalizeProviderId(rawProviderId))) continue
    if (!Object.hasOwn(providerSecrets, rawProviderId)) continue
    const snapshotHasRawSecret = Object.hasOwn(providerSecretSnapshot, rawProviderId)
    const snapshotRawSecret = snapshotHasRawSecret
      ? providerSecretSnapshot[rawProviderId]
      : undefined
    const hasCanonicalProviderIdCollision =
      normalizedProviderResults.filter(
        ({ originalId }) => originalId === normalizeProviderId(rawProviderId),
      ).length > 1
    if (hasCanonicalProviderIdCollision && !snapshotHasRawSecret) continue
    const shouldPreferDistinctRawSecret =
      snapshotHasRawSecret && snapshotRawSecret !== '' && hasCanonicalProviderIdCollision
    const rawSecret = shouldPreferDistinctRawSecret
      ? snapshotRawSecret
      : providerSecrets[rawProviderId]
    const shouldPreserveRawSecretSlot =
      builtinProviderIds.has(rawProviderId) || activeCustomProviderIds.has(rawProviderId)
    if (shouldPreferDistinctRawSecret || !Object.hasOwn(providerSecrets, normalizedProviderId)) {
      providerSecrets[normalizedProviderId] = rawSecret
      dirty = true
    }
    if (!shouldPreserveRawSecretSlot) {
      delete providerSecrets[rawProviderId]
      dirty = true
    }
  }

  let customApiModes = Array.isArray(migrated.customApiModes)
    ? migrated.customApiModes.map((apiMode) => canonicalizeApiMode({ ...apiMode }))
    : []
  if (!Array.isArray(migrated.customApiModes)) dirty = true

  let customProviderCounter = customOpenAIProviders.length
  let customApiModesDirty =
    Array.isArray(migrated.customApiModes) &&
    JSON.stringify(customApiModes) !== JSON.stringify(migrated.customApiModes)
  let customProvidersDirty = false
  const migratedCustomModeProviderIds = new Map()
  const migratedCustomModeProviderIdsByCanonicalSignature = new Map()
  const pendingLegacyCustomUrlProviderSecretBackfillIds = new Set()
  const getLegacyCustomProviderSecret = () =>
    normalizeText(providerSecrets['legacy-custom-default'])
  const hasOwnProviderSecret = (providerId) =>
    Object.prototype.hasOwnProperty.call(providerSecrets, providerId)
  const backfillLegacyCustomUrlProviderSecret = (providerId) => {
    const normalizedProviderId = normalizeText(providerId)
    const legacyCustomProviderSecret = getLegacyCustomProviderSecret()
    if (
      !normalizedProviderId ||
      !legacyCustomProviderSecret ||
      hasOwnProviderSecret(normalizedProviderId)
    ) {
      return false
    }
    providerSecrets[normalizedProviderId] = legacyCustomProviderSecret
    dirty = true
    return true
  }
  const queueLegacyCustomUrlProviderSecretBackfill = (providerId) => {
    const normalizedProviderId = normalizeText(providerId)
    if (!normalizedProviderId || hasOwnProviderSecret(normalizedProviderId)) return
    if (!backfillLegacyCustomUrlProviderSecret(normalizedProviderId)) {
      pendingLegacyCustomUrlProviderSecretBackfillIds.add(normalizedProviderId)
    }
  }
  const backfillPendingLegacyCustomUrlProviderSecrets = () => {
    for (const providerId of pendingLegacyCustomUrlProviderSecretBackfillIds) {
      if (backfillLegacyCustomUrlProviderSecret(providerId) || hasOwnProviderSecret(providerId)) {
        pendingLegacyCustomUrlProviderSecretBackfillIds.delete(providerId)
      }
    }
  }
  const getCustomModeMigrationSignature = (apiMode, includeRawProviderId = true) =>
    JSON.stringify({
      groupName: normalizeText(apiMode?.groupName),
      itemName: normalizeText(apiMode?.itemName),
      isCustom: Boolean(apiMode?.isCustom),
      customName: normalizeText(apiMode?.customName),
      customUrl: normalizeEndpointUrlForCompare(normalizeText(apiMode?.customUrl)),
      ...(includeRawProviderId
        ? {
            providerIdRaw: normalizeText(
              typeof apiMode?.providerId === 'string' ? apiMode.providerId : '',
            ),
          }
        : {}),
      providerId: normalizeProviderId(
        typeof apiMode?.providerId === 'string' ? apiMode.providerId : '',
      ),
      apiKey: normalizeText(apiMode?.apiKey),
    })
  const isProviderSecretCompatibleForCustomMode = (modeApiKey, providerSecret) => {
    const effectiveModeKey = normalizeText(modeApiKey) || getLegacyCustomProviderSecret()
    if (effectiveModeKey) {
      return !providerSecret || providerSecret === effectiveModeKey
    }
    return !providerSecret
  }
  const materializeCustomProviderForMode = (targetProviderId, preferredName) => {
    customProviderCounter += 1
    const sourceProvider = customOpenAIProviders.find((item) => item.id === targetProviderId)
    const providerName =
      normalizeText(preferredName) ||
      normalizeText(sourceProvider?.name) ||
      `Custom Provider ${customProviderCounter}`
    const preferredId =
      normalizeProviderId(preferredName) ||
      normalizeProviderId(sourceProvider?.name) ||
      `custom-provider-${customProviderCounter}`
    const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
    providerIdSet.add(providerId)
    const legacyProviderIds = getLegacyProviderIds(
      [
        ...(Array.isArray(sourceProvider?.legacyProviderIds)
          ? sourceProvider.legacyProviderIds
          : []),
        ...(targetProviderId === 'legacy-custom-default' ? [] : [targetProviderId]),
      ],
      providerId,
    )
    const provider = sourceProvider
      ? {
          ...sourceProvider,
          id: providerId,
          name: providerName,
          ...(legacyProviderIds.length > 0 ? { legacyProviderIds } : {}),
        }
      : {
          id: providerId,
          name: providerName,
          baseUrl: '',
          chatCompletionsPath: '/v1/chat/completions',
          completionsPath: '/v1/completions',
          chatCompletionsUrl:
            normalizeText(migrated.customModelApiUrl) || defaultConfig.customModelApiUrl,
          completionsUrl: '',
          enabled: true,
          allowLegacyResponseField: true,
          ...(legacyProviderIds.length > 0 ? { legacyProviderIds } : {}),
        }
    customOpenAIProviders.push(provider)
    customProvidersDirty = true
    dirty = true
    return providerId
  }
  const promoteCustomModeApiKeyToProvider = (apiMode, apiModeKey) => {
    const targetProviderId = normalizeProviderId(apiMode.providerId) || 'legacy-custom-default'
    const targetsUnresolvedReservedBuiltin =
      NEWLY_RESERVED_BUILTIN_PROVIDER_IDS.has(targetProviderId) &&
      !customOpenAIProviders.some((provider) => provider.id === targetProviderId)
    if (targetsUnresolvedReservedBuiltin) return ''

    const existingProviderSecret = normalizeText(providerSecrets[targetProviderId])
    if (!hasOwnProviderSecret(targetProviderId)) {
      providerSecrets[targetProviderId] = apiModeKey
      dirty = true
      return targetProviderId
    }
    if (existingProviderSecret === apiModeKey) {
      return targetProviderId
    }
    const reassignedProviderId = materializeCustomProviderForMode(
      targetProviderId,
      apiMode.customName,
    )
    providerSecrets[reassignedProviderId] = apiModeKey
    dirty = true
    return reassignedProviderId
  }
  for (const apiMode of customApiModes) {
    if (!apiMode || typeof apiMode !== 'object') continue
    if (apiMode.groupName !== 'customApiModelKeys') {
      const nonCustomApiModeKey = normalizeText(apiMode.apiKey)
      if (nonCustomApiModeKey) {
        const targetProviderId =
          API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(apiMode.groupName)] ||
          normalizeText(apiMode.providerId)
        if (targetProviderId) {
          if (!hasOwnProviderSecret(targetProviderId)) {
            providerSecrets[targetProviderId] = nonCustomApiModeKey
            dirty = true
          }
          apiMode.apiKey = ''
          customApiModesDirty = true
        }
      }
      if (normalizeText(apiMode.providerId)) {
        apiMode.providerId = ''
        customApiModesDirty = true
      }
      continue
    }

    const originalCustomModeSignature = getCustomModeMigrationSignature(apiMode)
    const originalCanonicalCustomModeSignature = getCustomModeMigrationSignature(apiMode, false)
    const existingProviderIdRaw = typeof apiMode.providerId === 'string' ? apiMode.providerId : ''
    const existingProviderId = normalizeProviderId(existingProviderIdRaw)
    if (existingProviderId && existingProviderIdRaw !== existingProviderId) {
      apiMode.providerId = existingProviderId
      customApiModesDirty = true
    }
    let providerIdAssignedFromLegacyCustomUrl = false
    const renamedProviderId = resolveRenamedProviderId(
      existingProviderId,
      existingProviderIdRaw,
      apiMode.customUrl,
    )
    if (renamedProviderId && normalizeText(apiMode.providerId) !== renamedProviderId) {
      apiMode.providerId = renamedProviderId
      addLegacyProviderId(apiMode, existingProviderId)
      customApiModesDirty = true
    }

    if (!normalizeText(apiMode.providerId)) {
      const customUrl = normalizeText(apiMode.customUrl)
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (customUrl) {
        const apiModeKeyForMatch = normalizeText(apiMode.apiKey)
        let provider = customOpenAIProviders.find((item) => {
          if (normalizeEndpointUrlForCompare(item.chatCompletionsUrl) !== normalizedCustomUrl)
            return false
          const existingSecret = normalizeText(providerSecrets[item.id])
          return isProviderSecretCompatibleForCustomMode(apiModeKeyForMatch, existingSecret)
        })
        if (!provider) {
          customProviderCounter += 1
          const preferredId =
            normalizeProviderId(apiMode.customName) || `custom-provider-${customProviderCounter}`
          const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
          providerIdSet.add(providerId)
          provider = {
            id: providerId,
            name: normalizeText(apiMode.customName) || `Custom Provider ${customProviderCounter}`,
            baseUrl: '',
            chatCompletionsPath: '/v1/chat/completions',
            completionsPath: '/v1/completions',
            chatCompletionsUrl: customUrl,
            completionsUrl: '',
            enabled: true,
            allowLegacyResponseField: true,
          }
          customOpenAIProviders.push(provider)
          customProvidersDirty = true
        }
        apiMode.providerId = provider.id
        if (normalizeText(apiMode.customUrl)) {
          apiMode.customUrl = ''
        }
        providerIdAssignedFromLegacyCustomUrl = true
      } else {
        apiMode.providerId = 'legacy-custom-default'
      }
      customApiModesDirty = true
    }

    const apiModeKey = normalizeText(apiMode.apiKey)
    if (apiModeKey) {
      const promotedProviderId = promoteCustomModeApiKeyToProvider(apiMode, apiModeKey)
      if (promotedProviderId) {
        if (normalizeText(apiMode.providerId) !== promotedProviderId) {
          const previousProviderId = apiMode.providerId
          apiMode.providerId = promotedProviderId
          addLegacyProviderId(apiMode, previousProviderId)
          customApiModesDirty = true
        }
        if (normalizeText(apiMode.apiKey)) {
          // Mode-level custom keys are treated as legacy data; after migration,
          // providerSecrets is the single source of truth.
          apiMode.apiKey = ''
          customApiModesDirty = true
        }
      }
    } else if (providerIdAssignedFromLegacyCustomUrl) {
      queueLegacyCustomUrlProviderSecretBackfill(apiMode.providerId)
    }

    migratedCustomModeProviderIds.set(
      originalCustomModeSignature,
      normalizeText(apiMode.providerId),
    )
    const migratedProviderId = normalizeText(apiMode.providerId)
    if (
      !migratedCustomModeProviderIdsByCanonicalSignature.has(originalCanonicalCustomModeSignature)
    ) {
      migratedCustomModeProviderIdsByCanonicalSignature.set(
        originalCanonicalCustomModeSignature,
        migratedProviderId,
      )
    } else if (
      migratedCustomModeProviderIdsByCanonicalSignature.get(
        originalCanonicalCustomModeSignature,
      ) !== migratedProviderId
    ) {
      migratedCustomModeProviderIdsByCanonicalSignature.set(
        originalCanonicalCustomModeSignature,
        '',
      )
    }
  }
  backfillPendingLegacyCustomUrlProviderSecrets()

  if (migrated.apiMode && typeof migrated.apiMode === 'object') {
    const selectedApiMode = canonicalizeApiMode({ ...migrated.apiMode })
    let selectedApiModeDirty = JSON.stringify(selectedApiMode) !== JSON.stringify(migrated.apiMode)
    const selectedIsCustom = selectedApiMode.groupName === 'customApiModelKeys'
    let selectedProviderIdAssignedFromLegacyCustomUrl = false
    const originalSelectedCustomModeSignature = selectedIsCustom
      ? getCustomModeMigrationSignature(selectedApiMode)
      : ''
    const originalSelectedCanonicalCustomModeSignature = selectedIsCustom
      ? getCustomModeMigrationSignature(selectedApiMode, false)
      : ''
    const originalSelectedCanonicalProviderId = selectedIsCustom
      ? normalizeProviderId(selectedApiMode.providerId)
      : ''
    const selectedCanonicalProviderIdHasCollision =
      selectedIsCustom && hasCanonicalProviderIdCollision(originalSelectedCanonicalProviderId)

    if (selectedIsCustom) {
      const existingSelectedProviderIdRaw =
        typeof selectedApiMode.providerId === 'string' ? selectedApiMode.providerId : ''
      const existingSelectedProviderId = normalizeProviderId(existingSelectedProviderIdRaw)
      if (
        existingSelectedProviderId &&
        existingSelectedProviderIdRaw !== existingSelectedProviderId
      ) {
        selectedApiMode.providerId = existingSelectedProviderId
        selectedApiModeDirty = true
      }
      const renamedSelectedProviderId = resolveRenamedProviderId(
        existingSelectedProviderId,
        existingSelectedProviderIdRaw,
        selectedApiMode.customUrl,
      )
      if (
        renamedSelectedProviderId &&
        normalizeText(selectedApiMode.providerId) !== renamedSelectedProviderId
      ) {
        selectedApiMode.providerId = renamedSelectedProviderId
        addLegacyProviderId(selectedApiMode, existingSelectedProviderId)
        selectedApiModeDirty = true
      }
    }

    if (selectedIsCustom) {
      const exactMigratedProviderId = migratedCustomModeProviderIds.get(
        originalSelectedCustomModeSignature,
      )
      const migratedProviderId =
        exactMigratedProviderId ||
        (!selectedCanonicalProviderIdHasCollision &&
        normalizeText(selectedApiMode.providerId) === originalSelectedCanonicalProviderId
          ? migratedCustomModeProviderIdsByCanonicalSignature.get(
              originalSelectedCanonicalCustomModeSignature,
            )
          : '')
      if (migratedProviderId && normalizeText(selectedApiMode.providerId) !== migratedProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = migratedProviderId
        addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        selectedApiModeDirty = true
      }
    }

    if (selectedIsCustom && !normalizeText(selectedApiMode.providerId)) {
      const customUrl = normalizeText(selectedApiMode.customUrl)
      const normalizedCustomUrl = normalizeEndpointUrlForCompare(customUrl)
      if (customUrl) {
        const selectedApiModeKeyForMatch = normalizeText(selectedApiMode.apiKey)
        let provider = customOpenAIProviders.find((item) => {
          if (normalizeEndpointUrlForCompare(item.chatCompletionsUrl) !== normalizedCustomUrl)
            return false
          const existingSecret = normalizeText(providerSecrets[item.id])
          return isProviderSecretCompatibleForCustomMode(selectedApiModeKeyForMatch, existingSecret)
        })
        if (!provider) {
          customProviderCounter += 1
          const preferredId =
            normalizeProviderId(selectedApiMode.customName) ||
            `custom-provider-${customProviderCounter}`
          const providerId = ensureUniqueProviderId(providerIdSet, preferredId)
          providerIdSet.add(providerId)
          provider = {
            id: providerId,
            name:
              normalizeText(selectedApiMode.customName) ||
              `Custom Provider ${customProviderCounter}`,
            baseUrl: '',
            chatCompletionsPath: '/v1/chat/completions',
            completionsPath: '/v1/completions',
            chatCompletionsUrl: customUrl,
            completionsUrl: '',
            enabled: true,
            allowLegacyResponseField: true,
          }
          customOpenAIProviders.push(provider)
          customProvidersDirty = true
        }
        selectedApiMode.providerId = provider.id
        if (normalizeText(selectedApiMode.customUrl)) {
          selectedApiMode.customUrl = ''
          selectedApiModeDirty = true
        }
        selectedProviderIdAssignedFromLegacyCustomUrl = true
      } else {
        selectedApiMode.providerId = 'legacy-custom-default'
      }
      selectedApiModeDirty = true
    }

    const selectedApiModeKey = normalizeText(selectedApiMode.apiKey)
    const selectedTargetProviderId = selectedIsCustom
      ? normalizeText(selectedApiMode.providerId) || 'legacy-custom-default'
      : API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(selectedApiMode.groupName)] ||
        normalizeText(selectedApiMode.providerId)
    if (
      selectedIsCustom &&
      selectedProviderIdAssignedFromLegacyCustomUrl &&
      !selectedApiModeKey &&
      selectedTargetProviderId
    ) {
      queueLegacyCustomUrlProviderSecretBackfill(selectedTargetProviderId)
    }
    if (selectedApiModeKey) {
      const migratedProviderId = selectedIsCustom
        ? migratedCustomModeProviderIds.get(originalSelectedCustomModeSignature)
        : ''
      if (migratedProviderId && normalizeText(selectedApiMode.providerId) !== migratedProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = migratedProviderId
        addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        selectedApiModeDirty = true
      }
      const targetProviderId = selectedIsCustom
        ? promoteCustomModeApiKeyToProvider(selectedApiMode, selectedApiModeKey)
        : API_MODE_GROUP_TO_PROVIDER_ID[normalizeText(selectedApiMode.groupName)] ||
          normalizeText(selectedApiMode.providerId)
      if (targetProviderId && normalizeText(selectedApiMode.providerId) !== targetProviderId) {
        const previousSelectedProviderId = selectedApiMode.providerId
        selectedApiMode.providerId = targetProviderId
        if (selectedIsCustom) {
          addLegacyProviderId(selectedApiMode, previousSelectedProviderId)
        }
        selectedApiModeDirty = true
      }
      if (targetProviderId && !selectedIsCustom && !hasOwnProviderSecret(targetProviderId)) {
        providerSecrets[targetProviderId] = selectedApiModeKey
        dirty = true
      }
      if (targetProviderId) {
        selectedApiMode.apiKey = ''
        selectedApiModeDirty = true
      }
    }
    backfillPendingLegacyCustomUrlProviderSecrets()

    if (!selectedIsCustom && normalizeText(selectedApiMode.providerId)) {
      selectedApiMode.providerId = ''
      selectedApiModeDirty = true
    }

    if (selectedApiModeDirty) {
      migrated.apiMode = selectedApiMode
      dirty = true
    }
  }

  const currentDefaultIds = canonicalizeModelKeyArray([...defaultApiModeIds])
  const migrationConfig = {
    ...defaultConfig,
    ...migrated,
    customApiModes,
    customOpenAIProviders,
    providerSecrets,
  }
  const configuredCustomApiModes = getApiModesFromConfig(
    {
      ...migrationConfig,
      activeApiModes: [],
    },
    false,
  )
  const hasStoredActiveApiModes = Array.isArray(migrated.activeApiModes)
  const rawKnownApiModeDefaultIds = migrated.knownApiModeDefaultIds
  const hasCurrentBaseline =
    Number(migrated.configSchemaVersion) >= 2 &&
    Array.isArray(rawKnownApiModeDefaultIds) &&
    (currentDefaultIds.length === 0 || rawKnownApiModeDefaultIds.length > 0) &&
    rawKnownApiModeDefaultIds.every(
      (modelName) => typeof modelName === 'string' && Boolean(modelName.trim()),
    )
  const isLiveDefaultProfile =
    !hasStoredActiveApiModes && !hasCurrentBaseline && configuredCustomApiModes.length === 0

  if (isLiveDefaultProfile) {
    if (Object.hasOwn(options, 'activeApiModes')) {
      delete migrated.activeApiModes
      storageKeysToRemove.push('activeApiModes')
      dirty = true
    }
    if (Object.hasOwn(options, 'knownApiModeDefaultIds')) {
      delete migrated.knownApiModeDefaultIds
      storageKeysToRemove.push('knownApiModeDefaultIds')
      dirty = true
    }
  } else {
    const activeApiModesForMaterialization = hasStoredActiveApiModes
      ? migrated.activeApiModes
      : hasCurrentBaseline
      ? []
      : [...currentDefaultIds]

    if (!hasStoredActiveApiModes && hasCurrentBaseline) {
      migrated.activeApiModes = []
      dirty = true
    }

    if (!hasCurrentBaseline || activeApiModesForMaterialization.length > 0) {
      customApiModes = getApiModesFromConfig(
        {
          ...migrationConfig,
          activeApiModes: activeApiModesForMaterialization,
          customApiModes,
        },
        false,
      )
      migrated.activeApiModes = []
      dirty = true
    }

    let knownApiModeDefaultIds = hasCurrentBaseline
      ? canonicalizeModelKeyArray(
          migrated.knownApiModeDefaultIds
            .filter((modelName) => typeof modelName === 'string')
            .map((modelName) => modelName.trim())
            .filter(Boolean),
        )
      : currentDefaultIds

    if (hasCurrentBaseline) {
      const reconciled = reconcileMaterializedApiModeDefaults(
        {
          ...migrationConfig,
          activeApiModes: [],
          customApiModes,
        },
        currentDefaultIds,
        knownApiModeDefaultIds,
      )
      customApiModes = reconciled.customApiModes
      knownApiModeDefaultIds = reconciled.knownApiModeDefaultIds
      if (reconciled.changed) dirty = true
    }

    if (
      JSON.stringify(migrated.knownApiModeDefaultIds) !== JSON.stringify(knownApiModeDefaultIds)
    ) {
      dirty = true
    }
    migrated.knownApiModeDefaultIds = knownApiModeDefaultIds
  }

  if (customProvidersDirty) dirty = true
  if (customApiModesDirty) dirty = true

  if (migrated.configSchemaVersion !== defaultConfig.configSchemaVersion) {
    migrated.configSchemaVersion = defaultConfig.configSchemaVersion
    dirty = true
  }

  migrated.providerSecrets = providerSecrets
  migrated.customOpenAIProviders = customOpenAIProviders
  migrated.customApiModes = customApiModes

  // Reverse-sync providerSecrets to legacy fields for backward compatibility
  // so that older extension versions can still read the keys.
  for (const [legacyKey, providerId] of Object.entries(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
    const hasProviderSecret = Object.hasOwn(providerSecrets, providerId)
    const providerSecret = normalizeText(providerSecrets[providerId])
    if (providerSecret && normalizeText(migrated[legacyKey]) !== providerSecret) {
      migrated[legacyKey] = providerSecret
      dirty = true
    } else if (hasProviderSecret && !providerSecret && normalizeText(migrated[legacyKey])) {
      migrated[legacyKey] = ''
      dirty = true
    }
  }

  return { migrated, dirty, storageKeysToRemove }
}
