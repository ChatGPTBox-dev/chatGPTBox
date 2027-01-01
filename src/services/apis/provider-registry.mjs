import {
  LEGACY_API_KEY_FIELD_BY_PROVIDER_ID,
  OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID,
} from '../../config/openai-provider-mappings.mjs'

export { OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID }

const DEFAULT_CHAT_PATH = '/v1/chat/completions'
const DEFAULT_COMPLETION_PATH = '/v1/completions'

const BUILTIN_PROVIDER_TEMPLATE = [
  {
    id: 'openai',
    name: 'OpenAI',
    chatCompletionsPath: '/v1/chat/completions',
    completionsPath: '/v1/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'nvidia-nim',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com',
    chatCompletionsPath: '/v1/chat/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'moonshot',
    name: 'Kimi.Moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    chatCompletionsPath: '/chat/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'aiml',
    name: 'AI/ML',
    baseUrl: 'https://api.aimlapi.com/v1',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'chatglm',
    name: 'ChatGLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'ollama',
    name: 'Ollama',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'google',
    name: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    chatCompletionsPath: '/chat/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'xai',
    name: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    chatCompletionsPath: '/chat/completions',
    builtin: true,
    enabled: true,
  },
  {
    id: 'legacy-custom-default',
    name: 'Custom Model (Legacy)',
    chatCompletionsPath: '/chat/completions',
    completionsPath: '/completions',
    builtin: true,
    enabled: true,
    allowLegacyResponseField: true,
  },
]

function getModelNamePresetPart(modelName) {
  const value = toStringOrEmpty(modelName)
  const separatorIndex = value.indexOf('-')
  return separatorIndex === -1 ? value : value.substring(0, separatorIndex)
}

function resolveProviderIdFromLegacyModelName(modelName) {
  const rawModelName = toStringOrEmpty(modelName)
  if (!rawModelName) return null
  if (rawModelName === 'customModel') return 'legacy-custom-default'

  const preset = getModelNamePresetPart(rawModelName)

  if (
    preset === 'gptApiInstruct' ||
    preset.startsWith('chatgptApi') ||
    preset === 'gptApiModelKeys'
  ) {
    return 'openai'
  }
  if (preset.startsWith('deepseek_') || preset === 'deepSeekApiModelKeys') return 'deepseek'
  if (preset.startsWith('nvidiaNim_') || preset === 'nvidiaNimApiModelKeys') return 'nvidia-nim'
  if (preset.startsWith('moonshot_') || preset === 'moonshotApiModelKeys') return 'moonshot'
  if (/^mistral(?:Medium|Small|Large)/.test(preset) || preset === 'mistralApiModelKeys')
    return 'mistral'
  if (preset.startsWith('openRouter_') || preset === 'openRouterApiModelKeys') return 'openrouter'
  if (preset.startsWith('aiml_') || preset === 'aimlModelKeys' || preset === 'aimlApiModelKeys') {
    return 'aiml'
  }
  if (preset === 'ollama' || preset === 'ollamaModel' || preset === 'ollamaApiModelKeys') {
    return 'ollama'
  }
  if (preset.startsWith('chatglm') || preset === 'chatglmApiModelKeys') return 'chatglm'
  if (preset.startsWith('googleGemini') || preset === 'googleApiModelKeys') return 'google'
  if (preset.startsWith('xaiGrok') || preset === 'xaiApiModelKeys') return 'xai'
  if (preset === 'customApiModelKeys') return 'legacy-custom-default'

  return null
}

function isLegacyCompletionModelName(modelName) {
  const preset = getModelNamePresetPart(modelName)
  return preset === 'gptApiInstruct' || preset === 'gptApiModelKeys'
}

function toStringOrEmpty(value) {
  return typeof value === 'string' ? value : ''
}

