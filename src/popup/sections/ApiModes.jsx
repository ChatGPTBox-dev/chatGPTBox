import { useTranslation } from 'react-i18next'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import { getSessions } from '../../services/local-session.mjs'
import { getApiModesFromConfig, isApiModeSelected, modelNameToDesc } from '../../utils/index.mjs'
import { PencilIcon, TrashIcon } from '@primer/octicons-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlwaysCustomGroups, ModelGroups } from '../../config/index.mjs'
import {
  buildApiModeListConfigUpdate,
  getSelectionPatchWhenApiModeDisabled,
} from '../api-mode-config-utils.mjs'
import {
  getCustomOpenAIProviders,
  OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID,
} from '../../services/apis/provider-registry.mjs'
import {
  applySelectedProviderToApiMode,
  applyDeletedProviderSecrets,
  applyPendingProviderChanges,
  areProviderIdsEquivalent,
  buildEditedProvider,
  createProviderId,
  getApiModeDisplayLabel,
  getConfiguredCustomApiModesForSessionRecovery,
  getProviderDeleteDisabledReasonKey,
  getProviderReferenceCheckApiModes,
  getReferencedCustomProviderIdsFromSessions,
  getSelectableProviders,
  isProviderDeleteDisabled,
  isProviderReferencedByApiModes,
  loadSavedConversationState,
  persistApiModeConfigUpdate,
  removePendingProviderDeletion,
  resolveEditingProviderSelection,
  resolveEditingProviderIdForGroupChange,
  resolveSelectableProviderId,
  resolveProviderChatEndpointUrl,
  sanitizeApiModeForSave,
  shouldHandleSavedConversationStorageChange,
  shouldIncludeSelectedApiModeInReferenceCheck,
  shouldPersistDeletedProviderChanges,
  shouldPersistPendingProviderChanges,
  shouldRenderApiModeRow,
  validateProviderEndpointDraft,
} from './api-modes-provider-utils.mjs'

ApiModes.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

const LEGACY_CUSTOM_PROVIDER_ID = 'legacy-custom-default'

const defaultApiMode = {
  groupName: 'chatgptWebModelKeys',
  itemName: 'chatgptFree35',
  isCustom: false,
  customName: '',
  customUrl: 'http://localhost:8000/v1/chat/completions',
  apiKey: '',
  providerId: '',
  active: true,
}

const defaultProviderDraft = {
  name: '',
  apiUrl: '',
}

const defaultProviderDraftValidation = {
  name: false,
  apiUrl: false,
}

