import assert from 'node:assert/strict'
import test from 'node:test'
import Browser from 'webextension-polyfill'
import { defaultApiModeIds, defaultConfig, getUserConfig } from '../../../src/config/index.mjs'
import {
  importDataIntoStorage,
  prepareImportData,
  prepareExportData,
} from '../../../src/popup/sections/import-data-cleanup.mjs'
import { buildSelectedModeProviderSecretOverrideUpdate } from '../../../src/popup/sections/provider-secret-utils.mjs'
import { createGeminiContinuationGuard } from '../../../src/services/apis/gemini-web-continuation.mjs'
import { resolveOpenAICompatibleRequest } from '../../../src/services/apis/provider-registry.mjs'

test('prepareImportData normalizes a legacy-only backup to Anthropic keys and removes legacy keys later', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    claudeApiKey: 'legacy-key',
    customClaudeApiUrl: 'https://legacy.anthropic.example',
  })

  assert.deepEqual(normalizedData, {
    claudeApiKey: 'legacy-key',
    anthropicApiKey: 'legacy-key',
    customClaudeApiUrl: 'https://legacy.anthropic.example',
    customAnthropicApiUrl: 'https://legacy.anthropic.example',
  })
  assert.deepEqual(keysToRemove, ['claudeApiKey', 'customClaudeApiUrl'])
})

test('prepareImportData normalizes an Anthropic-only backup and still removes legacy keys later', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    anthropicApiKey: 'new-key',
    customAnthropicApiUrl: 'https://new.anthropic.example',
  })

  assert.deepEqual(normalizedData, {
    claudeApiKey: 'new-key',
    anthropicApiKey: 'new-key',
    customClaudeApiUrl: 'https://new.anthropic.example',
    customAnthropicApiUrl: 'https://new.anthropic.example',
  })
  assert.deepEqual(keysToRemove, ['claudeApiKey', 'customClaudeApiUrl'])
})

test('prepareImportData resolves each conflicting field pair independently', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    anthropicApiKey: 'new-key',
    customClaudeApiUrl: 'https://legacy.anthropic.example',
  })

  assert.deepEqual(normalizedData, {
    claudeApiKey: 'new-key',
    anthropicApiKey: 'new-key',
    customClaudeApiUrl: 'https://legacy.anthropic.example',
    customAnthropicApiUrl: 'https://legacy.anthropic.example',
  })
  assert.deepEqual(keysToRemove, ['claudeApiKey', 'customClaudeApiUrl'])
})

test('prepareImportData keeps imported values unchanged when both key families are already present', () => {
  const input = {
    anthropicApiKey: 'new-key',
    claudeApiKey: 'legacy-key',
    customAnthropicApiUrl: 'https://new.anthropic.example',
    customClaudeApiUrl: 'https://legacy.anthropic.example',
  }
  const { normalizedData, keysToRemove } = prepareImportData(input)

  assert.deepEqual(normalizedData, input)
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData leaves unrelated imports untouched', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    apiKey: 'openai-key',
  })

  assert.deepEqual(normalizedData, { apiKey: 'openai-key' })
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData reruns builtin provider ID migrations for legacy provider state', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    customOpenAIProviders: [{ id: 'legacy-provider' }],
    providerSecrets: { 'legacy-provider': 'legacy-secret' },
  })

  assert.deepEqual(normalizedData, {
    customOpenAIProviders: [{ id: 'legacy-provider' }],
    providerSecrets: { 'legacy-provider': 'legacy-secret' },
    completedBuiltinProviderIdMigrations: [],
  })
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData preserves migration markers for provider-only imports', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    customOpenAIProviders: [{ id: 'xai' }],
  })

  assert.deepEqual(normalizedData, {
    customOpenAIProviders: [{ id: 'xai' }],
  })
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData preserves imported builtin provider ID migration markers', () => {
  const input = {
    customOpenAIProviders: [{ id: 'current-provider' }],
    providerSecrets: { 'current-provider': 'current-secret' },
    completedBuiltinProviderIdMigrations: ['current-provider'],
  }
  const { normalizedData, keysToRemove } = prepareImportData(input)

  assert.deepEqual(normalizedData, input)
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData migrates legacy model keys in imported config and sessions', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    modelName: 'chatgptFree4o',
    activeApiModes: ['chatgptFree4o', 'chatgptFree4oMini', 'moonshot_k2'],
    apiMode: {
      groupName: 'openRouterApiModelKeys',
      itemName: 'openRouter_deepseek_deepseek_chat_v3_0324_free',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    },
    customApiModes: [
      {
        groupName: 'aimlApiModelKeys',
        itemName: 'aiml_openai_o3_2025_04_16',
        isCustom: false,
        customName: '',
        customUrl: '',
        apiKey: '',
        providerId: '',
        active: true,
      },
    ],
    sessions: [
      {
        sessionId: 'legacy-session',
        modelName: 'claude2Api',
        apiMode: {
          groupName: 'claudeApiModelKeys',
          itemName: 'claude2Api',
          isCustom: false,
          customName: '',
          customUrl: '',
          apiKey: '',
          providerId: '',
          active: true,
        },
        conversationRecords: [{ role: 'assistant', answer: 'legacy' }],
      },
    ],
  })

  assert.equal(normalizedData.modelName, 'chatgptFree4oMini')
  assert.deepEqual(normalizedData.activeApiModes, ['chatgptFree4oMini', 'moonshot_k2_5'])
  assert.equal(normalizedData.knownApiModeDefaultIds, null)
  assert.equal(normalizedData.apiMode.itemName, 'openRouter_deepseek_v4_flash')
  assert.equal(normalizedData.customApiModes[0].groupName, 'aimlModelKeys')
  assert.equal(normalizedData.customApiModes[0].itemName, 'aiml_openai_gpt_5_5')
  assert.equal(normalizedData.sessions[0].modelName, 'claudeSonnet46Api')
  assert.equal(normalizedData.sessions[0].apiMode.itemName, 'claudeSonnet46Api')
  assert.deepEqual(normalizedData.sessions[0].conversationRecords, [
    { role: 'assistant', answer: 'legacy' },
  ])
  assert.deepEqual(keysToRemove, [])
})

