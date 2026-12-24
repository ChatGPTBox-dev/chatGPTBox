import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultApiModeIds } from '../../../src/config/index.mjs'
import {
  applyApiModeListEdit,
  buildApiModeListConfigUpdate,
  expandApiModeListConfigUpdate,
  getSelectionPatchWhenApiModeDisabled,
} from '../../../src/popup/api-mode-config-utils.mjs'
import {
  getApiModesFromConfig,
  modelNameToApiMode,
} from '../../../src/utils/model-name-convert.mjs'
import {
  buildConfigRollbackPatch,
  mergeConfigUpdate,
} from '../../../src/popup/popup-config-utils.mjs'

test('buildApiModeListConfigUpdate materializes the list with the current default baseline', () => {
  const nextApiModes = [{ itemName: 'chatgptFree35', active: true }]
  const result = buildApiModeListConfigUpdate(
    {
      knownApiModeDefaultIds: ['retired-default'],
    },
    nextApiModes,
    {
      selectionPatch: {
        modelName: 'customModel',
        apiMode: null,
      },
    },
  )

  assert.deepEqual(result, {
    modelName: 'customModel',
    apiMode: null,
    activeApiModes: [],
    customApiModes: nextApiModes,
    knownApiModeDefaultIds: ['retired-default', ...defaultApiModeIds],
  })
})

test('getSelectionPatchWhenApiModeDisabled preserves canonicalized legacy fallbacks', () => {
  const selectedApiMode = modelNameToApiMode('chatgptFree35')
  const fallbacks = [
    {
      modelName: 'ollamaModel',
      ollamaModelName: 'llama4',
      apiMode: modelNameToApiMode('ollamaModel-llama4'),
    },
    {
      modelName: 'azureOpenAi',
      azureDeploymentName: 'deploy-a',
      apiMode: modelNameToApiMode('azureOpenAi-deploy-a'),
    },
  ]

  for (const fallback of fallbacks) {
    const config = {
      ...fallback,
      apiMode: selectedApiMode,
    }
    assert.deepEqual(
      getSelectionPatchWhenApiModeDisabled(selectedApiMode, [fallback.apiMode], config),
      {
        modelName: fallback.modelName,
        apiMode: null,
      },
    )
  }
})

test('getSelectionPatchWhenApiModeDisabled clears a disabled legacy fallback', () => {
  const fallbackApiMode = modelNameToApiMode('ollamaModel-llama4')
  const config = {
    modelName: 'ollamaModel',
    ollamaModelName: 'llama4',
    apiMode: fallbackApiMode,
  }

  assert.deepEqual(getSelectionPatchWhenApiModeDisabled(fallbackApiMode, [], config), {
    modelName: 'customModel',
    apiMode: null,
  })
})

test('getSelectionPatchWhenApiModeDisabled preserves duplicate custom fallbacks', () => {
  const selectedApiMode = modelNameToApiMode('chatgptFree35')
  const fallbackApiMode = modelNameToApiMode('customApiModelKeys-shared-model')
  const config = {
    modelName: 'customApiModelKeys-shared-model',
    apiMode: selectedApiMode,
  }

  assert.deepEqual(
    getSelectionPatchWhenApiModeDisabled(
      selectedApiMode,
      [
        { ...fallbackApiMode, providerId: 'provider-a' },
        { ...fallbackApiMode, providerId: 'provider-b' },
      ],
      config,
    ),
    {
      modelName: config.modelName,
      apiMode: null,
    },
  )
})

test('expandApiModeListConfigUpdate fills the complete atomic list bundle', () => {
  const currentConfig = {
    activeApiModes: [],
    customApiModes: [{ itemName: 'old-mode' }],
    knownApiModeDefaultIds: ['known-mode'],
    modelName: 'old-mode',
    apiMode: { itemName: 'old-mode' },
    themeMode: 'light',
  }

  const result = expandApiModeListConfigUpdate(currentConfig, {
    customApiModes: [{ itemName: 'new-mode' }],
  })

  assert.deepEqual(result, {
    activeApiModes: [],
    customApiModes: [{ itemName: 'new-mode' }],
    knownApiModeDefaultIds: ['known-mode'],
  })
})

test('expandApiModeListConfigUpdate fills the selection bundle when explicitly updated', () => {
  const currentConfig = {
    activeApiModes: [],
    customApiModes: [{ itemName: 'old-mode' }],
    knownApiModeDefaultIds: ['known-mode'],
    modelName: 'old-mode',
    apiMode: { itemName: 'old-mode' },
  }

  const result = expandApiModeListConfigUpdate(currentConfig, {
    customApiModes: [{ itemName: 'new-mode' }],
    apiMode: { itemName: 'new-mode' },
  })

  assert.deepEqual(result, {
    activeApiModes: [],
    customApiModes: [{ itemName: 'new-mode' }],
    knownApiModeDefaultIds: ['known-mode'],
    modelName: 'old-mode',
    apiMode: { itemName: 'new-mode' },
  })
})

