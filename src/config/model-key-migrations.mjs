export const LEGACY_MODEL_KEY_MIGRATIONS = {
  chatgptFree4o: 'chatgptFree4oMini',

  bingFree4: 'chatgptFree35',
  bingFreeSydney: 'chatgptFree35',
  bingWebModelKeys: 'chatgptFree35',

  gptApiDavinci: 'gptApiInstruct',

  chatgptApi35: 'chatgptApi4oMini',
  chatgptApi35_16k: 'chatgptApi4oMini',
  chatgptApi35_1106: 'chatgptApi4oMini',
  chatgptApi35_0125: 'chatgptApi4oMini',
  chatgptApi4oLatest: 'chatgptApiChatLatest',
  chatgptApi4_8k: 'chatgptApi4_1',
  chatgptApi4_8k_0613: 'chatgptApi4_1',
  chatgptApi4_32k: 'chatgptApi4o_128k',
  chatgptApi4_32k_0613: 'chatgptApi4o_128k',
  chatgptApi4_128k: 'chatgptApi4o_128k',
  chatgptApi4_128k_preview: 'chatgptApi4o_128k',
  chatgptApi4_128k_1106_preview: 'chatgptApi4o_128k',
  chatgptApi4_128k_0125_preview: 'chatgptApi4o_128k',

  claude12Api: 'claudeHaiku45Api',
  claude2Api: 'claudeSonnet46Api',
  claude21Api: 'claudeSonnet46Api',
  claude3HaikuApi: 'claudeHaiku45Api',
  claude35HaikuApi: 'claudeHaiku45Api',
  claude3SonnetApi: 'claudeSonnet46Api',
  claude35SonnetApi: 'claudeSonnet46Api',
  claude37SonnetApi: 'claudeSonnet46Api',
  claudeSonnet4Api: 'claudeSonnet46Api',
  claude3OpusApi: 'claudeOpus48Api',
  claudeOpus4Api: 'claudeOpus48Api',

  chatglmTurbo: 'chatglm45Air',
  chatglm4: 'chatglm4Long',
  chatglmEmohaa: 'chatglm5',
  chatglmCharGLM3: 'chatglm5',

  moonshot_k2: 'moonshot_k2_5',

  openRouter_anthropic_claude_sonnet4: 'openRouter_anthropic_claude_sonnet4_6',
  openRouter_anthropic_claude_3_7_sonnet: 'openRouter_anthropic_claude_sonnet4_6',
  openRouter_deepseek_deepseek_chat_v3_0324_free: 'openRouter_deepseek_v4_flash',

  aiml_anthropic_claude_opus_4: 'aiml_claude_opus_4_8',
  aiml_anthropic_claude_sonnet_4: 'aiml_claude_sonnet_4_6_20260218',
  aiml_claude_3_7_sonnet_20250219: 'aiml_claude_sonnet_4_6_20260218',
  aiml_google_gemini_2_5_pro_preview_05_06: 'aiml_google_gemini_2_5_pro',
  aiml_google_gemini_2_5_flash_preview: 'aiml_google_gemini_2_5_flash',
  aiml_openai_o3_2025_04_16: 'aiml_openai_gpt_5_5',
  aiml_openai_gpt_4_1_2025_04_14: 'aiml_openai_gpt_5_1',
  aiml_deepseek_deepseek_chat: 'aiml_deepseek_v4_flash',
  aiml_moonshot_kimi_k2_preview: 'aiml_moonshot_kimi_k2_5',
}