test('prepareImportData atomically clears stale API mode fields missing from an old backup', () => {
  const { normalizedData, keysToRemove } = prepareImportData({
    customApiModes: [],
  })

  assert.deepEqual(normalizedData, {
    activeApiModes: null,
    customApiModes: [],
    knownApiModeDefaultIds: null,
  })
  assert.deepEqual(keysToRemove, ['modelName', 'apiMode'])
})

test('prepareImportData canonicalizes a stored API mode default baseline', () => {
  const { normalizedData } = prepareImportData({
    activeApiModes: [],
    customApiModes: [],
    knownApiModeDefaultIds: [null, ' chatgptFree4o ', 'chatgptFree4oMini'],
  })

  assert.deepEqual(normalizedData.knownApiModeDefaultIds, ['chatgptFree4oMini'])
})

test('importDataIntoStorage writes normalized data before removing legacy keys', async () => {
  const calls = []
  const storageArea = {
    async set(data) {
      calls.push(['set', data])
    },
    async remove(keys) {
      calls.push(['remove', keys])
    },
  }

  await importDataIntoStorage(storageArea, {
    claudeApiKey: 'legacy-key',
  })

  assert.deepEqual(calls, [
    ['set', { claudeApiKey: 'legacy-key', anthropicApiKey: 'legacy-key' }],
    ['remove', ['claudeApiKey']],
  ])
})

test('importDataIntoStorage ignores inherited provider mapping names', async () => {
  const calls = []
  const storageArea = {
    async get(keys) {
      calls.push(['get', keys])
      return {}
    },
    async set(data) {
      calls.push(['set', data])
    },
    async remove(keys) {
      calls.push(['remove', keys])
    },
  }
  const data = {
    customOpenAIProviders: [{ id: 'constructor' }],
  }

  await importDataIntoStorage(storageArea, data)

  assert.deepEqual(calls, [['set', data]])
})

test('importDataIntoStorage replaces stale API mode state before legacy migration', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [{ itemName: 'stale-mode' }],
    knownApiModeDefaultIds: ['stale-default'],
    modelName: 'stale-model',
    apiMode: { itemName: 'stale-mode' },
  })

  await importDataIntoStorage(Browser.storage.local, {
    configSchemaVersion: 1,
    customApiModes: [],
  })
  const importedStorage = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(importedStorage.activeApiModes, null)
  assert.equal(importedStorage.knownApiModeDefaultIds, null)
  assert.equal(Object.hasOwn(importedStorage, 'modelName'), false)
  assert.equal(Object.hasOwn(importedStorage, 'apiMode'), false)

  const config = await getUserConfig()
  const migratedStorage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(config.activeApiModes, defaultApiModeIds)
  assert.equal(config.modelName, defaultConfig.modelName)
  assert.equal(config.apiMode, null)
  assert.equal(Object.hasOwn(migratedStorage, 'activeApiModes'), false)
  assert.equal(Object.hasOwn(migratedStorage, 'knownApiModeDefaultIds'), false)
})

test('importDataIntoStorage does not assign an existing builtin secret to an imported provider', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    providerSecrets: { xai: 'builtin-xai-key' },
    customOpenAIProviders: [],
  })

  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      {
        id: 'xai',
        name: 'Imported xAI proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })
  const config = await getUserConfig()

  assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
  assert.equal(config.providerSecrets.xai, 'builtin-xai-key')
  assert.equal(config.providerSecrets['xai-2'], undefined)
})

test('importDataIntoStorage preserves a builtin secret when its legacy mirror is stale', async () => {
  for (const { storedXaiApiKey, importedXaiApiKey } of [
    { storedXaiApiKey: '' },
    { storedXaiApiKey: 'stale-stored-key' },
    { storedXaiApiKey: 'builtin-xai-key', importedXaiApiKey: '' },
    { storedXaiApiKey: 'builtin-xai-key', importedXaiApiKey: 'stale-imported-key' },
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
      xaiApiKey: storedXaiApiKey,
      providerSecrets: { xai: 'builtin-xai-key' },
      customOpenAIProviders: [],
    })

    await importDataIntoStorage(Browser.storage.local, {
      ...(importedXaiApiKey !== undefined ? { xaiApiKey: importedXaiApiKey } : {}),
      customOpenAIProviders: [
        {
          id: 'xai',
          name: 'Imported xAI proxy',
          chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
        },
      ],
    })
    const config = await getUserConfig()

    assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
    assert.equal(config.providerSecrets.xai, 'builtin-xai-key')
    assert.equal(config.providerSecrets['xai-2'], undefined)
  }
})

