import { useTranslation } from 'react-i18next'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { downloadBlob } from '../../utils/download-blob.mjs'
import { Switch } from '../../components/ui/Switch.jsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.jsx'
import { getApiModesFromConfig, modelNameToDesc } from '../../utils/index.mjs'
import {
  isUsingAzureOpenAiApiModel,
  isUsingClaudeApiModel,
  isUsingCustomModel,
  isUsingOllamaApiModel,
  isUsingGithubThirdPartyApiModel,
  isUsingMultiModeModel,
  ModelMode,
  ThemeMode,
  TriggerMode,
  Models,
} from '../../config/index.mjs'
import Browser from 'webextension-polyfill'
import { languageList } from '../../config/language.mjs'
import PropTypes from 'prop-types'
import { config as menuConfig } from '../../content-script/menu-tools'
import { PencilIcon } from '@primer/octicons-react'
import { importDataIntoStorage } from './import-data-cleanup.mjs'
import { resolveOpenAICompatibleRequest } from '../../services/apis/provider-registry.mjs'
import {
  getApiModeDisplayLabel,
  getSelectedApiModeOptionValue,
  UNMATCHED_API_MODE_VALUE,
} from './api-modes-provider-utils.mjs'
import {
  buildProviderOverrideFinalConfigUpdate,
  createProviderApiKeyDraftSelectionSignature,
  resolveOverrideCommitContext,
  resolveCommittedMigratedSessions,
  resolveCommittedOverrideSourceProvider,
  resolvePersistedProviderApiKeyForSelection,
  shouldResetProviderApiKeyDraftAfterPersistFailure,
} from './general-provider-override-utils.mjs'
import {
  buildSelectedModeProviderSecretOverrideUpdate,
  buildProviderSecretUpdate,
  createProviderSecretOverrideCommitSelectionSignature,
  hasSelectedModeOwnProviderSecretOverride,
  resolveProviderSecretTargetId,
  rollbackProviderSecretOverrideSessionMigration,
} from './provider-secret-utils.mjs'
import { buildExportCredentialWarningMessage } from './VideoSummarySettings.jsx'

GeneralPart.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
  getPersistedConfig: PropTypes.func.isRequired,
  getCommittedConfig: PropTypes.func.isRequired,
  setTabIndex: PropTypes.func.isRequired,
}

function isUsingSpecialCustomModel(configOrSession) {
  return isUsingCustomModel(configOrSession) && !configOrSession.apiMode
}

function getProviderApiKeySetupUrl(providerId) {
  switch (String(providerId || '').trim()) {
    case 'nvidia-nim':
      return 'https://build.nvidia.com/settings/keys'
    case 'openai':
      return 'https://platform.openai.com/account/api-keys'
    case 'xai':
      return 'https://console.x.ai/team/default/api-keys'
    case 'moonshot':
      return 'https://platform.moonshot.cn/console/api-keys'
    case 'mistral':
      return 'https://console.mistral.ai/api-keys'
    default:
      return ''
  }
}

function normalizeLoadedSessionsResult(stored) {
  return {
    ok: true,
    sessions: Array.isArray(stored?.sessions) ? stored.sessions : [],
  }
}

function isOverrideCommitCurrent(
  commitGeneration,
  currentGeneration,
  commitSelectionSignature,
  currentSelectionSignature,
) {
  return (
    commitGeneration === currentGeneration && commitSelectionSignature === currentSelectionSignature
  )
}