const MODEL_KEY_GROUP_OVERRIDES = {
  chatgptFree4oMini: 'chatgptWebModelKeys',
  chatgptFree35: 'chatgptWebModelKeys',

  gptApiInstruct: 'gptApiModelKeys',

  chatgptApi4oMini: 'chatgptApiModelKeys',
  chatgptApiChatLatest: 'chatgptApiModelKeys',
  chatgptApi4_1: 'chatgptApiModelKeys',
  chatgptApi4o_128k: 'chatgptApiModelKeys',

  claudeHaiku45Api: 'claudeApiModelKeys',
  claudeSonnet46Api: 'claudeApiModelKeys',
  claudeOpus48Api: 'claudeApiModelKeys',

  chatglm45Air: 'chatglmApiModelKeys',
  chatglm4Long: 'chatglmApiModelKeys',
  chatglm5: 'chatglmApiModelKeys',

  moonshot_k2_5: 'moonshotApiModelKeys',

  openRouter_anthropic_claude_sonnet4_6: 'openRouterApiModelKeys',
  openRouter_deepseek_v4_flash: 'openRouterApiModelKeys',

  aiml_claude_opus_4_8: 'aimlModelKeys',
  aiml_claude_sonnet_4_6_20260218: 'aimlModelKeys',
  aiml_google_gemini_2_5_pro: 'aimlModelKeys',
  aiml_google_gemini_2_5_flash: 'aimlModelKeys',
  aiml_openai_gpt_5_5: 'aimlModelKeys',
  aiml_openai_gpt_5_1: 'aimlModelKeys',
  aiml_deepseek_v4_flash: 'aimlModelKeys',
  aiml_moonshot_kimi_k2_5: 'aimlModelKeys',
}

function normalizeLegacyGroupName(groupName) {
  return groupName === 'aimlApiModelKeys' ? 'aimlModelKeys' : groupName
}

// The old editor allowed arbitrary suffixes on both model and group keys.
function getModelKeyPresetPart(modelName) {
  if (typeof modelName !== 'string') return ''
  return modelName.split('-', 1)[0]
}

function isBingModelKey(key) {
  return ['bingFree4', 'bingFreeSydney', 'bingWebModelKeys'].includes(getModelKeyPresetPart(key))
}

export function hasActiveBingModel(activeApiModes) {
  return (
    Array.isArray(activeApiModes) &&
    activeApiModes.some((id) => typeof id === 'string' && isBingModelKey(id.trim()))
  )
}

function isBingApiMode(mode) {
  return (
    mode?.groupName === 'bingWebModelKeys' ||
    isBingModelKey(mode?.itemName) ||
    (mode?.isCustom && mode.itemName === 'custom' && isBingModelKey(mode.groupName))
  )
}

export function hasRetiredBingSelection({ apiMode, modelName }) {
  return isBingApiMode(apiMode) || (!apiMode && isBingModelKey(modelName))
}

function hasApiKey(mode) {
  return typeof mode?.apiKey === 'string' && mode.apiKey.trim() !== ''
}

// Recovery data can be the last copy of a key. The same provider ID
// can have distinct keys on the device and in an imported backup.
export function mergeUnresolvedBingProviderSecrets(saved, incoming) {
  const unique = new Map()
  for (const entries of [saved, incoming]) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (!hasApiKey(entry) || typeof entry.providerId !== 'string') continue
      const providerId = entry.providerId.trim()
      const apiKey = entry.apiKey.trim()
      unique.set(JSON.stringify([providerId, apiKey]), { providerId, apiKey })
    }
  }
  return [...unique.values()]
}

// Capture mode keys before merging retired rows. Never promote a
// credential from a conversation or attach an anonymous key to ChatGPT.
export function getRetiredBingModesWithKeys({ customApiModes, apiMode }) {
  const modes = Array.isArray(customApiModes) ? customApiModes : []
  // Within each active state, prefer the selected row over list order.
  return [apiMode, ...modes]
    .filter((mode) => isBingApiMode(mode) && hasApiKey(mode))
    .sort((a, b) => Number(a.active === false) - Number(b.active === false))
}

function bingFallbackMode(active = true) {
  return {
    groupName: 'chatgptWebModelKeys',
    itemName: 'chatgptFree35',
    isCustom: false,
    customName: '',
    customUrl: '',
    apiKey: '',
    providerId: '',
    active: active !== false,
  }
}

export function canonicalizeModelKey(modelKey) {
  if (typeof modelKey !== 'string') return modelKey
  if (isBingModelKey(modelKey)) return LEGACY_MODEL_KEY_MIGRATIONS[getModelKeyPresetPart(modelKey)]
  return LEGACY_MODEL_KEY_MIGRATIONS[modelKey] || modelKey
}