test('expandApiModeListConfigUpdate leaves unrelated payloads unchanged', () => {
  const payload = { themeMode: 'dark' }
  assert.equal(expandApiModeListConfigUpdate({}, payload), payload)
})

test('a newer list request owns the complete atomic bundle after an earlier failure', () => {
  const persisted = {
    activeApiModes: [],
    customApiModes: [{ itemName: 'persisted' }],
    knownApiModeDefaultIds: ['persisted'],
    modelName: 'persisted',
    apiMode: { itemName: 'persisted' },
  }
  const requestA = expandApiModeListConfigUpdate(persisted, {
    customApiModes: [{ itemName: 'optimistic-a' }],
  })
  const optimisticA = mergeConfigUpdate(persisted, requestA)
  const requestB = expandApiModeListConfigUpdate(optimisticA, {
    customApiModes: [{ itemName: 'persisted-b' }],
  })
  const owners = Object.fromEntries(Object.keys(requestB).map((key) => [key, 2]))
  const rollbackA = buildConfigRollbackPatch(persisted, requestA, owners, 1)

  assert.deepEqual(rollbackA, {})
  assert.deepEqual(mergeConfigUpdate(optimisticA, requestB).customApiModes, [
    { itemName: 'persisted-b' },
  ])
})

test('a failed newer list request rolls the complete bundle back to the prior write', () => {
  const persisted = {
    activeApiModes: [],
    customApiModes: [{ itemName: 'persisted-a' }],
    knownApiModeDefaultIds: ['persisted-a'],
    modelName: 'persisted-a',
    apiMode: { itemName: 'persisted-a' },
  }
  const requestB = expandApiModeListConfigUpdate(persisted, {
    customApiModes: [{ itemName: 'optimistic-b' }],
  })
  const owners = Object.fromEntries(Object.keys(requestB).map((key) => [key, 2]))
  const rollbackB = buildConfigRollbackPatch(persisted, requestB, owners, 2)
  const optimisticB = mergeConfigUpdate(persisted, requestB)

  assert.deepEqual(mergeConfigUpdate(optimisticB, rollbackB), persisted)
})

test('a list request does not commit an earlier failed selection request', () => {
  const persisted = {
    activeApiModes: [],
    customApiModes: [{ itemName: 'persisted' }],
    knownApiModeDefaultIds: ['persisted'],
    modelName: 'persisted',
    apiMode: { itemName: 'persisted' },
  }
  const selectionRequest = {
    modelName: 'optimistic-selection',
    apiMode: { itemName: 'optimistic-selection' },
  }
  const optimisticSelection = mergeConfigUpdate(persisted, selectionRequest)
  const listRequest = expandApiModeListConfigUpdate(optimisticSelection, {
    customApiModes: [{ itemName: 'persisted-list' }],
  })
  const owners = {
    modelName: 1,
    apiMode: 1,
    ...Object.fromEntries(Object.keys(listRequest).map((key) => [key, 2])),
  }
  const selectionRollback = buildConfigRollbackPatch(persisted, selectionRequest, owners, 1)
  const optimisticList = mergeConfigUpdate(optimisticSelection, listRequest)

  assert.deepEqual(selectionRollback, {
    modelName: 'persisted',
    apiMode: { itemName: 'persisted' },
  })
  assert.equal(Object.hasOwn(listRequest, 'modelName'), false)
  assert.equal(Object.hasOwn(listRequest, 'apiMode'), false)
  assert.deepEqual(mergeConfigUpdate(optimisticList, selectionRollback), {
    ...persisted,
    customApiModes: [{ itemName: 'persisted-list' }],
  })
})

test('a legacy suffixed Gemini selection survives removal of an equivalent preset', () => {
  const config = { modelName: 'bardWebFree-Pro', apiMode: null, geminiWebModel: 'flash' }
  const removed = modelNameToApiMode('bardWebFree-Pro')
  const remaining = { ...removed, geminiWebModel: 'pro', geminiWebExtendedThinking: false }
  const flash = { ...removed, geminiWebModel: 'flash', geminiWebExtendedThinking: false }
  assert.deepEqual(getSelectionPatchWhenApiModeDisabled(removed, [remaining, flash], config), {})
  assert.deepEqual(getSelectionPatchWhenApiModeDisabled(removed, [flash], config), {
    modelName: 'customModel',
    apiMode: null,
  })
})