export function GeneralPart({
  config,
  updateConfig,
  getPersistedConfig,
  getCommittedConfig,
  setTabIndex,
}) {
  const { t, i18n } = useTranslation()
  const apiModeSelectId = useId()
  const languageSelectId = useId()
  const clickIconSelectId = useId()
  const [apiModes, setApiModes] = useState([])
  const [providerApiKeyDraft, setProviderApiKeyDraft] = useState('')
  const [isOverrideProviderKeyActionPending, setIsOverrideProviderKeyActionPending] =
    useState(false)
  const [exportConfirmOpen, setExportConfirmOpen] = useState(false)

  useLayoutEffect(() => {
    setApiModes(getApiModesFromConfig(config, true))
  }, [
    config.activeApiModes,
    config.customApiModes,
    config.azureDeploymentName,
    config.ollamaModelName,
  ])

  const selectedProviderSession =
    config.apiMode && typeof config.apiMode === 'object'
      ? { apiMode: config.apiMode }
      : { modelName: config.modelName }
  const selectedApiModeValue = getSelectedApiModeOptionValue(apiModes, config)
  const currentApiModeLabel = config.apiMode
    ? getApiModeDisplayLabel(
        config.apiMode,
        t,
        Array.isArray(config.customOpenAIProviders) ? config.customOpenAIProviders : [],
      ) || t(Models.customModel.desc)
    : modelNameToDesc(config.modelName, t, config.customModelName)
  const selectedProviderRequest = resolveOpenAICompatibleRequest(config, selectedProviderSession)
  const selectedProviderId = selectedProviderRequest?.providerId || ''
  const selectedProviderSecretTargetId = resolveProviderSecretTargetId(selectedProviderRequest)
  const selectedProviderApiKey = selectedProviderRequest?.apiKey || ''
  const normalizedProviderApiKeyDraft = String(providerApiKeyDraft || '').trim()
  const normalizedSelectedProviderApiKey = String(selectedProviderApiKey || '').trim()
  const isUsingOpenAICompatibleProvider = Boolean(selectedProviderRequest)
  const isSelectedProviderKeyManagedByModeOverride = hasSelectedModeOwnProviderSecretOverride(
    config,
    selectedProviderSecretTargetId,
  )
  const selectedProviderApiKeySetupUrl = getProviderApiKeySetupUrl(selectedProviderId)
  const selectedOverrideCommitSelectionSignature =
    createProviderSecretOverrideCommitSelectionSignature(
      selectedProviderSecretTargetId,
      config.apiMode,
    )
  const providerApiKeySelectionSignature = createProviderApiKeyDraftSelectionSignature(
    selectedProviderId,
    selectedProviderSecretTargetId,
  )
  const overrideCommitGenerationRef = useRef(0)
  const overrideCommitPendingCountRef = useRef(0)
  const overrideCommitQueueRef = useRef(Promise.resolve())
  const overrideCommitSelectionSignatureRef = useRef(selectedOverrideCommitSelectionSignature)
  const providerApiKeySelectionSignatureRef = useRef(providerApiKeySelectionSignature)
  const providerApiKeyDraftRef = useRef(providerApiKeyDraft)
  const isMountedRef = useRef(false)

  useLayoutEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useLayoutEffect(() => {
    overrideCommitSelectionSignatureRef.current = selectedOverrideCommitSelectionSignature
    overrideCommitGenerationRef.current += 1
  }, [selectedOverrideCommitSelectionSignature])

  useLayoutEffect(() => {
    providerApiKeySelectionSignatureRef.current = providerApiKeySelectionSignature
  }, [providerApiKeySelectionSignature])

  useLayoutEffect(() => {
    providerApiKeyDraftRef.current = providerApiKeyDraft
  }, [providerApiKeyDraft])

  useLayoutEffect(() => {
    setProviderApiKeyDraft(selectedProviderApiKey)
  }, [selectedProviderApiKey, selectedProviderId, selectedProviderSecretTargetId])

  const loadLatestSessions = async () => {
    try {
      const stored = await Browser.storage.local.get('sessions')
      return normalizeLoadedSessionsResult(stored)
    } catch {
      return { ok: false, sessions: [] }
    }
  }

  const commitSelectedModeProviderKeyOverride = async (nextApiKey) => {
    const normalizedNextApiKey = String(nextApiKey || '').trim()
    overrideCommitPendingCountRef.current += 1
    if (isMountedRef.current) {
      setIsOverrideProviderKeyActionPending(true)
    }
    const commitGeneration = ++overrideCommitGenerationRef.current
    const commitSelectionSignature = selectedOverrideCommitSelectionSignature
    const runCommit = async () => {
      try {
        const { committedConfig, existingProviders } = await resolveOverrideCommitContext(
          getCommittedConfig,
          selectedProviderId,
        )
        if (
          !isOverrideCommitCurrent(
            commitGeneration,
            overrideCommitGenerationRef.current,
            commitSelectionSignature,
            overrideCommitSelectionSignatureRef.current,
          )
        ) {
          return
        }
        const { overrideSourceProvider } = resolveCommittedOverrideSourceProvider(
          committedConfig,
          selectedProviderSecretTargetId,
        )

        if (!overrideSourceProvider) {
          console.warn('[popup] Selected provider disappeared before provider override commit')
          return
        }

        const { configUpdate, sessionMigration, cleanupCandidateProviderId } =
          buildSelectedModeProviderSecretOverrideUpdate(
            committedConfig,
            selectedProviderSecretTargetId,
            normalizedNextApiKey,
            overrideSourceProvider,
            existingProviders,
          )

        const committedSessionsResult = await resolveCommittedMigratedSessions(
          loadLatestSessions,
          sessionMigration,
        )
        if (!committedSessionsResult.ok) {
          return
        }
        const latestSessions = committedSessionsResult.sessions
        const updatedSessions = committedSessionsResult.migratedSessions
        if (
          !isOverrideCommitCurrent(
            commitGeneration,
            overrideCommitGenerationRef.current,
            commitSelectionSignature,
            overrideCommitSelectionSignatureRef.current,
          )
        ) {
          return
        }

        if (updatedSessions !== latestSessions) {
          try {
            await Browser.storage.local.set({ sessions: updatedSessions })
          } catch (error) {
            console.error(
              '[popup] Failed to persist migrated sessions for provider override',
              error,
            )
            return
          }
        }

        const rollbackMigratedSessions = async (message, error) => {
          if (updatedSessions === latestSessions || !sessionMigration) return
          if (error) {
            console.error(message, error)
          } else {
            console.error(message)
          }

          const currentSessionsResult = await loadLatestSessions()
          if (!currentSessionsResult.ok) {
            console.error(
              '[popup] Failed to reload sessions for provider override selective rollback',
            )
            return
          }
          const rolledBackSessions = rollbackProviderSecretOverrideSessionMigration(
            currentSessionsResult.sessions,
            latestSessions,
            sessionMigration,
          )
          if (rolledBackSessions === currentSessionsResult.sessions) return
          try {
            await Browser.storage.local.set({ sessions: rolledBackSessions })
          } catch (rollbackError) {
            console.error(
              '[popup] Failed to persist selective rollback for provider override sessions',
              rollbackError,
            )
          }
        }

        const shouldPreserveCurrentSelection = !isOverrideCommitCurrent(
          commitGeneration,
          overrideCommitGenerationRef.current,
          commitSelectionSignature,
          overrideCommitSelectionSignatureRef.current,
        )
        const finalConfigUpdate = buildProviderOverrideFinalConfigUpdate(
          cleanupCandidateProviderId,
          committedConfig,
          configUpdate,
          updatedSessions,
          shouldPreserveCurrentSelection,
        )
        if (Object.keys(finalConfigUpdate).length === 0) {
          await rollbackMigratedSessions(
            '[popup] Provider override produced no config update; attempting selective session rollback',
          )
          return
        }
        try {
          await updateConfig(finalConfigUpdate, { propagateError: true })
        } catch (error) {
          await rollbackMigratedSessions(
            '[popup] Failed to persist provider override config update; attempting selective session rollback',
            error,
          )
          return
        }
      } finally {
        overrideCommitPendingCountRef.current = Math.max(
          0,
          overrideCommitPendingCountRef.current - 1,
        )
        if (isMountedRef.current && overrideCommitPendingCountRef.current === 0) {
          setIsOverrideProviderKeyActionPending(false)
        }
      }
    }
    const commitPromise = overrideCommitQueueRef.current.then(runCommit)
    overrideCommitQueueRef.current = commitPromise.catch(() => {})
    await commitPromise
  }

  const commitProviderApiKeyDraft = async (nextApiKey) => {
    if (!selectedProviderId) return
    const commitSelectionSignature = providerApiKeySelectionSignature
    const commitDraft = String(nextApiKey || '')
    const commitSelectedProviderSession =
      selectedProviderSession?.apiMode && typeof selectedProviderSession.apiMode === 'object'
        ? { apiMode: { ...selectedProviderSession.apiMode } }
        : { modelName: selectedProviderSession?.modelName }
    const normalizedNextApiKey = String(nextApiKey || '').trim()
    if (normalizedNextApiKey === normalizedSelectedProviderApiKey) {
      if (nextApiKey !== selectedProviderApiKey) {
        setProviderApiKeyDraft(selectedProviderApiKey)
      }
      return
    }

    if (isSelectedProviderKeyManagedByModeOverride) {
      if (!normalizedNextApiKey) {
        overrideCommitGenerationRef.current += 1
        return
      }
      return
    }

    const result = await updateConfig(
      buildProviderSecretUpdate(config, selectedProviderSecretTargetId, normalizedNextApiKey),
    )
    if (
      !result?.ok &&
      shouldResetProviderApiKeyDraftAfterPersistFailure(
        providerApiKeySelectionSignatureRef.current,
        commitSelectionSignature,
        providerApiKeyDraftRef.current,
        commitDraft,
      )
    ) {
      const persistedProviderApiKey = resolvePersistedProviderApiKeyForSelection(
        getPersistedConfig(),
        commitSelectedProviderSession,
      )
      if (isMountedRef.current) {
        setProviderApiKeyDraft(persistedProviderApiKey)
      }
    }
  }

  const handleProviderApiKeyDraftChange = (nextApiKey) => {
    setProviderApiKeyDraft(nextApiKey)
  }

  const handleProviderOverrideActionMouseDown = (e) => {
    e.preventDefault()
  }

  const handleProviderApiKeyBlur = (e) => {
    if (isSelectedProviderKeyManagedByModeOverride) {
      if (e.relatedTarget?.closest?.('[data-provider-key-action]')) return
      if (providerApiKeyDraft !== selectedProviderApiKey) {
        setProviderApiKeyDraft(selectedProviderApiKey)
      }
      return
    }
    void commitProviderApiKeyDraft(providerApiKeyDraft)
  }

  const handleSaveProviderKeyOverride = () => {
    if (
      !selectedProviderSecretTargetId ||
      !isSelectedProviderKeyManagedByModeOverride ||
      isOverrideProviderKeyActionPending ||
      normalizedProviderApiKeyDraft.length === 0 ||
      normalizedProviderApiKeyDraft === normalizedSelectedProviderApiKey
    ) {
      return
    }
    void commitSelectedModeProviderKeyOverride(providerApiKeyDraft)
  }

  const handleUseSharedProviderKey = () => {
    if (
      !selectedProviderSecretTargetId ||
      !isSelectedProviderKeyManagedByModeOverride ||
      isOverrideProviderKeyActionPending
    )
      return
    setProviderApiKeyDraft('')
    void commitSelectedModeProviderKeyOverride('')
  }

  const handleProviderApiKeyInputKeyDown = (e) => {
    if (e.key !== 'Enter') return
    if (isSelectedProviderKeyManagedByModeOverride) {
      e.preventDefault()
      handleSaveProviderKeyOverride()
      return
    }
    e.currentTarget.blur()
  }

  return (
    <div className="cgb-settings-stack">
      <section className="cgb-card">
        <div className="cgb-field">
          <div className="cgb-field__label">
            <label htmlFor={apiModeSelectId}>{t('API Mode')}</label>
            <button
              type="button"
              className="cgb-icon-btn"
              title={t('Edit')}
              aria-label={`${t('Edit')} ${t('API Mode')}`}
              onClick={() => {
                setTabIndex(2)
              }}
            >
              <PencilIcon size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="cgb-settings-split">
            <select
              id={apiModeSelectId}
              className="cgb-select"
              required
              value={selectedApiModeValue}
              onChange={(e) => {
                if (e.target.value === UNMATCHED_API_MODE_VALUE) return
                if (e.target.value === '-1') {
                  updateConfig({ modelName: 'customModel', apiMode: null })
                  return
                }
                const apiMode = apiModes[Number(e.target.value)]
                if (!apiMode) {
                  e.currentTarget.value = selectedApiModeValue
                  return
                }
                updateConfig({ apiMode })
              }}
            >
              {selectedApiModeValue === UNMATCHED_API_MODE_VALUE && (
                <option value={UNMATCHED_API_MODE_VALUE} disabled>
                  {currentApiModeLabel}
                </option>
              )}
              {apiModes.map((apiMode, index) => {
                const desc = getApiModeDisplayLabel(
                  apiMode,
                  t,
                  Array.isArray(config.customOpenAIProviders) ? config.customOpenAIProviders : [],
                )
                if (desc) {
                  return (
                    <option value={index} key={index}>
                      {desc}
                    </option>
                  )
                }
              })}
              <option value={-1}>{t(Models.customModel.desc)}</option>
            </select>

            {isUsingMultiModeModel(config) && (
              <select
                className="cgb-select"
                aria-label={t('Mode')}
                required
                value={config.modelMode}
                onChange={(e) => {
                  updateConfig({ modelMode: e.target.value })
                }}
              >
                {Object.entries(ModelMode).map(([key, desc]) => (
                  <option value={key} key={key}>
                    {t(desc)}
                  </option>
                ))}
              </select>
            )}

            {isUsingOpenAICompatibleProvider && !isUsingSpecialCustomModel(config) && (
              <div className="cgb-settings-row" style={{ flexWrap: 'nowrap' }}>
                <input
                  className="cgb-input"
                  type="password"
                  value={providerApiKeyDraft}
                  disabled={
                    isSelectedProviderKeyManagedByModeOverride && isOverrideProviderKeyActionPending
                  }
                  placeholder={t('API Key')}
                  onChange={(e) => {
                    handleProviderApiKeyDraftChange(e.target.value)
                  }}
                  onBlur={handleProviderApiKeyBlur}
                  onKeyDown={handleProviderApiKeyInputKeyDown}
                />
                {selectedProviderApiKeySetupUrl && normalizedProviderApiKeyDraft.length === 0 && (
                  <a
                    className="cgb-btn cgb-btn--tonal cgb-btn--compact"
                    href={selectedProviderApiKeySetupUrl}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                  >
                    {t('Get')}
                  </a>
                )}
              </div>
            )}

            {isUsingSpecialCustomModel(config) && (
              <input
                className="cgb-input"
                type="text"
                value={config.customModelName}
                placeholder={t('Model Name')}
                onChange={(e) => {
                  updateConfig({ customModelName: e.target.value })
                }}
              />
            )}

            {isUsingAzureOpenAiApiModel(config) && (
              <input
                className="cgb-input"
                type="password"
                value={config.azureApiKey}
                placeholder={t('Azure API Key')}
                onChange={(e) => {
                  updateConfig({ azureApiKey: e.target.value })
                }}
              />
            )}

            {isUsingClaudeApiModel(config) && (
              <input
                className="cgb-input"
                type="password"
                value={config.anthropicApiKey}
                placeholder={t('Anthropic API Key')}
                onChange={(e) => {
                  updateConfig({ anthropicApiKey: e.target.value })
                }}
              />
            )}
          </div>
        </div>

        {isUsingOpenAICompatibleProvider &&
          isSelectedProviderKeyManagedByModeOverride &&
          !isUsingSpecialCustomModel(config) && (
            <div className="cgb-inline-notice">
              <span>
                {t(
                  'This API key is set on the selected custom mode. Editing it here will create a dedicated provider for that mode.',
                )}
              </span>
              <div className="cgb-settings-row">
                <button
                  type="button"
                  className="cgb-btn cgb-btn--primary cgb-btn--compact"
                  data-provider-key-action=""
                  disabled={
                    isOverrideProviderKeyActionPending ||
                    normalizedProviderApiKeyDraft.length === 0 ||
                    normalizedProviderApiKeyDraft === normalizedSelectedProviderApiKey
                  }
                  onMouseDown={handleProviderOverrideActionMouseDown}
                  onClick={handleSaveProviderKeyOverride}
                >
                  {t('Save')}
                </button>
                <button
                  type="button"
                  className="cgb-btn cgb-btn--compact"
                  data-provider-key-action=""
                  disabled={isOverrideProviderKeyActionPending}
                  onMouseDown={handleProviderOverrideActionMouseDown}
                  onClick={handleUseSharedProviderKey}
                >
                  {t('Use shared key')}
                </button>
              </div>
            </div>
          )}

        {isUsingSpecialCustomModel(config) && isUsingOpenAICompatibleProvider && (
          <input
            className="cgb-input"
            type="password"
            value={providerApiKeyDraft}
            disabled={
              isSelectedProviderKeyManagedByModeOverride && isOverrideProviderKeyActionPending
            }
            placeholder={t('API Key')}
            onChange={(e) => {
              handleProviderApiKeyDraftChange(e.target.value)
            }}
            onBlur={handleProviderApiKeyBlur}
            onKeyDown={handleProviderApiKeyInputKeyDown}
          />
        )}

        {isUsingSpecialCustomModel(config) &&
          isUsingOpenAICompatibleProvider &&
          isSelectedProviderKeyManagedByModeOverride && (
            <div className="cgb-inline-notice">
              <span>
                {t(
                  'This API key is set on the selected custom mode. Editing it here will create a dedicated provider for that mode.',
                )}
              </span>
              <div className="cgb-settings-row">
                <button
                  type="button"
                  className="cgb-btn cgb-btn--primary cgb-btn--compact"
                  data-provider-key-action=""
                  disabled={
                    isOverrideProviderKeyActionPending ||
                    normalizedProviderApiKeyDraft.length === 0 ||
                    normalizedProviderApiKeyDraft === normalizedSelectedProviderApiKey
                  }
                  onMouseDown={handleProviderOverrideActionMouseDown}
                  onClick={handleSaveProviderKeyOverride}
                >
                  {t('Save')}
                </button>
                <button
                  type="button"
                  className="cgb-btn cgb-btn--compact"
                  data-provider-key-action=""
                  disabled={isOverrideProviderKeyActionPending}
                  onMouseDown={handleProviderOverrideActionMouseDown}
                  onClick={handleUseSharedProviderKey}
                >
                  {t('Use shared key')}
                </button>
              </div>
            </div>
          )}

        {isUsingSpecialCustomModel(config) && (
          <input
            className="cgb-input"
            type="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.customModelApiUrl}
            placeholder={t('Custom Model API Url')}
            onChange={(e) => {
              updateConfig({ customModelApiUrl: e.target.value })
            }}
          />
        )}

        {isUsingOllamaApiModel(config) && (
          <fieldset className="cgb-field">
            <legend className="cgb-field__label">{t('Keep-Alive Time')}</legend>
            <div className="cgb-segmented">
              {[
                { value: '5m', label: t('5m') },
                { value: '30m', label: t('30m') },
                { value: '-1', label: t('Forever') },
              ].map((option) => (
                <label key={option.value} className="cgb-segmented__option">
                  <input
                    type="radio"
                    name="ollamaKeepAliveTime"
                    value={option.value}
                    checked={config.ollamaKeepAliveTime === option.value}
                    onChange={(e) => {
                      updateConfig({ ollamaKeepAliveTime: e.target.value })
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {isUsingOllamaApiModel(config) && (
          <input
            className="cgb-input"
            type="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.ollamaEndpoint}
            placeholder={t('Ollama Endpoint')}
            onChange={(e) => {
              updateConfig({ ollamaEndpoint: e.target.value })
            }}
          />
        )}

        {isUsingAzureOpenAiApiModel(config) && (
          <input
            className="cgb-input"
            type="password"
            value={config.azureEndpoint}
            placeholder={t('Azure Endpoint')}
            onChange={(e) => {
              updateConfig({ azureEndpoint: e.target.value })
            }}
          />
        )}

        {isUsingGithubThirdPartyApiModel(config) && (
          <input
            className="cgb-input"
            type="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.githubThirdPartyUrl}
            placeholder={t('API Url')}
            onChange={(e) => {
              updateConfig({ githubThirdPartyUrl: e.target.value })
            }}
          />
        )}
      </section>

      <section className="cgb-card">
        <fieldset className="cgb-field">
          <legend className="cgb-field__label">{t('Theme')}</legend>
          <div className="cgb-segmented">
            {Object.entries(ThemeMode).map(([key, desc]) => (
              <label key={key} className="cgb-segmented__option">
                <input
                  type="radio"
                  name="themeMode"
                  value={key}
                  checked={config.themeMode === key}
                  onChange={(e) => {
                    updateConfig({ themeMode: e.target.value })
                  }}
                />
                <span>{t(desc)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="cgb-field">
          <legend className="cgb-field__label">{t('Triggers')}</legend>
          <div className="cgb-segmented">
            {Object.entries(TriggerMode).map(([key, desc]) => (
              <label key={key} className="cgb-segmented__option">
                <input
                  type="radio"
                  name="triggerMode"
                  value={key}
                  checked={config.triggerMode === key}
                  onChange={(e) => {
                    updateConfig({ triggerMode: e.target.value })
                  }}
                />
                <span>{t(desc)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="cgb-settings-split">
          <div className="cgb-field">
            <label className="cgb-field__label" htmlFor={languageSelectId}>
              {t('Preferred Language')}
            </label>
            <select
              id={languageSelectId}
              className="cgb-select"
              required
              value={config.preferredLanguage}
              onChange={(e) => {
                const preferredLanguageKey = e.target.value
                updateConfig({ preferredLanguage: preferredLanguageKey })

                let lang
                if (preferredLanguageKey === 'auto') lang = config.userLanguage
                else lang = preferredLanguageKey
                i18n.changeLanguage(lang)

                Browser.tabs.query({}).then((tabs) => {
                  tabs.forEach((tab) => {
                    Browser.tabs
                      .sendMessage(tab.id, {
                        type: 'CHANGE_LANG',
                        data: {
                          lang,
                        },
                      })
                      .catch(() => {})
                  })
                })
              }}
            >
              {Object.entries(languageList).map(([k, v]) => (
                <option value={k} key={k}>
                  {v.native}
                </option>
              ))}
            </select>
          </div>

          <div className="cgb-field">
            <label className="cgb-field__label" htmlFor={clickIconSelectId}>
              {t('When Icon Clicked')}
            </label>
            <select
              id={clickIconSelectId}
              className="cgb-select"
              required
              value={config.clickIconAction}
              onChange={(e) => {
                updateConfig({ clickIconAction: e.target.value })
              }}
            >
              <option value="popup">{t('Open Settings')}</option>
              {Object.entries(menuConfig).map(([k, v]) => (
                <option value={k} key={k}>
                  {t(v.label)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="cgb-card">
        <Switch
          label={t('Insert ChatGPT at the top of search results')}
          checked={config.insertAtTop}
          onChange={(e) => updateConfig({ insertAtTop: e.target.checked })}
        />
        <Switch
          label={t('Lock scrollbar while answering')}
          checked={config.lockWhenAnswer}
          onChange={(e) => updateConfig({ lockWhenAnswer: e.target.checked })}
        />
        <Switch
          label={t('Regenerate the answer after switching model')}
          checked={config.autoRegenAfterSwitchModel}
          onChange={(e) => updateConfig({ autoRegenAfterSwitchModel: e.target.checked })}
        />
        <Switch
          label={t('Display selection tools next to input box to avoid blocking')}
          checked={config.selectionToolsNextToInputBox}
          onChange={(e) => updateConfig({ selectionToolsNextToInputBox: e.target.checked })}
        />
        <Switch
          label={t('Focus to input box after answering')}
          checked={config.focusAfterAnswer}
          onChange={(e) => updateConfig({ focusAfterAnswer: e.target.checked })}
        />
        <Switch
          label={t("Crop Text to ensure the input tokens do not exceed the model's limit")}
          checked={config.cropText}
          onChange={(e) => updateConfig({ cropText: e.target.checked })}
        />
      </section>

      <section className="cgb-card">
        <div className="cgb-settings-row">
          <button
            type="button"
            className="cgb-btn"
            onClick={async (e) => {
              e.preventDefault()
              const file = await new Promise((resolve) => {
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = '.json'
                input.onchange = (ev) => resolve(ev.target.files[0])
                input.click()
              })
              if (!file) return
              try {
                const fileContent =
                  typeof file.text === 'function'
                    ? await file.text()
                    : await new Promise((resolve, reject) => {
                        const reader = new FileReader()
                        reader.onload = () => resolve(reader.result)
                        reader.onerror = () => reject(reader.error)
                        reader.readAsText(file)
                      })
                const parsedData = JSON.parse(fileContent)
                const isPlainObject =
                  parsedData !== null &&
                  typeof parsedData === 'object' &&
                  !Array.isArray(parsedData)

                if (!isPlainObject) {
                  throw new Error('Invalid backup file')
                }

                await importDataIntoStorage(Browser.storage.local, parsedData)
                window.location.reload()
              } catch (error) {
                console.error('[popup] Failed to import data', error)
                const rawMessage =
                  error instanceof SyntaxError
                    ? 'Invalid backup file'
                    : error instanceof Error
                    ? error.message
                    : String(error ?? '')
                window.alert(rawMessage ? `${t('Error')}: ${rawMessage}` : t('Error'))
              }
            }}
          >
            {t('Import All Data')}
          </button>
          <button
            type="button"
            className="cgb-btn"
            onClick={(e) => {
              e.preventDefault()
              setExportConfirmOpen(true)
            }}
          >
            {t('Export All Data')}
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={exportConfirmOpen}
        title={t('Export All Data')}
        description={t(buildExportCredentialWarningMessage())}
        confirmLabel={t('Confirm')}
        cancelLabel={t('Cancel')}
        tone="primary"
        onConfirm={async () => {
          setExportConfirmOpen(false)
          const data = await Browser.storage.local.get(null)
          downloadBlob(
            JSON.stringify(data, null, 2),
            'chatgptbox-data.json',
            'application/json;charset=utf-8',
          )
        }}
        onCancel={() => setExportConfirmOpen(false)}
      />
    </div>
  )
}
