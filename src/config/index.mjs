import { defaults } from 'lodash-es'
import Browser from 'webextension-polyfill'
import { defaultConfig } from './default-config.mjs'
import { getNavigatorLanguage, resolvePreferredLanguageKey } from './language-data.mjs'
import {
  areStringRecordValuesEqual,
  migrateUserConfig,
  obsoleteVideoSummarySwitches,
} from './migrate-user-config.mjs'
import { defaultApiModeIds } from './model-catalog.mjs'
import { LEGACY_SECRET_KEY_TO_PROVIDER_ID } from './openai-provider-mappings.mjs'

export { defaultConfig, ThemeMode, TriggerMode } from './default-config.mjs'
export { getNavigatorLanguage } from './language-data.mjs'
export * from './model-catalog.mjs'
export * from './model-predicates.mjs'

/**
 * @typedef {typeof defaultConfig} UserConfig
 */

export async function getPreferredLanguageKey() {
  const config = await getUserConfig()
  if (config.preferredLanguage === 'auto') return config.userLanguage
  return config.preferredLanguage
}

const legacyAnthropicFields = {
  claudeApiKey: 'anthropicApiKey',
  customClaudeApiUrl: 'customAnthropicApiUrl',
}

const structuredMigrationFields = [
  'customApiModes',
  'activeApiModes',
  'knownApiModeDefaultIds',
  'customOpenAIProviders',
  'completedBuiltinProviderIdMigrations',
]

const scalarMigrationFields = ['modelName', 'configSchemaVersion']

/**
 * get user config from local storage
 * @returns {Promise<UserConfig>}
 */
export async function getUserConfig() {
  // Also fetch old keys for migration
  const options = await Browser.storage.local.get([
    ...Object.keys(defaultConfig),
    ...Object.keys(legacyAnthropicFields),
    ...obsoleteVideoSummarySwitches,
  ])

  for (const [legacyKey, currentKey] of Object.entries(legacyAnthropicFields)) {
    if (options[legacyKey] === undefined) continue
    try {
      if (options[currentKey] === undefined) {
        options[currentKey] = options[legacyKey]
        await Browser.storage.local.set({ [currentKey]: options[currentKey] })
      }
      await Browser.storage.local.remove(legacyKey)
    } catch {
      // Retry the legacy-key cleanup on the next config read.
    }
  }

  const { migrated, dirty, storageKeysToRemove } = migrateUserConfig(
    options,
    defaultConfig,
    defaultApiModeIds,
  )
  const hasStoredPreferredLanguage = Object.hasOwn(options, 'preferredLanguage')
  const hasStoredUserLanguage = Object.hasOwn(options, 'userLanguage')
  const userLanguage = getNavigatorLanguage()
  const preferredLanguage = resolvePreferredLanguageKey(migrated.preferredLanguage, userLanguage)
  const languageConfigDirty =
    (hasStoredPreferredLanguage && options.preferredLanguage !== preferredLanguage) ||
    (hasStoredUserLanguage && options.userLanguage !== userLanguage)
  migrated.preferredLanguage = preferredLanguage
  migrated.userLanguage = userLanguage

  if (dirty || languageConfigDirty) {
    const payload = {}
    if (hasStoredPreferredLanguage && options.preferredLanguage !== migrated.preferredLanguage) {
      payload.preferredLanguage = migrated.preferredLanguage
    }
    if (hasStoredUserLanguage && options.userLanguage !== migrated.userLanguage) {
      payload.userLanguage = migrated.userLanguage
    }
    for (const key of structuredMigrationFields) {
      if (
        Object.hasOwn(migrated, key) &&
        JSON.stringify(options[key]) !== JSON.stringify(migrated[key])
      ) {
        payload[key] = migrated[key]
      }
    }
    for (const key of scalarMigrationFields) {
      if (options[key] !== migrated[key]) payload[key] = migrated[key]
    }
    if (!areStringRecordValuesEqual(options.providerSecrets, migrated.providerSecrets)) {
      payload.providerSecrets = migrated.providerSecrets
    }
    if (
      migrated.customChatGptWebApiUrl !== undefined &&
      options.customChatGptWebApiUrl !== migrated.customChatGptWebApiUrl
    ) {
      payload.customChatGptWebApiUrl = migrated.customChatGptWebApiUrl
    }
    if (
      migrated.apiMode !== undefined &&
      JSON.stringify(options.apiMode ?? null) !== JSON.stringify(migrated.apiMode ?? null)
    ) {
      payload.apiMode = migrated.apiMode
    }
    for (const legacyKey of Object.keys(LEGACY_SECRET_KEY_TO_PROVIDER_ID)) {
      if (migrated[legacyKey] !== undefined && options[legacyKey] !== migrated[legacyKey]) {
        payload[legacyKey] = migrated[legacyKey]
      }
    }

    try {
      if (Object.keys(payload).length > 0) await Browser.storage.local.set(payload)
      if (storageKeysToRemove.length > 0) await Browser.storage.local.remove(storageKeysToRemove)
    } catch {
      // Leave legacy values available for a retry on the next config read.
    }
  }
  return defaults(migrated, defaultConfig)
}

/**
 * set user config to local storage
 * @param {Partial<UserConfig>} value
 */
export async function setUserConfig(value) {
  await Browser.storage.local.set(value)
}

export async function setAccessToken(accessToken) {
  await setUserConfig({ accessToken, tokenSavedOn: Date.now() })
}

const TOKEN_DURATION = 30 * 24 * 3600 * 1000

export async function clearOldAccessToken() {
  const duration = Date.now() - (await getUserConfig()).tokenSavedOn
  if (duration > TOKEN_DURATION) {
    await setAccessToken('')
  }
}