export function getCanonicalModelKeyGroupName(modelKey, fallbackGroupName = '') {
  const canonicalModelKey = canonicalizeModelKey(modelKey)
  return MODEL_KEY_GROUP_OVERRIDES[canonicalModelKey] || normalizeLegacyGroupName(fallbackGroupName)
}

export function canonicalizeApiMode(apiMode) {
  if (!apiMode || typeof apiMode !== 'object' || Array.isArray(apiMode)) return apiMode

  // A custom Bing row can have just "custom" as its item name. Its old
  // tone or suffix is not a custom model on the replacement provider.
  if (isBingApiMode(apiMode)) return bingFallbackMode(apiMode.active)

  const canonicalItemName = canonicalizeModelKey(apiMode.itemName)
  const canonicalGroupName = getCanonicalModelKeyGroupName(canonicalItemName, apiMode.groupName)
  const hasItemNameChange = canonicalItemName !== apiMode.itemName
  const hasGroupNameChange = canonicalGroupName !== apiMode.groupName

  if (!hasItemNameChange && !hasGroupNameChange) return apiMode

  return {
    ...apiMode,
    itemName: canonicalItemName,
    groupName: canonicalGroupName,
  }
}

export function isWebFallbackPreset(mode) {
  return (
    mode?.groupName === 'chatgptWebModelKeys' && mode.itemName === 'chatgptFree35' && !mode.isCustom
  )
}

export function canonicalizeApiModeArray(apiModes, selection) {
  if (!Array.isArray(apiModes)) return apiModes

  const modes = apiModes.map(canonicalizeApiMode)
  if (modes.every((mode, index) => mode === apiModes[index])) return apiModes

  // Only merge retired rows. Prefer the original ChatGPT preset in either
  // order and preserve its settings, including any unused editor URL.
  const firstRetired = apiModes.findIndex(isBingApiMode)
  if (firstRetired === -1) return modes
  const isOriginalPreset = (mode, index) =>
    isWebFallbackPreset(mode) && !isBingApiMode(apiModes[index])
  // An enabled duplicate already represents this selection. Reactivating
  // a second one would make the picker ambiguous.
  let target = modes.findIndex(
    (mode, index) => isOriginalPreset(mode, index) && mode.active !== false,
  )
  if (target === -1) target = modes.findIndex(isOriginalPreset)
  if (target === -1) {
    target = firstRetired
    // The existing Web selection may hold the only copy of a draft.
    if (isWebFallbackPreset(selection))
      modes[target] = withWebPresetIdentity(modes[target], selection)
  }
  if (
    modes[target].active === false &&
    apiModes.some((mode) => isBingApiMode(mode) && mode.active !== false)
  ) {
    modes[target] = { ...modes[target], active: true }
  }
  return modes.filter((_, index) => index === target || !isBingApiMode(apiModes[index]))
}

// Bind model-only Bing selections explicitly. Matching by name would also
// select disabled rows in the editor, and a saved session could inherit a
// different provider at dispatch.
function canonicalizeSelectedApiMode(apiMode, modelName) {
  return !apiMode && isBingModelKey(modelName) ? bingFallbackMode() : canonicalizeApiMode(apiMode)
}

// Use only the editor identity of the Web preset, never its credentials.
export function withWebPresetIdentity(selection, preset) {
  return {
    ...selection,
    customName: typeof preset.customName === 'string' ? preset.customName : '',
    customUrl: typeof preset.customUrl === 'string' ? preset.customUrl : '',
  }
}