test('importDataIntoStorage still migrates a secret from an existing custom collision', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    providerSecrets: { xai: 'custom-xai-key' },
    customOpenAIProviders: [
      {
        id: 'xai',
        name: 'Existing xAI proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })

  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      {
        id: 'xai',
        name: 'Imported xAI proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })
  const config = await getUserConfig()

  assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
  assert.equal(config.providerSecrets['xai-2'], 'custom-xai-key')
  assert.equal(Object.hasOwn(config.providerSecrets, 'xai'), false)
})

test('provider-only imports preserve builtin keys without legacy fields', async (t) => {
  for (const { id, occupiedIds = [], apiKey = '' } of [
    { id: 'protoface' },
    { id: ' Protoface ' },
    { id: 'protoface', occupiedIds: ['protoface-2', 'protoface-3'] },
    { id: 'protoface', apiKey: 'imported-mode-key' },
  ]) {
    await t.test(
      `${id.trim()}: ${occupiedIds.length} occupied IDs, mode key ${Boolean(apiKey)}`,
      async () => {
        globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
          configSchemaVersion: 2,
          completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
          providerSecrets: {
            protoface: 'builtin-protoface-key',
            ...Object.fromEntries(occupiedIds.map((providerId) => [providerId, 'other-key'])),
          },
          customOpenAIProviders: [],
        })
        const mode = {
          groupName: 'customApiModelKeys',
          itemName: 'customModel',
          isCustom: true,
          customName: 'Imported model',
          customUrl: 'https://imported.example.com/v1/chat/completions',
          providerId: id,
          apiKey,
          active: true,
        }
        await importDataIntoStorage(Browser.storage.local, {
          customOpenAIProviders: [
            {
              id,
              name: 'Imported custom service',
              chatCompletionsUrl: mode.customUrl,
            },
          ],
          customApiModes: [mode],
          apiMode: mode,
          sessions: [{ apiMode: mode }],
        })
        const config = await getUserConfig()
        const importedProviderId = `protoface-${occupiedIds.length + 2}`
        assert.ok(
          config.customOpenAIProviders.some((provider) => provider.id === importedProviderId),
        )
        assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
        assert.notEqual(config.providerSecrets[importedProviderId], 'builtin-protoface-key')
        for (const providerId of occupiedIds) {
          assert.equal(config.providerSecrets[providerId], 'other-key')
        }
        const importedMode = config.customApiModes.find(
          (value) => value.customName === 'Imported model',
        )
        const modeProviderId = apiKey ? 'imported-model' : importedProviderId
        assert.equal(importedMode.providerId, modeProviderId)
        assert.equal(config.apiMode.providerId, modeProviderId)
        for (const session of [
          { apiMode: importedMode },
          globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
        ]) {
          const request = resolveOpenAICompatibleRequest(config, session)
          assert.equal(request.requestUrl, mode.customUrl)
          assert.equal(request.apiKey, apiKey)
        }
        const builtinRequest = resolveOpenAICompatibleRequest(config, {
          apiMode: {
            groupName: 'protofaceApiModelKeys',
            itemName: 'protoface_deepseek_v4_1_flash',
          },
        })
        assert.equal(builtinRequest.apiKey, 'builtin-protoface-key')
        const snapshot = JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage())
        await getUserConfig()
        assert.equal(JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage()), snapshot)
      },
    )
  }
})

test('provider-only imports still migrate an existing custom Protoface key', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
    providerSecrets: { protoface: 'existing-custom-key' },
    customOpenAIProviders: [
      {
        id: 'protoface',
        name: 'Existing custom service',
        chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
      },
    ],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      {
        id: 'protoface',
        name: 'Imported custom service',
        chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
      },
    ],
  })
  const config = await getUserConfig()
  assert.equal(config.customOpenAIProviders[0].id, 'protoface-2')
  assert.equal(config.providerSecrets['protoface-2'], 'existing-custom-key')
  assert.equal(Object.hasOwn(config.providerSecrets, 'protoface'), false)
})

test('imports with explicit Protoface secrets keep their migration behavior', async (t) => {
  for (const completedBuiltinProviderIdMigrations of [undefined, ['protoface']]) {
    await t.test(
      `migration markers: ${Boolean(completedBuiltinProviderIdMigrations)}`,
      async () => {
        globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
          configSchemaVersion: 2,
          completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
          providerSecrets: { protoface: 'builtin-protoface-key' },
          customOpenAIProviders: [],
        })
        await importDataIntoStorage(Browser.storage.local, {
          customOpenAIProviders: [
            {
              id: 'protoface',
              name: 'Imported custom service',
              chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
            },
          ],
          providerSecrets: { protoface: 'explicit-imported-key' },
          ...(completedBuiltinProviderIdMigrations ? { completedBuiltinProviderIdMigrations } : {}),
        })
        const config = await getUserConfig()
        assert.equal(config.customOpenAIProviders[0].id, 'protoface-2')
        assert.equal(config.providerSecrets['protoface-2'], 'explicit-imported-key')
        assert.equal(Object.hasOwn(config.providerSecrets, 'protoface'), false)
      },
    )
  }
})

test('provider-only imports keep distinct mode and session bindings after renaming', async (t) => {
  for (const { name, ids, urlsOnModes, derivedUrls = false } of [
    { name: 'distinct raw IDs without mode URLs', ids: ['Protoface', 'protoface'] },
    {
      name: 'duplicate exact IDs with mode URLs',
      ids: ['protoface', 'protoface'],
      urlsOnModes: true,
    },
    {
      name: 'duplicate exact IDs with derived provider URLs',
      ids: ['protoface', 'protoface'],
      urlsOnModes: true,
      derivedUrls: true,
    },
  ]) {
    await t.test(name, async () => {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
        providerSecrets: { protoface: 'builtin-protoface-key' },
        customOpenAIProviders: [],
      })
      const urls = [
        'https://one.example.com/v1/chat/completions',
        'https://two.example.com/v1/chat/completions',
      ]
      const modes = ids.map((providerId, index) => ({
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: `Imported ${index + 1}`,
        providerId,
        ...(urlsOnModes ? { customUrl: urls[index] } : {}),
        active: true,
      }))
      const builtinMode = {
        groupName: 'protofaceApiModelKeys',
        itemName: 'protoface_deepseek_v4_1_flash',
        providerId: 'Protoface',
        isCustom: false,
        active: true,
      }
      const data = {
        customOpenAIProviders: ids.map((id, index) => ({
          id,
          name: `Imported ${index + 1}`,
          ...(derivedUrls
            ? { baseUrl: urls[index].replace('/chat/completions', '') }
            : { chatCompletionsUrl: urls[index] }),
        })),
        customApiModes: [...modes, builtinMode],
        apiMode: modes[1],
        sessions: [...modes, builtinMode].map((apiMode) => ({ apiMode })),
      }
      const backupSnapshot = JSON.stringify(data)
      assert.deepEqual(
        prepareImportData(data)
          .normalizedData.customApiModes.slice(0, 2)
          .map((mode) => mode.providerId),
        ids,
      )
      await importDataIntoStorage(Browser.storage.local, data)
      const importedStorage = globalThis.__TEST_BROWSER_SHIM__.getStorage()
      assert.deepEqual(
        importedStorage.customApiModes.slice(0, 2).map((mode) => mode.providerId),
        ['protoface-2', 'protoface-3'],
      )
      assert.equal(importedStorage.apiMode.providerId, 'protoface-3')
      assert.equal(importedStorage.customApiModes[2].providerId, 'Protoface')
      assert.equal(importedStorage.sessions[2].apiMode.providerId, 'Protoface')
      assert.equal(JSON.stringify(data), backupSnapshot)
      const config = await getUserConfig()
      for (let index = 0; index < modes.length; index += 1) {
        const mode = config.customApiModes.find(
          (value) => value.customName === modes[index].customName,
        )
        assert.equal(mode.providerId, `protoface-${index + 2}`)
        for (const session of [
          { apiMode: mode },
          importedStorage.sessions[index],
          ...(index === 1 ? [{ apiMode: config.apiMode }] : []),
        ]) {
          const request = resolveOpenAICompatibleRequest(config, session)
          assert.equal(request.requestUrl, urls[index])
          assert.equal(request.apiKey, '')
        }
      }
      const builtinRequest = resolveOpenAICompatibleRequest(config, importedStorage.sessions[2])
      assert.equal(builtinRequest.requestUrl, 'https://llm.protoface.com/v1/chat/completions')
      assert.equal(builtinRequest.apiKey, 'builtin-protoface-key')
      assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
      const migratedSnapshot = JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage())
      await getUserConfig()
      assert.equal(JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage()), migratedSnapshot)
    })
  }
})

