import assert from 'node:assert/strict'
import test from 'node:test'
import Browser from 'webextension-polyfill'
import { defaultApiModeIds, defaultConfig, getUserConfig } from '../../../src/config/index.mjs'
import { applyApiModeListEdit } from '../../../src/popup/api-mode-config-utils.mjs'
import {
  importDataIntoStorage,
  prepareImportData,
  prepareExportData,
} from '../../../src/popup/sections/import-data-cleanup.mjs'
import { createGeminiContinuationGuard } from '../../../src/services/apis/gemini-web-continuation.mjs'
import { resolveOpenAICompatibleRequest } from '../../../src/services/apis/provider-registry.mjs'
import {
  getApiModesFromConfig,
  getUniquelySelectedApiModeIndex,
  modelNameToApiMode,
} from '../../../src/utils/model-name-convert.mjs'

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
    ['remove', ['claudeApiKey', 'bingAccessToken', 'modelMode']],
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

  assert.deepEqual(calls, [
    // Check for pending mode keys, without looking up an inherited mapping.
    [
      'get',
      [
        ...Object.keys(defaultConfig),
        'claudeApiKey',
        'customClaudeApiUrl',
        'unresolvedBingProviderSecrets',
      ],
    ],
    ['set', data],
    ['remove', ['bingAccessToken', 'modelMode']],
  ])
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
    async remove(keys) {
      for (const name of keys) delete stored[name]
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

test('prepareImportData collapses imported rows that the retired group remaps to one mode', () => {
  const { normalizedData } = prepareImportData({
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        isCustom: true,
        customName: 'fast',
        active: false,
      },
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFreeSydney',
        isCustom: true,
        customName: 'creative',
        active: true,
      },
    ],
  })

  assert.equal(normalizedData.customApiModes.length, 1)
  assert.equal(normalizedData.customApiModes[0].groupName, 'chatgptWebModelKeys')
  assert.equal(normalizedData.customApiModes[0].itemName, 'chatgptFree35')
  assert.equal(normalizedData.customApiModes[0].active, true)
})

test('prepareImportData keeps imported rows that differ only by endpoint', () => {
  const { normalizedData } = prepareImportData({
    customApiModes: [
      {
        groupName: 'customApiModelKeys',
        itemName: 'custom',
        customName: 'local',
        providerId: 'p1',
        customUrl: 'http://localhost:11434/v1/chat/completions',
      },
      {
        groupName: 'customApiModelKeys',
        itemName: 'custom',
        customName: 'local',
        providerId: 'p1',
        customUrl: 'http://192.168.1.5:11434/v1/chat/completions',
      },
    ],
  })

  assert.equal(normalizedData.customApiModes.length, 2)
})

test('backups cannot export or restore retired Bing credentials and session data', () => {
  const data = {
    bingAccessToken: 'retired',
    modelMode: 'creative',
    sessions: [{ modelName: 'bingFreeSydney-demo', bingWeb_encryptedConversationSignature: 'old' }],
    customApiModes: [null, { groupName: 'bingWebModelKeys', itemName: 'custom', isCustom: true }],
  }
  const { normalizedData } = prepareImportData(data)
  for (const result of [normalizedData, prepareExportData(data)]) {
    assert.equal('bingAccessToken' in result, false)
    assert.equal('modelMode' in result, false)
    assert.equal(result.sessions[0].modelName, 'chatgptFree35')
    assert.equal('bingWeb_encryptedConversationSignature' in result.sessions[0], false)
    assert.equal('thirdPartySignature' in result.sessions[0], false)
  }
  assert.equal(normalizedData.customApiModes[0], null)
  assert.equal(normalizedData.customApiModes[1].itemName, 'chatgptFree35')
  assert.equal(data.sessions[0].modelName, 'bingFreeSydney-demo')
})

test('a successful import retries cleanup of Bing settings left on the device', async () => {
  for (const backup of [{}, { bingAccessToken: crypto.randomUUID(), modelMode: 'balanced' }]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      bingAccessToken: crypto.randomUUID(),
      modelMode: 'fast',
      themeMode: 'dark',
    })
    await importDataIntoStorage(Browser.storage.local, { ...backup, triggerMode: 'manually' })
    assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage(), {
      themeMode: 'dark',
      triggerMode: 'manually',
    })
  }
})

test('retired modes without a provider ID keep their keys only in recovery', async () => {
  const selected = { providerId: '', apiKey: crypto.randomUUID() }
  const listed = { providerId: '', apiKey: crypto.randomUUID() }
  const mode = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  const legacy = {
    apiMode: { ...mode, ...selected },
    customApiModes: [
      { ...mode, ...selected, providerId: ' ' },
      { ...mode, apiKey: listed.apiKey },
      { ...mode, providerId: '', apiKey: ' ' },
    ],
    sessions: [{ apiMode: { ...mode, apiKey: crypto.randomUUID() } }],
  }
  for (const action of ['upgrade', 'import', 'replace']) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(action === 'import' ? {} : legacy)
    if (action === 'import') await importDataIntoStorage(Browser.storage.local, legacy)
    if (action === 'replace')
      await importDataIntoStorage(Browser.storage.local, { customApiModes: [] })
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, {})
    assert.equal(config.unresolvedBingProviderSecrets, undefined)
    if (action !== 'replace') {
      assert.equal(config.apiMode.itemName, 'chatgptFree35')
      assert.equal(config.apiMode.apiKey, '')
    }
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [selected, listed])
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({})
    await importDataIntoStorage(Browser.storage.local, backup)
    await importDataIntoStorage(Browser.storage.local, backup)
    const restored = await Browser.storage.local.get(null)
    assert.deepEqual(restored.unresolvedBingProviderSecrets, [selected, listed])
    assert.deepEqual((await getUserConfig()).providerSecrets, {})
  }
})

test('importing Bing rows keeps provider secrets separate from modes and history', async () => {
  const existing = crypto.randomUUID()
  const backup = crypto.randomUUID()
  const builtin = crypto.randomUUID()
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    active: true,
    customUrl: 'https://example.com',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  for (const complete of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      providerSecrets: { existing },
      apiKey: builtin,
    })
    await importDataIntoStorage(Browser.storage.local, {
      ...(complete ? { providerSecrets: { existing: backup } } : {}),
      activeApiModes: [],
      modelName: 'bingFree4',
      apiMode: retired,
      customApiModes: [
        { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: false },
        { ...retired, providerId: 'existing' },
        { ...retired, providerId: 'openai' },
        retired,
      ],
      sessions: [
        { modelName: 'bingFree4', apiMode: { ...retired, providerId: 'old-session' } },
        { modelName: 'bingFree4' },
      ],
    })
    const config = await getUserConfig()
    assert.equal(config.providerSecrets.existing, complete ? backup : existing)
    assert.equal(config.providerSecrets.openai, builtin)
    assert.equal(Object.hasOwn(config.providerSecrets, 'proxy'), false)
    const { unresolvedBingProviderSecrets } = await Browser.storage.local.get(null)
    assert.ok(
      unresolvedBingProviderSecrets.some(
        (entry) => entry.providerId === 'proxy' && entry.apiKey === retired.apiKey,
      ),
    )
    assert.equal(Object.hasOwn(config.providerSecrets, 'old-session'), false)
    assert.deepEqual(config.customApiModes, [config.apiMode])
    assert.equal(config.apiMode.active, true)
    assert.equal(config.apiMode.apiKey, '')
    assert.equal(config.apiMode.providerId, '')
    assert.equal(config.apiMode.customUrl, '')
    const { sessions } = await Browser.storage.local.get('sessions')
    for (const session of sessions) assert.deepEqual(session.apiMode, config.apiMode)
  }
})

test('a partial restore resolves retained Bing keys against the imported provider map', async () => {
  const saved = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...saved }
  for (const proxy of [crypto.randomUUID(), '', saved.apiKey]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ customApiModes: [retired] })
    await importDataIntoStorage(Browser.storage.local, {
      apiMode: null,
      providerSecrets: { proxy },
    })
    const raw = await Browser.storage.local.get(null)
    const recovery = proxy && proxy !== saved.apiKey ? [saved] : []
    assert.deepEqual(raw.unresolvedBingProviderSecrets ?? [], recovery)
    assert.equal((await getUserConfig()).providerSecrets.proxy, proxy)
    assert.deepEqual(
      prepareExportData(await Browser.storage.local.get(null)).unresolvedBingProviderSecrets ?? [],
      recovery,
    )
  }
})

test('reusing a provider ID on restore cannot attach a retired device key to another endpoint', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const provider = (host) => ({
    id: 'proxy',
    name: 'Proxy',
    chatCompletionsUrl: `https://${host}.example/v1/chat/completions`,
  })
  for (const cleared of [false, true]) {
    for (const backup of [{}, { customApiModes: [], providerSecrets: {} }]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customApiModes: [retired],
        customOpenAIProviders: [provider('old')],
        providerSecrets: cleared ? { proxy: '' } : {},
      })
      await importDataIntoStorage(Browser.storage.local, {
        ...backup,
        customOpenAIProviders: [provider('new')],
      })
      const config = await getUserConfig()
      assert.equal(
        config.customOpenAIProviders[0].chatCompletionsUrl,
        provider('new').chatCompletionsUrl,
      )
      assert.ok(!config.providerSecrets.proxy)
      const exported = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(exported.unresolvedBingProviderSecrets ?? [], cleared ? [] : [key])
    }
  }
})

test('dropping a proxy cannot promote its retained key to the builtin on restore', async () => {
  const customUrl = 'https://proxy.example/chat'
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }
  const builtin = {
    groupName: 'xaiApiModelKeys',
    itemName: 'xaiGrok4_6',
    apiKey: crypto.randomUUID(),
  }
  for (const id of ['xai', 'XAI']) {
    for (const proxyKey of [key.apiKey, crypto.randomUUID()]) {
      for (const keepBuiltin of [false, true]) {
        globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
          customOpenAIProviders: [{ id, chatCompletionsUrl: customUrl }],
          providerSecrets: { xai: proxyKey },
          customApiModes: [retired],
        })
        await importDataIntoStorage(Browser.storage.local, {
          customOpenAIProviders: [],
          customApiModes: keepBuiltin ? [builtin] : [],
        })
        const expected = keepBuiltin ? builtin.apiKey : ''
        for (let read = 0; read < 2; read++) {
          const config = await getUserConfig()
          assert.deepEqual(config.providerSecrets, expected ? { xai: expected } : {})
          assert.equal(config.xaiApiKey, expected)
          assert.equal(
            resolveOpenAICompatibleRequest(config, { apiMode: { ...builtin, apiKey: '' } }).apiKey,
            expected,
          )
          const backup = prepareExportData(await Browser.storage.local.get(null))
          assert.deepEqual(
            backup.unresolvedBingProviderSecrets,
            proxyKey === key.apiKey ? [key] : [key, { providerId: 'xai', apiKey: proxyKey }],
          )
        }
      }
    }
  }
})

test('retiring a pending row keeps the existing owner of a shared provider key', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const customUrl = 'https://device.example/chat'
  const proxy = { id: key.providerId, chatCompletionsUrl: customUrl }
  const live = crypto.randomUUID()
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    customOpenAIProviders: [proxy],
    providerSecrets: { proxy: live },
    customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [proxy, { ...proxy, chatCompletionsUrl: 'https://other.example/chat' }],
  })
  const config = await getUserConfig()
  assert.equal(config.providerSecrets.proxy, live)
  assert.deepEqual(
    prepareExportData(await Browser.storage.local.get(null)).unresolvedBingProviderSecrets,
    [key],
  )
})

test('a new alias keeps the same key at the original ID and chat URL only', async () => {
  const customUrl = 'https://device.example/chat'
  const other = 'https://backup.example/chat'
  const proxy = { id: 'Proxy', chatCompletionsUrl: customUrl }
  const key = { providerId: 'Proxy', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }
  for (const live of [key.apiKey, crypto.randomUUID()]) {
    for (const [id, changed] of [
      ['proxy', false],
      ['Proxy', false],
      ['PROXY', false],
      ['proxy', true],
      ['PROXY', true],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [proxy],
        providerSecrets: { Proxy: live, proxy: live },
        customApiModes: [retired],
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [
          { ...proxy, chatCompletionsUrl: changed ? other : customUrl },
          { id, chatCompletionsUrl: changed ? customUrl : other },
        ],
      })
      const config = await getUserConfig()
      assert.deepEqual(config.providerSecrets, changed ? {} : { proxy: live })
      if (!changed) {
        const request = resolveOpenAICompatibleRequest(config, {
          apiMode: {
            groupName: 'customApiModelKeys',
            itemName: 'customModel',
            isCustom: true,
            providerId: 'proxy',
            customUrl,
          },
        })
        assert.equal(request.requestUrl, customUrl)
        assert.equal(request.apiKey, live)
      }
      const expected = changed || live !== key.apiKey ? [key] : []
      if (changed && live !== key.apiKey) expected.push({ providerId: 'proxy', apiKey: live })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], expected)
    }
  }
})

