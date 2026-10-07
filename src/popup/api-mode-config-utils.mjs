import { defaultApiModeIds } from '../config/index.mjs'
import {
  canonicalizeModelKeyArray,
  isWebFallbackPreset,
  withWebPresetIdentity,
} from '../config/model-key-migrations.mjs'
import {
  getApiModesFromConfig,
  getUniquelySelectedApiModeIndex,
  isApiModeSelected,
  modelNameToPresetPart,
  normalizeApiMode,
} from '../utils/model-name-convert.mjs'
import { hasDuplicateGeminiWebPreset } from '../utils/gemini-web-preset.mjs'

const GEMINI_WEB_DEFAULT_MODEL = 'bardWebFree'

export const API_MODE_LIST_CONFIG_KEYS = [
  'activeApiModes',
  'customApiModes',
  'knownApiModeDefaultIds',
]

export function buildApiModeListConfigUpdate(config, nextApiModes, { selectionPatch = {} } = {}) {
  const implicitDefaultIds = Object.hasOwn(config ?? {}, 'geminiWebModel')
    ? [GEMINI_WEB_DEFAULT_MODEL]
    : []
  const knownApiModeDefaultIds = canonicalizeModelKeyArray([
    ...(Array.isArray(config?.knownApiModeDefaultIds) ? config.knownApiModeDefaultIds : []),
    ...defaultApiModeIds,
    ...implicitDefaultIds,
  ])

  const customApiModes = Array.isArray(nextApiModes) ? nextApiModes : []
  // A migrated Web selection can predate its first enabled row. Bind
  // that row when it appears so subsequent edits recognize it too.
  if (
    !('apiMode' in selectionPatch) &&
    isWebFallbackPreset(config?.apiMode) &&
    !getApiModesFromConfig(config, true).some(isWebFallbackPreset)
  ) {
    const enabled = customApiModes.filter(
      (mode) => isWebFallbackPreset(mode) && mode.active !== false,
    )
    if (enabled.length === 1) {
      selectionPatch = {
        ...selectionPatch,
        apiMode: withWebPresetIdentity(config.apiMode, enabled[0]),
      }
    }
  }
  return {
    ...selectionPatch,
    activeApiModes: [],
    customApiModes,
    knownApiModeDefaultIds,
  }
}

export function getSelectionPatchWhenApiModeDisabled(apiMode, nextApiModes, config) {
  if (!isApiModeSelected(apiMode, config)) return {}

  const activeModes = nextApiModes.filter((candidate) => candidate.active !== false)
  if (config.apiMode?.groupName === 'bardWebModelKeys') {
    const selectedIndex = getUniquelySelectedApiModeIndex(activeModes, config)
    if (selectedIndex !== -1) {
      const selected = normalizeApiMode(config.apiMode)
      const remaining = activeModes[selectedIndex]
      const normalized = normalizeApiMode(remaining)
      if (
        normalized.isCustom === selected.isCustom &&
        normalized.customName === selected.customName &&
        normalized.geminiWebModel === selected.geminiWebModel &&
        normalized.geminiWebExtendedThinking === selected.geminiWebExtendedThinking
      ) {
        return {}
      }
      return { apiMode: remaining }
    }
    // Multiple equivalent rows still represent the selected model. Do not bind
    // to an arbitrary label or switch to an unrelated provider.
    if (activeModes.some((candidate) => isApiModeSelected(candidate, config))) return {}
  }

  if (
    !config.apiMode &&
    modelNameToPresetPart(config.modelName) === GEMINI_WEB_DEFAULT_MODEL &&
    activeModes.some((candidate) => isApiModeSelected(candidate, config))
  )
    return {}

  const fallbackConfig = { ...config, apiMode: null }
  const hasFallback = activeModes.some((candidate) => isApiModeSelected(candidate, fallbackConfig))
  const disabledModeIsFallback = isApiModeSelected(apiMode, fallbackConfig)

  return {
    modelName: hasFallback && !disabledModeIsFallback ? config.modelName : 'customModel',
    apiMode: null,
  }
}

export function expandApiModeListConfigUpdate(currentConfig, value) {
  const nextValue = value && typeof value === 'object' ? value : {}
  if (!API_MODE_LIST_CONFIG_KEYS.some((key) => Object.hasOwn(nextValue, key))) {
    return nextValue
  }

  const includesSelectionUpdate =
    Object.hasOwn(nextValue, 'modelName') || Object.hasOwn(nextValue, 'apiMode')

  return {
    activeApiModes: currentConfig.activeApiModes,
    customApiModes: currentConfig.customApiModes,
    knownApiModeDefaultIds: currentConfig.knownApiModeDefaultIds,
    ...(includesSelectionUpdate
      ? {
          modelName: currentConfig.modelName,
          apiMode: currentConfig.apiMode,
        }
      : {}),
    ...nextValue,
  }
}

