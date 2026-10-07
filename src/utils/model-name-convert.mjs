import { AlwaysCustomGroups, defaultConfig, ModelGroups, Models } from '../config/index.mjs'
import { isWebFallbackPreset } from '../config/model-key-migrations.mjs'
import { hasDuplicateGeminiWebPreset, resolveGeminiWebPreset } from './gemini-web-preset.mjs'

const GEMINI_WEB_DEFAULT_MODEL = 'bardWebFree'

function normalizeProviderId(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function areProviderIdsEquivalent(firstProviderId, secondProviderId) {
  const normalizedFirstProviderId = normalizeProviderId(firstProviderId)
  const normalizedSecondProviderId = normalizeProviderId(secondProviderId)
  if (!normalizedFirstProviderId || !normalizedSecondProviderId) {
    return String(firstProviderId || '').trim() === String(secondProviderId || '').trim()
  }
  return normalizedFirstProviderId === normalizedSecondProviderId
}

function normalizeProviderEndpointUrl(value) {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '')
}

export function modelNameToDesc(modelName, t, extraCustomModelName = '') {
  if (!t) t = (x) => x
  if (modelName in Models) {
    const desc = t(Models[modelName].desc)
    if (modelName === 'customModel' && extraCustomModelName)
      return `${desc} (${extraCustomModelName})`
    return desc
  }

  let desc = modelName
  if (isCustomModelName(modelName)) {
    const presetPart = modelNameToPresetPart(modelName)
    const customPart = modelNameToCustomPart(modelName)
    if (presetPart in Models) {
      desc = `${t(Models[presetPart].desc)} (${customPart})`
    } else if (presetPart in ModelGroups) {
      const baseDesc =
        presetPart === 'azureOpenAiApiModelKeys'
          ? Models.azureOpenAi.desc
          : ModelGroups[presetPart].desc
      desc = `${t(baseDesc)} (${customPart})`
    }
  }
  return desc
}

export function modelNameToPresetPart(modelName) {
  if (isCustomModelName(modelName)) {
    return modelName.split('-')[0]
  } else {
    return modelName
  }
}

export function modelNameToCustomPart(modelName) {
  if (isCustomModelName(modelName)) {
    return modelName.substring(modelName.indexOf('-') + 1)
  } else {
    return modelName
  }
}

export function modelNameToValue(modelName) {
  if (modelName in Models) return Models[modelName].value

  return modelNameToCustomPart(modelName)
}

export function getModelValue(configOrSession) {
  let value
  if (configOrSession.apiMode) value = modelNameToValue(apiModeToModelName(configOrSession.apiMode))
  else value = modelNameToValue(configOrSession.modelName)
  return value
}

export function isCustomModelName(modelName) {
  return modelName ? modelName.includes('-') : false
}

export function modelNameToApiMode(modelName) {
  const presetPart = modelNameToPresetPart(modelName)
  const found = getModelNameGroup(presetPart)
  if (found) {
    const [groupName] = found
    const isCustom = isCustomModelName(modelName)
    let customName = ''
    if (isCustom) customName = modelNameToCustomPart(modelName)
    return {
      groupName,
      itemName: presetPart,
      isCustom,
      customName,
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    }
  }
}

export function normalizeApiMode(apiMode) {
  if (!apiMode || typeof apiMode !== 'object') return null
  return {
    ...apiMode,
    groupName: apiMode.groupName || '',
    itemName: apiMode.itemName || '',
    isCustom: Boolean(apiMode.isCustom),
    customName: typeof apiMode.customName === 'string' ? apiMode.customName : '',
    customUrl: apiMode.customUrl || '',
    apiKey: apiMode.apiKey || '',
    providerId: typeof apiMode.providerId === 'string' ? apiMode.providerId.trim() : '',
    active: apiMode.active !== false,
  }
}

const alwaysCustomPresetItemNames = {
  azureOpenAiApiModelKeys: 'azureOpenAi',
  ollamaApiModelKeys: 'ollamaModel',
}