test('provider-only imports reserve existing and imported legacy provider aliases', async (t) => {
  for (const storedProvider of [true, false]) {
    await t.test(`provider already stored: ${storedProvider}`, async () => {
      const provider = {
        id: 'old-provider',
        name: 'Existing custom service',
        legacyProviderIds: [' Protoface_2 '],
        chatCompletionsUrl: 'https://old.example.com/v1/chat/completions',
      }
      const mode = {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'Existing model',
        providerId: 'protoface-2',
        active: true,
      }
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
        providerSecrets: { protoface: 'builtin-protoface-key', 'old-provider': 'existing-key' },
        customOpenAIProviders: storedProvider ? [provider] : [],
        customApiModes: [mode],
        apiMode: mode,
        sessions: [{ apiMode: mode }],
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [
          provider,
          {
            id: 'protoface',
            name: 'Imported custom service',
            chatCompletionsUrl: 'https://new.example.com/v1/chat/completions',
          },
        ],
      })
      const config = await getUserConfig()
      assert.deepEqual(
        config.customOpenAIProviders.map((value) => value.id),
        ['old-provider', 'protoface-3'],
      )
      const existingMode = config.customApiModes.find(
        (value) => value.customName === 'Existing model',
      )
      for (const session of [
        { apiMode: existingMode },
        { apiMode: config.apiMode },
        globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
      ]) {
        const request = resolveOpenAICompatibleRequest(config, session)
        assert.equal(request.requestUrl, provider.chatCompletionsUrl)
        assert.equal(request.apiKey, 'existing-key')
      }
      assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
      assert.equal(config.providerSecrets['protoface-3'], '')
    })
  }
})

test('provider-only imports retain a mode URL bound to an older provider alias', async () => {
  const provider = {
    id: 'old-provider',
    name: 'Existing custom service',
    legacyProviderIds: ['protoface'],
    chatCompletionsUrl: 'https://old.example.com/v1/chat/completions',
  }
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Existing model',
    providerId: 'protoface',
    customUrl: provider.chatCompletionsUrl,
    active: true,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
    providerSecrets: { protoface: 'builtin-protoface-key', 'old-provider': 'existing-key' },
    customOpenAIProviders: [provider],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      provider,
      {
        id: 'protoface',
        name: 'Imported custom service',
        chatCompletionsUrl: 'https://new.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [mode],
    apiMode: mode,
    sessions: [{ apiMode: mode }],
  })
  const config = await getUserConfig()
  const existingMode = config.customApiModes.find((value) => value.customName === 'Existing model')
  for (const session of [
    { apiMode: existingMode },
    { apiMode: config.apiMode },
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
  ]) {
    const request = resolveOpenAICompatibleRequest(config, session)
    assert.equal(request.requestUrl, provider.chatCompletionsUrl)
    assert.equal(request.apiKey, 'existing-key')
  }
  assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
  assert.equal(config.providerSecrets['protoface-2'], '')
})

test('repeated provider-only imports retain the renamed provider key and bindings', async (t) => {
  for (const provider of [
    { id: 'protoface', chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions/' },
    { id: 'Protoface', baseUrl: 'https://custom.example.com/v1/' },
  ]) {
    await t.test(provider.id, async () => {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
        providerSecrets: { protoface: 'builtin-protoface-key' },
        customOpenAIProviders: [],
      })
      const backup = { customOpenAIProviders: [{ name: 'Imported service', ...provider }] }
      await importDataIntoStorage(Browser.storage.local, backup)
      const first = await getUserConfig()
      const mode = {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'Saved model',
        providerId: 'protoface-2',
        active: true,
      }
      await Browser.storage.local.set({
        providerSecrets: { ...first.providerSecrets, 'protoface-2': 'saved-custom-key' },
        customApiModes: [mode],
        apiMode: mode,
        sessions: [{ apiMode: mode }],
      })
      for (let count = 0; count < 2; count += 1) {
        await importDataIntoStorage(Browser.storage.local, backup)
        const config = await getUserConfig()
        assert.deepEqual(
          config.customOpenAIProviders.map((value) => value.id),
          ['protoface-2'],
        )
        assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
        assert.equal(config.providerSecrets['protoface-2'], 'saved-custom-key')
        const savedMode = config.customApiModes.find((value) => value.customName === 'Saved model')
        for (const session of [
          { apiMode: savedMode },
          { apiMode: config.apiMode },
          globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
        ]) {
          const request = resolveOpenAICompatibleRequest(config, session)
          assert.equal(
            request.requestUrl.replace(/\/+$/, ''),
            'https://custom.example.com/v1/chat/completions',
          )
          assert.equal(request.apiKey, 'saved-custom-key')
        }
      }
    })
  }
})