export function canonicalizeApiModeSettings({
  apiMode,
  customApiModes,
  modelName,
  activeApiModes,
}) {
  const selection = canonicalizeSelectedApiMode(apiMode, modelName)
  const settings = {
    apiMode: selection,
    customApiModes: canonicalizeApiModeArray(customApiModes, selection),
  }
  if (!Array.isArray(customApiModes)) return settings
  const retiredSelection = hasRetiredBingSelection({ apiMode, modelName })
  // Merging an enabled Bing row can activate a previously disabled
  // Web draft. Its existing selection must follow that row in the editor.
  if (!retiredSelection) {
    if (!isWebFallbackPreset(settings.apiMode)) return settings
    const enablesWeb =
      customApiModes.some((mode) => isBingApiMode(mode) && mode.active !== false) ||
      hasActiveBingModel(activeApiModes)
    if (!enablesWeb) return settings
    const originals = customApiModes.filter(
      (mode) => !isBingApiMode(mode) && isWebFallbackPreset(canonicalizeApiMode(mode)),
    )
    if (!originals.length || originals.some((mode) => mode.active !== false)) return settings
  }

  // Preserve the editor's drafts. Prefer an enabled preset without a
  // hidden name. A sole preset can still be enabled by activeApiModes.
  const presets = settings.customApiModes.filter(isWebFallbackPreset)
  const enabled = presets.filter((mode) => mode.active !== false)
  if (
    !enabled.length &&
    presets.length === 1 &&
    Array.isArray(activeApiModes) &&
    activeApiModes.some(
      (id) => typeof id === 'string' && canonicalizeModelKey(id.trim()) === presets[0].itemName,
    )
  ) {
    enabled.push(presets[0])
  }
  if (!retiredSelection && enabled.length !== 1) return settings
  const target = enabled.find((mode) => !mode.customName) || enabled[0]
  if (!target) return settings

  // The picker can distinguish presets by name and normalized URL.
  // An empty URL can be the only unique choice among duplicate names.
  const identities = new Map()
  for (const mode of enabled) {
    const url = typeof mode.customUrl === 'string' ? mode.customUrl.trim().replace(/\/+$/, '') : ''
    const key = JSON.stringify([mode.customName || '', url])
    const preset = url ? mode : { ...mode, customUrl: '' }
    identities.set(key, identities.has(key) ? null : preset)
  }
  const unique = [...identities.values()].filter(Boolean)
  const preferred = unique.filter((mode) => (mode.customName || '') === (target.customName || ''))
  settings.apiMode = withWebPresetIdentity(
    settings.apiMode,
    preferred.find((mode) => mode.customUrl) || preferred[0] || unique[0] || target,
  )
  return settings
}

export function canonicalizeModelKeyArray(modelKeys) {
  if (!Array.isArray(modelKeys)) return modelKeys

  let changed = false
  const seen = new Set()
  const result = []

  for (const modelKey of modelKeys) {
    const canonicalModelKey = canonicalizeModelKey(modelKey)
    if (canonicalModelKey !== modelKey) changed = true
    if (seen.has(canonicalModelKey)) {
      changed = true
      continue
    }
    seen.add(canonicalModelKey)
    result.push(canonicalModelKey)
  }

  return changed ? result : modelKeys
}

// The GitHub third party backend continued a conversation through these fields.
// They were renamed when the Bing provider was removed, so stored sessions still
// carrying the old names need renaming or their next request loses the link.
const LEGACY_THIRD_PARTY_SESSION_FIELDS = {
  bingWeb_encryptedConversationSignature: 'thirdPartySignature',
  bingWeb_conversationId: 'thirdPartyConversationId',
  bingWeb_clientId: 'thirdPartyClientId',
  bingWeb_invocationId: 'thirdPartyInvocationId',
}

// The removed provider wrote its own conversation state under these names, and
// nothing reads them now. The cache can hold a whole conversation's messages,
// so it should not stay in storage.
const RETIRED_SESSION_FIELDS = [
  'bingWeb_conversationSignature',
  'bingWeb_jailbreakConversationId',
  'bingWeb_parentMessageId',
  'bingWeb_jailbreakConversationCache',
]