function isBuiltInAlwaysCustomPreset(apiMode) {
  return !apiMode.isCustom && alwaysCustomPresetItemNames[apiMode.groupName] === apiMode.itemName
}

export function apiModeToModelName(apiMode) {
  apiMode = normalizeApiMode(apiMode)
  if (!apiMode) return ''
  if (AlwaysCustomGroups.includes(apiMode.groupName))
    return apiMode.groupName + '-' + apiMode.customName

  if (apiMode.isCustom) {
    if (apiMode.itemName === 'custom') return apiMode.groupName + '-' + apiMode.customName
    return apiMode.itemName + '-' + apiMode.customName
  }

  return apiMode.itemName
}

export function resolveOllamaPreset(modelName, config) {
  if ((modelName === 'ollama' || modelName === 'ollamaModel') && config.ollamaModelName) {
    return modelNameToApiMode('ollamaModel-' + config.ollamaModelName)
  }
}

function resolveCanonicalActiveApiModeInfo(modelName, config) {
  let normalizedModelName = modelName
  if (normalizedModelName === 'azureOpenAi' && config.azureDeploymentName)
    normalizedModelName += '-' + config.azureDeploymentName
  const normalizedApiMode =
    resolveOllamaPreset(normalizedModelName, config) || modelNameToApiMode(normalizedModelName)
  const canonicalModelName = normalizedApiMode
    ? apiModeToModelName(normalizedApiMode)
    : normalizedModelName
  return { normalizedApiMode, canonicalModelName }
}

