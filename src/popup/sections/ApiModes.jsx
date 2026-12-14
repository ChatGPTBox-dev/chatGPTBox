import { useTranslation } from 'react-i18next'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import { getApiModesFromConfig, modelNameToDesc } from '../../utils/index.mjs'
import { PencilIcon, TrashIcon } from '@primer/octicons-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlwaysCustomGroups, ModelGroups } from '../../config/index.mjs'
import {
  GEMINI_WEB_MODELS,
  getGeminiWebModelLabel,
  hasDuplicateGeminiWebPreset,
  resolveGeminiWebPreset,
} from '../../utils/gemini-web-preset.mjs'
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
const GEMINI_WEB_GROUP = 'bardWebModelKeys'
const GEMINI_WEB_ITEM = 'bardWebFree'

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

function withGeminiWebPreset(
  apiMode,
  model,
  extendedThinking,
  extendedThinkingLabel = 'Extended thinking',
) {
  const normalizedModel = GEMINI_WEB_MODELS.includes(model) ? model : 'flash'
  const useExtendedThinking =
    !['auto', 'thinking'].includes(normalizedModel) && extendedThinking === true
  const modelLabel = getGeminiWebModelLabel(normalizedModel)
  return {
    ...apiMode,
    groupName: GEMINI_WEB_GROUP,
    itemName: GEMINI_WEB_ITEM,
    isCustom: true,
    customName: useExtendedThinking ? `${modelLabel} + ${extendedThinkingLabel}` : modelLabel,
    geminiWebModel: normalizedModel,
    geminiWebExtendedThinking: useExtendedThinking,
  }
}

function clearGeminiWebPreset(apiMode) {
  const nextApiMode = { ...apiMode }
  delete nextApiMode.geminiWebModel
  delete nextApiMode.geminiWebExtendedThinking
  return nextApiMode
}