test('a conflicting alias cannot erase the live key at an unchanged URL', async () => {
  const customUrl = 'https://device.example/chat'
  const proxy = { id: 'Proxy', chatCompletionsUrl: customUrl }
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const live = crypto.randomUUID()
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    customOpenAIProviders: [proxy],
    providerSecrets: { Proxy: key.apiKey, proxy: live },
    customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [
      proxy,
      { id: 'PROXY', chatCompletionsUrl: 'https://other.example/chat' },
    ],
  })
  for (let read = 0; read < 2; read++) {
    assert.deepEqual((await getUserConfig()).providerSecrets, {})
  }
  const backup = prepareExportData(await Browser.storage.local.get(null))
  assert.deepEqual(backup.unresolvedBingProviderSecrets, [
    key,
    { providerId: 'proxy', apiKey: live },
  ])
})

test('an overwritten copy of a live key cannot authorize a different endpoint', async () => {
  const customUrl = 'https://device.example/chat'
  const proxy = { id: 'Proxy', chatCompletionsUrl: customUrl }
  const other = { id: 'PROXY', chatCompletionsUrl: 'https://other.example/chat' }
  const key = { providerId: 'Proxy', apiKey: crypto.randomUUID() }
  const live = crypto.randomUUID()
  for (const [providers, expected] of [
    [[{ ...proxy, chatCompletionsUrl: 'https://backup.example/chat' }], {}],
    [[{ ...other, id: 'proxy' }, proxy], { 'proxy-2': live }],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [proxy, other],
      providerSecrets: { Proxy: live, proxy: live },
      apiMode: { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key },
    })
    await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: providers })
    for (let read = 0; read < 2; read++) {
      assert.deepEqual((await getUserConfig()).providerSecrets, expected)
    }
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(
      backup.unresolvedBingProviderSecrets,
      providers.length === 1 ? [key, { providerId: 'Proxy', apiKey: live }] : [key],
    )
  }
})

test('a shared key stays with each unchanged provider on a partial restore', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const customUrl = 'https://device.example/chat'
  const first = { id: 'xai', chatCompletionsUrl: customUrl }
  const second = { id: 'xai', chatCompletionsUrl: 'https://second.example/chat' }
  const changed = { id: 'xai', chatCompletionsUrl: 'https://backup.example/chat' }
  for (const [providers, expected] of [
    [[first, second], { 'xai-2': key.apiKey, 'xai-3': key.apiKey }],
    [[changed, second], { 'xai-3': key.apiKey }],
    [[first, changed], { 'xai-2': key.apiKey }],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [first, second],
      providerSecrets: { xai: key.apiKey },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: providers })
    for (let read = 0; read < 2; read++) {
      assert.deepEqual((await getUserConfig()).providerSecrets, expected)
    }
  }
})

test('a normalized alias can still belong to a second live provider', async () => {
  const first = { id: 'xai', chatCompletionsUrl: 'https://first.example/chat' }
  const second = { id: 'XAI-2', chatCompletionsUrl: 'https://second.example/chat' }
  const apiKey = crypto.randomUUID()
  for (const chatCompletionsUrl of [second.chatCompletionsUrl, 'https://other.example/chat']) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [first, second],
      providerSecrets: { xai: apiKey, 'XAI-2': apiKey, 'xai-2': apiKey },
      customApiModes: [
        {
          groupName: 'bingWebModelKeys',
          itemName: 'bingFree4',
          providerId: first.id,
          customUrl: first.chatCompletionsUrl,
          apiKey,
        },
      ],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [first, { id: 'xai-2', chatCompletionsUrl }],
    })
    const config = await getUserConfig()
    assert.equal(config.providerSecrets['xai-2'], apiKey)
    const request = resolveOpenAICompatibleRequest(config, {
      apiMode: {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        providerId: 'xai-2-2',
        customUrl: chatCompletionsUrl,
      },
    })
    assert.equal(request.requestUrl, chatCompletionsUrl)
    assert.equal(request.apiKey, chatCompletionsUrl === second.chatCompletionsUrl ? apiKey : '')
  }
})

test('an ambiguous retired row cannot release shared proxy keys to a new provider', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const live = crypto.randomUUID()
  const proxy = (id, host) => ({ id, chatCompletionsUrl: `https://${host}.example/chat` })
  for (const id of ['xai', 'XAI']) {
    for (const providers of [[], [proxy(id, 'backup')]]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [proxy(id, 'first'), proxy(id, 'second')],
        providerSecrets: { [id]: live },
        customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
      })
      await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: providers })
      const config = await getUserConfig()
      assert.deepEqual(config.providerSecrets, {})
      assert.equal(config.xaiApiKey, '')
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets, [
        key,
        { providerId: id, apiKey: live },
      ])
    }
  }
})

test('an existing key follows its original provider when only a numeric suffix changes', async () => {
  const first = { id: 'xai', chatCompletionsUrl: 'https://first.example/chat' }
  const other = { id: 'xai-2', chatCompletionsUrl: 'https://other.example/chat' }
  const proxy = { ...first, id: 'proxy' }
  const second = { ...other, id: 'proxy' }
  for (const [providerId, before, after, target] of [
    ['xai', [first], [other, first], 'xai-3'],
    ['proxy', [proxy, second], [second], 'proxy'],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    const live = crypto.randomUUID()
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: before,
      providerSecrets: { [providerId]: live },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: after })
    assert.deepEqual((await getUserConfig()).providerSecrets, { [target]: live })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a second rename cannot copy a pending provider key to another URL', async () => {
  const original = { id: 'xai', chatCompletionsUrl: 'https://device.example/chat' }
  const next = { id: 'xai-2', chatCompletionsUrl: 'https://backup.example/chat' }
  const live = crypto.randomUUID()
  const key = { providerId: original.id, apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  for (const [providers, id] of [
    [[original, next], 'xai-2'],
    [[next, original], 'xai-3'],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [original],
      providerSecrets: { xai: live },
      customApiModes: [retired],
    })
    await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: providers })
    const stored = await Browser.storage.local.get(null)
    assert.deepEqual(stored.providerSecrets, { [id]: live })
    assert.deepEqual(stored.unresolvedBingProviderSecrets, [key])
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, { [id]: live })
    assert.equal(config.unresolvedBingProviderSecrets, undefined)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a new endpoint cannot inherit a pending or live key through an unused spelling', async () => {
  const live = crypto.randomUUID()
  const other = crypto.randomUUID()
  const apiKey = crypto.randomUUID()
  for (const [providerId, alias, target, retiredId = providerId, slot = providerId] of [
    ['xai', 'XAI', 'xai-3'],
    ['xai', 'XAI-2', 'xai-2-2'],
    ['xai', 'XAI', 'xai-3', 'xai-2'],
    ['xai', 'XAI', 'xai-3', 'xai-2', 'xai-2'],
    ['proxy', 'Proxy', 'proxy-2'],
    ['proxy', 'OLD', 'old'],
  ]) {
    const key = { providerId: retiredId, apiKey }
    const original = { id: providerId, chatCompletionsUrl: 'https://device.example/chat' }
    if (alias === 'OLD') original.legacyProviderIds = ['old']
    const next = { id: alias, chatCompletionsUrl: 'https://backup.example/chat' }
    for (const value of [live, apiKey, other]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [original],
        providerSecrets: { [slot]: live, [alias]: value },
        customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [original, next],
      })
      const config = await getUserConfig()
      assert.equal(config.providerSecrets[providerId === 'xai' ? 'xai-2' : 'proxy'], live)
      assert.equal(config.providerSecrets[target], value === other ? other : undefined)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
    }
  }
})

test('a displaced key cannot be replaced by a different spelling of the old provider', async () => {
  const customUrl = 'https://device.example/chat'
  const next = 'https://backup.example/chat'
  const live = crypto.randomUUID()
  const apiKey = crypto.randomUUID()
  for (const [providerId, raw, target] of [
    ['proxy', 'Proxy', 'Proxy'],
    ['proxy', 'Proxy', null],
    ['xai', 'XAI', 'XAI'],
    ['xai', 'XAI', 'xai'],
  ]) {
    const key = { providerId, apiKey }
    const builtin = providerId === 'xai'
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [{ id: raw, chatCompletionsUrl: customUrl }],
      providerSecrets: { [raw]: apiKey, [providerId]: live },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: target ? [{ id: target, chatCompletionsUrl: next }] : [],
    })
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, builtin ? { xai: live } : {})
    if (builtin) assert.equal(config.xaiApiKey, live)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(
      backup.unresolvedBingProviderSecrets,
      builtin ? [key] : [key, { providerId, apiKey: live }],
    )
  }
})

test('a builtin clear cannot erase a live proxy key displaced on restore', async () => {
  for (const id of ['xai', 'openai']) {
    const raw = id.toUpperCase()
    const apiKey = crypto.randomUUID()
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [{ id: raw, chatCompletionsUrl: 'https://proxy.example/chat' }],
      providerSecrets: { [raw]: apiKey, [id]: '' },
      customApiModes: [
        { groupName: 'bingWebModelKeys', itemName: 'bingFree4', providerId: id, apiKey },
      ],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [],
      customApiModes: [],
    })
    assert.deepEqual((await getUserConfig()).providerSecrets, { [id]: '' })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [{ providerId: raw, apiKey }])
  }
})

test('a restored builtin mode cannot inherit the key of a removed proxy', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const proxyKey = crypto.randomUUID()
  const live = { groupName: 'xaiApiModelKeys', itemName: 'xaiGrok4_6', apiKey: crypto.randomUUID() }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    customOpenAIProviders: [{ id: 'xai', chatCompletionsUrl: 'https://proxy.example/chat' }],
    providerSecrets: { xai: proxyKey },
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        customUrl: 'https://api.x.ai/v1/chat/completions',
        ...key,
      },
    ],
  })
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [],
    customApiModes: [live],
  })
  const config = await getUserConfig()
  assert.deepEqual(config.providerSecrets, { xai: live.apiKey })
  assert.equal(config.xaiApiKey, live.apiKey)
  const backup = prepareExportData(await Browser.storage.local.get(null))
  assert.deepEqual(backup.unresolvedBingProviderSecrets, [
    key,
    { providerId: 'xai', apiKey: proxyKey },
  ])
})

test('a provider created by a mode keeps its live key after an ID collision', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const live = crypto.randomUUID()
  const original = { id: key.providerId, chatCompletionsUrl: 'https://device.example/chat' }
  const other = { id: 'Proxy', chatCompletionsUrl: 'https://other.example/chat' }
  const custom = { groupName: 'customApiModelKeys', itemName: 'customModel', isCustom: true }
  for (const [providers, id] of [
    [[original, other], 'proxy'],
    [[other, original], 'proxy-2'],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      providerSecrets: { proxy: live },
      customApiModes: [
        { ...custom, customName: 'Proxy', customUrl: original.chatCompletionsUrl },
        { ...custom, customName: 'Current', providerId: key.providerId },
        { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key },
      ],
    })
    await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: providers })
    const config = await getUserConfig()
    const apiMode = config.customApiModes.find((item) => item.customName === 'Current')
    const request = resolveOpenAICompatibleRequest(config, { apiMode })
    assert.equal(request.requestUrl, original.chatCompletionsUrl)
    assert.equal(request.apiKey, live)
    assert.deepEqual(config.providerSecrets, { [id]: live })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a mode-only restore checks providers created from legacy custom URLs', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const mode = (customUrl) => ({
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Proxy',
    customUrl,
    active: true,
  })
  const original = 'https://device.example/chat'
  for (const endpoint of [original, 'https://backup.example/chat']) {
    for (const selection of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        activeApiModes: [],
        customApiModes: selection ? [retired] : [mode(original), retired],
        apiMode: selection ? mode(original) : null,
      })
      await importDataIntoStorage(
        Browser.storage.local,
        selection ? { apiMode: mode(endpoint) } : { customApiModes: [mode(endpoint)] },
      )
      const config = await getUserConfig()
      const apiMode = selection
        ? config.apiMode
        : config.customApiModes.find((row) => row.customName === 'Proxy')
      const request = resolveOpenAICompatibleRequest(config, { apiMode })
      assert.equal(request.requestUrl, endpoint)
      assert.equal(request.providerId, key.providerId)
      assert.equal(request.apiKey, endpoint === original ? key.apiKey : '')
      const exported = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        exported.unresolvedBingProviderSecrets ?? [],
        endpoint === original ? [] : [key],
      )
    }
  }
})