test('provider-only reuse compares the exact runtime chat endpoint', async (t) => {
  const baseUrl = 'https://custom.example.com'
  const defaultUrl = `${baseUrl}/v1/chat/completions`
  for (const { name, stored = { baseUrl }, imported, requestUrl, reused = false } of [
    {
      name: 'explicit root path differs from the default endpoint',
      imported: { baseUrl, chatCompletionsPath: '/' },
      requestUrl: `${baseUrl}/`,
    },
    {
      name: 'double leading slash differs from the default endpoint',
      imported: { baseUrl, chatCompletionsPath: '//v1/chat/completions' },
      requestUrl: `${baseUrl}//v1/chat/completions`,
    },
    {
      name: 'triple leading slash differs from the default endpoint',
      imported: { baseUrl, chatCompletionsPath: '///v1/chat/completions' },
      requestUrl: `${baseUrl}///v1/chat/completions`,
    },
    {
      name: 'matching explicit root paths reuse the stored provider',
      stored: { baseUrl, chatCompletionsPath: '/' },
      imported: { baseUrl, chatCompletionsPath: '/' },
      requestUrl: `${baseUrl}/`,
      reused: true,
    },
    {
      name: 'matching double slash paths reuse the stored provider',
      stored: { baseUrl, chatCompletionsPath: '//v1/chat/completions' },
      imported: { baseUrl, chatCompletionsPath: '//v1/chat/completions' },
      requestUrl: `${baseUrl}//v1/chat/completions`,
      reused: true,
    },
    {
      name: 'default paths normalize the version suffix and trailing slashes',
      imported: { baseUrl: `${baseUrl}/v1///` },
      requestUrl: defaultUrl,
      reused: true,
    },
    {
      name: 'chat path without a leading slash resolves to the same endpoint',
      imported: { baseUrl: `${baseUrl}/v1`, chatCompletionsPath: 'chat/completions' },
      requestUrl: defaultUrl,
      reused: true,
    },
    {
      name: 'custom completion path preserves the version suffix',
      imported: { baseUrl: `${baseUrl}/v1`, completionsPath: '/' },
      requestUrl: `${baseUrl}/v1/v1/chat/completions`,
    },
    {
      name: 'direct completion URL preserves the version suffix',
      imported: { baseUrl: `${baseUrl}/v1`, completionsUrl: `${baseUrl}/completions` },
      requestUrl: `${baseUrl}/v1/v1/chat/completions`,
    },
    {
      name: 'direct chat URL overrides base and path with matching trailing slash',
      imported: {
        baseUrl: 'https://different.example.com',
        chatCompletionsPath: '/',
        chatCompletionsUrl: ` ${defaultUrl}/ `,
      },
      requestUrl: `${defaultUrl}/`,
      reused: true,
    },
    {
      name: 'direct chat URL with a different path cannot reuse the key',
      imported: { baseUrl, chatCompletionsUrl: `${baseUrl}/other/chat/completions` },
      requestUrl: `${baseUrl}/other/chat/completions`,
    },
    {
      name: 'base URL with a different path cannot reuse the key',
      imported: { baseUrl: `${baseUrl}/other` },
      requestUrl: `${baseUrl}/other/v1/chat/completions`,
    },
    {
      name: 'null optional fields use runtime defaults',
      imported: {
        baseUrl: `${baseUrl}/v1`,
        chatCompletionsUrl: null,
        chatCompletionsPath: null,
        completionsUrl: null,
        completionsPath: null,
      },
      requestUrl: defaultUrl,
      reused: true,
    },
    {
      name: 'malformed optional fields use runtime defaults',
      imported: {
        baseUrl: `${baseUrl}/v1`,
        chatCompletionsUrl: {},
        chatCompletionsPath: 42,
        completionsUrl: [],
        completionsPath: false,
      },
      requestUrl: defaultUrl,
      reused: true,
    },
    {
      name: 'malformed base URL cannot reuse the key',
      imported: { baseUrl: {} },
      requestUrl: null,
    },
    {
      name: 'null base URL cannot reuse the key',
      imported: { baseUrl: null },
      requestUrl: null,
    },
  ]) {
    await t.test(name, async () => {
      const mode = {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'Imported model',
        providerId: 'protoface',
        active: true,
      }
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
        providerSecrets: { protoface: 'builtin-protoface-key', 'protoface-2': 'stored-key' },
        customOpenAIProviders: [{ id: 'protoface-2', legacyProviderIds: ['protoface'], ...stored }],
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [{ id: 'protoface', ...imported }],
        customApiModes: [mode],
        apiMode: mode,
        sessions: [{ apiMode: mode }],
      })
      const config = await getUserConfig()
      const providerId = reused ? 'protoface-2' : 'protoface-3'
      assert.deepEqual(
        config.customOpenAIProviders.map((provider) => provider.id),
        [providerId],
      )
      assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
      assert.equal(config.providerSecrets['protoface-2'], 'stored-key')
      assert.equal(config.providerSecrets[providerId], reused ? 'stored-key' : '')
      const importedMode = config.customApiModes.find(
        (value) => value.customName === mode.customName,
      )
      for (const session of [
        { apiMode: importedMode },
        { apiMode: config.apiMode },
        globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
      ]) {
        assert.equal(session.apiMode.providerId, providerId)
        const request = resolveOpenAICompatibleRequest(config, session)
        if (requestUrl === null) {
          assert.equal(request, null)
        } else {
          assert.equal(request.requestUrl, requestUrl)
          assert.equal(request.apiKey, reused ? 'stored-key' : '')
        }
      }
    })
  }
})