export function getApiModesFromConfig(config, onlyActive) {
  const normalizedCustomApiModes = (
    Array.isArray(config.customApiModes) ? config.customApiModes : []
  )
    .map((apiMode) => normalizeApiMode(apiMode))
    .filter((apiMode) => {
      if (!apiMode || !apiMode.groupName) return false
      if (AlwaysCustomGroups.includes(apiMode.groupName)) {
        return Boolean(
          (apiMode.customName && apiMode.customName.trim()) || isBuiltInAlwaysCustomPreset(apiMode),
        )
      }
      return Boolean(apiMode.itemName)
    })
  const configuredActiveApiModes = Array.isArray(config.activeApiModes) ? config.activeApiModes : []
  const configuredKnownDefaultIds = Array.isArray(config.knownApiModeDefaultIds)
    ? config.knownApiModeDefaultIds
    : []
  const hasConfiguredGeminiWebMode = normalizedCustomApiModes.some(
    (apiMode) => apiMode.groupName === 'bardWebModelKeys',
  )
  const hasHandledGeminiWebDefault = configuredKnownDefaultIds.includes(GEMINI_WEB_DEFAULT_MODEL)
  const usesLiveDefaultApiModes =
    Number(config.configSchemaVersion) >= 2 &&
    configuredKnownDefaultIds.length === 0 &&
    normalizedCustomApiModes.length === 0 &&
    configuredActiveApiModes.length === defaultConfig.activeApiModes.length &&
    configuredActiveApiModes.every(
      (modelName, index) => modelName === defaultConfig.activeApiModes[index],
    )
  const shouldIncludeGeminiWebDefault =
    Object.hasOwn(config, 'geminiWebModel') &&
    usesLiveDefaultApiModes &&
    !hasConfiguredGeminiWebMode &&
    !hasHandledGeminiWebDefault &&
    !configuredActiveApiModes.includes(GEMINI_WEB_DEFAULT_MODEL)
  const activeApiModes = (
    shouldIncludeGeminiWebDefault
      ? [...configuredActiveApiModes, GEMINI_WEB_DEFAULT_MODEL]
      : configuredActiveApiModes
  ).filter(
    (modelName) =>
      modelNameToPresetPart(modelName) !== GEMINI_WEB_DEFAULT_MODEL ||
      !hasDuplicateGeminiWebPreset(
        normalizedCustomApiModes,
        modelNameToApiMode(modelName),
        -1,
        config,
      ),
  )
  const customApiModeIndexesByCanonicalModelName = normalizedCustomApiModes.reduce(
    (result, apiMode, index) => {
      const canonicalModelName = apiModeToModelName(apiMode)
      if (!canonicalModelName) return result
      const currentIndexes = result.get(canonicalModelName) || []
      currentIndexes.push(index)
      result.set(canonicalModelName, currentIndexes)
      return result
    },
    new Map(),
  )
  const mergedCustomApiModes = normalizedCustomApiModes.map((apiMode) => ({ ...apiMode }))
  const applyCanonicalLegacyItemName = (index, normalizedApiMode) => {
    const apiMode = mergedCustomApiModes[index]
    if (
      !apiMode ||
      apiMode.itemName ||
      !normalizedApiMode?.itemName ||
      apiMode.groupName !== normalizedApiMode.groupName
    ) {
      return
    }
    if (
      normalizedApiMode.itemName !== 'azureOpenAi' &&
      normalizedApiMode.itemName !== 'ollamaModel'
    )
      return
    mergedCustomApiModes[index] = { ...apiMode, itemName: normalizedApiMode.itemName }
  }
  const canonicalActiveApiModeNamesRepresentedByCustomRows = new Set()
  activeApiModes.forEach((modelName) => {
    // Equivalent Gemini presets were handled above. A matching label alone
    // must not activate a structured row with a different effective preset.
    if (modelNameToPresetPart(modelName) === GEMINI_WEB_DEFAULT_MODEL) return
    const { normalizedApiMode, canonicalModelName } = resolveCanonicalActiveApiModeInfo(
      modelName,
      config,
    )
    if (!canonicalModelName) return
    const matchingCustomApiModeIndexes =
      customApiModeIndexesByCanonicalModelName.get(canonicalModelName) || []
    if (matchingCustomApiModeIndexes.length === 0) return
    if (matchingCustomApiModeIndexes.length === 1) {
      mergedCustomApiModes[matchingCustomApiModeIndexes[0]].active = true
      applyCanonicalLegacyItemName(matchingCustomApiModeIndexes[0], normalizedApiMode)
      canonicalActiveApiModeNamesRepresentedByCustomRows.add(canonicalModelName)
      return
    }
    const activeMatchingCustomApiModeIndexes = matchingCustomApiModeIndexes.filter(
      (index) => mergedCustomApiModes[index].active,
    )
    if (activeMatchingCustomApiModeIndexes.length > 0) {
      activeMatchingCustomApiModeIndexes.forEach((index) => {
        applyCanonicalLegacyItemName(index, normalizedApiMode)
      })
      canonicalActiveApiModeNamesRepresentedByCustomRows.add(canonicalModelName)
    }
  })

  const originalApiModes = activeApiModes
    .map((modelName) => {
      const { normalizedApiMode, canonicalModelName } = resolveCanonicalActiveApiModeInfo(
        modelName,
        config,
      )
      // 'customModel' is always active
      if (
        canonicalActiveApiModeNamesRepresentedByCustomRows.has(canonicalModelName) ||
        modelName === 'customModel'
      ) {
        return
      }
      return normalizedApiMode
    })
    .filter((apiMode) => apiMode)
  return [
    ...originalApiModes,
    ...mergedCustomApiModes.filter((apiMode) => (onlyActive ? apiMode.active : true)),
  ]
}

function getApiModeDefaultIdentity(apiMode) {
  const normalized = normalizeApiMode(apiMode)
  if (!normalized) return ''
  const customName = normalized.customName.trim()
  const presetItemName = alwaysCustomPresetItemNames[normalized.groupName] || ''
  const itemName = customName && presetItemName ? presetItemName : normalized.itemName
  const isNamedAlwaysCustomPreset =
    Boolean(customName) && Boolean(presetItemName) && itemName === presetItemName
  return JSON.stringify({
    groupName: normalized.groupName,
    itemName,
    isCustom: isNamedAlwaysCustomPreset ? true : normalized.isCustom,
    customName,
    providerId: normalized.providerId,
  })
}