test('a builtin URL does not override a clear under the normalized builtin ID', async () => {
  const profile = {
    providerSecrets: { openai: '' },
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        providerId: 'OpenAI',
        customUrl: 'https://api.openai.com/v1/chat/completions',
        apiKey: crypto.randomUUID(),
      },
    ],
  }
  for (const restore of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : profile)
    if (restore) await importDataIntoStorage(Browser.storage.local, profile)
    assert.deepEqual((await getUserConfig()).providerSecrets, { openai: '' })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], [])
  }
})

test('a slash in a chat query value distinguishes providers during restore', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const url = 'https://proxy.example/chat?route=a'
  const proxy = { id: key.providerId, chatCompletionsUrl: url }
  for (const endpoint of [url, url + '/']) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [proxy],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ ...proxy, chatCompletionsUrl: endpoint }],
    })
    const config = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(config, {
      apiMode: { groupName: 'customApiModelKeys', itemName: 'customModel', providerId: proxy.id },
    })
    assert.equal(request.requestUrl, endpoint)
    assert.equal(request.apiKey, endpoint === url ? key.apiKey : '')
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], endpoint === url ? [] : [key])
  }
})

test('a registry-only restore keeps a shared key at the same provider in either order', async () => {
  const proxy = { id: 'proxy', chatCompletionsUrl: 'https://proxy.example/v1/chat/completions' }
  const other = { id: 'other', chatCompletionsUrl: 'https://other.example/v1/chat/completions' }
  for (const [providerId, groupName, itemName] of [
    ['proxy', 'customApiModelKeys', 'customModel'],
    ['openai', 'chatgptApiModelKeys', 'chatgptApi4oMini'],
  ]) {
    const apiKey = crypto.randomUUID()
    const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', providerId, apiKey }
    const live = {
      ...modelNameToApiMode(itemName),
      groupName,
      itemName,
      ...(providerId === 'proxy' ? { providerId, customName: 'Live', isCustom: true } : {}),
      active: true,
    }
    for (const readFirst of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [proxy],
        activeApiModes: [],
        customApiModes: [retired, live],
      })
      if (readFirst) await getUserConfig()
      await importDataIntoStorage(Browser.storage.local, { customOpenAIProviders: [other, proxy] })
      const config = await getUserConfig()
      const apiMode = config.customApiModes.find((mode) => mode.itemName === itemName)
      assert.ok(apiMode)
      const request = resolveOpenAICompatibleRequest(config, { apiMode })
      assert.equal(request.providerId, providerId)
      assert.equal(request.apiKey, apiKey)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], [])
    }
  }
})

test('a registry restore requires an unchanged owner before reusing a device key', async () => {
  const proxy = { id: 'proxy', chatCompletionsUrl: 'https://proxy.example/v1/chat/completions' }
  for (const [providerId, previous, incoming] of [
    ['proxy', [], {}],
    ['proxy', [proxy], { providerSecrets: {} }],
    ['proxy', [{ ...proxy, enabled: false }], {}],
    ['proxy', [{ ...proxy, id: 'Proxy' }], {}],
    ['proxy', [proxy, { ...proxy, id: 'Proxy' }], {}],
    ['openai', [], { customOpenAiApiUrl: 'https://other.example' }],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: previous,
      customApiModes: [
        {
          groupName: 'bingWebModelKeys',
          itemName: 'bingFree4',
          customUrl: proxy.chatCompletionsUrl,
          ...key,
        },
      ],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [proxy],
      ...incoming,
    })
    assert.ok(!Object.values((await getUserConfig()).providerSecrets).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a backup can supply a retired key to a provider created from its own mode', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Proxy',
    customUrl: 'https://proxy.example/chat?route=1',
    isCustom: true,
  }
  const proxy = { id: key.providerId, chatCompletionsUrl: mode.customUrl }
  for (const data of [
    { customApiModes: [mode, retired] },
    { customApiModes: [mode, retired], ollamaEndpoint: 'https://ollama.example' },
    { customApiModes: [mode], apiMode: retired },
    { customApiModes: [retired], apiMode: mode },
  ]) {
    for (const [previous, expected] of [
      [null, key.apiKey],
      [[], key.apiKey],
      [[proxy], key.apiKey],
      [[{ ...proxy, chatCompletionsUrl: 'https://proxy.example/chat?route=2' }], ''],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(
        structuredClone(previous ? { customOpenAIProviders: previous } : data),
      )
      for (let read = 0; read < 2; read++) {
        if (previous || read)
          await importDataIntoStorage(Browser.storage.local, structuredClone(data))
        const config = await getUserConfig()
        const apiMode =
          data.apiMode === mode
            ? config.apiMode
            : config.customApiModes.find((item) => item.customName === mode.customName)
        const request = resolveOpenAICompatibleRequest(config, { apiMode })
        assert.equal(request.requestUrl, mode.customUrl)
        if (expected) assert.equal(request.providerId, key.providerId)
        assert.equal(request.apiKey, expected)
        assert.deepEqual(config.providerSecrets, expected ? { proxy: expected } : {})
      }
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], expected ? [] : [key])
    }
  }
})

test('a repeated restore keeps the provider assigned to each URL-only mode', async () => {
  const apiKey = crypto.randomUUID()
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customUrl: 'https://proxy.example/chat',
    isCustom: true,
  }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey,
  }
  for (const keyed of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({})
    const customApiModes = [
      { ...mode, customName: 'Proxy', apiKey: keyed ? apiKey : '' },
      { ...mode, customName: keyed ? 'Proxy!' : 'Second' },
      retired,
    ]
    for (let i = 0; i < 2; i++) {
      await importDataIntoStorage(Browser.storage.local, structuredClone({ customApiModes }))
      const config = await getUserConfig()
      const second = config.customApiModes.find(
        (row) => row.customName === customApiModes[1].customName,
      )
      const request = resolveOpenAICompatibleRequest(config, { apiMode: second })
      assert.equal(request.providerId, keyed ? 'proxy-2' : 'proxy')
      assert.equal(request.apiKey, keyed ? '' : apiKey)
    }
  }
})

test('a repeated restore cannot choose a key for identical modes with different providers', async () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Proxy',
    customUrl: 'https://proxy.example/chat',
    isCustom: true,
  }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  const customApiModes = [
    { ...mode, active: true },
    { ...mode, customName: 'Other', apiKey: retired.apiKey },
    { ...mode, active: false },
    retired,
    { ...retired, providerId: 'proxy-2', apiKey: crypto.randomUUID() },
  ]
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({})
  for (const expected of [retired.apiKey, '']) {
    await importDataIntoStorage(Browser.storage.local, structuredClone({ customApiModes }))
    const config = await getUserConfig()
    const apiMode = config.customApiModes.find((row) => row.active && row.customName === 'Proxy')
    assert.ok(apiMode)
    assert.equal(resolveOpenAICompatibleRequest(config, { apiMode }).apiKey, expected)
  }
})

test('a mode-only backup cannot assign a retired key to a device-only endpoint', async () => {
  const host = 'https://device.example'
  const url = host + '/v1/chat/completions'
  const proxy = { id: 'proxy', chatCompletionsUrl: url }
  const custom = { groupName: 'customApiModelKeys', itemName: 'customModel', isCustom: true }
  for (const [providerId, registry, mode] of [
    ['proxy', { customOpenAIProviders: [proxy] }, { ...custom, providerId: 'proxy' }],
    ['legacy-custom-default', { customModelApiUrl: url }, custom],
    [
      'openai',
      { customOpenAiApiUrl: host },
      { groupName: 'chatgptApiModelKeys', itemName: 'chatgptApi4oMini' },
    ],
    [
      'ollama',
      { ollamaEndpoint: host },
      { groupName: 'ollamaApiModelKeys', itemName: 'ollamaModel' },
    ],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
    for (const [row, supplied, expected] of [
      [retired, {}, ''],
      [{ ...retired, customUrl: url }, {}, key.apiKey],
      [retired, registry, key.apiKey],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(structuredClone(registry))
      await importDataIntoStorage(Browser.storage.local, {
        ...supplied,
        customApiModes: [row, mode],
        apiMode: mode,
      })
      for (let read = 0; read < 2; read++) {
        const config = await getUserConfig()
        const request = resolveOpenAICompatibleRequest(config, { apiMode: config.apiMode })
        assert.equal(request.requestUrl, url)
        assert.equal(request.apiKey, expected)
      }
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], expected ? [] : [key])
    }
  }
})

test('a partial backup of the same pending key adds no redundant recovery entry', async () => {
  const providerId = 'proxy'
  const proxy = { id: providerId, chatCompletionsUrl: 'https://device.example/chat' }
  const prior = { providerId, apiKey: crypto.randomUUID() }
  const key = { providerId, apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const confirmed = { ...retired, itemName: 'bingFreeSydney', customUrl: proxy.chatCompletionsUrl }
  const other = { ...retired, apiKey: crypto.randomUUID() }
  for (const customApiModes of [[retired], [other], [retired, confirmed], [confirmed, retired]]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [proxy],
      customApiModes: [retired],
      unresolvedBingProviderSecrets: [prior],
    })
    for (let attempt = 0; attempt < 2; attempt++) {
      await importDataIntoStorage(Browser.storage.local, { customApiModes })
      assert.deepEqual((await getUserConfig()).providerSecrets, { proxy: key.apiKey })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets,
        customApiModes.includes(other) ? [prior, { providerId, apiKey: other.apiKey }] : [prior],
      )
    }
  }
})

test('a retired alias adds no duplicate recovery entry when the original key stays live', async () => {
  const customUrl = 'https://device.example/chat'
  for (const [id, alias] of [
    ['proxy', 'Proxy'],
    ['xai-2', 'xai'],
  ]) {
    const provider = { id, chatCompletionsUrl: customUrl }
    if (id === 'xai-2') provider.legacyProviderIds = [alias]
    const prior = { providerId: alias, apiKey: crypto.randomUUID() }
    const live = {
      groupName: 'bingWebModelKeys',
      itemName: 'bingFreeSydney',
      providerId: id,
      customUrl,
      apiKey: crypto.randomUUID(),
    }
    const old = { ...live, itemName: 'bingFree4', providerId: alias }
    for (const customApiModes of [[old, live], [live, old], [live]]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [provider],
        customApiModes,
        unresolvedBingProviderSecrets: [prior],
      })
      if (customApiModes.length === 1)
        await importDataIntoStorage(Browser.storage.local, { customApiModes: [old] })
      assert.deepEqual((await getUserConfig()).providerSecrets, { [id]: live.apiKey })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets, [prior])
    }
  }
})

test('replacing a built-in endpoint and mode list cannot reuse a pending device key', async () => {
  for (const [providerId, urlKey] of [
    ['openai', 'customOpenAiApiUrl'],
    ['ollama', 'ollamaEndpoint'],
    ['legacy-custom-default', 'customModelApiUrl'],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, {
      [urlKey]: 'https://other.example',
      customApiModes: [],
    })
    assert.ok(!Object.values((await getUserConfig()).providerSecrets).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('an unregistered Bing key stays in recovery when the ID is later reused', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    customUrl: 'https://original.example/chat',
    ...key,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ customApiModes: [retired] })
  assert.equal((await getUserConfig()).providerSecrets.proxy, undefined)
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://new.example/chat' }],
  })
  assert.equal((await getUserConfig()).providerSecrets.proxy, undefined)
  const backup = prepareExportData(await Browser.storage.local.get(null))
  assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
})