// The two backends shared field names. Match routing's apiMode precedence
// so a stale modelName cannot turn Bing state into a third-party signature.
function isThirdPartySession({ apiMode, modelName }) {
  if (apiMode) {
    if (isBingApiMode(apiMode)) return false
    modelName =
      apiMode.isCustom && apiMode.itemName === 'custom' ? apiMode.groupName : apiMode.itemName
  }
  return ['waylaidwandererApi', 'githubThirdPartyApiModelKeys'].includes(
    getModelKeyPresetPart(modelName),
  )
}

function migrateSessionFields(session) {
  let changed = false
  const migrated = { ...session }
  // Only Waylaidwanderer wrote the same ID to both fields. Preserve its
  // continuation across model switches and keep those IDs out of ChatGPT.
  const hasId = typeof session.conversationId === 'string' && session.conversationId.trim() !== ''
  const sharedId = hasId && session.conversationId === session.bingWeb_conversationId
  // A later Bing reply could replace just the Bing ID and signature.
  // Recover the original pair only when both ChatGPT request slots are
  // explicitly empty. Older backups without these slots are ambiguous.
  const noChatgptRequest = session.messageId === null && session.wsRequestId === null
  const replacedId =
    hasId &&
    !sharedId &&
    typeof session.bingWeb_conversationId === 'string' &&
    session.bingWeb_conversationId.trim() !== '' &&
    noChatgptRequest
  // A Bing-only ID can remain after switching to Waylaidwanderer but
  // before asking a question. Fall back to selection only without an ID.
  const carriesThirdPartyState =
    sharedId || (!session.bingWeb_conversationId && isThirdPartySession(session))
  // The old session shape included a Bing ID slot regardless of selection.
  // Waylaidwanderer accepted a parent on its own, even across a model
  // switch. ChatGPT writes a message ID before setting a parent.
  const parentOnly =
    session.parentMessageId &&
    !session.conversationId &&
    !session.messageId &&
    !session.wsRequestId &&
    ((noChatgptRequest && 'bingWeb_conversationId' in session) || isThirdPartySession(session)) &&
    !('thirdPartyParentMessageId' in session)
  if (sharedId || replacedId || parentOnly) {
    if (session.parentMessageId && !('thirdPartyParentMessageId' in migrated)) {
      migrated.thirdPartyParentMessageId = session.parentMessageId
    }
    if (!('thirdPartyConversationId' in migrated)) {
      migrated.thirdPartyConversationId = session.conversationId
    }
    migrated.conversationId = null
    migrated.parentMessageId = null
    changed = true
  }

  for (const [legacyField, currentField] of Object.entries(LEGACY_THIRD_PARTY_SESSION_FIELDS)) {
    if (!(legacyField in migrated)) continue
    if (carriesThirdPartyState && !(currentField in migrated)) {
      migrated[currentField] = migrated[legacyField]
    }
    delete migrated[legacyField]
    changed = true
  }

  for (const retiredField of RETIRED_SESSION_FIELDS) {
    if (!(retiredField in migrated)) continue
    delete migrated[retiredField]
    changed = true
  }

  return changed ? migrated : session
}

export function canonicalizeSessionModelFields(session) {
  if (!session || typeof session !== 'object' || Array.isArray(session)) return session

  const canonicalSession = migrateSessionFields(session)
  const retiredMode = isBingApiMode(session.apiMode)
  const canonicalModelName = retiredMode ? 'chatgptFree35' : canonicalizeModelKey(session.modelName)
  const canonicalApiMode = canonicalizeSelectedApiMode(canonicalSession.apiMode, session.modelName)
  const hasModelNameChange = canonicalModelName !== session.modelName

  if (canonicalSession === session && !hasModelNameChange && canonicalApiMode === session.apiMode) {
    return session
  }

  return {
    ...canonicalSession,
    ...(hasModelNameChange ? { modelName: canonicalModelName } : {}),
    ...(canonicalApiMode !== session.apiMode ? { apiMode: canonicalApiMode } : {}),
    // aiName caches a rendered label for the old model, and it takes precedence
    // over the model name, so a remapped session would keep claiming the
    // retired provider. Clearing it lets the label be derived again on use.
    ...(retiredMode || (!session.apiMode && hasModelNameChange) ? { aiName: '' } : {}),
  }
}