function modeRowKey(mode, includeBinding = true) {
  const normalized = normalizeApiMode(mode)
  if (!normalized) return ''
  const fields = { ...normalized }
  if (!includeBinding) {
    // An override may change these fields without replacing the mode row.
    delete fields.providerId
    delete fields.apiKey
    delete fields.sourceProviderId
  }
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key]]),
  )
}

// Reapply the user's single-row intent to the configuration that actually
// precedes it in the background queue. Never write a rendered whole-list snapshot.
export function applyApiModeListEdit(config, edit) {
  if (!edit || !Array.isArray(edit.rows) || !Number.isInteger(edit.index)) {
    throw new Error('Invalid API mode edit')
  }
  const rows = getApiModesFromConfig(config, edit.kind === 'select')
  if (edit.kind === 'add') {
    if (edit.index !== -1 || !edit.replacement) throw new Error('Invalid API mode edit')
    if (hasDuplicateGeminiWebPreset(rows, edit.replacement, -1, config))
      throw new Error('A Gemini Web API mode with this model and thinking setting already exists.')
    return buildApiModeListConfigUpdate(config, [...rows, edit.replacement])
  }
  const previous = edit.rows[edit.index]
  if (!previous) throw new Error('Invalid API mode edit')
  const sameRows =
    rows.length === edit.rows.length &&
    rows.every((row, index) => modeRowKey(row) === modeRowKey(edit.rows[index]))
  let index = edit.index
  if (!sameRows) {
    const fullIdentity = modeRowKey(previous)
    const exactMatches = rows.flatMap((row, i) => (modeRowKey(row) === fullIdentity ? [i] : []))
    if (
      exactMatches.length === 1 &&
      edit.rows.filter((row) => modeRowKey(row) === fullIdentity).length === 1
    ) {
      index = exactMatches[0]
    } else {
      const identity = modeRowKey(previous, false)
      const matches = rows.flatMap((row, i) => (modeRowKey(row, false) === identity ? [i] : []))
      if (
        matches.length !== 1 ||
        edit.rows.filter((row) => modeRowKey(row, false) === identity).length !== 1
      ) {
        throw new Error('API mode changed before commit')
      }
      index = matches[0]
      const candidate = rows[index]
      // Only a committed override lineage permits rebinding a stale row. A
      // similarly named row with another provider or key is not the same target.
      const migrated =
        previous.groupName === 'customApiModelKeys' &&
        previous.providerId &&
        candidate.providerId &&
        previous.providerId !== candidate.providerId &&
        (candidate.sourceProviderId === previous.providerId ||
          previous.sourceProviderId === candidate.providerId)
      if (modeRowKey(previous) !== modeRowKey(candidate) && !migrated)
        throw new Error('API mode changed before commit')
    }
  }
  const current = rows[index]
  const nextRows = [...rows]
  if (edit.kind === 'select') {
    if (!current.active) throw new Error('API mode changed before commit')
    return { apiMode: current }
  }
  let selectionPatch = {}
  if (edit.kind === 'toggle' && typeof edit.active === 'boolean') {
    nextRows[index] = { ...current, active: edit.active }
    if (!edit.active)
      selectionPatch = getSelectionPatchWhenApiModeDisabled(current, nextRows, config)
  } else if (edit.kind === 'remove') {
    nextRows.splice(index, 1)
    selectionPatch = getSelectionPatchWhenApiModeDisabled(current, nextRows, config)
  } else if (edit.kind === 'replace' && edit.replacement) {
    // Do not guess whether a stale editor intentionally changed a provider binding.
    if (modeRowKey(previous) !== modeRowKey(current))
      throw new Error('API mode changed before commit')
    if (hasDuplicateGeminiWebPreset(rows, edit.replacement, index, config))
      throw new Error('A Gemini Web API mode with this model and thinking setting already exists.')
    nextRows[index] = edit.replacement
    const activeRows = rows.filter((row) => row.active !== false)
    const selected =
      current.groupName === 'bardWebModelKeys'
        ? activeRows[getUniquelySelectedApiModeIndex(activeRows, config)] === current
        : isApiModeSelected(current, config)
    if (selected) selectionPatch = { apiMode: edit.replacement }
  } else {
    throw new Error('Invalid API mode edit')
  }
  // Same-name Web presets may share a URL. Only an edit of the
  // uniquely selected row can change the current service.
  if (
    'apiMode' in selectionPatch &&
    isWebFallbackPreset(config.apiMode) &&
    getUniquelySelectedApiModeIndex(rows, config) !== index
  )
    selectionPatch = {}
  return buildApiModeListConfigUpdate(config, nextRows, { selectionPatch })
}