test('a built-in key shared with a pending Bing mode stays at its original endpoint', async () => {
  const original = 'https://original.example'
  const changed = 'https://replacement.example'
  const key = { providerId: 'openai', apiKey: crypto.randomUUID() }
  const replacement = crypto.randomUUID()
  const live = { providerSecrets: { openai: key.apiKey } }
  const legacy = { apiKey: key.apiKey }
  const alias = {
    id: 'openai-2',
    legacyProviderIds: ['openai'],
    chatCompletionsUrl: 'https://alias.example/chat',
  }
  for (const [customOpenAiApiUrl, stored, incoming, expected] of [
    [original, live, {}, key.apiKey],
    [original, legacy, {}, key.apiKey],
    [original, { ...live, ...legacy }, {}, key.apiKey],
    [changed, live, {}, ''],
    [changed, legacy, {}, ''],
    [changed, { ...live, ...legacy }, {}, ''],
    [changed, legacy, { providerSecrets: {} }, ''],
    [changed, live, { apiKey: replacement }, replacement],
    [changed, live, legacy, key.apiKey],
    [changed, { ...live, customOpenAIProviders: [alias] }, {}, ''],
    [
      original,
      { ...live, customOpenAIProviders: [alias] },
      { customOpenAIProviders: [] },
      key.apiKey,
    ],
  ]) {
    const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
    if (stored.customOpenAIProviders) retired.customUrl = alias.chatCompletionsUrl
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAiApiUrl: original,
      ...stored,
      customApiModes: [retired],
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAiApiUrl,
      customApiModes: [],
      ...incoming,
    })
    const config = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(config, { modelName: 'chatgptApi4oMini' })
    assert.equal(request.requestUrl, customOpenAiApiUrl + '/v1/chat/completions')
    assert.equal(request.apiKey, expected)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.equal(backup.apiKey ?? '', expected)
    assert.deepEqual(
      backup.unresolvedBingProviderSecrets ?? [],
      expected === key.apiKey ? [] : [key],
    )
  }
})

test('changing a built-in URL skips inherited fallback keys but accepts imported modes', async () => {
  const apiKey = crypto.randomUUID()
  const other = crypto.randomUUID()
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'openai',
    apiKey,
  }
  const mode = { groupName: 'chatgptApiModelKeys', itemName: 'chatgptApi4oMini', apiKey }
  const custom = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    providerId: 'openai',
    apiKey,
  }
  for (const [stored, incoming, expected, recovery = [apiKey]] of [
    [{ providerSecrets: { openai: '' }, customApiModes: [retired, mode] }, {}, '', []],
    [{ customApiModes: [retired, custom] }, {}, ''],
    [{ apiMode: custom }, {}, ''],
    [{}, { customApiModes: [{ ...custom, apiKey: other }] }, other],
    [{}, { apiMode: { ...custom, apiKey: other } }, other],
    [
      { providerSecrets: {}, customApiModes: [retired, { ...mode, apiKey: other }] },
      {},
      '',
      [other, apiKey],
    ],
    [{ customApiModes: [retired, mode] }, {}, ''],
    [{ apiMode: mode }, {}, ''],
    [{ apiKey: other }, { customApiModes: [] }, ''],
    [{}, { customApiModes: [{ ...mode, apiKey: other }] }, other],
    [{}, { apiMode: { ...mode, apiKey: other } }, other],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAiApiUrl: 'https://original.example',
      providerSecrets: { openai: apiKey },
      customApiModes: [retired],
      ...stored,
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAiApiUrl: 'https://replacement.example',
      ...incoming,
    })
    const config = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(config, { modelName: mode.itemName })
    assert.equal(request.apiKey, expected)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.equal(backup.apiKey ?? '', expected)
    assert.deepEqual(
      backup.unresolvedBingProviderSecrets ?? [],
      recovery.map((key) => ({ providerId: 'openai', apiKey: key })),
    )
  }
})

test('a changed custom address cannot fall back to a saved conversation key', async () => {
  const providerId = 'legacy-custom-default'
  const apiKey = crypto.randomUUID()
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Proxy',
    providerId,
    apiKey,
  }
  const customModelApiUrl = 'https://new.example/chat'
  const sessionKey = crypto.randomUUID()
  const session = { sessionId: 'old', apiMode: { ...mode, apiKey: sessionKey } }
  const fallback = resolveOpenAICompatibleRequest(
    { customModelApiUrl, customApiModes: [], providerSecrets: {} },
    session,
  )
  assert.equal(fallback.apiKey, sessionKey)
  for (const modes of [{}, { customApiModes: [] }]) {
    for (const replacement of ['', crypto.randomUUID()]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customModelApiUrl: 'https://old.example/chat',
        providerSecrets: { [providerId]: apiKey },
        customApiModes: [
          mode,
          { groupName: 'bingWebModelKeys', itemName: 'bingFree4', providerId, apiKey },
        ],
        sessions: [session],
      })
      await importDataIntoStorage(Browser.storage.local, {
        ...modes,
        customModelApiUrl,
        ...(replacement && { customApiKey: replacement }),
      })
      const config = await getUserConfig()
      const { sessions } = await Browser.storage.local.get('sessions')
      const request = resolveOpenAICompatibleRequest(config, sessions[0])
      assert.equal(request.requestUrl, customModelApiUrl)
      assert.equal(request.apiKey, replacement)
      assert.equal(config.providerSecrets[providerId], replacement)
    }
  }
})

test('clearing a restored endpoint preserves a different device key in either order', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const device = { id: 'proxy', chatCompletionsUrl: 'https://device.example/v1' }
  const restored = { id: 'proxy', chatCompletionsUrl: 'https://backup.example/v1' }
  for (const readFirst of [false, true]) {
    for (const [cleared, customUrl, target, keep] of [
      [false, '', restored, true],
      [true, '', restored, false],
      [false, '', device, false],
      [false, restored.chatCompletionsUrl, restored, false],
      [false, restored.chatCompletionsUrl, device, false],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [device],
        providerSecrets: { proxy: cleared ? '' : crypto.randomUUID() },
        customApiModes: [
          { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key },
        ],
      })
      if (readFirst) await getUserConfig()
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [target],
        providerSecrets: { proxy: '' },
        customApiModes: [],
      })
      assert.deepEqual((await getUserConfig()).providerSecrets, { proxy: '' })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      // An earlier upgrade may have already archived the alternate key.
      const archived = readFirst && !cleared
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep || archived ? [key] : [])
    }
  }
})

test('an imported legacy field or live mode takes precedence over a replaced Bing key', async () => {
  const saved = { providerId: 'openai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...saved }
  const apiKey = crypto.randomUUID()
  const live = { ...modelNameToApiMode('chatgptApi4oMini'), apiKey }
  for (const backup of [
    { customApiModes: [], apiKey },
    { customApiModes: [live] },
    { apiMode: live },
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ apiMode: retired, customApiModes: [retired] })
    await importDataIntoStorage(Browser.storage.local, backup)
    const raw = await Browser.storage.local.get(null)
    assert.equal(raw.providerSecrets.openai, apiKey)
    assert.deepEqual(raw.unresolvedBingProviderSecrets, [saved])
    const config = await getUserConfig()
    assert.equal(config.apiKey, apiKey)
    assert.equal(config.providerSecrets.openai, apiKey)
  }
})

test('a retired key stays recoverable when the live key replaces its legacy copy', async () => {
  const old = crypto.randomUUID()
  for (const [providerId, incoming] of [
    ['OpenAI', true],
    ['openai', false],
  ]) {
    const key = { providerId, apiKey: old }
    const retired = {
      apiKey: old,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    }
    for (const openai of [crypto.randomUUID(), old, '']) {
      const live = { providerSecrets: { openai } }
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(
        incoming ? live : { ...retired, providerSecrets: { openai: old } },
      )
      await importDataIntoStorage(Browser.storage.local, incoming ? retired : live)
      const config = await getUserConfig()
      assert.equal(config.apiKey, openai)
      assert.deepEqual(config.providerSecrets, live.providerSecrets)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets ?? [],
        openai && openai !== old ? [key] : [],
      )
    }
  }
})

test('a restored proxy cannot inherit an overwritten builtin key from a retired row', async () => {
  const current = crypto.randomUUID()
  const old = crypto.randomUUID()
  const custom = crypto.randomUUID()
  const builtin = { groupName: 'xaiApiModelKeys', itemName: 'xaiGrok4_6', apiKey: old }
  const ungrouped = { itemName: builtin.itemName, apiKey: old }
  const chatCompletionsUrl = 'https://proxy.example/v1/chat/completions'
  for (const { device = {}, backup = {}, modes = [], apiKey = old } of [
    { backup: { xaiApiKey: ` ${old} ` } },
    { device: { xaiApiKey: old } },
    { device: { providerSecrets: { xai: old } }, backup: { providerSecrets: { xai: current } } },
    { modes: [builtin] },
    { backup: { apiMode: builtin } },
    { backup: { modelName: builtin.itemName, apiMode: ungrouped } },
    { modes: [ungrouped] },
    { modes: [{ ...ungrouped, providerId: 'XAI' }] },
    { device: { customApiModes: [builtin] } },
    { modes: [builtin], apiKey: custom },
    { apiKey: custom },
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
      customOpenAIProviders: [],
      providerSecrets: { xai: current },
      xaiApiKey: current,
      ...device,
    })
    const key = { providerId: 'xai', apiKey }
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: 'xai', name: 'Proxy', chatCompletionsUrl }],
      customApiModes: [
        {
          groupName: 'bingWebModelKeys',
          itemName: 'bingFree4',
          customUrl: chatCompletionsUrl + '/',
          ...key,
        },
        ...modes,
      ],
      ...backup,
    })
    const config = await getUserConfig()
    assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
    assert.equal(config.providerSecrets.xai, current)
    assert.equal(config.providerSecrets['xai-2'], undefined)
    const exported = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(exported.unresolvedBingProviderSecrets, [key])
  }
})

test('a later restore cannot infer a proxy key from a shared builtin ID alone', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const chatCompletionsUrl = 'https://proxy.example/v1/chat/completions'
  for (const current of ['', crypto.randomUUID()]) {
    for (const customUrl of ['', 'https://other.example/v1/chat/completions']) {
      globalThis.__TEST_BROWSER_SHIM__.clearStorage()
      await importDataIntoStorage(Browser.storage.local, {
        activeApiModes: [],
        customApiModes: [{ itemName: 'xaiGrok4_6', apiKey: key.apiKey, active: false }],
        providerSecrets: current ? { xai: current } : {},
      })
      // The normal config read drops the ungrouped row before the next import.
      await getUserConfig()
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [{ id: 'xai', name: 'Proxy', chatCompletionsUrl }],
        customApiModes: [
          { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key },
        ],
      })
      const config = await getUserConfig()
      assert.equal(config.providerSecrets.xai || '', current)
      assert.equal(config.providerSecrets['xai-2'], undefined)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
    }
  }
})

test('restoring a model-only Bing selection binds the enabled Web preset', async () => {
  const web = { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35' }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFreeSydney' }
  for (const apiKey of ['', crypto.randomUUID()]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ apiMode: { itemName: 'stale' } })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://proxy.example/chat' }],
      modelName: retired.itemName,
      activeApiModes: [],
      customApiModes: [
        { ...web, active: false },
        { ...web, customName: 'unused', active: true },
        { ...retired, providerId: 'proxy', apiKey },
      ],
    })
    const config = await getUserConfig()
    assert.equal(config.apiMode.itemName, web.itemName)
    assert.equal(config.apiMode.customName, 'unused')
    assert.equal(config.apiMode.apiKey, '')
    if (apiKey) assert.equal(config.providerSecrets.proxy, apiKey)
    assert.deepEqual((await getUserConfig()).apiMode, config.apiMode)
  }
})

test('a selection-only Bing import uses the Web preset already on the device', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const hidden = { ...web, customName: 'unused', customUrl: 'https://example.com' }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFreeSydney' }
  for (const rows of [[hidden], [{ ...web, active: false }, hidden]]) {
    for (const data of [{ modelName: retired.itemName }, { apiMode: retired }]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        apiMode: modelNameToApiMode('claude2WebFree'),
        activeApiModes: [],
        customApiModes: rows,
      })
      await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      const choices = getApiModesFromConfig(config, true)
      assert.equal(choices.length, 1)
      assert.equal(choices[0].customUrl, hidden.customUrl)
      assert.equal(getUniquelySelectedApiModeIndex(choices, config), 0)
      assert.equal((await getUserConfig()).customApiModes.length, rows.length)
    }
  }
})