test('provider-only reuse requires an unambiguous endpoint and an unoccupied ID', async (t) => {
  for (const { name, imported, storedIds = ['protoface-2'], expectedIds } of [
    {
      name: 'changed endpoint',
      imported: [
        {
          id: 'protoface',
          chatCompletionsUrl: 'https://different.example.com/v1/chat/completions',
        },
      ],
      expectedIds: ['protoface-3'],
    },
    {
      name: 'missing endpoint',
      imported: [{ id: 'protoface' }],
      expectedIds: ['protoface-3'],
    },
    {
      name: 'multiple stored matches',
      storedIds: ['protoface-2', 'protoface-3'],
      imported: [
        { id: 'protoface', chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions' },
      ],
      expectedIds: ['protoface-4'],
    },
    {
      name: 'explicit imported ID occupies the candidate',
      imported: [
        { id: 'protoface', chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions' },
        {
          id: 'protoface-2',
          chatCompletionsUrl: 'https://different.example.com/v1/chat/completions',
        },
      ],
      expectedIds: ['protoface-3', 'protoface-2'],
    },
    {
      name: 'another imported alias occupies the candidate',
      imported: [
        { id: 'protoface', chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions' },
        {
          id: 'other-provider',
          legacyProviderIds: [' Protoface_2 '],
          chatCompletionsUrl: 'https://different.example.com/v1/chat/completions',
        },
      ],
      expectedIds: ['protoface-3', 'other-provider'],
    },
  ]) {
    await t.test(name, async () => {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
        providerSecrets: {
          protoface: 'builtin-protoface-key',
          ...Object.fromEntries(storedIds.map((id) => [id, `${id}-key`])),
        },
        customOpenAIProviders: storedIds.map((id) => ({
          id,
          name: 'Stored service',
          legacyProviderIds: ['protoface'],
          chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
        })),
      })
      await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: imported })
      const config = await getUserConfig()
      assert.deepEqual(
        config.customOpenAIProviders.map((provider) => provider.id),
        expectedIds,
      )
      assert.equal(config.providerSecrets[expectedIds[0]], '')
      assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
      for (const id of storedIds) assert.equal(config.providerSecrets[id], `${id}-key`)
    })
  }
})

test('provider-only imports claim a matching stored ID once without copying its key', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral', 'protoface'],
    providerSecrets: { protoface: 'builtin-protoface-key', 'protoface-2': 'saved-custom-key' },
    customOpenAIProviders: [
      {
        id: 'protoface-2',
        name: 'Stored service',
        legacyProviderIds: ['protoface'],
        baseUrl: 'https://custom.example.com/v1',
      },
    ],
  })
  const ids = ['Protoface', 'protoface']
  const modes = ids.map((providerId, index) => ({
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: `Imported ${index + 1}`,
    providerId,
    active: true,
  }))
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: ids.map((id) => ({
      id,
      name: 'Imported service',
      chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions/',
    })),
    customApiModes: modes,
  })
  const config = await getUserConfig()
  assert.deepEqual(
    config.customOpenAIProviders.map((provider) => provider.id),
    ['protoface-2', 'protoface-3'],
  )
  assert.equal(config.providerSecrets.protoface, 'builtin-protoface-key')
  assert.equal(config.providerSecrets['protoface-2'], 'saved-custom-key')
  assert.equal(config.providerSecrets['protoface-3'], '')
  for (let index = 0; index < modes.length; index += 1) {
    const mode = config.customApiModes.find((value) => value.customName === modes[index].customName)
    const request = resolveOpenAICompatibleRequest(config, { apiMode: mode })
    assert.equal(mode.providerId, `protoface-${index + 2}`)
    assert.equal(request.apiKey, index === 0 ? 'saved-custom-key' : '')
  }
})

test('importDataIntoStorage does not remove existing keys when set fails', async () => {
  const calls = []
  const storageArea = {
    async set() {
      calls.push(['set'])
      throw new Error('quota exceeded')
    },
    async remove(keys) {
      calls.push(['remove', keys])
    },
  }

  await assert.rejects(async () => {
    await importDataIntoStorage(storageArea, {
      claudeApiKey: 'legacy-key',
    })
  }, /quota exceeded/)

  assert.deepEqual(calls, [['set']])
})

test('importDataIntoStorage leaves normalized values in storage when remove fails after set', async () => {
  const storageState = {}
  const storageArea = {
    async set(data) {
      Object.assign(storageState, data)
    },
    async remove() {
      throw new Error('remove failed')
    },
  }

  await assert.rejects(
    async () => {
      await importDataIntoStorage(storageArea, {
        anthropicApiKey: 'new-key',
      })
    },
    (error) => error.backupImportApplied === true && error.cause?.message === 'remove failed',
  )

  assert.deepEqual(storageState, {
    claudeApiKey: 'new-key',
    anthropicApiKey: 'new-key',
  })
})

test('import preserves live guard entries and invalidates restored Gemini state', async () => {
  const key = 'geminiWebContinuation:conversation-hash'
  const foreignKey = 'geminiWebContinuation:foreign-hash'
  const currentGuard = { revision: 'new-revision' }
  const stored = { [key]: currentGuard }
  const storageArea = {
    async set(data) {
      Object.assign(stored, data)
    },
  }
  const session = {
    sessionId: 'saved',
    conversationRecords: [{ question: 'Q', answer: 'A' }],
    geminiWeb_conversation: { c: 'c_old', r: 'r_old', rc: 'rc_old', turnIndex: 1 },
  }
  const backup = {
    [key]: { revision: 'old-revision' },
    [foreignKey]: { pending: true },
    sessions: [session, { sessionId: 'fresh', conversationRecords: [] }],
  }

  await importDataIntoStorage(storageArea, backup)

  assert.deepEqual(stored[key], currentGuard)
  assert.equal(Object.hasOwn(stored, foreignKey), false)
  assert.deepEqual(stored.sessions[0], { ...session, geminiWeb_conversationUnsafe: true })
  assert.deepEqual(stored.sessions[1], backup.sessions[1])
  assert.equal(Object.hasOwn(session, 'geminiWeb_conversationUnsafe'), false)
})