test('queued mode toggles preserve provider overrides and recompute the selected-mode patch', () => {
  const custom = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Selected',
    isCustom: true,
    providerId: 'source',
    apiKey: 'old',
    active: true,
  }
  const other = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Other',
    isCustom: true,
    providerId: 'other',
    active: true,
  }
  const base = {
    modelName: 'customModel',
    apiMode: custom,
    activeApiModes: [],
    customApiModes: [custom, other],
  }
  const rows = getApiModesFromConfig(base)
  const migrated = { ...custom, providerId: 'override', sourceProviderId: 'source', apiKey: '' }
  const committed = { ...base, apiMode: migrated, customApiModes: [migrated, other] }
  const patch = applyApiModeListEdit(committed, { kind: 'toggle', rows, index: 1, active: false })
  assert.equal(patch.customApiModes[0].providerId, 'override')
  assert.equal(patch.customApiModes[0].sourceProviderId, 'source')
  assert.equal(patch.customApiModes[0].apiKey, '')
  assert.equal(patch.customApiModes[1].active, false)
  assert.equal(Object.hasOwn(patch, 'apiMode'), false)
  const disabled = applyApiModeListEdit(committed, {
    kind: 'toggle',
    rows,
    index: 0,
    active: false,
  })
  assert.equal(disabled.customApiModes[0].providerId, 'override')
  assert.equal(disabled.customApiModes[0].active, false)
  assert.equal(disabled.apiMode, null)
  const edited = applyApiModeListEdit(committed, {
    kind: 'replace',
    rows,
    index: 1,
    replacement: { ...rows[1], customName: 'Renamed' },
  })
  assert.equal(edited.customApiModes[0].providerId, 'override')
  assert.equal(edited.customApiModes[1].customName, 'Renamed')
  assert.throws(
    () =>
      applyApiModeListEdit(committed, {
        kind: 'replace',
        rows,
        index: 0,
        replacement: { ...rows[0], customName: 'Changed' },
      }),
    /changed before commit/,
  )
  const removed = applyApiModeListEdit(committed, { kind: 'remove', rows, index: 1 })
  assert.equal(removed.customApiModes.length, 1)
  assert.equal(removed.customApiModes[0].providerId, 'override')
})

test('queued mode edits refuse an ambiguous migration instead of choosing a duplicate row', () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Duplicate',
    isCustom: true,
    providerId: 'one',
  }
  const base = { activeApiModes: [], customApiModes: [mode, { ...mode, providerId: 'two' }] }
  const rows = getApiModesFromConfig(base)
  const committed = {
    ...base,
    customApiModes: [
      { ...mode, providerId: 'new', sourceProviderId: 'one' },
      base.customApiModes[1],
    ],
  }
  assert.throws(
    () => applyApiModeListEdit(committed, { kind: 'toggle', rows, index: 0, active: false }),
    /changed before commit/,
  )
})

test('selecting an active duplicate row preserves its explicit provider binding', () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Duplicate',
    isCustom: true,
    providerId: 'one',
  }
  const config = {
    activeApiModes: [],
    customApiModes: [
      mode,
      { ...mode, providerId: 'two' },
      { ...mode, providerId: 'disabled', active: false },
    ],
  }
  const rows = getApiModesFromConfig(config, true)
  assert.equal(rows.length, 2)
  assert.equal(
    applyApiModeListEdit(config, { kind: 'select', rows, index: 1 }).apiMode.providerId,
    'two',
  )
})

test('stale row intents do not target unrelated bindings or a different activation state', () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Selected',
    isCustom: true,
    providerId: 'source',
    active: true,
  }
  const base = { activeApiModes: [], customApiModes: [mode] }
  const rows = getApiModesFromConfig(base)
  for (const replacement of [
    { ...mode, providerId: 'unrelated' },
    { ...mode, active: false },
    { ...mode, apiKey: 'new-key' },
  ]) {
    assert.throws(
      () =>
        applyApiModeListEdit(
          { ...base, customApiModes: [replacement] },
          { kind: 'remove', rows, index: 0 },
        ),
      /changed before commit/,
    )
  }
})

test('an unchanged provider-bound row remains unambiguous after an unrelated list edit', () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Duplicate',
    isCustom: true,
    providerId: 'one',
    active: true,
  }
  const other = { ...mode, providerId: 'two' }
  const base = { activeApiModes: [], customApiModes: [mode, other] }
  const rows = getApiModesFromConfig(base)
  const committed = {
    ...base,
    customApiModes: [mode, { ...mode, customName: 'Added' }, other],
  }
  const result = applyApiModeListEdit(committed, {
    kind: 'toggle',
    rows,
    index: 1,
    active: false,
  })
  assert.equal(result.customApiModes.find((row) => row.providerId === 'two').active, false)
  assert.equal(
    result.customApiModes.find((row) => row.customName === 'Duplicate' && row.providerId === 'one')
      .active,
    true,
  )
  assert.equal(result.customApiModes.find((row) => row.customName === 'Added').active, true)
  assert.equal(result.customApiModes.length, 3)
})

test('editing the only active Gemini match updates the selection despite an inactive duplicate', () => {
  const active = modelNameToApiMode('bardWebFree-Pro')
  const inactive = { ...active, customName: 'Gemini Pro', active: false }
  const config = {
    activeApiModes: [],
    customApiModes: [active, inactive],
    modelName: 'bardWebFree-Pro',
    apiMode: null,
    geminiWebModel: 'flash',
  }
  const rows = getApiModesFromConfig(config)
  const replacement = {
    ...active,
    customName: 'Thinking',
    geminiWebModel: 'thinking',
    geminiWebExtendedThinking: false,
  }
  const patch = applyApiModeListEdit(config, { kind: 'replace', rows, index: 0, replacement })
  assert.deepEqual(patch.apiMode, replacement)
  assert.equal(patch.customApiModes[1].active, false)
})