test('a retired selection follows the only Web preset when activeApiModes enables it', async () => {
  const web = {
    ...modelNameToApiMode('chatgptFree35'),
    customName: 'draft',
    customUrl: 'https://a.example',
  }
  for (const activeId of ['bingFree4', 'chatgptFree35']) {
    const data = {
      modelName: 'bingFree4',
      activeApiModes: [activeId],
      customApiModes: [{ ...web, active: false }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      const rows = getApiModesFromConfig(config, false)
      assert.deepEqual(rows, [web])
      assert.deepEqual(config.apiMode, web)
      for (const edit of [{ kind: 'toggle', active: false }, { kind: 'remove' }]) {
        const patch = applyApiModeListEdit(config, { ...edit, rows, index: 0 })
        assert.equal(patch.apiMode, null)
        assert.equal(patch.modelName, 'customModel')
      }
    }
  }
})

test('an existing Web selection follows a draft enabled by the Bing migration', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const draft = { ...web, customName: 'draft', customUrl: 'https://a.example', active: false }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  for (const [customApiModes, activeApiModes] of [
    [[draft, retired], []],
    [[draft], [retired.itemName]],
    [
      [
        draft,
        {
          ...retired,
          itemName: 'bingFreeSydney',
          active: false,
          providerId: 'proxy',
          apiKey: crypto.randomUUID(),
        },
      ],
      [retired.itemName],
    ],
  ]) {
    const data = { modelName: web.itemName, apiMode: web, customApiModes, activeApiModes }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      const rows = getApiModesFromConfig(config, false)
      assert.deepEqual(rows, [{ ...draft, active: true }])
      assert.deepEqual(config.apiMode, rows[0])
      for (const kind of ['remove', 'toggle']) {
        const patch = applyApiModeListEdit(config, { kind, rows, index: 0, active: false })
        assert.equal(patch.apiMode, null)
        assert.equal(patch.modelName, 'customModel')
      }
    }
  }
})

test('a selection-only restore binds the Web draft enabled by a keyed device row', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const draft = { ...web, active: false, customName: 'draft' }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    activeApiModes: [],
    customApiModes: [draft, retired],
    customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://proxy.example/chat' }],
  })
  await importDataIntoStorage(Browser.storage.local, { apiMode: web })
  const config = await getUserConfig()
  assert.equal(config.providerSecrets.proxy, retired.apiKey)
  const rows = getApiModesFromConfig(config, false)
  assert.equal(config.apiMode.customName, draft.customName)
  assert.equal(applyApiModeListEdit(config, { kind: 'remove', rows, index: 0 }).apiMode, null)
})

test('a legacy active ID binds an ungrouped Web selection during a keyed restore', async () => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
  const draft = { ...modelNameToApiMode('chatgptFree35'), active: false, customName: 'draft' }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
    active: false,
  }
  await importDataIntoStorage(Browser.storage.local, {
    customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://proxy.example/chat' }],
    apiMode: { itemName: draft.itemName },
    activeApiModes: [retired.itemName],
    customApiModes: [draft, retired],
  })
  const config = await getUserConfig()
  assert.equal(config.providerSecrets.proxy, retired.apiKey)
  assert.equal(config.apiMode.customName, draft.customName)
  const rows = getApiModesFromConfig(config, false)
  assert.equal(applyApiModeListEdit(config, { kind: 'remove', rows, index: 0 }).apiMode, null)
})

test('a Web selection without a group keeps its draft on the replacement row', async () => {
  const apiMode = { itemName: 'chatgptFree35', customName: 'draft' }
  const data = {
    apiMode,
    activeApiModes: [],
    customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4' }],
  }
  for (const restore of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
    if (restore) await importDataIntoStorage(Browser.storage.local, data)
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, false)
    assert.equal(rows[0].customName, apiMode.customName)
    assert.equal(applyApiModeListEdit(config, { kind: 'remove', rows, index: 0 }).apiMode, null)
  }
})

test('an active Bing ID preserves the selected Web draft on a newly created row', async () => {
  const web = {
    ...modelNameToApiMode('chatgptFree35'),
    customName: 'saved',
    customUrl: 'https://saved.example',
  }
  const drafts = ['first', 'second'].map((customName) => ({ ...web, customName, active: false }))
  for (const customApiModes of [undefined, [], drafts]) {
    const data = { apiMode: web, activeApiModes: ['claude2WebFree', 'bingFree4'] }
    if (customApiModes) data.customApiModes = customApiModes
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      const rows = getApiModesFromConfig(config, false)
      assert.deepEqual(config.apiMode, web)
      assert.deepEqual(rows, [modelNameToApiMode('claude2WebFree'), web, ...(customApiModes ?? [])])
      assert.equal(applyApiModeListEdit(config, { kind: 'remove', rows, index: 1 }).apiMode, null)
    }
  }
})

test('a retired selection can distinguish Web presets with the same name by their old URLs', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    customUrl: 'https://retired.example',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  for (const customName of ['', 'draft']) {
    const first = {
      ...modelNameToApiMode('chatgptFree35'),
      customName,
      customUrl: 'https://a.example',
    }
    const second = { ...first, customUrl: 'https://b.example' }
    const aliases = customName ? [{ ...first, customUrl: first.customUrl + '/' }] : []
    const data = {
      apiMode: retired,
      customApiModes: [first, retired, ...aliases, second],
      activeApiModes: [],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      const choices = getApiModesFromConfig(config, true)
      const index = aliases.length ? 2 : 0
      assert.deepEqual(choices, [first, ...aliases, second])
      assert.deepEqual(config.apiMode, choices[index])
      assert.equal(getUniquelySelectedApiModeIndex(choices, config), index)
      for (const edit of [
        { kind: 'toggle', active: false },
        { kind: 'remove' },
        { kind: 'replace', replacement: modelNameToApiMode('claude2WebFree') },
      ]) {
        const other = applyApiModeListEdit(config, { ...edit, rows: choices, index: 1 })
        assert.equal('apiMode' in other, false)
        assert.equal('modelName' in other, false)
        const selected = applyApiModeListEdit(config, { ...edit, rows: choices, index })
        assert.deepEqual(selected.apiMode, edit.replacement ?? null)
      }
      const exported = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(exported.apiMode, choices[index])
      assert.deepEqual(exported.customApiModes, choices)
    }
  }
})

test('restoring and upgrading a profile give active provider keys the same precedence', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'openai',
    apiKey: crypto.randomUUID(),
  }
  const active = {
    groupName: 'chatgptApiModelKeys',
    itemName: 'chatgptApi4oMini',
    apiKey: crypto.randomUUID(),
  }
  for (const [modes, selected, expected] of [
    [[active, retired], retired, active.apiKey],
    [[retired, active], retired, active.apiKey],
    [[retired], active, active.apiKey],
    [[retired], retired, retired.apiKey],
  ]) {
    const data = { activeApiModes: [], customApiModes: modes, apiMode: selected, apiKey: '   ' }
    const recovery =
      expected === retired.apiKey
        ? {}
        : {
            unresolvedBingProviderSecrets: [
              { providerId: retired.providerId, apiKey: retired.apiKey },
            ],
          }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(data)
    const upgraded = await getUserConfig()
    assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), recovery)
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    await importDataIntoStorage(Browser.storage.local, data)
    const restored = await getUserConfig()
    assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), recovery)
    assert.equal(upgraded.providerSecrets.openai, expected)
    assert.equal(restored.providerSecrets.openai, expected)
    assert.deepEqual(restored.apiMode, upgraded.apiMode)
    assert.deepEqual(restored.customApiModes, upgraded.customApiModes)
  }
})

test('retired modes sharing a provider keep distinct keys available for recovery', async () => {
  const selected = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  const other = { ...selected, itemName: 'bingFreeSydney', apiKey: crypto.randomUUID() }
  const data = {
    apiMode: selected,
    customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://proxy.example/chat' }],
    customApiModes: [other, selected, other],
    activeApiModes: [],
  }
  for (const providerSecrets of [{}, { proxy: '' }, { proxy: crypto.randomUUID() }]) {
    const profile = { ...data, providerSecrets }
    const expected =
      providerSecrets.proxy === ''
        ? []
        : [
            ...(providerSecrets.proxy ? [{ providerId: 'proxy', apiKey: selected.apiKey }] : []),
            { providerId: 'proxy', apiKey: other.apiKey },
          ]
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : profile)
      if (restore) await importDataIntoStorage(Browser.storage.local, profile)
      const config = await getUserConfig()
      assert.deepEqual(config.providerSecrets, { proxy: providerSecrets.proxy ?? selected.apiKey })
      assert.equal('unresolvedBingProviderSecrets' in config, false)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], expected)
    }
  }
})

test('a selected retired key for another URL cannot take a builtin provider slot', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    active: true,
    providerId: 'openai',
    apiKey: crypto.randomUUID(),
  }
  for (const [customOpenAiApiUrl, endpoint, other] of [
    [
      'https://one.example',
      'https://one.example/v1/chat/completions',
      'https://two.example/v1/chat/completions',
    ],
    [
      'https://gateway.example/v1/v1',
      'https://gateway.example/v1/v1/chat/completions',
      'https://gateway.example/v1/chat/completions',
    ],
  ]) {
    const matching = { ...retired, customUrl: endpoint }
    const selected = { ...retired, customUrl: other, apiKey: crypto.randomUUID() }
    for (const modes of [[matching, selected], [selected, matching], [selected]]) {
      const data = {
        customOpenAiApiUrl,
        activeApiModes: ['chatgptApi4oMini'],
        customApiModes: modes,
        apiMode: selected,
      }
      for (const restore of [false, true]) {
        globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
        if (restore) await importDataIntoStorage(Browser.storage.local, data)
        const config = await getUserConfig()
        const request = resolveOpenAICompatibleRequest(config, { modelName: 'chatgptApi4oMini' })
        assert.equal(request.requestUrl, matching.customUrl)
        assert.equal(request.apiKey, modes.includes(matching) ? matching.apiKey : '')
        const backup = prepareExportData(await Browser.storage.local.get(null))
        assert.deepEqual(backup.unresolvedBingProviderSecrets, [
          { providerId: 'openai', apiKey: selected.apiKey },
        ])
      }
    }
  }
})

test('a builtin and an alias can share an ID without sharing a key or clear', async () => {
  const builtin = 'https://api.openai.com/v1/chat/completions'
  const proxy = 'https://proxy.example/v1/chat/completions'
  const alias = { id: 'openai-2', legacyProviderIds: ['openai'], chatCompletionsUrl: proxy }
  const other = { ...alias, chatCompletionsUrl: builtin }
  const xai = 'https://api.x.ai/v1/chat/completions'
  const renamed = { id: 'xai-2', legacyProviderIds: ['xai'], chatCompletionsUrl: proxy }
  for (const [id, providers, customUrl, providerSecrets, active, recover] of [
    ['xai', [renamed], xai, { 'xai-2': '' }, true, false],
    ['xai', [{ id: 'xai', chatCompletionsUrl: proxy }], xai, { 'xai-2': '' }, true, false],
    ['xai', [{ ...renamed, chatCompletionsUrl: xai }], xai, { 'xai-2': '' }, false, true],
    ['xai', [renamed], proxy, { 'xai-2': '' }, false, false],
    ['xai', [renamed], builtin, { 'xai-2': '' }, false, true],
    ['xai', [renamed], xai, { xai: '' }, false, false],
    ['openai', [alias], builtin, {}, true, false],
    ['openai', [alias], proxy, { openai: '' }, false, true],
    ['openai', [alias], proxy, { 'openai-2': '' }, false, false],
    ['openai', [other], builtin, { 'openai-2': '' }, false, true],
    ['OpenAI', [], proxy, { openai: '' }, false, true],
    ['OpenAI', [alias], proxy, { OpenAI: '' }, false, false],
  ]) {
    const key = { providerId: id, apiKey: crypto.randomUUID() }
    const data = {
      customOpenAIProviders: providers,
      providerSecrets,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key, customUrl }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      assert.deepEqual(
        config.providerSecrets,
        active ? { ...providerSecrets, [id]: key.apiKey } : providerSecrets,
      )
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
    }
  }
})

test('a clear moved to a proxy cannot erase the only key for the builtin address', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const builtin = 'https://api.x.ai/v1/chat/completions'
  const proxy = 'https://proxy.example/v1/chat/completions'
  for (const [id, customUrl, providerSecrets, recover] of [
    ['xai', builtin, { xai: '' }, true],
    ['XAI', builtin, { xai: '' }, true],
    ['XAI', builtin, { xai: '', XAI: '' }, false],
    ['xai', proxy, { xai: '' }, false],
  ]) {
    const data = {
      customOpenAIProviders: [{ id, chatCompletionsUrl: proxy }],
      providerSecrets,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, { 'xai-2': '' })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
    }
  }
})