test('import also invalidates legacy Gemini state after switching to another provider', () => {
  const session = {
    modelName: 'customModel',
    bard_conversationObj: { metadata: ['c_old', 'r_old', 'rc_old'] },
  }
  const { normalizedData } = prepareImportData({ sessions: [session] })
  assert.equal(normalizedData.sessions[0].geminiWeb_conversationUnsafe, true)
})

test('export omits the live continuation ledger without modifying stored data', () => {
  const key = 'geminiWebContinuation:current'
  const data = {
    [key]: { revision: 'new' },
    'localSessionImport:test': { apiKey: 'temporary' },
    sessions: [{ sessionId: 'saved', conversationRecords: [] }],
    themeMode: 'dark',
  }

  assert.deepEqual(prepareExportData(data), { sessions: data.sessions, themeMode: 'dark' })
  assert.equal(Object.hasOwn(data, key), true)
  assert.equal(Object.hasOwn(data, 'localSessionImport:test'), true)
  assert.equal(
    Object.hasOwn(prepareImportData(data).normalizedData, 'localSessionImport:test'),
    false,
  )
})

test('restoring an old backup cannot reopen a superseded remote revision', async () => {
  const values = {}
  const storage = {
    async get(key) {
      return { [key]: values[key] }
    },
    async set(data) {
      Object.assign(values, data)
    },
    async remove(key) {
      delete values[key]
    },
  }
  const guard = createGeminiContinuationGuard(storage, async (value) => value)
  const old = { c: 'same', r: 'r1', rc: 'rc1', turnIndex: 1 }
  const current = { c: 'same', r: 'r2', rc: 'rc2', turnIndex: 2 }
  const first = await guard.begin(old, old)
  await first.complete(old)
  await first.release({ safe: false })
  const legacyBackup = {
    ...values,
    sessions: [{ sessionId: 'saved', geminiWeb_conversation: old }],
  }
  const second = await guard.begin(old, old)
  await second.complete(current)
  await second.release({ safe: false })

  await importDataIntoStorage(storage, legacyBackup)

  assert.equal(values.sessions[0].geminiWeb_conversationUnsafe, true)
  await assert.rejects(guard.begin(old, old), /previous Gemini request/)
  const next = await guard.begin(current, current)
  await next.release({ safe: true })
})

test('reusing a provider preserves stored aliases absent from the backup', async () => {
  const url = 'https://custom.example.com/v1/chat/completions'
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Saved alias',
    providerId: 'old-id',
    active: true,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['protoface'],
    providerSecrets: { protoface: 'builtin-key', 'protoface-2': 'stored-key' },
    customOpenAIProviders: [
      { id: 'protoface-2', legacyProviderIds: ['protoface', 'old-id'], chatCompletionsUrl: url },
    ],
    customApiModes: [mode],
    apiMode: mode,
    sessions: [{ apiMode: mode }],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      { id: 'protoface', legacyProviderIds: ['backup-id'], chatCompletionsUrl: url },
    ],
  })
  const config = await getUserConfig()
  assert.deepEqual(
    new Set(config.customOpenAIProviders[0].legacyProviderIds),
    new Set(['protoface', 'old-id', 'backup-id']),
  )
  for (const session of [
    { apiMode: config.apiMode },
    { apiMode: config.customApiModes.find((value) => value.customName === 'Saved alias') },
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
  ]) {
    const request = resolveOpenAICompatibleRequest(config, session)
    assert.equal(request.requestUrl, url)
    assert.equal(request.apiKey, 'stored-key')
  }
  assert.equal(config.providerSecrets.protoface, 'builtin-key')
})

test('provider-only imports remap custom override sources and preserve builtin sources', async () => {
  const url = 'https://custom.example.com/v1/chat/completions'
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Override',
    providerId: 'override',
    sourceProviderId: 'protoface',
    active: true,
  }
  const builtinMode = {
    groupName: 'protofaceApiModelKeys',
    itemName: 'protoface_deepseek_v4_1_flash',
    sourceProviderId: 'protoface',
    active: true,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['protoface'],
    providerSecrets: {
      protoface: 'builtin-key',
      'protoface-2': 'stored-key',
      override: 'override-key',
    },
    customOpenAIProviders: [
      { id: 'protoface-2', legacyProviderIds: ['protoface'], chatCompletionsUrl: url },
    ],
  })
  const backup = {
    customOpenAIProviders: [
      { id: 'protoface', chatCompletionsUrl: url },
      { id: 'override', sourceProviderId: 'protoface', chatCompletionsUrl: url },
    ],
    customApiModes: [mode, builtinMode],
    apiMode: mode,
    sessions: [{ apiMode: mode }, { apiMode: builtinMode }],
  }
  const snapshot = JSON.stringify(backup)
  await importDataIntoStorage(Browser.storage.local, backup)
  const config = await getUserConfig()
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(
    config.customOpenAIProviders.find((p) => p.id === 'override').sourceProviderId,
    'protoface-2',
  )
  assert.equal(
    config.customApiModes.find((m) => m.customName === 'Override').sourceProviderId,
    'protoface-2',
  )
  assert.equal(config.apiMode.sourceProviderId, 'protoface-2')
  assert.equal(stored.sessions[0].apiMode.sourceProviderId, 'protoface-2')
  assert.equal(stored.sessions[1].apiMode.sourceProviderId, 'protoface')
  const override = config.customOpenAIProviders.find((p) => p.id === 'override')
  const update = buildSelectedModeProviderSecretOverrideUpdate(
    config,
    'override',
    'stored-key',
    override,
    config.customOpenAIProviders,
  )
  assert.equal(update.configUpdate.apiMode.providerId, 'protoface-2')
  assert.equal(update.configUpdate.apiMode.sourceProviderId, undefined)
  assert.equal(config.providerSecrets.protoface, 'builtin-key')
  assert.equal(JSON.stringify(backup), snapshot)
})