function normalizeProviderId(value) {
  return toStringOrEmpty(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function normalizeEndpointUrlForCompare(value) {
  const url = toStringOrEmpty(value).trim().split('#', 1)[0]
  return url.includes('?') ? url : url.replace(/\/+$/, '')
}

function matchesSavedEndpoint(requestUrl, savedUrl) {
  return normalizeEndpointUrlForCompare(requestUrl) === normalizeEndpointUrlForCompare(savedUrl)
}

function normalizeStableCustomApiModeIdentity(apiMode, providerId = apiMode?.providerId) {
  if (!apiMode || typeof apiMode !== 'object') return null
  return {
    groupName: toStringOrEmpty(apiMode.groupName).trim(),
    itemName: toStringOrEmpty(apiMode.itemName).trim(),
    isCustom: Boolean(apiMode.isCustom),
    customName: toStringOrEmpty(apiMode.customName).trim(),
    providerId: normalizeProviderId(providerId),
  }
}

function getCustomApiModeRows(config) {
  const customApiModes = Array.isArray(config?.customApiModes) ? config.customApiModes : []
  const selectedApiMode =
    config?.apiMode && typeof config.apiMode === 'object' ? [config.apiMode] : []
  return [...customApiModes, ...selectedApiMode].filter(
    (apiMode) => apiMode?.groupName === 'customApiModelKeys',
  )
}

function getConfiguredCustomApiModes(config) {
  const seen = new Set()
  return getCustomApiModeRows(config).filter((apiMode) => {
    const signature = JSON.stringify({
      groupName: toStringOrEmpty(apiMode.groupName).trim(),
      itemName: toStringOrEmpty(apiMode.itemName).trim(),
      isCustom: Boolean(apiMode.isCustom),
      customName: toStringOrEmpty(apiMode.customName).trim(),
      providerId: toStringOrEmpty(apiMode.providerId).trim(),
    })
    if (seen.has(signature)) return false
    seen.add(signature)
    return true
  })
}

function getConfiguredCustomApiModesForProvider(config, providerId) {
  const exactProviderId = toStringOrEmpty(providerId).trim()
  const normalizedProviderId = normalizeProviderId(providerId)
  if (!normalizedProviderId) return []
  const hasCanonicalProviderIdCollision =
    getAllOpenAIProviders(config).filter(
      (provider) => normalizeProviderId(provider.id) === normalizedProviderId,
    ).length > 1
  return getConfiguredCustomApiModes(config).filter((apiMode) =>
    hasCanonicalProviderIdCollision
      ? toStringOrEmpty(apiMode?.providerId).trim() === exactProviderId
      : normalizeProviderId(apiMode?.providerId) === normalizedProviderId,
  )
}

function findConfiguredCustomApiMode(config, sessionApiMode, providerId) {
  const normalizedSessionApiMode = normalizeStableCustomApiModeIdentity(sessionApiMode, providerId)
  if (!normalizedSessionApiMode || normalizedSessionApiMode.groupName !== 'customApiModelKeys') {
    return null
  }

  const providerCandidates = getConfiguredCustomApiModesForProvider(config, providerId)
  const exactCandidates = providerCandidates.filter((apiMode) => {
    const normalizedCandidate = normalizeStableCustomApiModeIdentity(apiMode)
    return (
      normalizedCandidate &&
      JSON.stringify(normalizedCandidate) === JSON.stringify(normalizedSessionApiMode)
    )
  })

  if (exactCandidates.length === 1) return exactCandidates[0]
  return null
}

function findConfiguredCustomApiModeBySessionLabel(
  config,
  sessionApiMode,
  allowedProviderIds = [],
) {
  if (!sessionApiMode || typeof sessionApiMode !== 'object') return null
  if (toStringOrEmpty(sessionApiMode.groupName).trim() !== 'customApiModelKeys') return null

  const normalizedSessionLabel = {
    groupName: toStringOrEmpty(sessionApiMode.groupName).trim(),
    itemName: toStringOrEmpty(sessionApiMode.itemName).trim(),
    isCustom: Boolean(sessionApiMode.isCustom),
    customName: toStringOrEmpty(sessionApiMode.customName).trim(),
  }
  const normalizedAllowedProviderIds = new Set(allowedProviderIds.map(normalizeProviderId))
  const allCandidates = getConfiguredCustomApiModes(config).filter((apiMode) => {
    if (!apiMode || typeof apiMode !== 'object') return false
    if (
      normalizedAllowedProviderIds.size > 0 &&
      !normalizedAllowedProviderIds.has(normalizeProviderId(apiMode.providerId))
    ) {
      return false
    }
    return (
      toStringOrEmpty(apiMode.groupName).trim() === normalizedSessionLabel.groupName &&
      toStringOrEmpty(apiMode.customName).trim() === normalizedSessionLabel.customName
    )
  })

  const exactCandidates = allCandidates.filter(
    (apiMode) =>
      toStringOrEmpty(apiMode.itemName).trim() === normalizedSessionLabel.itemName &&
      Boolean(apiMode.isCustom) === normalizedSessionLabel.isCustom,
  )
  if (exactCandidates.length === 1) return exactCandidates[0]

  const isLegacyCustomShape = !normalizedSessionLabel.itemName
  if (isLegacyCustomShape && allCandidates.length === 1) return allCandidates[0]

  return null
}

function trimSlashes(value) {
  return toStringOrEmpty(value).trim().replace(/\/+$/, '')
}

function normalizeBaseUrlWithoutVersionSuffix(value, fallback) {
  const normalizedValue = trimSlashes(value)
  const normalizedFallback = trimSlashes(fallback)
  return (normalizedValue || normalizedFallback).replace(/\/v1$/i, '')
}

function ensureLeadingSlash(value, fallback) {
  const raw = toStringOrEmpty(value).trim()
  if (!raw) return fallback
  return raw.startsWith('/') ? raw : `/${raw}`
}

function joinUrl(baseUrl, path) {
  if (!baseUrl) return ''
  return `${trimSlashes(baseUrl)}${ensureLeadingSlash(path, '')}`
}

function buildBuiltinProviders(config) {
  return BUILTIN_PROVIDER_TEMPLATE.map((provider) => {
    if (provider.id === 'openai') {
      const baseUrl = normalizeBaseUrlWithoutVersionSuffix(
        config.customOpenAiApiUrl,
        'https://api.openai.com',
      )
      return {
        ...provider,
        baseUrl,
      }
    }
    if (provider.id === 'ollama') {
      const baseUrl = normalizeBaseUrlWithoutVersionSuffix(
        config.ollamaEndpoint,
        'http://127.0.0.1:11434',
      )
      return {
        ...provider,
        baseUrl: `${baseUrl}/v1`,
      }
    }
    if (provider.id === 'legacy-custom-default') {
      return {
        ...provider,
        chatCompletionsUrl:
          toStringOrEmpty(config.customModelApiUrl).trim() ||
          'http://localhost:8000/v1/chat/completions',
      }
    }
    return provider
  })
}

function normalizeCustomProvider(provider, index) {
  if (!provider || typeof provider !== 'object') return null
  const id = toStringOrEmpty(provider.id).trim() || `custom-provider-${index + 1}`
  const sourceProviderId = normalizeProviderId(provider.sourceProviderId)
  const legacyProviderIds = Array.from(
    new Set(
      (Array.isArray(provider.legacyProviderIds) ? provider.legacyProviderIds : [])
        .map(normalizeProviderId)
        .filter((providerId) => providerId && providerId !== normalizeProviderId(id)),
    ),
  )
  const chatCompletionsPath = ensureLeadingSlash(provider.chatCompletionsPath, DEFAULT_CHAT_PATH)
  const completionsPath = ensureLeadingSlash(provider.completionsPath, DEFAULT_COMPLETION_PATH)
  const chatCompletionsUrl = toStringOrEmpty(provider.chatCompletionsUrl).trim()
  const completionsUrl = toStringOrEmpty(provider.completionsUrl).trim()
  let baseUrl = trimSlashes(provider.baseUrl)

  if (!chatCompletionsUrl && !completionsUrl) {
    const usesDefaultV1Paths =
      chatCompletionsPath === DEFAULT_CHAT_PATH && completionsPath === DEFAULT_COMPLETION_PATH
    if (usesDefaultV1Paths) {
      baseUrl = normalizeBaseUrlWithoutVersionSuffix(baseUrl, '')
    }
  }
  return {
    id,
    name: toStringOrEmpty(provider.name).trim() || `Custom Provider ${index + 1}`,
    baseUrl,
    chatCompletionsPath,
    completionsPath,
    chatCompletionsUrl,
    completionsUrl,
    builtin: false,
    enabled: provider.enabled !== false,
    allowLegacyResponseField: provider.allowLegacyResponseField !== false,
    ...(sourceProviderId ? { sourceProviderId } : {}),
    ...(legacyProviderIds.length > 0 ? { legacyProviderIds } : {}),
  }
}

export function getCustomOpenAIProviders(config) {
  const providers = Array.isArray(config.customOpenAIProviders) ? config.customOpenAIProviders : []
  return providers
    .map((provider, index) => normalizeCustomProvider(provider, index))
    .filter((provider) => provider)
}

export function getAllOpenAIProviders(config) {
  const customProviders = getCustomOpenAIProviders(config)
  return [...buildBuiltinProviders(config), ...customProviders]
}

function resolveSecretProviderId(config, providerId) {
  const exactProviderId = toStringOrEmpty(providerId).trim()
  const normalizedProviderId = normalizeProviderId(providerId)
  const hasCanonicalProviderIdCollision =
    getAllOpenAIProviders(config).filter(
      (provider) => normalizeProviderId(provider.id) === normalizedProviderId,
    ).length > 1
  return hasCanonicalProviderIdCollision ? exactProviderId : normalizedProviderId
}

export function resolveProviderIdForSession(session) {
  const apiMode = session?.apiMode
  if (apiMode && typeof apiMode === 'object') {
    const apiModeProviderId = toStringOrEmpty(apiMode.providerId).trim()
    if (apiMode.groupName === 'customApiModelKeys' && apiModeProviderId) return apiModeProviderId
    if (apiMode.groupName) {
      const mappedProviderId = OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID[apiMode.groupName]
      if (mappedProviderId) return mappedProviderId
    }
    if (apiModeProviderId) return apiModeProviderId
  }
  if (session?.modelName === 'customModel') return 'legacy-custom-default'
  const fromLegacyModelName = resolveProviderIdFromLegacyModelName(session?.modelName)
  if (fromLegacyModelName) return fromLegacyModelName
  return null
}

export function resolveEndpointTypeForSession(session) {
  const apiMode = session?.apiMode
  if (apiMode && typeof apiMode === 'object') {
    return apiMode.groupName === 'gptApiModelKeys' ? 'completion' : 'chat'
  }
  return isLegacyCompletionModelName(session?.modelName) ? 'completion' : 'chat'
}

export function getProviderById(config, providerId) {
  if (!providerId) return null
  const normalizedProviderId = normalizeProviderId(providerId)
  const provider = getAllOpenAIProviders(config).find(
    (item) => item.id === providerId || normalizeProviderId(item.id) === normalizedProviderId,
  )
  if (!provider) return null
  if (provider.enabled === false) return null
  return provider
}

function getConfiguredProviderSecret(config, providerId) {
  if (!providerId) return ''
  const hasProviderSecretsMap =
    config?.providerSecrets && typeof config.providerSecrets === 'object'
  if (hasProviderSecretsMap && Object.hasOwn(config.providerSecrets, providerId)) {
    return toStringOrEmpty(config.providerSecrets[providerId]).trim()
  }
  const legacyKey = LEGACY_API_KEY_FIELD_BY_PROVIDER_ID[providerId]
  return legacyKey ? toStringOrEmpty(config?.[legacyKey]).trim() : ''
}

function hasConfiguredProviderSecretEntry(config, providerId) {
  return Boolean(
    providerId &&
      config?.providerSecrets &&
      typeof config.providerSecrets === 'object' &&
      Object.hasOwn(config.providerSecrets, providerId),
  )
}

export function getProviderSecret(config, providerId, session) {
  if (!providerId) return ''
  const exactProviderId = toStringOrEmpty(providerId).trim()
  const normalizedProviderId = normalizeProviderId(providerId)
  const hasCanonicalProviderIdCollision =
    getAllOpenAIProviders(config).filter(
      (provider) => normalizeProviderId(provider.id) === normalizedProviderId,
    ).length > 1
  const configuredProviderId = hasConfiguredProviderSecretEntry(config, exactProviderId)
    ? exactProviderId
    : hasCanonicalProviderIdCollision
    ? exactProviderId
    : normalizedProviderId
  const sessionProviderId = toStringOrEmpty(session?.apiMode?.providerId).trim()
  const canUseApiModeApiKey =
    !hasCanonicalProviderIdCollision || !sessionProviderId || sessionProviderId === exactProviderId
  const apiModeApiKey =
    canUseApiModeApiKey && session?.apiMode && typeof session.apiMode === 'object'
      ? toStringOrEmpty(session.apiMode.apiKey).trim()
      : ''
  const hasConfiguredSecretEntry = hasConfiguredProviderSecretEntry(config, configuredProviderId)
  const configuredSecret = getConfiguredProviderSecret(config, configuredProviderId)
  if (session?.apiMode?.groupName === 'customApiModelKeys') {
    const configuredCustomApiMode = findConfiguredCustomApiMode(
      config,
      session.apiMode,
      exactProviderId,
    )
    if (configuredCustomApiMode) {
      const configuredModeApiKey = toStringOrEmpty(configuredCustomApiMode.apiKey).trim()
      if (configuredModeApiKey) return configuredModeApiKey
      if (configuredSecret || hasConfiguredSecretEntry) return configuredSecret
      return apiModeApiKey
    }
    const providerCandidates = getConfiguredCustomApiModesForProvider(config, exactProviderId)
    if (providerCandidates.length > 0) {
      const hasAnyModeSpecificKey = providerCandidates.some((apiMode) =>
        toStringOrEmpty(apiMode.apiKey).trim(),
      )
      if (!hasAnyModeSpecificKey && (configuredSecret || hasConfiguredSecretEntry)) {
        return configuredSecret
      }
    }
    if (apiModeApiKey) return apiModeApiKey
    return configuredSecret
  }
  if (configuredSecret || hasConfiguredSecretEntry) return configuredSecret

  return ''
}

function resolveRecoveredCustomUrlApiKey(
  config,
  recoveredProviderId,
  provider,
  session,
  requestUrl,
) {
  const defaultUrl = resolveUrlFromProvider(provider, 'chat', config, session)
  const savedKey = toStringOrEmpty(session.apiMode.apiKey).trim()
  const atDefault = matchesSavedEndpoint(defaultUrl, requestUrl)
  if (
    !recoveredProviderId &&
    toStringOrEmpty(session.apiMode.providerId).trim() &&
    hasConfiguredProviderSecretEntry(config, provider.id) &&
    !getConfiguredProviderSecret(config, provider.id)
  )
    return ''
  if (!recoveredProviderId && atDefault) {
    if (!hasConfiguredProviderSecretEntry(config, provider.id))
      return getProviderSecret(config, provider.id, session)
    const configured = getConfiguredProviderSecret(config, provider.id)
    if (configured && savedKey && configured !== savedKey) {
      // Only a still-configured default binding can follow a rotated key.
      const identity = JSON.stringify(normalizeStableCustomApiModeIdentity(session.apiMode))
      const bound = getCustomApiModeRows(config).some(
        (mode) =>
          JSON.stringify(normalizeStableCustomApiModeIdentity(mode)) === identity &&
          (!mode.customUrl || matchesSavedEndpoint(mode.customUrl, requestUrl)),
      )
      if (!bound) return null
    }
    return configured
  }
  const mode =
    recoveredProviderId &&
    findConfiguredCustomApiMode(config, session.apiMode, normalizeProviderId(recoveredProviderId))
  const modeKey = toStringOrEmpty(mode?.apiKey).trim()
  if (modeKey && (!mode.customUrl || matchesSavedEndpoint(mode.customUrl, requestUrl)))
    return modeKey
  if (savedKey) return savedKey
  // Only an unclaimed slot with one configured endpoint can supply a custom URL key.
  if (
    mode &&
    hasConfiguredProviderSecretEntry(config, recoveredProviderId) &&
    !getProviderById(config, recoveredProviderId)
  ) {
    const rows = Array.isArray(config.customApiModes) ? config.customApiModes : []
    const sameAccount = [...rows, config.apiMode].filter(
      (row) => normalizeProviderId(row?.providerId) === normalizeProviderId(recoveredProviderId),
    )
    if (!sameAccount.every((row) => matchesSavedEndpoint(row.customUrl, requestUrl))) return null
    return getConfiguredProviderSecret(config, recoveredProviderId)
  }

  // A saved URL can only use the default account's key at its configured endpoint.
  return atDefault ? getProviderSecret(config, provider.id) : ''
}

function getCustomProvidersMatchedByLegacySessionUrl(customProviders, session) {
  const customUrl = normalizeEndpointUrlForCompare(session?.apiMode?.customUrl)
  if (!customUrl) return []

  return customProviders.filter((item) => {
    if (item.enabled === false) return false

    const directChatCompletionsUrl = normalizeEndpointUrlForCompare(item.chatCompletionsUrl)
    if (directChatCompletionsUrl && directChatCompletionsUrl === customUrl) return true
    if (directChatCompletionsUrl) return false

    const derivedChatCompletionsUrl =
      item.baseUrl && item.chatCompletionsPath
        ? normalizeEndpointUrlForCompare(joinUrl(item.baseUrl, item.chatCompletionsPath))
        : ''

    return derivedChatCompletionsUrl && derivedChatCompletionsUrl === customUrl
  })
}

function resolveCustomProviderByLegacySessionUrl(customProviders, config, session) {
  const matchedProviders = getCustomProvidersMatchedByLegacySessionUrl(customProviders, session)
  if (matchedProviders.length <= 1) {
    return matchedProviders[0] || null
  }

  const sessionApiKey = toStringOrEmpty(session?.apiMode?.apiKey).trim()
  if (sessionApiKey) {
    const matchedBySessionKey = matchedProviders.filter(
      (item) => getConfiguredProviderSecret(config, item.id) === sessionApiKey,
    )
    if (matchedBySessionKey.length === 1) {
      return matchedBySessionKey[0]
    }
  }

  return null
}

function hasAmbiguousCustomProviderMatchByLegacySessionUrl(customProviders, config, session) {
  const matchedProviders = getCustomProvidersMatchedByLegacySessionUrl(customProviders, session)
  if (matchedProviders.length <= 1) return false

  const sessionApiKey = toStringOrEmpty(session?.apiMode?.apiKey).trim()
  if (!sessionApiKey) return true

  const matchedBySessionKey = matchedProviders.filter(
    (item) => getConfiguredProviderSecret(config, item.id) === sessionApiKey,
  )
  return matchedBySessionKey.length !== 1
}

function hasDisabledCustomProviderMatchByLegacySessionUrl(customProviders, session) {
  const customUrl = normalizeEndpointUrlForCompare(session?.apiMode?.customUrl)
  if (!customUrl) return false

  return customProviders.some((item) => {
    if (item.enabled !== false) return false

    const directChatCompletionsUrl = normalizeEndpointUrlForCompare(item.chatCompletionsUrl)
    if (directChatCompletionsUrl && directChatCompletionsUrl === customUrl) return true
    if (directChatCompletionsUrl) return false

    const derivedChatCompletionsUrl =
      item.baseUrl && item.chatCompletionsPath
        ? normalizeEndpointUrlForCompare(joinUrl(item.baseUrl, item.chatCompletionsPath))
        : ''

    return derivedChatCompletionsUrl && derivedChatCompletionsUrl === customUrl
  })
}

function hasEnabledCustomProviderMatchByLegacySessionUrl(customProviders, session) {
  const customUrl = normalizeEndpointUrlForCompare(session?.apiMode?.customUrl)
  if (!customUrl) return false

  return customProviders.some((item) => {
    if (item.enabled === false) return false

    const directChatCompletionsUrl = normalizeEndpointUrlForCompare(item.chatCompletionsUrl)
    if (directChatCompletionsUrl && directChatCompletionsUrl === customUrl) return true
    if (directChatCompletionsUrl) return false

    const derivedChatCompletionsUrl =
      item.baseUrl && item.chatCompletionsPath
        ? normalizeEndpointUrlForCompare(joinUrl(item.baseUrl, item.chatCompletionsPath))
        : ''

    return derivedChatCompletionsUrl && derivedChatCompletionsUrl === customUrl
  })
}

function hasNormalizedProviderIdMatch(provider, normalizedProviderId) {
  if (!normalizedProviderId) return false
  return (
    normalizeProviderId(provider?.id) === normalizedProviderId ||
    (Array.isArray(provider?.legacyProviderIds) &&
      provider.legacyProviderIds.some(
        (legacyProviderId) => normalizeProviderId(legacyProviderId) === normalizedProviderId,
      ))
  )
}

export function getOpenAICompatibleRequestDiagnostic(config, session) {
  const apiMode = session?.apiMode && typeof session.apiMode === 'object' ? session.apiMode : null
  const rawProviderId = apiMode ? toStringOrEmpty(apiMode.providerId) : ''
  const normalizedProviderId = normalizeProviderId(rawProviderId)
  const customProviders = getCustomOpenAIProviders(config)

  return {
    groupName: apiMode ? toStringOrEmpty(apiMode.groupName).trim() : '',
    rawProviderId,
    normalizedProviderId,
    modelName: toStringOrEmpty(session?.modelName).trim(),
    hasCustomUrl: Boolean(normalizeEndpointUrlForCompare(apiMode?.customUrl)),
    hasMatchingCustomProvider: normalizedProviderId
      ? customProviders.some(
          (item) =>
            item.enabled !== false && hasNormalizedProviderIdMatch(item, normalizedProviderId),
        )
      : false,
    hasDisabledMatchingCustomProvider: normalizedProviderId
      ? Array.isArray(config?.customOpenAIProviders) &&
        config.customOpenAIProviders.some(
          (item) =>
            item?.enabled === false && hasNormalizedProviderIdMatch(item, normalizedProviderId),
        )
      : false,
    hasMatchingCustomProviderByLegacyUrl: hasEnabledCustomProviderMatchByLegacySessionUrl(
      customProviders,
      session,
    ),
    hasDisabledMatchingCustomProviderByLegacyUrl: hasDisabledCustomProviderMatchByLegacySessionUrl(
      customProviders,
      session,
    ),
  }
}

function resolveUrlFromProvider(
  provider,
  endpointType,
  config,
  session,
  useLegacyCustomUrlFallback = false,
) {
  if (!provider) return ''

  const apiModeCustomUrl =
    endpointType === 'chat' &&
    session?.apiMode &&
    typeof session.apiMode === 'object' &&
    session.apiMode.groupName === 'customApiModelKeys' &&
    useLegacyCustomUrlFallback
      ? toStringOrEmpty(session.apiMode.customUrl).trim()
      : ''
  if (apiModeCustomUrl) return apiModeCustomUrl

  if (endpointType === 'completion') {
    if (provider.completionsUrl) return provider.completionsUrl
    if (provider.baseUrl && provider.completionsPath) {
      return joinUrl(provider.baseUrl, provider.completionsPath)
    }
  } else {
    if (provider.chatCompletionsUrl) return provider.chatCompletionsUrl
    if (provider.baseUrl && provider.chatCompletionsPath) {
      return joinUrl(provider.baseUrl, provider.chatCompletionsPath)
    }
  }

  if (provider.id === 'legacy-custom-default') {
    if (endpointType === 'completion') {
      const baseUrl = normalizeBaseUrlWithoutVersionSuffix(
        config.customOpenAiApiUrl,
        'https://api.openai.com',
      )
      return `${baseUrl}/v1/completions`
    }
    return (
      toStringOrEmpty(config.customModelApiUrl).trim() ||
      'http://localhost:8000/v1/chat/completions'
    )
  }

  return ''
}

export function resolveOpenAICompatibleRequest(config, session) {
  const providerId = resolveProviderIdForSession(session)
  if (!providerId) return null
  let resolvedProviderId = providerId
  let provider = null
  let useLegacyCustomUrlFallback = false
  let recoveredProviderId = ''
  // Do not let a session credential override the account being checked.
  const candidateKey = (id) =>
    getProviderSecret(config, id, { apiMode: { ...session.apiMode, apiKey: '' } })
  let orphanUrl = ''
  let orphanKey = null
  if (session?.apiMode?.groupName === 'customApiModelKeys') {
    const customProviders = getCustomOpenAIProviders(config)
    const normalizedProviderId = normalizeProviderId(providerId)
    let matchedByProviderId = []
    let matchedByLegacyProviderId = []
    let matchedByNormalizedProviderId = []
    let providerIdCandidates = []
    if (normalizedProviderId && toStringOrEmpty(session.apiMode.providerId).trim()) {
      matchedByProviderId = customProviders.filter((item) => item.id === providerId)
      matchedByLegacyProviderId = customProviders.filter(
        (item) =>
          Array.isArray(item.legacyProviderIds) &&
          item.legacyProviderIds.includes(normalizedProviderId),
      )
      matchedByNormalizedProviderId = customProviders.filter(
        (item) => normalizeProviderId(item.id) === normalizedProviderId,
      )
      providerIdCandidates = Array.from(
        new Map(
          [
            ...matchedByProviderId,
            ...matchedByLegacyProviderId,
            ...matchedByNormalizedProviderId,
          ].map((item) => [item.id, item]),
        ).values(),
      )
      if (providerIdCandidates.length === 1 && providerIdCandidates[0].enabled !== false) {
        provider = providerIdCandidates[0]
        resolvedProviderId = provider.id
      }
    }
    const savedKey = toStringOrEmpty(session.apiMode.apiKey).trim()
    // A name alone must not move a legacy default chat to a different account.
    const savedId = toStringOrEmpty(session.apiMode.providerId).trim()
    const savedUrl = toStringOrEmpty(session.apiMode.customUrl).trim()
    const defaultAccount =
      normalizedProviderId === 'legacy-custom-default'
        ? getProviderById(config, normalizedProviderId)
        : null
    const urlOnly = !savedId && savedUrl
    const recoveryProviders = providerIdCandidates.length ? providerIdCandidates : customProviders
    const hasDisabledRecoveryProviderMatchByUrl = hasDisabledCustomProviderMatchByLegacySessionUrl(
      recoveryProviders,
      session,
    )
    const hasAmbiguousLegacyCustomUrlMatch = hasAmbiguousCustomProviderMatchByLegacySessionUrl(
      recoveryProviders,
      config,
      session,
    )
    if (
      urlOnly &&
      savedKey &&
      defaultAccount &&
      matchesSavedEndpoint(defaultAccount.chatCompletionsUrl, savedUrl) &&
      candidateKey(defaultAccount.id) === savedKey &&
      !hasDisabledRecoveryProviderMatchByUrl &&
      !getCustomProvidersMatchedByLegacySessionUrl(customProviders, session).some(
        (p) => candidateKey(p.id) === savedKey,
      )
    )
      provider = defaultAccount
    const slot = hasConfiguredProviderSecretEntry(config, providerId)
      ? providerId
      : normalizedProviderId
    const hasAliasSlot =
      matchedByLegacyProviderId.length > 0 &&
      hasConfiguredProviderSecretEntry(config, slot) &&
      !getAllOpenAIProviders(config).some((p) => p.id === slot)
    if (
      matchedByLegacyProviderId.length &&
      !hasDisabledRecoveryProviderMatchByUrl &&
      matchedByProviderId.length === 1 &&
      matchedByProviderId[0].enabled !== false &&
      (!savedKey || candidateKey(savedId) === savedKey) &&
      findConfiguredCustomApiMode(config, session.apiMode, savedId)
    ) {
      const byUrl = getCustomProvidersMatchedByLegacySessionUrl(matchedByLegacyProviderId, session)
      const exact = getCustomProvidersMatchedByLegacySessionUrl(matchedByProviderId, session)
      if (!byUrl.length || exact.length) {
        provider = matchedByProviderId[0]
      } else if (!byUrl.some((p) => findConfiguredCustomApiMode(config, session.apiMode, p.id))) {
        // The saved URL and the only live binding disagree.
        return null
      }
    }
    if (!defaultAccount && !matchedByProviderId.length && matchedByLegacyProviderId.length) {
      if (
        provider &&
        savedUrl &&
        !matchesSavedEndpoint(resolveUrlFromProvider(provider, 'chat', config, session), savedUrl)
      )
        return null
      if (
        provider &&
        hasAliasSlot &&
        !savedKey &&
        candidateKey(provider.id) !== getConfiguredProviderSecret(config, slot)
      )
        return null
      if (!savedUrl && matchedByLegacyProviderId.length > 1) {
        const key = savedKey || (hasAliasSlot && getConfiguredProviderSecret(config, slot))
        if (!key) return null
        const owners = providerIdCandidates.filter((p) => candidateKey(p.id) === key)
        if (owners.length !== 1 || owners[0].enabled === false) return null
        provider = owners[0]
        resolvedProviderId = provider.id
      }
    }
    if (defaultAccount && (savedId || (savedKey && !savedUrl)) && !matchedByProviderId.length) {
      const endpoint = savedUrl || defaultAccount.chatCompletionsUrl
      // A legacy archive may lack itemName. Apply the same identity rule to both accounts.
      const rows = getCustomApiModeRows(config)
      const modes = rows.filter(
        (mode) =>
          toStringOrEmpty(mode.customName).trim() ===
            toStringOrEmpty(session.apiMode.customName).trim() &&
          (!session.apiMode.itemName ||
            (mode.itemName === session.apiMode.itemName &&
              Boolean(mode.isCustom) === Boolean(session.apiMode.isCustom))),
      )
      const live = findConfiguredCustomApiMode(config, session.apiMode, savedId)
      const splitKey = live && savedKey === candidateKey(defaultAccount.id) ? '' : savedKey
      const splitIds = new Set(
        rows
          .filter(
            (mode) =>
              Array.isArray(mode.legacyProviderIds) &&
              mode.legacyProviderIds.includes(normalizedProviderId) &&
              (modes.includes(mode) || (splitKey && candidateKey(mode.providerId) === splitKey)),
          )
          .map((mode) => mode.providerId),
      )
      const splits = customProviders.filter(
        (p) =>
          splitIds.has(p.id) &&
          matchesSavedEndpoint(resolveUrlFromProvider(p, 'chat', config, session), endpoint),
      )
      if (
        savedKey &&
        splitIds.size &&
        !splits.length &&
        candidateKey(defaultAccount.id) !== savedKey &&
        (!savedUrl || [...splitIds].some((id) => candidateKey(id) === savedKey))
      )
        return null
      if (
        splits.length &&
        matchesSavedEndpoint(defaultAccount.chatCompletionsUrl, endpoint) &&
        (savedUrl || savedKey || modes.some((mode) => mode.providerId === normalizedProviderId))
      )
        splits.push(defaultAccount)
      if (
        !live &&
        !savedUrl &&
        !splits.length &&
        (splitIds.size || matchedByLegacyProviderId.length)
      )
        return null
      const bound =
        live &&
        (!live.customUrl || matchesSavedEndpoint(live.customUrl, defaultAccount.chatCompletionsUrl))
      const accounts = savedKey
        ? splits.filter((p) => p.enabled !== false && candidateKey(p.id) === savedKey)
        : bound
        ? [defaultAccount]
        : splits
      if (splits.length && (accounts.length !== 1 || accounts[0].enabled === false)) return null
      if (
        savedUrl &&
        !savedKey &&
        accounts.length &&
        accounts[0] !== defaultAccount &&
        !matchesSavedEndpoint(defaultAccount.chatCompletionsUrl, savedUrl)
      )
        return null
      provider = accounts[0] || defaultAccount
      useLegacyCustomUrlFallback = provider === defaultAccount && !live
      if (
        live &&
        provider === defaultAccount &&
        savedKey &&
        savedUrl &&
        !matchesSavedEndpoint(savedUrl, defaultAccount.chatCompletionsUrl) &&
        !candidateKey(provider.id)
      )
        return null
      resolvedProviderId = provider.id
    }
    const sharedAlias =
      savedUrl &&
      !defaultAccount &&
      (!matchedByNormalizedProviderId.length || (hasAliasSlot && slot === savedId)) &&
      providerIdCandidates.length > 1 &&
      matchedByLegacyProviderId.length > 0 &&
      (hasAliasSlot || hasAmbiguousLegacyCustomUrlMatch || savedKey)
    if (
      (!provider && hasAmbiguousLegacyCustomUrlMatch && savedKey) ||
      (!provider && sharedAlias) ||
      (!provider &&
        !providerIdCandidates.length &&
        normalizedProviderId &&
        (!getProviderById(config, providerId) || urlOnly))
    ) {
      orphanUrl = savedUrl
      if (!normalizeEndpointUrlForCompare(orphanUrl)) return null
      orphanKey =
        savedKey ||
        (savedId && (!sharedAlias || hasAliasSlot) && hasConfiguredProviderSecretEntry(config, slot)
          ? getConfiguredProviderSecret(config, slot)
          : null)
      if (
        !savedKey &&
        urlOnly &&
        defaultAccount &&
        matchesSavedEndpoint(defaultAccount.chatCompletionsUrl, savedUrl)
      )
        orphanKey = getConfiguredProviderSecret(config, defaultAccount.id) || null
      // A label alone cannot select an account at a shared endpoint.
      // Use a saved key only to verify a unique configured account.
      if (hasAmbiguousLegacyCustomUrlMatch || hasDisabledRecoveryProviderMatchByUrl) {
        if (!orphanKey) return null
        const matches = getCustomProvidersMatchedByLegacySessionUrl(
          recoveryProviders,
          session,
        ).filter((item) => candidateKey(item.id) === orphanKey)
        provider = matches.find(
          (p) => p.id === savedId && findConfiguredCustomApiMode(config, session.apiMode, savedId),
        )
        if (!provider && matches.length === 1) provider = matches[0]
        if (!provider) return null
        resolvedProviderId = provider.id
      }
    }
    if (!provider && !hasDisabledRecoveryProviderMatchByUrl && !hasAmbiguousLegacyCustomUrlMatch) {
      const matchedByCustomUrl = resolveCustomProviderByLegacySessionUrl(
        recoveryProviders,
        config,
        session,
      )
      if (matchedByCustomUrl) {
        provider = matchedByCustomUrl
        resolvedProviderId = matchedByCustomUrl.id
      }
    }
    const hasStableSessionModeLabel = Boolean(
      toStringOrEmpty(session?.apiMode?.itemName).trim() &&
        typeof session?.apiMode?.isCustom === 'boolean',
    )
    const canUseStableLabelToDisambiguateCandidates =
      hasStableSessionModeLabel && providerIdCandidates.length > 1
    if (
      !provider &&
      savedId &&
      (!savedUrl || orphanUrl || providerIdCandidates.length) &&
      ((providerIdCandidates.length <= 1 && !hasDisabledRecoveryProviderMatchByUrl) ||
        canUseStableLabelToDisambiguateCandidates)
    ) {
      const matchedConfiguredApiMode = findConfiguredCustomApiModeBySessionLabel(
        config,
        session?.apiMode,
        providerIdCandidates.map((item) => item.id),
      )
      const matchedConfiguredProviderId = toStringOrEmpty(
        matchedConfiguredApiMode?.providerId,
      ).trim()
      const normalizedMatchedConfiguredProviderId = normalizeProviderId(matchedConfiguredProviderId)
      if (normalizedMatchedConfiguredProviderId) {
        const configuredProviderCandidates =
          providerIdCandidates.length > 0 ? providerIdCandidates : customProviders
        const exactConfiguredProviderCandidates = configuredProviderCandidates.filter(
          (item) => item.id === matchedConfiguredProviderId,
        )
        const exactConfiguredProviderMatches = exactConfiguredProviderCandidates.filter(
          (item) => item.enabled !== false,
        )
        const canonicalConfiguredProviderMatches = configuredProviderCandidates.filter(
          (item) =>
            item.enabled !== false &&
            normalizeProviderId(item.id) === normalizedMatchedConfiguredProviderId,
        )
        const matchedConfiguredProvider =
          exactConfiguredProviderMatches.length === 1
            ? exactConfiguredProviderMatches[0]
            : exactConfiguredProviderCandidates.length === 0 &&
              canonicalConfiguredProviderMatches.length === 1
            ? canonicalConfiguredProviderMatches[0]
            : null
        if (matchedConfiguredProvider && !orphanUrl) {
          if (
            matchedByNormalizedProviderId.length &&
            matchedByLegacyProviderId.includes(matchedConfiguredProvider)
          ) {
            const key = savedKey || getConfiguredProviderSecret(config, slot)
            if (
              (savedUrl &&
                !matchesSavedEndpoint(
                  resolveUrlFromProvider(matchedConfiguredProvider, 'chat', config, session),
                  savedUrl,
                )) ||
              ((key || hasConfiguredProviderSecretEntry(config, slot)) &&
                candidateKey(matchedConfiguredProvider.id) !== key)
            )
              return null
          }
          if (
            !savedUrl &&
            savedId &&
            !providerIdCandidates.length &&
            matchedConfiguredProvider.legacyProviderIds?.length &&
            candidateKey(matchedConfiguredProvider.id) !== savedKey
          )
            return null
          provider = matchedConfiguredProvider
          resolvedProviderId = matchedConfiguredProvider.id
        } else if (normalizedMatchedConfiguredProviderId === 'legacy-custom-default') {
          provider = getProviderById(config, normalizedMatchedConfiguredProviderId)
          if (provider) {
            resolvedProviderId = normalizedMatchedConfiguredProviderId
          }
        }
      }
    }
    if (!provider && !hasDisabledRecoveryProviderMatchByUrl && hasAmbiguousLegacyCustomUrlMatch) {
      const matchedByCustomUrl = resolveCustomProviderByLegacySessionUrl(
        recoveryProviders,
        config,
        session,
      )
      if (matchedByCustomUrl) {
        provider = matchedByCustomUrl
        resolvedProviderId = matchedByCustomUrl.id
      }
    }
    if (!provider) {
      const hasDisabledCustomProviderMatch = Array.isArray(config?.customOpenAIProviders)
        ? config.customOpenAIProviders.some(
            (item) =>
              item?.enabled === false &&
              (normalizeProviderId(item?.id) === normalizedProviderId ||
                (Array.isArray(item?.legacyProviderIds) &&
                  item.legacyProviderIds.map(normalizeProviderId).includes(normalizedProviderId))),
          )
        : false
      const hasDisabledCustomProviderMatchByUrl = hasDisabledCustomProviderMatchByLegacySessionUrl(
        customProviders,
        session,
      )
      const hasEnabledCustomProviderMatchByUrl = hasEnabledCustomProviderMatchByLegacySessionUrl(
        customProviders,
        session,
      )
      const matchedBuiltinProvider = normalizedProviderId
        ? getProviderById(config, normalizedProviderId)
        : null
      const canRecoverByLegacyCustomUrl =
        resolveEndpointTypeForSession(session) === 'chat' &&
        toStringOrEmpty(session?.apiMode?.customUrl).trim() &&
        !hasDisabledCustomProviderMatch &&
        !hasDisabledCustomProviderMatchByUrl &&
        !hasEnabledCustomProviderMatchByUrl &&
        (matchedBuiltinProvider?.builtin !== true ||
          session?.apiMode?.groupName === 'customApiModelKeys')
      if (normalizeProviderId(providerId) === 'legacy-custom-default') {
        provider = getProviderById(config, normalizedProviderId)
        if (provider) {
          resolvedProviderId = normalizedProviderId
        }
        if (
          provider &&
          resolveEndpointTypeForSession(session) === 'chat' &&
          toStringOrEmpty(session?.apiMode?.customUrl).trim()
        ) {
          useLegacyCustomUrlFallback = true
        }
      } else if (canRecoverByLegacyCustomUrl) {
        provider = getProviderById(config, 'legacy-custom-default')
        if (provider) {
          recoveredProviderId = slot
          resolvedProviderId = 'legacy-custom-default'
          useLegacyCustomUrlFallback = true
        }
      } else {
        return null
      }
    }
    if (
      !matchedByProviderId.length &&
      matchedByNormalizedProviderId.includes(provider) &&
      slot === savedId &&
      hasConfiguredProviderSecretEntry(config, slot) &&
      (candidateKey(provider.id) !== getConfiguredProviderSecret(config, slot) ||
        (savedUrl && !getCustomProvidersMatchedByLegacySessionUrl([provider], session).length))
    )
      return null
    if (
      savedId &&
      savedKey &&
      !providerIdCandidates.length &&
      !defaultAccount &&
      provider &&
      !provider.builtin &&
      (provider.legacyProviderIds?.length ||
        findConfiguredCustomApiMode(config, session.apiMode, savedId)) &&
      candidateKey(provider.id) !== savedKey
    )
      return null
    if (
      savedKey &&
      provider &&
      matchedByLegacyProviderId.includes(provider) &&
      candidateKey(provider.id) !== savedKey
    )
      return null
    // An import may have moved to another account while the old ID remains in use.
    if (
      provider &&
      (!provider.builtin || !savedUrl) &&
      savedKey &&
      normalizeProviderId(provider.id) === normalizedProviderId &&
      candidateKey(provider.id) !== savedKey &&
      !findConfiguredCustomApiMode(config, session.apiMode, provider.id) &&
      customProviders.some((p) => {
        if (p.id === provider.id) return false
        const sameKey = candidateKey(p.id) === savedKey
        const alias = p.legacyProviderIds?.includes(normalizedProviderId)
        if (!savedUrl && sameKey && alias) return true
        if (sameKey || alias) {
          if (findConfiguredCustomApiMode(config, session.apiMode, p.id)) return true
        }
        return (
          sameKey &&
          savedUrl &&
          matchesSavedEndpoint(resolveUrlFromProvider(p, 'chat', config, session), savedUrl)
        )
      })
    )
      return null
  }
  if (!provider) {
    provider = getProviderById(config, providerId)
  }
  if (!provider) return null
  const endpointType = resolveEndpointTypeForSession(session)
  const requestUrl = resolveUrlFromProvider(
    provider,
    endpointType,
    config,
    session,
    useLegacyCustomUrlFallback,
  )
  if (!requestUrl) return null
  const usesDefaultAccount =
    session?.apiMode?.groupName === 'customApiModelKeys' &&
    provider.builtin &&
    resolvedProviderId === 'legacy-custom-default' &&
    normalizeProviderId(providerId) === resolvedProviderId
  const apiKey =
    usesDefaultAccount || useLegacyCustomUrlFallback
      ? resolveRecoveredCustomUrlApiKey(config, recoveredProviderId, provider, session, requestUrl)
      : orphanUrl
      ? candidateKey(resolvedProviderId)
      : getProviderSecret(config, resolvedProviderId, session)
  if (apiKey === null) return null
  // A name alone cannot authorize a different endpoint or account.
  if (orphanUrl) {
    if (!matchesSavedEndpoint(requestUrl, orphanUrl)) return null
    if (orphanKey === null && apiKey && !provider.builtin) return null
    // A legacy URL fallback without a live mode ignores abandoned secret slots.
    const legacyFallback =
      recoveredProviderId &&
      !toStringOrEmpty(session.apiMode.apiKey).trim() &&
      !findConfiguredCustomApiMode(config, session.apiMode, providerId)
    if (
      orphanKey !== null &&
      orphanKey !== apiKey &&
      !(legacyFallback && !apiKey) &&
      !(
        usesDefaultAccount &&
        !apiKey &&
        matchesSavedEndpoint(requestUrl, provider.chatCompletionsUrl)
      )
    )
      return null
  }
  return {
    providerId: resolvedProviderId,
    secretProviderId: resolveSecretProviderId(config, recoveredProviderId || resolvedProviderId),
    provider,
    endpointType,
    requestUrl,
    apiKey,
  }
}