test('a reserved legacy alias must identify the owner before clearing a retired key', async () => {
  const proxy = 'https://proxy.example/v1/chat/completions'
  const other = 'https://other.example/v1/chat/completions'
  const alias = { id: 'xai-2', legacyProviderIds: ['xai'], chatCompletionsUrl: proxy }
  const current = crypto.randomUUID()
  for (const [providerId, customUrl, providerSecrets, recover] of [
    ['xai', proxy, { xai: '' }, true],
    ['xai', proxy, { 'xai-2': '' }, false],
    ['XAI', other, { 'xai-2': '' }, true],
    ['XAI', other, { XAI: '' }, false],
    ['xai', '', { xai: current, 'xai-2': '' }, false],
    ['xai', '', { 'xai-2': '' }, false],
    ['xai', proxy, { xai: current, 'xai-2': '' }, false],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }
    const profile = {
      providerSecrets,
      xaiApiKey: providerSecrets.xai || '',
      customOpenAIProviders: [alias],
    }
    for (const partial of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        ...profile,
        customApiModes: partial ? [] : [retired],
      })
      if (partial) await importDataIntoStorage(Browser.storage.local, { customApiModes: [retired] })
      assert.deepEqual((await getUserConfig()).providerSecrets, providerSecrets)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
    }
  }
})

test('an imported proxy clear cannot erase a builtin key known only to the device', async () => {
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const active = { ...modelNameToApiMode('xaiGrok4_6'), apiKey: key.apiKey }
  for (const onDevice of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(
      onDevice
        ? { customApiModes: [active, { ...retired, customUrl }] }
        : { providerSecrets: { xai: key.apiKey } },
    )
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: 'XAI', chatCompletionsUrl: customUrl }],
      providerSecrets: { XAI: '' },
      customApiModes: onDevice ? [] : [retired],
    })
    assert.deepEqual((await getUserConfig()).providerSecrets, { 'xai-2': '' })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a proxy clear preserves a separately stored builtin key across renames', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const url = 'https://proxy.example/v1/chat/completions'
  const proxy = { id: 'Mistral', legacyProviderIds: ['xai'], chatCompletionsUrl: url }
  const original = { id: 'xai', chatCompletionsUrl: url }
  const device = { providerSecrets: { xai: key.apiKey } }
  const renamed = { ...original, id: 'XAI' }
  const upper = { customOpenAIProviders: [renamed] }
  const separate = { ...upper, providerSecrets: { xai: key.apiKey, XAI: crypto.randomUUID() } }
  const shared = {
    customOpenAIProviders: [
      { ...original, id: 'XAI' },
      { ...original, id: 'Xai' },
    ],
    providerSecrets: { xai: key.apiKey, XAI: '', Xai: '' },
  }
  for (const [saved, provider, providerSecrets, customUrl, recover] of [
    [device, proxy, { Mistral: '' }, '', true],
    [device, proxy, { mistral: '' }, '', true],
    [device, proxy, { 'mistral-2': '' }, url, true],
    [device, proxy, { mistral: '', xai: '' }, url, false],
    [{}, proxy, { mistral: '' }, '', false],
    [device, renamed, { xai: '' }, '', true],
    [device, renamed, { xai: '', XAI: '' }, '', false],
    [device, original, { xai: '' }, url, true],
    [{ ...device, ...upper }, original, { xai: '' }, url, false],
    [device, original, { 'xai-2': '' }, url, true],
    [separate, original, { 'xai-2': '' }, url, true],
    [shared, original, { 'xai-2': '' }, url, true],
    [{ ...device, ...upper }, original, { 'xai-2': '' }, url, false],
    [{ ...device, customOpenAIProviders: [original] }, original, { 'xai-2': '' }, url, false],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(saved)
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [provider],
      providerSecrets,
      customApiModes: [{ ...retired, customUrl }],
    })
    const live = (await getUserConfig()).providerSecrets
    assert.equal(live[provider === proxy ? 'mistral-2' : 'xai-2'], '')
    assert.ok(!Object.values(live).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
  }
})

test('a stale inline key alongside a proxy clear is not a separate source', async () => {
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }
  const inline = { itemName: 'xaiGrok4_6', apiKey: key.apiKey }
  const separate = { customApiModes: [inline] }
  const proxy = {
    ...separate,
    customOpenAIProviders: [{ id: 'XAI', chatCompletionsUrl: customUrl }],
  }
  for (const [saved, recover] of [
    [separate, true],
    [{ ...separate, providerSecrets: { xai: '' } }, false],
    [{ ...proxy, providerSecrets: { xai: '' } }, true],
    [{ ...proxy, providerSecrets: { xai: '', XAI: '' } }, false],
    [null, false],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage(saved ?? {})
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: 'xai', chatCompletionsUrl: customUrl }],
      providerSecrets: { xai: '' },
      customApiModes: saved ? [retired] : [retired, inline],
    })
    assert.deepEqual((await getUserConfig()).providerSecrets, { 'xai-2': '' })
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
  }
})

test('a retained clear follows an original ID but cannot cross a separate alias', async () => {
  const customUrl = 'https://new.example/v1/chat/completions'
  const key = { providerId: 'OpenAI', apiKey: crypto.randomUUID() }
  const alias = { id: 'openai-2', legacyProviderIds: ['openai'] }
  const old = { ...alias, chatCompletionsUrl: 'https://old.example/v1/chat/completions' }
  for (const [providers, provider, recover] of [
    [[], { id: 'openai' }, false],
    [[old], { id: 'openai' }, true],
    [[old], alias, true],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      providerSecrets: { [provider.id]: '' },
      customOpenAIProviders: providers,
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ ...provider, chatCompletionsUrl: customUrl }],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key, customUrl }],
    })
    assert.ok(!Object.values((await getUserConfig()).providerSecrets).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
  }
})

test('a custom provider keeps its live key and a distinct retired key remains recoverable', async () => {
  const providerId = 'myproxy'
  const key = { providerId, apiKey: crypto.randomUUID() }
  for (const stored of [crypto.randomUUID(), key.apiKey, '']) {
    const data = {
      customOpenAIProviders: [{ id: providerId }],
      providerSecrets: { [providerId]: stored },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, data.providerSecrets)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets ?? [],
        stored && stored !== key.apiKey ? [key] : [],
      )
    }
  }
})

test('renaming a duplicate provider keeps the key or clear for the original ID', async () => {
  const first = { id: 'alpha', chatCompletionsUrl: 'https://first.example/v1' }
  const second = { ...first, chatCompletionsUrl: 'https://second.example/v1' }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: first.id,
    customUrl: first.chatCompletionsUrl,
    apiKey: crypto.randomUUID(),
  }
  for (const stored of [retired.apiKey, crypto.randomUUID(), '']) {
    const data = {
      customOpenAIProviders: [first, second],
      providerSecrets: { alpha: stored },
      activeApiModes: [],
      customApiModes: [retired],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.equal((await getUserConfig()).providerSecrets.alpha, stored)
    }
  }
})

test('retired keys survive provider renames without filling the new slots', async () => {
  const first = { id: 'xai', chatCompletionsUrl: 'https://first.example/v1' }
  const second = { id: 'xai', chatCompletionsUrl: 'https://second.example/v1' }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'xai',
    apiKey: crypto.randomUUID(),
  }
  const otherKey = crypto.randomUUID()
  const bound = { ...retired, customUrl: first.chatCompletionsUrl }
  for (const [
    customOpenAIProviders,
    customApiModes,
    providerSecrets,
    expected,
    recovery = [retired.apiKey],
  ] of [
    [[first], [bound], {}, {}],
    [[first], [retired], { xai: '' }, { 'xai-2': '' }, []],
    [[first], [retired], { xai: otherKey }, { 'xai-2': otherKey }],
    ...[otherKey, ''].map((value) => [
      [
        { ...first, id: 'xai-2', legacyProviderIds: ['xai'] },
        { ...second, id: 'XAI-2' },
      ],
      [bound],
      { 'XAI-2': value },
      { 'xai-2-2': value },
    ]),
    ...['XAI-2', 'xai-2'].flatMap((id) =>
      [otherKey, ''].map((value) => [
        [first, { ...second, id }],
        [bound],
        { [id]: value },
        { 'xai-2-2': value },
      ]),
    ),
    [[first, second], [retired], {}, {}],
    [
      [{ ...first, id: 'XAI' }, second],
      [
        { ...retired, providerId: 'XAI' },
        { ...retired, customUrl: second.chatCompletionsUrl, apiKey: otherKey },
      ],
      { XAI: '' },
      { 'xai-2': '' },
      [otherKey],
    ],
    [
      [first, second],
      [
        { ...retired, customUrl: second.chatCompletionsUrl },
        { ...retired, customUrl: first.chatCompletionsUrl, apiKey: otherKey },
      ],
      {},
      {},
      [retired.apiKey, otherKey],
    ],
  ]) {
    const data = { customOpenAIProviders, customApiModes, providerSecrets, activeApiModes: [] }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, expected)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets ?? [],
        recovery.map((apiKey) => ({ providerId: 'xai', apiKey })),
      )
    }
  }
})

test('a retired key cannot follow a new provider ID across a later registry restore', async () => {
  const url = 'https://proxy.example/v1/chat/completions'
  const other = 'https://other.example/v1/chat/completions'
  const builtin = crypto.randomUUID()
  for (const [original, target] of [
    ['xai', 'xai-2'],
    ['MyProxy', 'myproxy'],
  ]) {
    const key = { providerId: original, apiKey: crypto.randomUUID() }
    const saved = {
      customOpenAIProviders: [{ id: original, chatCompletionsUrl: url }],
      providerSecrets: { xai: builtin },
      xaiApiKey: builtin,
      customApiModes: [
        { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl: url, ...key },
      ],
    }
    for (const upgradeFirst of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(saved)
      if (upgradeFirst) await getUserConfig()
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: [{ id: target, chatCompletionsUrl: other }],
      })
      const config = await getUserConfig()
      const request = resolveOpenAICompatibleRequest(config, {
        apiMode: {
          groupName: 'customApiModelKeys',
          itemName: 'customModel',
          isCustom: true,
          providerId: target,
        },
      })
      assert.equal(request.requestUrl, other)
      assert.equal(request.apiKey, '')
      assert.deepEqual(config.providerSecrets, { xai: builtin })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
    }
  }
})

test('a clear under another spelling cannot discard a key from a different URL', async () => {
  const key = { providerId: 'My_Proxy', apiKey: crypto.randomUUID() }
  const url = 'https://proxy.example/v1/chat/completions'
  const other = 'https://other.example/v1/chat/completions'
  for (const [customUrl, cleared, keep] of [
    [other, 'my-proxy', true],
    [other, key.providerId, false],
    [url, 'my-proxy', false],
  ]) {
    const customApiModes = [
      { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key },
    ]
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [{ id: 'my-proxy', chatCompletionsUrl: url }],
        providerSecrets: { [cleared]: '' },
        customApiModes: restore ? [] : customApiModes,
      })
      if (restore) await importDataIntoStorage(Browser.storage.local, { customApiModes })
      assert.ok(!Object.values((await getUserConfig()).providerSecrets).includes(key.apiKey))
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep ? [key] : [])
    }
  }
})

test('a current provider and a legacy alias need a URL to disambiguate a retired key', async () => {
  const key = { providerId: 'proxy', apiKey: crypto.randomUUID() }
  const current = 'https://current.example/v1/chat/completions'
  const old = 'https://old.example/v1/chat/completions'
  const customOpenAIProviders = [
    { id: 'proxy', chatCompletionsUrl: current },
    { id: 'proxy-2', legacyProviderIds: ['proxy'], chatCompletionsUrl: old },
  ]
  for (const [customUrl, providerSecrets, live, recover] of [
    ['', {}, false, true],
    [current, {}, true, false],
    [old, {}, false, true],
    [old, { 'proxy-2': '' }, false, false],
    [old, { 'proxy-2': key.apiKey }, false, false],
    [old, { proxy: '' }, false, true],
  ]) {
    const data = {
      customOpenAIProviders,
      providerSecrets,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key, customUrl }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const expected = live ? { proxy: key.apiKey } : providerSecrets
      assert.deepEqual((await getUserConfig()).providerSecrets, expected)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
    }
  }
})

test('a retained proxy clear cannot erase a key also identified by an imported builtin mode', async () => {
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const customOpenAIProviders = [{ id: 'XAI', chatCompletionsUrl: customUrl }]
  const builtin = crypto.randomUUID()
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }
  const active = { ...modelNameToApiMode('xaiGrok4_6'), apiKey: key.apiKey }
  for (const upgradeFirst of [false, true]) {
    for (const shared of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders,
        providerSecrets: { xai: builtin, XAI: '' },
        xaiApiKey: builtin,
      })
      if (upgradeFirst) await getUserConfig()
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders,
        customApiModes: shared ? [retired, active] : [retired],
      })
      assert.deepEqual((await getUserConfig()).providerSecrets, { xai: builtin, 'xai-2': '' })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], shared ? [key] : [])
    }
  }
})