export function reconcileMaterializedApiModeDefaults(config, defaultIds, knownDefaultIds) {
  const currentModes = Array.isArray(config.customApiModes)
    ? config.customApiModes.map((apiMode) => ({ ...apiMode }))
    : []
  const knownIds = Array.isArray(knownDefaultIds) ? [...knownDefaultIds] : []
  const knownIdSet = new Set(knownIds)
  let changed = false

  for (const defaultId of Array.isArray(defaultIds) ? defaultIds : []) {
    if (knownIdSet.has(defaultId)) continue

    if (defaultId === 'customModel') {
      knownIds.push(defaultId)
      knownIdSet.add(defaultId)
      changed = true
      continue
    }

    const materializedModes = getApiModesFromConfig(
      {
        ...config,
        activeApiModes: [defaultId],
        customApiModes: [],
      },
      false,
    )
    const { canonicalModelName } = resolveCanonicalActiveApiModeInfo(defaultId, config)
    const materializedMode = materializedModes.find(
      (apiMode) => apiModeToModelName(apiMode) === canonicalModelName,
    )
    if (!materializedMode) continue

    const identity = getApiModeDefaultIdentity(materializedMode)
    const alreadyExists = currentModes.some(
      (apiMode) => getApiModeDefaultIdentity(apiMode) === identity,
    )
    if (!alreadyExists) currentModes.push({ ...materializedMode, active: true })
    knownIds.push(defaultId)
    knownIdSet.add(defaultId)
    changed = true
  }

  return {
    customApiModes: currentModes,
    knownApiModeDefaultIds: knownIds,
    changed,
  }
}

export function getApiModesStringArrayFromConfig(config, onlyActive) {
  return getApiModesFromConfig(config, onlyActive).map(apiModeToModelName)
}