export function ApiModes({ config, updateConfig }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [isSavingEditor, setIsSavingEditor] = useState(false)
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
  const [geminiPresetValidation, setGeminiPresetValidation] = useState('')
  const providerNameInputRef = useRef(null)
  const providerBaseUrlInputRef = useRef(null)
  const providerSelectorRef = useRef(null)
  const editingBaselineRef = useRef(null)
  const savingEditorRef = useRef(false)
  const providerConfigBaselineRef = useRef(null)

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
    config.geminiWebModel,
    config.geminiWebExtendedThinking,
  ])

  useEffect(() => {
    let isMounted = true

    const updateSessions = (nextSessions) => {
      if (!isMounted) return
      setSessions(Array.isArray(nextSessions) ? nextSessions : [])
      setSessionsLoaded(true)
    }

    loadSavedConversationState(() => Browser.storage.local.get('sessions')).then(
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
  const isEditingGeminiWeb = editingApiMode.groupName === GEMINI_WEB_GROUP
  const geminiWebPreset = resolveGeminiWebPreset(editingApiMode, config)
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
    const baseline =
      editingIndex === -1 ? { rows: apiModes, index: -1 } : editingBaselineRef.current
    if (!baseline) throw new Error('API mode changed before commit')
    const payload = {}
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
    await persistApiModeConfigUpdate(updateConfig, payload, undefined, {
      apiModeEdit: {
        ...baseline,
        kind: editingIndex === -1 ? 'add' : 'replace',
        replacement: nextApiMode,
      },
      expectedConfig: Object.fromEntries(
        Object.keys(payload).map((key) => [key, providerConfigBaselineRef.current[key]]),
      ),
    })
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
    if (!editingBaselineRef.current || savingEditorRef.current) return
    let nextApiMode = { ...editingApiMode }
    const previousProviderId =
      editingIndex === -1
        ? ''
        : editingBaselineRef.current?.rows[editingBaselineRef.current.index]?.providerId ||
          LEGACY_CUSTOM_PROVIDER_ID

    if (nextApiMode.groupName === GEMINI_WEB_GROUP) {
      const preset = resolveGeminiWebPreset(nextApiMode, config)
      if (preset.source === 'invalid') {
        setGeminiPresetValidation('invalid')
        return
      }
      nextApiMode = withGeminiWebPreset(
        nextApiMode,
        preset.model,
        preset.extendedThinking,
        t('Extended thinking'),
      )
      // Existing duplicate rows must be resolved too; saving them would keep selection ambiguous.
      // A stale editor's index may refer to another row. The queued reducer
      // checks duplicates against the relocated row before committing.
      if (
        (editingIndex === -1 || apiModes === editingBaselineRef.current?.rows) &&
        hasDuplicateGeminiWebPreset(apiModes, nextApiMode, editingIndex, config)
      ) {
        setGeminiPresetValidation('duplicate')
        return
      }
      setGeminiPresetValidation('')
    } else {
      nextApiMode = clearGeminiWebPreset(nextApiMode)
      setGeminiPresetValidation('')
    }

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

    savingEditorRef.current = true
    setIsSavingEditor(true)
    try {
      await persistApiMode(sanitizeApiModeForSave(nextApiMode))
      editingBaselineRef.current = null
      clearPendingProviderChanges()
      setEditing(false)
      closeProviderEditor()
    } catch (error) {
      console.error('[popup] Failed to persist API mode changes', error)
    } finally {
      savingEditorRef.current = false
      setIsSavingEditor(false)
    }
  }

  // Lock the whole list and its single draft during a save. The capture
  // handler also covers row icons, which are not native form controls.
  const blockActionsWhileSaving = (event) => {
    if (!savingEditorRef.current) return
    event.preventDefault()
    event.stopPropagation()
  }
  const editingComponent = (
    <div style={{ display: 'flex', flexDirection: 'column', '--spacing': '4px' }}>
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={(e) => {
            e.preventDefault()
            editingBaselineRef.current = null
            setEditing(false)
            setGeminiPresetValidation('')
            clearPendingProviderChanges()
            closeProviderEditor()
          }}
        >
          {t('Cancel')}
        </button>
        <button onClick={onSaveEditing}>{t('Save')}</button>
      </div>
      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', whiteSpace: 'nowrap' }}>
        {t('Type')}
        <select
          value={editingApiMode.groupName}
          onChange={(e) => {
            const groupName = e.target.value
            setGeminiPresetValidation('')
            let itemName = ModelGroups[groupName].value[0]
            let isCustom =
              editingApiMode.itemName === 'custom' && !AlwaysCustomGroups.includes(groupName)
            let nextApiMode = { ...editingApiMode, groupName }
            if (groupName === GEMINI_WEB_GROUP) {
              nextApiMode = withGeminiWebPreset(nextApiMode, 'flash', false, t('Extended thinking'))
              itemName = GEMINI_WEB_ITEM
              isCustom = true
            } else {
              if (isCustom) itemName = 'custom'
              nextApiMode = clearGeminiWebPreset({
                ...nextApiMode,
                itemName,
                isCustom,
                customName: isCustom ? nextApiMode.customName : '',
              })
            }
            const providerId = resolveEditingProviderIdForGroupChange(
              groupName,
              editingApiMode.providerId,
              LEGACY_CUSTOM_PROVIDER_ID,
            )
            setProviderSelectionValidation(false)
            setEditingApiMode({ ...nextApiMode, providerId })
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
              {groupName === GEMINI_WEB_GROUP ? `Google ${t(desc)}` : t(desc)}
            </option>
          ))}
        </select>
      </div>
      {!isEditingGeminiWeb && (
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', whiteSpace: 'nowrap' }}>
          {t('Mode')}
          <select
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
              type="text"
              value={editingApiMode.customName}
              placeholder={t('Model Name')}
              onChange={(e) => setEditingApiMode({ ...editingApiMode, customName: e.target.value })}
            />
          )}
        </div>
      )}
      {isEditingGeminiWeb && (
        <>
          <label
            style={{ display: 'flex', gap: '4px', alignItems: 'center', whiteSpace: 'nowrap' }}
          >
            {t('Mode')}
            <select
              value={geminiWebPreset.model}
              aria-invalid={Boolean(geminiPresetValidation)}
              style={geminiPresetValidation ? { borderColor: 'red' } : undefined}
              onChange={(e) => {
                const model = e.target.value
                setGeminiPresetValidation('')
                setEditingApiMode(
                  withGeminiWebPreset(
                    editingApiMode,
                    model,
                    ['auto', 'thinking'].includes(model) ? false : geminiWebPreset.extendedThinking,
                    t('Extended thinking'),
                  ),
                )
              }}
            >
              <option value="auto">{t('Auto')}</option>
              <option value="flash-lite">Flash-Lite</option>
              <option value="flash">Flash</option>
              <option value="thinking">Thinking</option>
              <option value="pro">Pro</option>
            </select>
          </label>
          {geminiWebPreset.source !== 'invalid' &&
            !['auto', 'thinking'].includes(geminiWebPreset.model) && (
              <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={geminiWebPreset.extendedThinking}
                  onChange={(e) => {
                    setGeminiPresetValidation('')
                    setEditingApiMode(
                      withGeminiWebPreset(
                        editingApiMode,
                        geminiWebPreset.model,
                        e.target.checked,
                        t('Extended thinking'),
                      ),
                    )
                  }}
                />
                {t('Extended thinking')}
              </label>
            )}
          {geminiPresetValidation && (
            <div style={{ color: 'red' }}>
              {t(
                geminiPresetValidation === 'duplicate'
                  ? 'A Gemini Web API mode with this model and thinking setting already exists.'
                  : 'Gemini Web: Invalid Gemini Web model selection.',
              )}
            </div>
          )}
        </>
      )}
      {shouldEditProvider && (
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', whiteSpace: 'nowrap' }}>
          {t('Provider')}
          <select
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
            style={providerSelectionValidation ? { borderColor: 'red' } : undefined}
          >
            <option value="">{t('Select a provider')}</option>
            <option value={LEGACY_CUSTOM_PROVIDER_ID}>{t('Custom Provider')}</option>
            {getSelectableProviders(effectiveProviders).map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          <button onClick={openCreateProviderEditor}>{t('New')}</button>
          <button onClick={openEditProviderEditor} disabled={!selectedCustomProvider}>
            {t('Edit')}
          </button>
        </div>
      )}
      {shouldEditProvider && providerSelectionValidation && (
        <div style={{ color: 'red' }}>{t('Please select a provider')}</div>
      )}
      {shouldEditProvider && isProviderEditorOpen && (
        <>
          <input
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
            style={providerDraftValidation.name ? { borderColor: 'red' } : undefined}
          />
          <input
            type="text"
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
            style={providerDraftValidation.apiUrl ? { borderColor: 'red' } : undefined}
          />
          {providerDraftValidation.apiUrl && (
            <div style={{ color: 'red' }}>{t('Please enter a full Chat Completions URL')}</div>
          )}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${providerEditingId ? 3 : 2}, minmax(0, 1fr))`,
              gap: '12px',
            }}
          >
            <button type="button" onClick={closeProviderEditor}>
              {t('Cancel')}
            </button>
            <button type="button" onClick={onSaveProviderEditing}>
              {t('Save')}
            </button>
            {providerEditingId && (
              <span
                title={providerDeleteDisabledReasonKey ? t(providerDeleteDisabledReasonKey) : ''}
                style={{ display: 'grid' }}
              >
                <button
                  type="button"
                  onClick={onDeleteProviderEditing}
                  disabled={isDeleteProviderDisabled}
                >
                  {t('Delete')}
                </button>
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )

  return (
    <fieldset
      disabled={isSavingEditor}
      aria-busy={isSavingEditor}
      onClickCapture={blockActionsWhileSaving}
      style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      {apiModes.map(
        (apiMode, index) =>
          shouldRenderApiModeRow(apiMode) &&
          (editing && editingIndex === index ? (
            editingComponent
          ) : (
            <label key={index} style={{ display: 'flex', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={apiMode.active}
                onChange={(e) => {
                  updateConfig(
                    {},
                    {
                      apiModeEdit: {
                        kind: 'toggle',
                        rows: apiModes,
                        index,
                        active: e.target.checked,
                      },
                    },
                  )
                }}
              />
              {getApiModeDisplayLabel(apiMode, t, effectiveProviders, config)}
              <div style={{ flexGrow: 1 }} />
              <div style={{ display: 'flex', gap: '12px' }}>
                <div
                  style={{ cursor: 'pointer' }}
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
                    const editingMode = {
                      ...defaultApiMode,
                      ...apiMode,
                      providerId,
                    }
                    const resolvedGeminiPreset =
                      apiMode.groupName === GEMINI_WEB_GROUP
                        ? resolveGeminiWebPreset(apiMode, config)
                        : null
                    const nextEditingMode =
                      resolvedGeminiPreset && resolvedGeminiPreset.source !== 'invalid'
                        ? withGeminiWebPreset(
                            editingMode,
                            resolvedGeminiPreset.model,
                            resolvedGeminiPreset.extendedThinking,
                            t('Extended thinking'),
                          )
                        : editingMode
                    setGeminiPresetValidation(
                      resolvedGeminiPreset?.source === 'invalid' ? 'invalid' : '',
                    )
                    setEditingApiMode(nextEditingMode)
                    setProviderSelector(isCustomApiMode ? providerId : LEGACY_CUSTOM_PROVIDER_ID)
                    setProviderSelectionValidation(isCustomApiMode && !providerId)
                    setProviderDraft(defaultProviderDraft)
                    setProviderDraftValidation(defaultProviderDraftValidation)
                    setIsProviderEditorOpen(false)
                    setProviderEditingId('')
                    clearPendingProviderChanges()
                    editingBaselineRef.current = { rows: apiModes, index }
                    providerConfigBaselineRef.current = {
                      customOpenAIProviders: config.customOpenAIProviders,
                      providerSecrets: config.providerSecrets,
                    }
                    setEditingIndex(index)
                  }}
                >
                  <PencilIcon />
                </div>
                <div
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.preventDefault()
                    updateConfig({}, { apiModeEdit: { kind: 'remove', rows: apiModes, index } })
                  }}
                >
                  <TrashIcon />
                </div>
              </div>
            </label>
          )),
      )}
      <div style={{ height: '30px' }} />
      {editing ? (
        editingIndex === -1 ||
        !apiModes[editingIndex] ||
        !shouldRenderApiModeRow(apiModes[editingIndex]) ? (
          editingComponent
        ) : undefined
      ) : (
        <button
          onClick={(e) => {
            e.preventDefault()
            setEditing(true)
            setGeminiPresetValidation('')
            setEditingApiMode(defaultApiMode)
            setProviderSelector(LEGACY_CUSTOM_PROVIDER_ID)
            setProviderSelectionValidation(false)
            setProviderDraft(defaultProviderDraft)
            setProviderDraftValidation(defaultProviderDraftValidation)
            setIsProviderEditorOpen(false)
            setProviderEditingId('')
            clearPendingProviderChanges()
            providerConfigBaselineRef.current = {
              customOpenAIProviders: config.customOpenAIProviders,
              providerSecrets: config.providerSecrets,
            }
            editingBaselineRef.current = { rows: apiModes, index: -1 }
            setEditingIndex(-1)
          }}
        >
          {t('New')}
        </button>
      )}
    </fieldset>
  )
}