test('a legacy URL can identify a clear without reconnecting a disabled or shared alias', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const builtin = crypto.randomUUID()
  const url = 'https://proxy.example/v1/chat/completions'
  const otherUrl = 'https://other.example/v1/chat/completions'
  const proxy = {
    id: 'xai-2',
    legacyProviderIds: ['xai'],
    chatCompletionsUrl: url,
    enabled: false,
  }
  const other = { id: 'xai-3', legacyProviderIds: ['xai'], chatCompletionsUrl: otherUrl }
  for (const [providers, customUrl, cleared, keep] of [
    [[proxy], url + '/', true, false],
    [[proxy], '', true, true],
    [[proxy], otherUrl, true, true],
    [[proxy], url, false, true],
    [[other, proxy], url, true, false],
    [[proxy, other], otherUrl, true, true],
    [[proxy, { ...other, chatCompletionsUrl: url }], url, true, true],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const providerSecrets = { xai: builtin }
    if (cleared) providerSecrets[proxy.id] = ''
    await importDataIntoStorage(Browser.storage.local, {
      providerSecrets,
      xaiApiKey: builtin,
      customOpenAIProviders: providers,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, providerSecrets)
    assert.equal(config.customOpenAIProviders.find(({ id }) => id === proxy.id).enabled, false)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep ? [key] : [])
  }
})

test('a retained clear cannot erase a different provider identified by the backup URL', async () => {
  const customUrl = 'https://backup.example/v1/chat/completions'
  const deviceUrl = 'https://device.example/v1/chat/completions'
  for (const [id, providerId, previous, keep] of [
    ['openai', 'OpenAI', '', true],
    ['my-proxy', 'My_Proxy', deviceUrl, true],
    ['my-proxy', 'My_Proxy', customUrl, false],
    ['my-proxy', 'my-proxy', deviceUrl, false],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: previous ? [{ id, chatCompletionsUrl: previous }] : [],
      providerSecrets: { [id]: '' },
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: providerId, chatCompletionsUrl: customUrl }],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    const config = await getUserConfig()
    assert.equal(config.providerSecrets[id], '')
    assert.ok(!Object.values(config.providerSecrets).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep ? [key] : [])
  }
})

test('a builtin clear stays separate from a URL-bound key under an old proxy spelling', async () => {
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const key = { providerId: 'XAI', apiKey: crypto.randomUUID() }
  const proxy = { id: 'xai-2', legacyProviderIds: ['xai'], chatCompletionsUrl: customUrl }
  for (const cleared of [false, true]) {
    const providerSecrets = { xai: '', ...(cleared ? { 'xai-2': '' } : {}) }
    const data = {
      providerSecrets,
      customOpenAIProviders: [proxy],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, providerSecrets)
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], cleared ? [] : [key])
    }
  }
})

test('a clear assigned by a rename also covers a previous alias of the provider', async () => {
  const url = 'https://proxy.example/v1/chat/completions'
  const proxy = { id: 'Mistral', legacyProviderIds: ['old-proxy'], chatCompletionsUrl: url }
  const other = { id: 'xai' }
  const chained = { ...proxy, id: 'XAI-2', legacyProviderIds: ['mistral'] }
  for (const [providers, slot, target, providerId, customUrl, recover] of [
    [[proxy], 'mistral', 'mistral-2', 'old-proxy', url, false],
    [[proxy], 'mistral', 'mistral-2', 'old-proxy', 'https://other.example', true],
    [[other, chained], 'xai-2', 'xai-2-2', 'mistral', '', false],
  ]) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    const data = {
      customOpenAIProviders: providers,
      providerSecrets: { [slot]: '' },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const { providerSecrets } = await getUserConfig()
      assert.equal(providerSecrets[target], '')
      assert.ok(!Object.values(providerSecrets).includes(key.apiKey))
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
    }
  }
})

test('a legacy ID follows an explicit clear on a provider renamed again', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const builtin = crypto.randomUUID()
  const other = crypto.randomUUID()
  for (const raw of ['', crypto.randomUUID()]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    await importDataIntoStorage(Browser.storage.local, {
      xaiApiKey: builtin,
      providerSecrets: { xai: builtin, 'xai-2': other, 'XAI-2': raw },
      customOpenAIProviders: [{ id: 'xai-2' }, { id: 'XAI-2', legacyProviderIds: ['xai'] }],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    const config = await getUserConfig()
    assert.equal(config.providerSecrets['xai-2-2'], raw || other)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], raw ? [key] : [])
  }
})

test('both spellings of a displaced provider ID belong to its previous owner', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'xai',
    customUrl: 'https://proxy.example/v1/chat/completions',
    apiKey: crypto.randomUUID(),
  }
  const second = crypto.randomUUID()
  const alternate = crypto.randomUUID()
  for (const [raw, normalized, expected] of [
    [second, '', second],
    ['', second, second],
    [second, second, second],
    [second, alternate, second],
    ['', '', ''],
  ]) {
    const data = {
      activeApiModes: [],
      customApiModes: [retired],
      customOpenAIProviders: [
        { id: 'xai', chatCompletionsUrl: retired.customUrl },
        { id: 'XAI-2' },
      ],
      providerSecrets: { 'XAI-2': raw, 'xai-2': normalized },
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      const config = await getUserConfig()
      assert.deepEqual(config.providerSecrets, { 'xai-2-2': expected })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      const recovery = [{ providerId: 'xai', apiKey: retired.apiKey }]
      if (normalized === alternate) recovery.push({ providerId: 'xai-2', apiKey: alternate })
      assert.deepEqual(backup.unresolvedBingProviderSecrets, recovery)
    }
  }
})

test('a legacy alias cannot claim the key or clear of a displaced provider', async () => {
  const key = { providerId: 'old-proxy', apiKey: crypto.randomUUID() }
  const url = 'https://proxy.example/v1/chat/completions'
  const second = crypto.randomUUID()
  for (const displaced of ['', crypto.randomUUID()]) {
    const data = {
      customOpenAIProviders: [
        { id: 'xai', legacyProviderIds: [key.providerId], chatCompletionsUrl: url },
        { id: 'XAI-2' },
      ],
      providerSecrets: { 'XAI-2': second, 'xai-2': displaced },
      customApiModes: [
        { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl: url, ...key },
      ],
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, { 'xai-2-2': second })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      const recovery = [key]
      if (displaced) recovery.push({ providerId: 'xai-2', apiKey: displaced })
      assert.deepEqual(backup.unresolvedBingProviderSecrets, recovery)
    }
  }
})

test('partial restores distinguish displaced provider keys from a retired device key', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const second = crypto.randomUUID()
  const alternate = { providerId: 'xai-2', apiKey: crypto.randomUUID() }
  const cleared = { 'XAI-2': '', 'xai-2': '' }
  const aliases = { 'XAI-2': second, 'xai-2': alternate.apiKey }
  for (const [device, incoming, live, recovery] of [
    [cleared, {}, {}, [key]],
    [{}, cleared, { 'xai-2-2': '' }, [key]],
    [{}, aliases, { 'xai-2-2': second }, [key, alternate]],
    [{ xai: '' }, aliases, { 'xai-2-2': second }, [alternate]],
    [cleared, { xai: '' }, { 'xai-2': '' }, []],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [{ id: 'xai' }, { id: 'XAI-2' }],
      customApiModes: [retired],
      providerSecrets: device,
    })
    await importDataIntoStorage(Browser.storage.local, { providerSecrets: incoming })
    assert.deepEqual((await getUserConfig()).providerSecrets, live)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recovery)
  }
})

test('a retired key stays recoverable when its raw provider slot is removed', async () => {
  const key = { providerId: 'Example Provider', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  for (const apiKey of [crypto.randomUUID(), key.apiKey, '']) {
    const data = {
      customOpenAIProviders: [{ id: key.providerId }],
      customApiModes: [retired],
      providerSecrets: { [key.providerId]: key.apiKey, 'example-provider': apiKey },
    }
    for (const restore of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage(restore ? {} : data)
      if (restore) await importDataIntoStorage(Browser.storage.local, data)
      assert.deepEqual((await getUserConfig()).providerSecrets, { 'example-provider': apiKey })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets ?? [],
        apiKey && apiKey !== key.apiKey ? [key] : [],
      )
    }
  }
})

test('a registry restore checks for surviving keys after normalizing the new IDs', async () => {
  const key = { providerId: 'Example Provider', apiKey: crypto.randomUUID() }
  const live = crypto.randomUUID()
  const providerSecrets = { [key.providerId]: key.apiKey, 'example-provider': live }
  for (const backup of [
    {},
    { providerSecrets },
    { providerSecrets: { 'example-provider': live } },
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [{ id: 'example-provider' }],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
      providerSecrets,
    })
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: key.providerId }],
      ...backup,
    })
    assert.deepEqual((await getUserConfig()).providerSecrets, { 'example-provider': live })
    const exported = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(exported.unresolvedBingProviderSecrets, [key])
  }
})

test('a retained clear belongs to the device provider that supplied it', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }
  const providerSecrets = { 'XAI-2': '', 'xai-2': '' }
  const first = [{ id: 'xai' }]
  const both = [...first, { id: 'XAI-2' }]
  for (const [previous, restored, backup, expected] of [
    [both, first, {}, [key]],
    [first, both, {}, []],
    [both, first, { providerSecrets }, []],
  ]) {
    for (const incoming of [false, true]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: previous,
        customApiModes: incoming ? [] : [retired],
        providerSecrets,
      })
      await importDataIntoStorage(Browser.storage.local, {
        customOpenAIProviders: restored,
        ...(incoming ? { customApiModes: [retired] } : {}),
        ...backup,
      })
      const config = await getUserConfig()
      assert.ok(!Object.values(config.providerSecrets).includes(key.apiKey))
      const exported = prepareExportData(await Browser.storage.local.get(null))
      assert.deepEqual(exported.unresolvedBingProviderSecrets ?? [], expected)
    }
  }
})

test('restoring a retired row honors an explicit clear under its original provider ID', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'MyProxy',
    apiKey: crypto.randomUUID(),
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    customOpenAIProviders: [{ id: 'myproxy', name: 'My Proxy' }],
    providerSecrets: { MyProxy: '' },
  })
  await importDataIntoStorage(Browser.storage.local, {
    apiMode: { ...retired, providerId: 'myproxy' },
    customApiModes: [retired],
  })
  const config = await getUserConfig()
  assert.equal(config.providerSecrets.MyProxy, '')
  assert.ok(!config.providerSecrets.myproxy)
  assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), {})
})

test('renamed providers respect stored keys and clears under either spelling', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    apiKey: crypto.randomUUID(),
  }
  for (const [provider, storedId, oldId = storedId] of [
    [{ id: 'xai-2', legacyProviderIds: ['xai'] }, 'XAI'],
    [{ id: 'xai-2', legacyProviderIds: ['xai'] }, 'XAI-2', 'xai'],
    [{ id: 'xai' }, 'XAI'],
    [{ id: 'openai' }, 'openai'],
  ]) {
    for (const stored of ['', crypto.randomUUID()]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        customOpenAIProviders: [provider],
        providerSecrets: { [storedId]: stored },
      })
      await importDataIntoStorage(Browser.storage.local, {
        apiMode: { ...retired, providerId: oldId.toLowerCase() },
        customApiModes: [{ ...retired, providerId: oldId }],
      })
      const config = await getUserConfig()
      assert.deepEqual(config.providerSecrets, { [storedId]: stored })
      const backup = prepareExportData(await Browser.storage.local.get(null))
      const ids = [...new Set([oldId.toLowerCase(), oldId])]
      assert.deepEqual(
        backup.unresolvedBingProviderSecrets ?? [],
        stored ? ids.map((providerId) => ({ providerId, apiKey: retired.apiKey })) : [],
      )
    }
  }
})

test('a partial restore applies a shared normalized ID clear only to its owner', async () => {
  const first = { id: 'My_Proxy', chatCompletionsUrl: 'https://one.example/v1/chat/completions' }
  const normalized = 'my-proxy'
  const apiKey = crypto.randomUUID()
  for (const [second, providerId, clear, keep] of [
    ['MY-PROXY', first.id, normalized, false],
    [normalized, first.id, normalized, true],
    ['MY-PROXY', 'my proxy', first.id, false],
  ]) {
    const key = { providerId, apiKey }
    const retired = {
      ...key,
      groupName: 'bingWebModelKeys',
      itemName: 'bingFree4',
      customUrl: first.chatCompletionsUrl,
    }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [first, { id: second }],
      customApiModes: [retired],
      providerSecrets: { [clear]: '' },
    })
    await importDataIntoStorage(Browser.storage.local, { providerSecrets: {} })
    assert.deepEqual((await getUserConfig()).providerSecrets, {})
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep ? [key] : [])
  }
})