export function isApiModeSelected(
  apiMode,
  configOrSession,
  { sessionCompat = false, geminiWebFallbackConfig = configOrSession } = {},
) {
  const normalizeForCompare = (value, { includeProviderState = true } = {}) => {
    const normalized = normalizeApiMode(value)
    if (!normalized) return null
    const isGeminiWebMode = normalized.groupName === 'bardWebModelKeys'
    const normalizedForCompare = {
      groupName: normalized.groupName,
      itemName:
        isGeminiWebMode && normalized.itemName === 'custom'
          ? GEMINI_WEB_DEFAULT_MODEL
          : normalized.itemName,
      ...(isGeminiWebMode
        ? {}
        : {
            isCustom: normalized.isCustom,
            customName: normalized.customName,
          }),
    }
    if (isGeminiWebMode) {
      const { model, extendedThinking } = resolveGeminiWebPreset(
        normalized,
        geminiWebFallbackConfig,
      )
      normalizedForCompare.geminiWebModel = model
      normalizedForCompare.geminiWebExtendedThinking = extendedThinking
    }
    if (includeProviderState) {
      normalizedForCompare.providerId = normalized.providerId
      normalizedForCompare.active = normalized.active
    }
    return JSON.stringify(normalizedForCompare)
  }

  const matchesModelName = (targetApiMode) => {
    const targetModelName = apiModeToModelName(targetApiMode)
    if (!configOrSession?.modelName || !targetModelName) return false
    if (
      targetApiMode.groupName === 'bardWebModelKeys' &&
      modelNameToPresetPart(configOrSession.modelName) === 'bardWebFree'
    ) {
      const selected = resolveGeminiWebPreset(
        modelNameToApiMode(configOrSession.modelName),
        geminiWebFallbackConfig,
      )
      const target = resolveGeminiWebPreset(targetApiMode, geminiWebFallbackConfig)
      return (
        selected.source !== 'invalid' &&
        target.source !== 'invalid' &&
        selected.model === target.model &&
        selected.extendedThinking === target.extendedThinking
      )
    }
    if (configOrSession.modelName === targetModelName) return true
    if (!targetApiMode?.active) return false
    const { canonicalModelName } = resolveCanonicalActiveApiModeInfo(
      configOrSession.modelName,
      configOrSession,
    )
    return canonicalModelName === targetModelName
  }

  const isLegacyCompatibleSessionMatch = (targetApiMode, selectedApiMode, rawSelectedApiMode) => {
    if (!targetApiMode || !selectedApiMode || !rawSelectedApiMode) return false
    if (selectedApiMode.groupName !== targetApiMode.groupName) return false

    const isGeminiWebMode = selectedApiMode.groupName === 'bardWebModelKeys'
    if (isGeminiWebMode) {
      const selectedPreset = resolveGeminiWebPreset(selectedApiMode, geminiWebFallbackConfig)
      const targetPreset = resolveGeminiWebPreset(targetApiMode, geminiWebFallbackConfig)
      if (
        selectedPreset.model !== targetPreset.model ||
        selectedPreset.extendedThinking !== targetPreset.extendedThinking
      ) {
        return false
      }
    }

    const isLegacyCustomSession =
      selectedApiMode.groupName === 'customApiModelKeys' &&
      (!Object.hasOwn(rawSelectedApiMode, 'itemName') ||
        !Object.hasOwn(rawSelectedApiMode, 'isCustom'))

    if (isLegacyCustomSession) {
      if (targetApiMode.groupName !== 'customApiModelKeys') return false
      if (selectedApiMode.customName !== targetApiMode.customName) return false
    } else if (
      !isGeminiWebMode &&
      (selectedApiMode.itemName !== targetApiMode.itemName ||
        selectedApiMode.isCustom !== targetApiMode.isCustom ||
        selectedApiMode.customName !== targetApiMode.customName)
    ) {
      return false
    }

    if (!selectedApiMode.providerId) return true
    if (selectedApiMode.providerId === targetApiMode.providerId) return true
    if (areProviderIdsEquivalent(selectedApiMode.providerId, targetApiMode.providerId)) {
      return true
    }
    if (
      Array.isArray(targetApiMode.legacyProviderIds) &&
      targetApiMode.legacyProviderIds.some((providerId) =>
        areProviderIdsEquivalent(providerId, selectedApiMode.providerId),
      )
    ) {
      return true
    }
    if (!targetApiMode.providerId) return isLegacyCustomSession
    return isLegacyCustomSession
  }

  const targetApiMode = normalizeApiMode(apiMode)
  if (!targetApiMode) return false

  if (!configOrSession?.apiMode) {
    return matchesModelName(targetApiMode)
  }

  const rawSelectedApiMode = configOrSession.apiMode
  const selectedApiMode = normalizeApiMode(rawSelectedApiMode)
  if (!selectedApiMode) {
    return sessionCompat ? matchesModelName(targetApiMode) : false
  }

  if (selectedApiMode) {
    const selectedApiModeForCompare = normalizeForCompare(selectedApiMode)
    const targetApiModeForCompare = normalizeForCompare(targetApiMode)
    if (selectedApiModeForCompare && targetApiModeForCompare) {
      if (selectedApiModeForCompare === targetApiModeForCompare) return true
      if (
        sessionCompat &&
        // Historical sessions may carry stale providerId/active values after config migration.
        isLegacyCompatibleSessionMatch(targetApiMode, selectedApiMode, rawSelectedApiMode)
      ) {
        return true
      }
    }
  }

  return false
}