export function ApiModes({ config, updateConfig }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [editingApiMode, setEditingApiMode] = useState(defaultApiMode)
  const [editingIndex, setEditingIndex] = useState(-1)
  const [apiModes, setApiModes] = useState([])
  const [customProviders, setCustomProviders] = useState([])
  const [pendingNewProvider, setPendingNewProvider] = useState(null)
  const [pendingEditedProvidersById, setPendingEditedProvidersById] = useState({})
  const [pendingDeletedProviderIds, setPendingDeletedProviderIds] = useState([])
  const [pendingDeletedProviderSecretIds, setPendingDeletedProviderSecretIds] = useState([])
  const [sessions, setSessions] = useState([])
  const [sessionsLoaded, setSessionsLoaded] = useState(false)
  const [providerSelector, setProviderSelector] = useState(LEGACY_CUSTOM_PROVIDER_ID)
  const [isProviderEditorOpen, setIsProviderEditorOpen] = useState(false)
  const [providerEditingId, setProviderEditingId] = useState('')
  const [providerDraft, setProviderDraft] = useState(defaultProviderDraft)
  const [providerDraftValidation, setProviderDraftValidation] = useState(
    defaultProviderDraftValidation,
  )
  const [providerSelectionValidation, setProviderSelectionValidation] = useState(false)
  const providerNameInputRef = useRef(null)
  const providerBaseUrlInputRef = useRef(null)
  const providerSelectorRef = useRef(null)

  useLayoutEffect(() => {
    const nextApiModes = getApiModesFromConfig(config)
    setApiModes(nextApiModes)
    setCustomProviders(getCustomOpenAIProviders(config))
  }, [
    config.activeApiModes,
    config.customApiModes,
    config.customOpenAIProviders,
    config.azureDeploymentName,
    config.ollamaModelName,
  ])

  useEffect(() => {
    let isMounted = true

    const updateSessions = (nextSessions) => {
      if (!isMounted) return
      setSessions(Array.isArray(nextSessions) ? nextSessions : [])
      setSessionsLoaded(true)
    }

    loadSavedConversationState(async () => ({ sessions: await getSessions() })).then(
      ({ sessions, sessionsLoaded, error }) => {
        if (!isMounted) return
        if (error) {
          console.error('[popup] Failed to load saved conversations for provider checks', error)
        }
        setSessions(Array.isArray(sessions) ? sessions : [])
        setSessionsLoaded(sessionsLoaded)
      },
    )

    const listener = (changes, areaName) => {
      if (!shouldHandleSavedConversationStorageChange(changes, areaName)) return
      updateSessions(changes.sessions?.newValue)
    }
    Browser.storage.onChanged.addListener(listener)
    return () => {
      isMounted = false
      Browser.storage.onChanged.removeListener(listener)
    }
  }, [])

  const shouldEditProvider = editingApiMode.groupName === 'customApiModelKeys'
  const effectiveProviders = useMemo(
    () =>
      applyPendingProviderChanges(
        customProviders,
        pendingEditedProvidersById,
        pendingNewProvider,
        pendingDeletedProviderIds,
      ),
    [customProviders, pendingEditedProvidersById, pendingNewProvider, pendingDeletedProviderIds],
  )
  const selectedCustomProvider = effectiveProviders.find(
    (provider) => provider.id === providerSelector,
  )
  const hasPendingProviderChanges =
    Boolean(pendingNewProvider) ||
    Object.keys(pendingEditedProvidersById).length > 0 ||
    pendingDeletedProviderIds.length > 0

  const apiModesForProviderReferenceCheck = useMemo(() => {
    const referenceCheckApiModes = getProviderReferenceCheckApiModes(
      apiModes,
      editing,
      editingIndex,
    )
    if (
      shouldIncludeSelectedApiModeInReferenceCheck(apiModes, editing, editingIndex, config.apiMode)
    ) {
      return [...referenceCheckApiModes, config.apiMode]
    }
    return referenceCheckApiModes
  }, [apiModes, editing, editingIndex, config.apiMode])

  const configuredCustomApiModesForSessionRecovery = useMemo(() => {
    const recoveryApiModes = getProviderReferenceCheckApiModes(apiModes, editing, editingIndex)
    const recoverySelectedApiMode = shouldIncludeSelectedApiModeInReferenceCheck(
      apiModes,
      editing,
      editingIndex,
      config.apiMode,
    )
      ? config.apiMode
      : editingApiMode

    return getConfiguredCustomApiModesForSessionRecovery(recoveryApiModes, recoverySelectedApiMode)
  }, [apiModes, config.apiMode, editing, editingApiMode, editingIndex])

  const sessionReferencedProviderIds = useMemo(
    () =>
      getReferencedCustomProviderIdsFromSessions(
        sessions,
        customProviders,
        configuredCustomApiModesForSessionRecovery,
      ),
    [sessions, customProviders, configuredCustomApiModesForSessionRecovery],
  )

  const isEditedProviderReferenced =
    Boolean(providerEditingId) &&
    (isProviderReferencedByApiModes(providerEditingId, apiModesForProviderReferenceCheck) ||
      sessionReferencedProviderIds.includes(providerEditingId))
  const isDeleteProviderDisabled = isProviderDeleteDisabled(
    isEditedProviderReferenced,
    sessionsLoaded,
  )
  const providerDeleteDisabledReasonKey = getProviderDeleteDisabledReasonKey(
    isEditedProviderReferenced,
    sessionsLoaded,
  )

  const clearPendingProviderChanges = () => {
    setPendingNewProvider(null)
    setPendingEditedProvidersById({})
    setPendingDeletedProviderIds([])
    setPendingDeletedProviderSecretIds([])
  }

  const persistApiMode = async (nextApiMode) => {
    const nextApiModes =
      editingIndex === -1
        ? [...apiModes, nextApiMode]
        : apiModes.map((apiMode, index) => (index === editingIndex ? nextApiMode : apiMode))
    const selectionPatch =
      editingIndex !== -1 && isApiModeSelected(apiModes[editingIndex], config)
        ? { apiMode: nextApiMode }
        : {}
    const payload = buildApiModeListConfigUpdate(config, nextApiModes, { selectionPatch })
    if (
      shouldPersistPendingProviderChanges(hasPendingProviderChanges) ||
      shouldPersistDeletedProviderChanges(pendingDeletedProviderIds)
    ) {
      payload.customOpenAIProviders = effectiveProviders
      if (pendingDeletedProviderSecretIds.length > 0) {
        payload.providerSecrets = applyDeletedProviderSecrets(
          config.providerSecrets,
          pendingDeletedProviderSecretIds,
        )
      }
    }
    await persistApiModeConfigUpdate(updateConfig, payload, clearPendingProviderChanges)
  }

  const closeProviderEditor = () => {
    setIsProviderEditorOpen(false)
    setProviderEditingId('')
    setProviderDraft(defaultProviderDraft)
    setProviderDraftValidation(defaultProviderDraftValidation)
  }

  const openCreateProviderEditor = (event) => {
    event.preventDefault()
    setProviderEditingId('')
    setProviderDraft(defaultProviderDraft)
    setProviderDraftValidation(defaultProviderDraftValidation)
    setIsProviderEditorOpen(true)
  }

  const openEditProviderEditor = (event) => {
    event.preventDefault()
    if (!selectedCustomProvider) return
    setProviderEditingId(selectedCustomProvider.id)
    setProviderDraft({
      name: selectedCustomProvider.name || '',
      apiUrl: resolveProviderChatEndpointUrl(selectedCustomProvider),
    })
    setProviderDraftValidation(defaultProviderDraftValidation)
    setIsProviderEditorOpen(true)
  }

  const onSaveProviderEditing = (event) => {
    event.preventDefault()
    const providerName = providerDraft.name.trim()
    const existingProvider =
      pendingNewProvider && pendingNewProvider.id === providerEditingId
        ? pendingNewProvider
        : selectedCustomProvider || {}
    const endpointDraft = validateProviderEndpointDraft(providerDraft.apiUrl)
    const parsedEndpoint = endpointDraft.parsedEndpoint
    const nextProviderDraftValidation = {
      name: !providerName,
      apiUrl: !endpointDraft.valid,
    }
    if (nextProviderDraftValidation.name || nextProviderDraftValidation.apiUrl) {
      setProviderDraftValidation(nextProviderDraftValidation)
      if (nextProviderDraftValidation.name) {
        providerNameInputRef.current?.focus()
      } else {
        providerBaseUrlInputRef.current?.focus()
      }
      return
    }
    setProviderDraftValidation(defaultProviderDraftValidation)
    const editedProvider = providerEditingId
      ? buildEditedProvider(
          existingProvider,
          providerEditingId,
          providerName,
          parsedEndpoint,
          providerDraft.apiUrl,
        )
      : null

    if (providerEditingId) {
      if (pendingNewProvider && pendingNewProvider.id === providerEditingId) {
        setPendingNewProvider(editedProvider)
      } else {
        setPendingEditedProvidersById((currentProviders) => ({
          ...currentProviders,
          [providerEditingId]: editedProvider,
        }))
      }
      closeProviderEditor()
      return
    }

    const providerId = createProviderId(providerName, effectiveProviders, [
      ...Object.values(OPENAI_COMPATIBLE_GROUP_TO_PROVIDER_ID),
      ...pendingDeletedProviderIds,
    ])
    const createdProvider = {
      id: providerId,
      name: providerName,
      baseUrl: '',
      chatCompletionsPath: '/v1/chat/completions',
      completionsPath: '/v1/completions',
      chatCompletionsUrl: parsedEndpoint.chatCompletionsUrl,
      completionsUrl: parsedEndpoint.completionsUrl,
      enabled: true,
      allowLegacyResponseField: true,
    }
    setPendingNewProvider(createdProvider)
    setProviderSelector(providerId)
    setProviderSelectionValidation(false)
    setEditingApiMode({ ...editingApiMode, providerId })
    closeProviderEditor()
  }

  const onDeleteProviderEditing = (event) => {
    event.preventDefault()
    if (!providerEditingId || isDeleteProviderDisabled) return
    const isDeletingPersistedProvider = customProviders.some(
      (provider) => provider.id === providerEditingId,
    )

    if (pendingNewProvider && pendingNewProvider.id === providerEditingId) {
      setPendingNewProvider(null)
    }
    setPendingEditedProvidersById((currentProviders) => {
      if (!currentProviders[providerEditingId]) return currentProviders
      const nextProviders = { ...currentProviders }
      delete nextProviders[providerEditingId]
      return nextProviders
    })
    if (isDeletingPersistedProvider) {
      setPendingDeletedProviderIds((currentProviderIds) => [
        ...removePendingProviderDeletion(currentProviderIds, providerEditingId),
        providerEditingId,
      ])
      setPendingDeletedProviderSecretIds((currentProviderIds) => [
        ...removePendingProviderDeletion(currentProviderIds, providerEditingId),
        providerEditingId,
      ])
    } else {
      setPendingDeletedProviderIds((currentProviderIds) =>
        removePendingProviderDeletion(currentProviderIds, providerEditingId),
      )
      setPendingDeletedProviderSecretIds((currentProviderIds) =>
        removePendingProviderDeletion(currentProviderIds, providerEditingId),
      )
    }

    if (providerSelector === providerEditingId) {
      setProviderSelector('')
      setProviderSelectionValidation(true)
    }
    if (editingApiMode.providerId === providerEditingId) {
      setEditingApiMode({
        ...editingApiMode,
        providerId: '',
      })
    }
    closeProviderEditor()
  }

  const onSaveEditing = async (event) => {
    event.preventDefault()
    let nextApiMode = { ...editingApiMode }
    const previousProviderId =
      editingIndex === -1 ? '' : apiModes[editingIndex]?.providerId || LEGACY_CUSTOM_PROVIDER_ID

    if (shouldEditProvider) {
      const selectedProviderId =
        providerSelector === LEGACY_CUSTOM_PROVIDER_ID
          ? LEGACY_CUSTOM_PROVIDER_ID
          : resolveSelectableProviderId(providerSelector, effectiveProviders, '')
      if (!selectedProviderId) {
        setProviderSelectionValidation(true)
        providerSelectorRef.current?.focus()
        return
      }
      const shouldClearProviderDerivedFields =
        editingIndex !== -1 && !areProviderIdsEquivalent(selectedProviderId, previousProviderId)
      const isEndpointProviderManaged = editingIndex === -1
      nextApiMode = applySelectedProviderToApiMode(
        nextApiMode,
        selectedProviderId,
        shouldClearProviderDerivedFields,
        isEndpointProviderManaged,
      )
    }

    try {
      await persistApiMode(sanitizeApiModeForSave(nextApiMode))
      setEditing(false)
      closeProviderEditor()
    } catch (error) {
      console.error('[popup] Failed to persist API mode changes', error)
    }
  }

  const editingComponent = (
    <div className="cgb-settings-editor">
      <div className="cgb-field">
        <label className="cgb-field__label">{t('Type')}</label>
        <select
          className="cgb-select"
          value={editingApiMode.groupName}
          onChange={(e) => {
            const groupName = e.target.value
            let itemName = ModelGroups[groupName].value[0]
            const isCustom =
              editingApiMode.itemName === 'custom' && !AlwaysCustomGroups.includes(groupName)
            if (isCustom) itemName = 'custom'
            const providerId = resolveEditingProviderIdForGroupChange(
              groupName,
              editingApiMode.providerId,
              LEGACY_CUSTOM_PROVIDER_ID,
            )
            setProviderSelectionValidation(false)
            setEditingApiMode({ ...editingApiMode, groupName, itemName, isCustom, providerId })
            if (groupName === 'customApiModelKeys') {
              setProviderSelector(providerId)
            } else {
              setProviderSelector(LEGACY_CUSTOM_PROVIDER_ID)
              closeProviderEditor()
            }
          }}
        >
          {Object.entries(ModelGroups).map(([groupName, { desc }]) => (
            <option key={groupName} value={groupName}>
              {t(desc)}
            </option>
          ))}
        </select>
      </div>
      <div className="cgb-field">
        <label className="cgb-field__label">{t('Mode')}</label>
        <div className="cgb-settings-split">
          <select
            className="cgb-select"
            value={editingApiMode.itemName}
            onChange={(e) => {
              const itemName = e.target.value
              const isCustom = itemName === 'custom'
              setEditingApiMode({ ...editingApiMode, itemName, isCustom })
            }}
          >
            {ModelGroups[editingApiMode.groupName].value.map((itemName) => (
              <option key={itemName} value={itemName}>
                {modelNameToDesc(itemName, t)}
              </option>
            ))}
            {!AlwaysCustomGroups.includes(editingApiMode.groupName) && (
              <option value="custom">{t('Custom')}</option>
            )}
          </select>
          {(editingApiMode.isCustom || AlwaysCustomGroups.includes(editingApiMode.groupName)) && (
            <input
              className="cgb-input"
              type="text"
              value={editingApiMode.customName}
              placeholder={t('Model Name')}
              onChange={(e) => setEditingApiMode({ ...editingApiMode, customName: e.target.value })}
            />
          )}
        </div>
      </div>
      {shouldEditProvider && (
        <div className="cgb-field">
          <label className="cgb-field__label">{t('Provider')}</label>
          <div className="cgb-settings-row">
            <select
              className="cgb-select"
              style={{ flex: '1 1 12rem' }}
              ref={providerSelectorRef}
              value={providerSelector}
              onChange={(e) => {
                const value = e.target.value
                setProviderSelector(value)
                setProviderSelectionValidation(false)
                setEditingApiMode({ ...editingApiMode, providerId: value })
                if (isProviderEditorOpen) {
                  closeProviderEditor()
                }
                setProviderDraftValidation(defaultProviderDraftValidation)
              }}
              aria-invalid={providerSelectionValidation}
            >
              <option value="">{t('Select a provider')}</option>
              <option value={LEGACY_CUSTOM_PROVIDER_ID}>{t('Custom Provider')}</option>
              {getSelectableProviders(effectiveProviders).map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              onClick={openCreateProviderEditor}
            >
              {t('New')}
            </button>
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              onClick={openEditProviderEditor}
              disabled={!selectedCustomProvider}
            >
              {t('Edit')}
            </button>
          </div>
        </div>
      )}
      {shouldEditProvider && providerSelectionValidation && (
        <p className="cgb-field__error" role="alert">
          {t('Please select a provider')}
        </p>
      )}
      {shouldEditProvider && isProviderEditorOpen && (
        <div className="cgb-card">
          <input
            className="cgb-input"
            type="text"
            ref={providerNameInputRef}
            value={providerDraft.name}
            placeholder={t('Provider')}
            onChange={(e) => {
              setProviderDraft({ ...providerDraft, name: e.target.value })
              if (providerDraftValidation.name) {
                setProviderDraftValidation({
                  ...providerDraftValidation,
                  name: false,
                })
              }
            }}
            aria-invalid={providerDraftValidation.name}
          />
          <input
            className="cgb-input"
            type="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            ref={providerBaseUrlInputRef}
            value={providerDraft.apiUrl}
            placeholder="https://api.example.com/v1/chat/completions"
            title={t('API Url')}
            onChange={(e) => {
              setProviderDraft({ ...providerDraft, apiUrl: e.target.value })
              if (providerDraftValidation.apiUrl) {
                setProviderDraftValidation({
                  ...providerDraftValidation,
                  apiUrl: false,
                })
              }
            }}
            aria-invalid={providerDraftValidation.apiUrl}
          />
          {providerDraftValidation.apiUrl && (
            <p className="cgb-field__error" role="alert">
              {t('Please enter a full Chat Completions URL')}
            </p>
          )}
          <div className="cgb-settings-row">
            <button
              type="button"
              className="cgb-btn cgb-btn--primary cgb-btn--compact"
              onClick={onSaveProviderEditing}
            >
              {t('Save')}
            </button>
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              onClick={closeProviderEditor}
            >
              {t('Cancel')}
            </button>
            {providerEditingId && (
              <span
                title={providerDeleteDisabledReasonKey ? t(providerDeleteDisabledReasonKey) : ''}
              >
                <button
                  type="button"
                  className="cgb-btn cgb-btn--danger cgb-btn--compact"
                  onClick={onDeleteProviderEditing}
                  disabled={isDeleteProviderDisabled}
                >
                  {t('Delete')}
                </button>
              </span>
            )}
          </div>
        </div>
      )}
      <div className="cgb-settings-row">
        <button
          type="button"
          className="cgb-btn cgb-btn--primary cgb-btn--compact"
          onClick={onSaveEditing}
        >
          {t('Save')}
        </button>
        <button
          type="button"
          className="cgb-btn cgb-btn--compact"
          onClick={(e) => {
            e.preventDefault()
            setEditing(false)
            clearPendingProviderChanges()
            closeProviderEditor()
          }}
        >
          {t('Cancel')}
        </button>
      </div>
    </div>
  )

  return (
    <section className="cgb-card">
      <div className="cgb-settings-list">
        {apiModes.map(
          (apiMode, index) =>
            shouldRenderApiModeRow(apiMode) &&
            (editing && editingIndex === index ? (
              <div key={index}>{editingComponent}</div>
            ) : (
              <div key={index} className="cgb-settings-list-item">
                <label className="cgb-settings-list-item__label">
                  <input
                    type="checkbox"
                    role="switch"
                    className="cgb-switch"
                    checked={apiMode.active}
                    onChange={(e) => {
                      const customApiModes = [...apiModes]
                      customApiModes[index] = { ...apiMode, active: e.target.checked }
                      const selectionPatch = e.target.checked
                        ? {}
                        : getSelectionPatchWhenApiModeDisabled(apiMode, apiModes, config)
                      updateConfig(
                        buildApiModeListConfigUpdate(config, customApiModes, { selectionPatch }),
                      )
                    }}
                    {...{ switch: '' }}
                  />
                  <span>{getApiModeDisplayLabel(apiMode, t, effectiveProviders)}</span>
                </label>
                <div className="cgb-settings-list-item__actions">
                  <button
                    type="button"
                    className="cgb-icon-btn"
                    title={t('Edit')}
                    aria-label={`${t('Edit')} ${getApiModeDisplayLabel(
                      apiMode,
                      t,
                      effectiveProviders,
                    )}`}
                    onClick={(e) => {
                      e.preventDefault()
                      setEditing(true)
                      const isCustomApiMode = apiMode.groupName === 'customApiModelKeys'
                      const providerId = isCustomApiMode
                        ? resolveEditingProviderSelection(
                            apiMode.providerId,
                            effectiveProviders,
                            LEGACY_CUSTOM_PROVIDER_ID,
                          )
                        : ''
                      setEditingApiMode({
                        ...defaultApiMode,
                        ...apiMode,
                        providerId,
                      })
                      setProviderSelector(isCustomApiMode ? providerId : LEGACY_CUSTOM_PROVIDER_ID)
                      setProviderSelectionValidation(isCustomApiMode && !providerId)
                      setProviderDraft(defaultProviderDraft)
                      setProviderDraftValidation(defaultProviderDraftValidation)
                      setIsProviderEditorOpen(false)
                      setProviderEditingId('')
                      clearPendingProviderChanges()
                      setEditingIndex(index)
                    }}
                  >
                    <PencilIcon size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="cgb-icon-btn"
                    title={t('Delete')}
                    aria-label={`${t('Delete')} ${getApiModeDisplayLabel(
                      apiMode,
                      t,
                      effectiveProviders,
                    )}`}
                    onClick={(e) => {
                      e.preventDefault()
                      const customApiModes = [...apiModes]
                      customApiModes.splice(index, 1)
                      updateConfig(
                        buildApiModeListConfigUpdate(config, customApiModes, {
                          selectionPatch: getSelectionPatchWhenApiModeDisabled(
                            apiMode,
                            apiModes,
                            config,
                          ),
                        }),
                      )
                    }}
                  >
                    <TrashIcon size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )),
        )}
      </div>
      {editing ? (
        editingIndex === -1 ? (
          editingComponent
        ) : null
      ) : (
        <div className="cgb-settings-row">
          <button
            type="button"
            className="cgb-btn cgb-btn--tonal cgb-btn--compact"
            onClick={(e) => {
              e.preventDefault()
              setEditing(true)
              setEditingApiMode(defaultApiMode)
              setProviderSelector(LEGACY_CUSTOM_PROVIDER_ID)
              setProviderSelectionValidation(false)
              setProviderDraft(defaultProviderDraft)
              setProviderDraftValidation(defaultProviderDraftValidation)
              setIsProviderEditorOpen(false)
              setProviderEditingId('')
              clearPendingProviderChanges()
              setEditingIndex(-1)
            }}
          >
            {t('New')}
          </button>
        </div>
      )}
    </section>
  )
}