test('a partial restore respects a shared clear even when the URL identifies the second provider', async () => {
  const customUrl = 'https://two.example/v1/chat/completions'
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'alpha',
    apiKey: crypto.randomUUID(),
    customUrl,
  }
  const customOpenAIProviders = [
    { id: 'alpha', chatCompletionsUrl: 'https://one.example/v1/chat/completions' },
    { id: 'alpha', chatCompletionsUrl: customUrl },
  ]
  for (const backup of [{ providerSecrets: {} }, { customOpenAIProviders }]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customApiModes: [retired],
      customOpenAIProviders,
      providerSecrets: { alpha: '' },
    })
    await importDataIntoStorage(Browser.storage.local, backup)
    const config = await getUserConfig()
    assert.ok(!config.providerSecrets['alpha-2'])
    assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), {})
  }
})

test('a builtin clear preserves a distinct retired key on a renamed provider', async () => {
  const apiKey = crypto.randomUUID()
  const current = crypto.randomUUID()
  for (const [providerId, raw, recover] of [
    ['XAI', current, true],
    ['XAI', '', false],
    ['xai', current, false],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const key = { providerId, apiKey }
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: [{ id: 'XAI' }],
      providerSecrets: { XAI: raw, xai: '' },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    const config = await getUserConfig()
    assert.ok(!config.providerSecrets.xai)
    assert.equal(config.providerSecrets['xai-2'], raw)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], recover ? [key] : [])
  }
})

test('a builtin and a proxy with a distinct original ID have separate clears', async () => {
  const current = crypto.randomUUID()
  const apiKey = crypto.randomUUID()
  const url = 'https://proxy.example/v1/chat/completions'
  for (const [id, providerId, customUrl, providerSecrets, keep] of [
    ['OpenAI', 'OpenAI', url, { openai: '' }, true],
    ['OpenAI', 'openai', '', { openai: '' }, false],
    ['XAI', 'XAI', url, { xai: '' }, false],
    ['XAI', 'xai', '', { xai: current, XAI: '' }, true],
    ['XAI', 'xai', url, { xai: current, XAI: '' }, false],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const key = { providerId, apiKey }
    await importDataIntoStorage(Browser.storage.local, {
      xaiApiKey: providerSecrets.xai || '',
      providerSecrets,
      customOpenAIProviders: [{ id, chatCompletionsUrl: url }],
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    const config = await getUserConfig()
    assert.ok(!Object.values(config.providerSecrets).includes(apiKey))
    assert.equal(config.providerSecrets.xai || '', providerSecrets.xai || '')
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], keep ? [key] : [])
  }
})

test('an unclaimed spelling of a shared ID keeps a retired key in recovery in either order', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const builtin = crypto.randomUUID()
  for (const [provider, otherId, alias] of [
    [{ id: 'proxy', legacyProviderIds: ['xai'] }, 'Proxy', 'PROXY'],
    [{ id: 'xai' }, 'XAI', 'Xai'],
  ]) {
    const proxy = { ...provider, chatCompletionsUrl: customUrl }
    const other = { id: otherId, chatCompletionsUrl: 'https://other.example/v1/chat/completions' }
    for (const customOpenAIProviders of [
      [proxy, other],
      [other, proxy],
    ]) {
      for (const providerSecrets of [
        { [alias]: '' },
        { xai: builtin, [alias]: '' },
        { xai: builtin, [alias]: crypto.randomUUID() },
      ]) {
        globalThis.__TEST_BROWSER_SHIM__.clearStorage()
        await importDataIntoStorage(Browser.storage.local, {
          customOpenAIProviders,
          xaiApiKey: providerSecrets.xai || '',
          providerSecrets,
          customApiModes: [
            { groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key },
          ],
        })
        const config = await getUserConfig()
        assert.equal(config.providerSecrets.xai, providerSecrets.xai)
        assert.ok(!Object.values(config.providerSecrets).includes(key.apiKey))
        const backup = prepareExportData(await Browser.storage.local.get(null))
        assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
      }
    }
  }
})

test('two providers sharing a clear cannot erase the retired key of a third provider', async () => {
  const key = { providerId: 'My_Proxy', apiKey: crypto.randomUUID() }
  const customUrl = 'https://proxy.example/v1/chat/completions'
  const customOpenAIProviders = [
    { id: key.providerId, chatCompletionsUrl: customUrl },
    { id: 'my-proxy', chatCompletionsUrl: 'https://two.example/v1/chat/completions' },
    { id: 'my-proxy', chatCompletionsUrl: 'https://three.example/v1/chat/completions' },
  ]
  for (const direct of [true, false]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      providerSecrets: { 'my-proxy': '' },
      customOpenAIProviders,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    if (!direct) await importDataIntoStorage(Browser.storage.local, { providerSecrets: {} })
    const config = await getUserConfig()
    assert.ok(!Object.values(config.providerSecrets).includes(key.apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
  }
})

test('a partial restore respects a normalized clear moved to the renamed provider', async () => {
  const customUrl = 'https://proxy.example/v1/chat/completions'
  for (const providerId of ['XAI', 'Xai']) {
    const key = { providerId, apiKey: crypto.randomUUID() }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [
        { id: 'XAI', chatCompletionsUrl: customUrl },
        { id: 'xai_', chatCompletionsUrl: 'https://other.example/v1/chat/completions' },
      ],
      providerSecrets: { xai: '' },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    await importDataIntoStorage(Browser.storage.local, { providerSecrets: {} })
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, {})
    assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), {})
  }
})

test('normalizing a retired ID cannot authorize a different provider or endpoint', async () => {
  const url = 'https://proxy.example/v1/chat/completions'
  const other = 'https://other.example/v1/chat/completions'
  const proxy = { id: 'proxy', chatCompletionsUrl: url }
  const alias = { id: 'Proxy', chatCompletionsUrl: other }
  for (const [providerId, customOpenAIProviders, customUrl, useKey] of [
    ['OpenAI', [], '', false],
    ['Proxy', [proxy], '', false],
    ['Proxy', [proxy], url, false],
    ['proxy', [proxy], url, true],
    ['Proxy', [proxy], other, false],
    ['proxy', [proxy, alias], '', false],
    ['proxy', [proxy, alias], other, false],
    ['proxy', [proxy, alias], url, true],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const key = { providerId, apiKey: crypto.randomUUID() }
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders,
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', customUrl, ...key }],
    })
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, useKey ? { proxy: key.apiKey } : {})
    assert.ok(!config.apiKey)
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets ?? [], useKey ? [] : [key])
  }
})

test('a clear for a distinct provider preserves ambiguous keys for recovery', async () => {
  const key = { providerId: 'xai', apiKey: crypto.randomUUID() }
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
  await importDataIntoStorage(Browser.storage.local, {
    providerSecrets: { XAI: '' },
    customOpenAIProviders: [{ id: 'XAI' }, { id: 'xai' }, { id: 'xai' }],
    customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
  })
  const config = await getUserConfig()
  assert.deepEqual(config.providerSecrets, { 'xai-2': '' })
  const backup = prepareExportData(await Browser.storage.local.get(null))
  assert.deepEqual(backup.unresolvedBingProviderSecrets, [key])
})

test('an ambiguous retired row only honors a clear under its own ID', async () => {
  const apiKey = crypto.randomUUID()
  for (const [ids, providerId, cleared] of [
    [['XAI', 'XAI'], 'xai', 'XAI'],
    [['XAI', 'XAI'], 'XAI', 'xai'],
    [['My_Proxy', 'MY-PROXY', 'MY-PROXY'], 'MY-PROXY', 'my-proxy'],
    [['XAI', 'XAI'], 'XAI', 'XAI'],
  ]) {
    const key = { providerId, apiKey }
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    await importDataIntoStorage(Browser.storage.local, {
      customOpenAIProviders: ids.map((id) => ({ id })),
      providerSecrets: { [cleared]: '' },
      customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4', ...key }],
    })
    const config = await getUserConfig()
    assert.ok(!Object.values(config.providerSecrets).includes(apiKey))
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(
      backup.unresolvedBingProviderSecrets ?? [],
      cleared === providerId ? [] : [key],
    )
  }
})

test('restoring a backup keeps distinct unresolved keys from both profiles exactly once', async () => {
  const saved = { providerId: 'xai', apiKey: crypto.randomUUID() }
  const imported = { providerId: 'xai', apiKey: crypto.randomUUID() }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ unresolvedBingProviderSecrets: [saved] })
  for (const list of [[imported], [imported, saved], [null, imported], []]) {
    await importDataIntoStorage(Browser.storage.local, { unresolvedBingProviderSecrets: list })
    const config = await getUserConfig()
    assert.equal('unresolvedBingProviderSecrets' in config, false)
    assert.deepEqual(config.providerSecrets, {})
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, [saved, imported])
  }
})

test('a keyed import saves recovery entries before a reload or the next restore', async () => {
  const storage = Browser.storage.local
  const key = () => ({ providerId: 'proxy', apiKey: crypto.randomUUID() })
  const primary = key()
  const extra = key()
  const incoming = key()
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
  await importDataIntoStorage(storage, {
    customOpenAIProviders: [{ id: 'proxy', chatCompletionsUrl: 'https://proxy.example/chat' }],
    activeApiModes: [],
    customApiModes: [
      { ...retired, ...primary },
      { ...retired, itemName: 'bingFreeSydney', ...extra },
    ],
  })

  const restored = await storage.get(null)
  assert.deepEqual(restored.unresolvedBingProviderSecrets, [extra])
  assert.equal(restored.providerSecrets.proxy, primary.apiKey)
  assert.equal(
    restored.customApiModes.some((mode) => mode.apiKey),
    false,
  )

  await Promise.all([
    importDataIntoStorage(storage, { unresolvedBingProviderSecrets: [incoming] }),
    getUserConfig(),
  ])
  const backup = prepareExportData(await storage.get(null))
  assert.deepEqual(backup.unresolvedBingProviderSecrets, [extra, incoming])
  assert.deepEqual((await getUserConfig()).providerSecrets, { proxy: primary.apiKey })
})

test('unresolved keys survive migration and export without entering the live config', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'xai',
    apiKey: crypto.randomUUID(),
  }
  const builtin = crypto.randomUUID()
  const existing = { providerId: 'previous', apiKey: crypto.randomUUID() }
  const expected = [existing, { providerId: 'xai', apiKey: retired.apiKey }]
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({ unresolvedBingProviderSecrets: [existing] })
  await importDataIntoStorage(Browser.storage.local, {
    xaiApiKey: builtin,
    providerSecrets: { xai: builtin },
    apiMode: retired,
    customApiModes: [retired],
    customOpenAIProviders: [
      { id: 'xai', chatCompletionsUrl: 'https://first.example/v1' },
      { id: 'xai', chatCompletionsUrl: 'https://second.example/v1' },
    ],
  })
  for (let read = 0; read < 2; read++) {
    const config = await getUserConfig()
    assert.deepEqual(config.providerSecrets, { xai: builtin })
    assert.equal('unresolvedBingProviderSecrets' in config, false)
    assert.equal(config.apiMode.apiKey, '')
    const backup = prepareExportData(await Browser.storage.local.get(null))
    assert.deepEqual(backup.unresolvedBingProviderSecrets, expected)
  }
})

test('a retired key does not make a disabled provider a match for a URL-only mode', async () => {
  const apiKey = crypto.randomUUID()
  const customUrl = 'https://proxy.example/chat'
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Proxy',
    customUrl,
  }
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'proxy',
    apiKey,
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    providerSecrets: { proxy: apiKey },
    customOpenAIProviders: [
      { id: 'proxy', chatCompletionsUrl: customUrl, enabled: false },
      { id: 'proxy-2', chatCompletionsUrl: customUrl, enabled: true },
    ],
  })
  await importDataIntoStorage(Browser.storage.local, { customApiModes: [mode, retired] })
  const config = await getUserConfig()
  const apiMode = config.customApiModes.find((item) => item.customName === mode.customName)
  const request = resolveOpenAICompatibleRequest(config, { apiMode })
  assert.equal(request?.providerId, 'proxy-2')
  assert.equal(request.apiKey, '')
  assert.equal(config.providerSecrets.proxy, apiKey)
})