test('a conflicting explicit mode URL stays on its own endpoint after raw ID collisions', async () => {
  const url = 'https://mode.example.com/v1/chat/completions'
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Explicit URL',
    providerId: 'Protoface',
    customUrl: url,
    apiKey: 'mode-key',
    active: true,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['protoface'],
    providerSecrets: { protoface: 'builtin-key' },
    customOpenAIProviders: [],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      { id: 'Protoface', chatCompletionsUrl: 'https://one.example.com/v1/chat/completions' },
      { id: 'protoface', chatCompletionsUrl: 'https://two.example.com/v1/chat/completions' },
    ],
    customApiModes: [mode],
    apiMode: mode,
    sessions: [{ apiMode: mode }],
  })
  const config = await getUserConfig()
  for (const session of [
    { apiMode: config.apiMode },
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
  ]) {
    const request = resolveOpenAICompatibleRequest(config, session)
    assert.equal(request.requestUrl, url)
    assert.equal(request.apiKey, 'mode-key')
  }
  assert.equal(config.providerSecrets.protoface, 'builtin-key')
})

test('source remapping requires a unique imported custom provider', async (t) => {
  for (const ids of [
    ['protoface', 'protoface'],
    ['Protoface', 'protoface'],
  ]) {
    await t.test(ids.join(', '), async () => {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['protoface'],
        providerSecrets: { protoface: 'builtin-key' },
        customOpenAIProviders: [],
      })
      const mode = {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'Ambiguous source',
        providerId: 'override',
        sourceProviderId: 'PROTOFACE',
        active: true,
      }
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [
          ...ids.map((id, index) => ({
            id,
            chatCompletionsUrl: `https://provider${index}.example.com/v1/chat/completions`,
          })),
          {
            id: 'override',
            sourceProviderId: 'PROTOFACE',
            chatCompletionsUrl: 'https://override.example.com/v1/chat/completions',
          },
        ],
        customApiModes: [mode],
        apiMode: mode,
        sessions: [{ apiMode: mode }],
      })
      const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
      assert.equal(
        stored.customOpenAIProviders.find((p) => p.id === 'override').sourceProviderId,
        'PROTOFACE',
      )
      assert.equal(stored.customApiModes[0].sourceProviderId, 'PROTOFACE')
      assert.equal(stored.apiMode.sourceProviderId, 'PROTOFACE')
      assert.equal(stored.sessions[0].apiMode.sourceProviderId, 'PROTOFACE')
      assert.equal(stored.providerSecrets.protoface, 'builtin-key')
    })
  }
})

test('retained stored aliases cannot shadow another imported provider binding', async () => {
  const oldUrl = 'https://stored.example.com/v1/chat/completions'
  const newUrl = 'https://imported.example.com/v1/chat/completions'
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Imported separate provider',
    providerId: 'old-id',
    active: true,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['protoface'],
    providerSecrets: { protoface: 'builtin-key', 'protoface-2': 'stored-key' },
    customOpenAIProviders: [
      {
        id: 'protoface-2',
        legacyProviderIds: ['protoface', 'old-id', 'safe-id'],
        chatCompletionsUrl: oldUrl,
      },
    ],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      { id: 'protoface', chatCompletionsUrl: oldUrl },
      { id: 'old-id', chatCompletionsUrl: newUrl },
    ],
    customApiModes: [mode],
    apiMode: mode,
    sessions: [{ apiMode: mode }],
  })
  const config = await getUserConfig()
  assert.deepEqual(
    new Set(config.customOpenAIProviders.find((p) => p.id === 'protoface-2').legacyProviderIds),
    new Set(['protoface', 'safe-id']),
  )
  for (const session of [
    { apiMode: config.apiMode },
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
  ]) {
    const request = resolveOpenAICompatibleRequest(config, session)
    assert.equal(request.requestUrl, newUrl)
    assert.equal(request.apiKey, '')
  }
  const oldRequest = resolveOpenAICompatibleRequest(config, {
    apiMode: { ...mode, providerId: 'safe-id' },
  })
  assert.equal(oldRequest.requestUrl, oldUrl)
  assert.equal(oldRequest.apiKey, 'stored-key')
  assert.equal(config.providerSecrets.protoface, 'builtin-key')
})

test('a single renamed provider cannot replace an explicit mode URL', async (t) => {
  for (const id of ['protoface', 'Protoface']) {
    await t.test(id, async () => {
      const url = 'https://mode.example.com/v1/chat/completions'
      const mode = {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'Explicit URL',
        providerId: id,
        customUrl: url,
        apiKey: 'mode-key',
        active: true,
      }
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        completedBuiltinProviderIdMigrations: ['protoface'],
        providerSecrets: { protoface: 'builtin-key' },
        customOpenAIProviders: [],
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [
          { id, chatCompletionsUrl: 'https://provider.example.com/v1/chat/completions' },
        ],
        customApiModes: [mode],
        apiMode: mode,
        sessions: [{ apiMode: mode }],
      })
      for (let reload = 0; reload < 2; reload += 1) {
        const config = await getUserConfig()
        for (const session of [
          { apiMode: config.apiMode },
          { apiMode: config.customApiModes.find((m) => m.customName === 'Explicit URL') },
          globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0],
        ]) {
          const request = resolveOpenAICompatibleRequest(config, session)
          assert.equal(request.requestUrl, url)
          assert.equal(request.apiKey, 'mode-key')
        }
        assert.equal(config.providerSecrets.protoface, 'builtin-key')
        assert.equal(config.providerSecrets['protoface-2'], '')
      }
    })
  }
})