export function getUniquelySelectedApiModeIndex(
  apiModes,
  configOrSession,
  { sessionCompat = false, geminiWebFallbackConfig = configOrSession } = {},
) {
  if (!Array.isArray(apiModes) || apiModes.length === 0) return -1

  // Ignore hidden drafts only in the picker. Editing or disabling a row
  // still needs the exact saved identity.
  const selectedMode = normalizeApiMode(configOrSession?.apiMode)
  const preset =
    selectedMode &&
    !selectedMode.isCustom &&
    !AlwaysCustomGroups.includes(selectedMode.groupName) &&
    selectedMode.groupName !== 'bardWebModelKeys'
  const selectedIndexes = []
  for (const [index, apiMode] of apiModes.entries()) {
    const candidate =
      preset && apiMode ? { ...apiMode, customName: selectedMode.customName } : apiMode
    if (!isApiModeSelected(candidate, configOrSession, { sessionCompat, geminiWebFallbackConfig }))
      continue
    selectedIndexes.push(index)
  }

  if (preset && selectedIndexes.length > 1) {
    const url = normalizeProviderEndpointUrl(selectedMode.customUrl)
    const matches = selectedIndexes.filter(
      (index) => url && normalizeProviderEndpointUrl(apiModes[index].customUrl) === url,
    )
    if (matches.length === 1) return matches[0]
    const exact = (matches.length ? matches : selectedIndexes).filter((index) =>
      isApiModeSelected(apiModes[index], configOrSession, { sessionCompat }),
    )
    // A saved Web preset can have a deliberately empty URL. Only break
    // a name tie when the selection actually recorded that identity.
    if (
      exact.length > 1 &&
      isWebFallbackPreset(selectedMode) &&
      configOrSession.apiMode.customUrl === ''
    ) {
      const empty = exact.filter(
        (index) => !normalizeProviderEndpointUrl(apiModes[index].customUrl),
      )
      if (empty.length === 1) return empty[0]
    }
    return exact.length === 1 ? exact[0] : -1
  }
  if (selectedIndexes.length === 1) return selectedIndexes[0]
  if (selectedIndexes.length > 1 && selectedMode?.groupName === 'bardWebModelKeys') {
    const matchingRows = selectedIndexes.filter((index) => {
      const candidate = normalizeApiMode(apiModes[index])
      return (
        candidate.isCustom === selectedMode.isCustom &&
        candidate.customName === selectedMode.customName
      )
    })
    if (matchingRows.length === 1) return matchingRows[0]
  }
  if (!sessionCompat || selectedIndexes.length === 0) return -1

  const selectedCustomUrl = normalizeProviderEndpointUrl(configOrSession?.apiMode?.customUrl)
  if (!selectedCustomUrl) return -1
  const urlMatchedIndexes = selectedIndexes.filter(
    (index) => normalizeProviderEndpointUrl(apiModes[index]?.customUrl) === selectedCustomUrl,
  )
  return urlMatchedIndexes.length === 1 ? urlMatchedIndexes[0] : -1
}

// also match custom modelName, e.g. when modelName is chatgptFree35, configOrSession model is chatgptFree35-mySuffix, it returns true
export function isUsingModelName(modelName, configOrSession) {
  let configOrSessionModelName = configOrSession.apiMode
    ? apiModeToModelName(configOrSession.apiMode)
    : configOrSession.modelName
  if (modelName === configOrSessionModelName) {
    return true
  }

  if (isCustomModelName(configOrSessionModelName)) {
    const presetPart = modelNameToPresetPart(configOrSessionModelName)
    if (presetPart in Models) configOrSessionModelName = presetPart
    else if (presetPart in ModelGroups) configOrSessionModelName = ModelGroups[presetPart].value[0]
  }
  return configOrSessionModelName === modelName
}

export function getModelNameGroup(modelName) {
  const presetPart = modelNameToPresetPart(modelName)
  return (
    Object.entries(ModelGroups).find(([k]) => presetPart === k) ||
    Object.entries(ModelGroups).find(([, g]) => g.value.includes(presetPart))
  )
}

export function getApiModeGroup(apiMode) {
  return getModelNameGroup(apiModeToModelName(apiMode))
}

export function isInApiModeGroup(apiModeGroup, configOrSession) {
  let foundGroup
  if (configOrSession.apiMode) foundGroup = getApiModeGroup(configOrSession.apiMode)
  else foundGroup = getModelNameGroup(configOrSession.modelName)

  if (!foundGroup) return false
  const [, { value: groupValue }] = foundGroup
  return groupValue === apiModeGroup
}
