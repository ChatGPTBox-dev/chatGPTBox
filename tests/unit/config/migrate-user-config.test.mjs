import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import Browser from 'webextension-polyfill'
import { defaultApiModeIds, getUserConfig } from '../../../src/config/index.mjs'
import {
  getApiModesFromConfig,
  modelNameToApiMode,
} from '../../../src/utils/model-name-convert.mjs'
import { resolveOpenAICompatibleRequest } from '../../../src/services/apis/provider-registry.mjs'
import { buildSelectedModeProviderSecretOverrideUpdate } from '../../../src/popup/sections/provider-secret-utils.mjs'

const newlyReservedBuiltinProviders = [
  { id: 'xai', legacyKey: 'xaiApiKey' },
  { id: 'nvidia-nim', legacyKey: 'nvidiaNimApiKey' },
  { id: 'mistral', legacyKey: 'mistralApiKey' },
  { id: 'xindu', legacyKey: 'xinduApiKey' },
]

function createCustomApiMode(overrides = {}) {
  return {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'custom-model',
    customUrl: '',
    apiKey: '',
    providerId: '',
    active: true,
    ...overrides,
  }
}

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
})

test('getUserConfig promotes legacy customUrl into custom provider and migrates legacy custom key', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiKey: 'legacy-custom-key',
    customApiModes: [
      createCustomApiMode({
        customName: 'My Proxy',
        customUrl,
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'My Proxy')
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.id === migratedMode.providerId,
  )

  assert.equal(Boolean(migratedMode.providerId), true)
  assert.equal(migratedMode.customUrl, '')
  assert.equal(migratedProvider.chatCompletionsUrl, customUrl)
  assert.equal(config.providerSecrets[migratedMode.providerId], 'legacy-custom-key')
})

test('getUserConfig migrates legacy model keys in selected config fields', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    modelName: 'chatgptFree4o',
    activeApiModes: [
      'chatgptFree4o',
      'chatgptFree4oMini',
      'claude2Api',
      'moonshot_k2',
      'openRouter_deepseek_deepseek_chat_v3_0324_free',
    ],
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
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(config.modelName, 'chatgptFree4oMini')
  assert.equal(storage.modelName, 'chatgptFree4oMini')
  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(
    config.customApiModes.map((apiMode) => apiMode.itemName),
    [
      'chatgptFree4oMini',
      'claudeSonnet46Api',
      'moonshot_k2_5',
      'openRouter_deepseek_v4_flash',
      'aiml_openai_gpt_5_5',
    ],
  )
  assert.deepEqual(storage.activeApiModes, config.activeApiModes)
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
  assert.equal(config.apiMode.groupName, 'claudeApiModelKeys')
  assert.equal(config.apiMode.itemName, 'claudeSonnet46Api')
  assert.equal(storage.apiMode.itemName, 'claudeSonnet46Api')
  assert.equal(config.customApiModes.at(-1).groupName, 'aimlModelKeys')
  assert.equal(config.customApiModes.at(-1).itemName, 'aiml_openai_gpt_5_5')
  assert.equal(storage.customApiModes.at(-1).itemName, 'aiml_openai_gpt_5_5')
})

test('getUserConfig reuses custom mode key promoted earlier in the same migration pass', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'Legacy Custom Key',
        apiKey: 'legacy-custom-key',
      }),
      createCustomApiMode({
        customName: 'URL Proxy',
        customUrl,
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'URL Proxy')

  assert.equal(config.providerSecrets['legacy-custom-default'], 'legacy-custom-key')
  assert.equal(config.providerSecrets[migratedMode.providerId], 'legacy-custom-key')
})

test('getUserConfig reuses custom mode key promoted later in the same migration pass', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'URL Proxy',
        customUrl,
      }),
      createCustomApiMode({
        customName: 'Legacy Custom Key',
        apiKey: 'legacy-custom-key',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'URL Proxy')

  assert.equal(config.providerSecrets['legacy-custom-default'], 'legacy-custom-key')
  assert.equal(config.providerSecrets[migratedMode.providerId], 'legacy-custom-key')
})

test('getUserConfig reuses custom mode key for selected customUrl migration in the same pass', async () => {
  const customUrl = 'https://selected-proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'Legacy Custom Key',
        apiKey: 'legacy-custom-key',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'Selected URL Proxy',
      customUrl,
    }),
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets['legacy-custom-default'], 'legacy-custom-key')
  assert.equal(config.providerSecrets[config.apiMode.providerId], 'legacy-custom-key')
})

test('getUserConfig reuses selected custom mode key for earlier customUrl migration', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'URL Proxy',
        customUrl,
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'Selected Legacy Custom Key',
      apiKey: 'legacy-custom-key',
    }),
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'URL Proxy')

  assert.equal(config.providerSecrets['legacy-custom-default'], 'legacy-custom-key')
  assert.equal(config.providerSecrets[migratedMode.providerId], 'legacy-custom-key')
})

test('getUserConfig keeps raw-id provider secret when custom provider id is renamed', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      OpenAI: 'custom-provider-secret',
      openai: 'builtin-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'OpenAI',
        name: 'My OpenAI Proxy',
        chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: 'OpenAI',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'My OpenAI Proxy',
  )
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'proxy-mode')

  assert.equal(migratedProvider.id, 'openai-2')
  assert.equal(migratedMode.providerId, 'openai-2')
  assert.equal(config.providerSecrets.openai, 'builtin-provider-secret')
  assert.equal(config.providerSecrets['openai-2'], 'custom-provider-secret')
})

test('getUserConfig preserves normalized sourceProviderId on custom providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'Selected Mode OpenAI',
        name: 'Selected Mode OpenAI',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
        sourceProviderId: ' OpenAI ',
      },
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode OpenAI',
  )

  assert.equal(migratedProvider.sourceProviderId, 'openai')
})

test('getUserConfig persists normalization-only sourceProviderId migrations', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'Selected Mode OpenAI',
        name: 'Selected Mode OpenAI',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
        sourceProviderId: ' OpenAI ',
      },
    ],
  })

  await getUserConfig()
  const storedConfig = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  const storedProvider = storedConfig.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode OpenAI',
  )

  assert.equal(storedProvider.sourceProviderId, 'openai')
})

test('getUserConfig persists provider lineage and path normalization by itself', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: newlyReservedBuiltinProviders.map(({ id }) => id),
    providerSecrets: {},
    customApiModes: [],
    activeApiModes: [],
    knownApiModeDefaultIds: defaultApiModeIds,
    customOpenAIProviders: [
      {
        id: 'foo',
        name: 'Foo Proxy',
        baseUrl: '',
        chatCompletionsPath: 'v1/chat/completions',
        completionsPath: 'v1/completions',
        chatCompletionsUrl: 'https://foo.example.com/v1/chat/completions',
        completionsUrl: '',
        enabled: true,
        allowLegacyResponseField: true,
        legacyProviderIds: ['FOO', 'Old_Id', 'old-id'],
      },
    ],
  })

  await getUserConfig()
  const storedProvider = globalThis.__TEST_BROWSER_SHIM__.getStorage().customOpenAIProviders[0]

  assert.equal(storedProvider.chatCompletionsPath, '/v1/chat/completions')
  assert.equal(storedProvider.completionsPath, '/v1/completions')
  assert.deepEqual(storedProvider.legacyProviderIds, ['old-id'])
})

test('getUserConfig keeps an explicit ID, source reference and key ahead of a generated ID', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: { 'custom-provider-1': 'existing-key' },
    customOpenAIProviders: [
      {
        id: '',
        name: 'Generated Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
      {
        id: 'custom-provider-1',
        name: 'Existing Proxy',
        chatCompletionsUrl: 'https://proxy2.example.com/v1/chat/completions',
      },
      {
        id: 'Selected Mode Proxy',
        name: 'Selected Mode Proxy',
        chatCompletionsUrl: 'https://proxy3.example.com/v1/chat/completions',
        sourceProviderId: 'custom-provider-1',
      },
    ],
  })

  const config = await getUserConfig()
  const [generated, existing, materialized] = config.customOpenAIProviders
  assert.equal(generated.id, 'custom-provider-1-2')
  assert.equal(existing.id, 'custom-provider-1')
  assert.equal(materialized.sourceProviderId, existing.id)
  assert.equal(config.providerSecrets[existing.id], 'existing-key')
  assert.equal(config.providerSecrets[generated.id], undefined)
})

test('a mode can revert to its parent key after a custom provider is renamed', async () => {
  const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId: 'xindu' })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    providerSecrets: { xindu: 'shared', solo: 'override' },
    customOpenAIProviders: [
      { id: 'xindu', name: 'Shared proxy', baseUrl: 'https://proxy.example.com' },
      {
        id: 'solo',
        name: 'Mode override',
        baseUrl: 'https://proxy.example.com',
        sourceProviderId: 'xindu',
      },
    ],
    apiMode: mode,
    customApiModes: [mode],
  })

  const savedMode = (settings) =>
    settings.customApiModes.find((m) => m.customName === mode.customName)
  for (let read = 0; read < 2; read++) {
    const config = await getUserConfig()
    const override = config.customOpenAIProviders.find((p) => p.id === 'solo')
    assert.equal(override.sourceProviderId, 'xindu-2')
    assert.equal(config.apiMode.sourceProviderId, 'xindu-2')
    assert.equal(savedMode(config).sourceProviderId, 'xindu-2')
    assert.equal(config.providerSecrets['xindu-2'], 'shared')
    for (const key of ['shared', '']) {
      const { configUpdate, sessionMigration, cleanupCandidateProviderId } =
        buildSelectedModeProviderSecretOverrideUpdate(
          config,
          override.id,
          key,
          override,
          config.customOpenAIProviders,
        )
      assert.equal(configUpdate.apiMode.providerId, 'xindu-2')
      assert.equal(savedMode(configUpdate).providerId, 'xindu-2')
      assert.equal(configUpdate.apiMode.sourceProviderId, undefined)
      assert.equal(configUpdate.providerSecrets, undefined)
      assert.equal(sessionMigration.toProviderId, 'xindu-2')
      assert.equal(cleanupCandidateProviderId, override.id)
    }
  }
})

test('duplicate source IDs restore only the parent with the matching chat endpoint', async () => {
  const parent = (name) => {
    const customUrl = `https://${name}.example.com/v1/chat/completions`
    return {
      provider: { id: 'xindu', name, chatCompletionsUrl: customUrl },
      mode: createCustomApiMode({ providerId: 'xindu', customName: name, customUrl, apiKey: name }),
    }
  }
  const a = parent('first')
  const b = parent('second')
  const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId: 'xindu' })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    providerSecrets: { solo: 'override' },
    xinduApiKey: 'builtin',
    customOpenAIProviders: [
      a.provider,
      b.provider,
      { id: 'solo', sourceProviderId: 'xindu', baseUrl: 'https://second.example.com/v1/' },
    ],
    apiMode: mode,
    customApiModes: [a.mode, b.mode, mode],
  })

  const config = await getUserConfig()
  const [, second, child] = config.customOpenAIProviders
  assert.equal(child.sourceProviderId, second.id)
  assert.equal(config.apiMode.sourceProviderId, second.id)
  assert.equal(
    config.customApiModes.find((m) => m.providerId === 'solo').sourceProviderId,
    second.id,
  )
  assert.equal(config.providerSecrets[second.id], 'second')
  const update = buildSelectedModeProviderSecretOverrideUpdate(
    config,
    child.id,
    'second',
    child,
    config.customOpenAIProviders,
  )
  assert.equal(update.sessionMigration.toProviderId, second.id)
  assert.equal(update.configUpdate.apiMode.providerId, second.id)
  assert.equal(config.providerSecrets.xindu, 'builtin')
})

test('ambiguous renamed parents leave a key override independent', async () => {
  const baseUrl = 'https://proxy.example.com/v1'
  const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId: 'xindu' })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    providerSecrets: { solo: 'override' },
    xinduApiKey: 'builtin',
    customOpenAIProviders: [
      { id: 'xindu', baseUrl },
      { id: 'xindu', baseUrl },
      { id: 'solo', baseUrl, sourceProviderId: 'xindu' },
    ],
    apiMode: mode,
    customApiModes: [mode],
  })

  for (let read = 0; read < 2; read++) {
    const config = await getUserConfig()
    assert.equal(config.customOpenAIProviders[2].sourceProviderId, undefined)
    assert.equal(config.apiMode.sourceProviderId, undefined)
    assert.equal(
      config.customApiModes.find((m) => m.providerId === 'solo').sourceProviderId,
      undefined,
    )
    assert.equal(config.providerSecrets.solo, 'override')
    assert.equal(config.providerSecrets.xindu, 'builtin')
  }
})

test('an exact custom source survives a shared URL or an edited parent endpoint', async () => {
  const originalUrl = 'https://original.example.com/v1/chat/completions'
  const changedUrl = 'https://changed.example.com/v1/chat/completions'
  const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId: 'xindu' })
  for (const url of [originalUrl, changedUrl]) {
    const lower = { id: 'xindu', name: 'Lower', chatCompletionsUrl: url }
    const upper = { id: 'Xindu', name: 'Upper', chatCompletionsUrl: originalUrl }
    for (const parents of [[upper, lower], [lower, upper], [lower]]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 2,
        customOpenAIProviders: [
          ...parents,
          { id: 'solo', sourceProviderId: 'xindu', chatCompletionsUrl: originalUrl },
        ],
        providerSecrets: { xindu: 'lower', Xindu: 'upper', solo: 'override' },
        xinduApiKey: 'builtin',
        customApiModes: [mode],
        apiMode: mode,
      })
      const config = await getUserConfig()
      const parent = config.customOpenAIProviders.find((p) => p.name === 'Lower')
      const child = config.customOpenAIProviders.find((p) => p.id === 'solo')
      assert.equal(child.sourceProviderId, parent.id)
      assert.equal(config.apiMode.sourceProviderId, parent.id)
      assert.equal(
        config.customApiModes.find((m) => m.providerId === 'solo').sourceProviderId,
        parent.id,
      )
      const { configUpdate } = buildSelectedModeProviderSecretOverrideUpdate(
        config,
        child.id,
        '',
        child,
        config.customOpenAIProviders,
      )
      const restored = resolveOpenAICompatibleRequest(config, { apiMode: configUpdate.apiMode })
      assert.equal(restored.requestUrl, url)
      assert.equal(restored.apiKey, 'lower')
    }
  }
})

test('a normalized source follows the matching custom endpoint after a rename', async () => {
  const url = 'https://shared.example.com/v1/chat/completions'
  const parent = { id: 'Xindu', name: 'Shared', chatCompletionsUrl: url }
  const sibling = { id: 'xindu', baseUrl: 'https://other.example.com' }
  const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId: 'xindu' })
  const migrated = { ...parent, id: 'saved', legacyProviderIds: ['xindu'] }
  for (const parents of [[parent], [parent, sibling], [sibling, parent], [migrated]]) {
    const source = parents.find((p) => p.name === 'Shared')
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      providerSecrets: { [source.id]: 'shared', solo: 'override', xindu: 'builtin' },
      xinduApiKey: 'builtin',
      customOpenAIProviders: [
        ...parents,
        { id: 'solo', sourceProviderId: 'xindu', baseUrl: 'https://shared.example.com/v1/' },
      ],
      apiMode: mode,
      customApiModes: [mode],
    })

    const config = await getUserConfig()
    const shared = config.customOpenAIProviders.find((p) => p.name === 'Shared')
    const child = config.customOpenAIProviders.find((p) => p.id === 'solo')
    assert.equal(child.sourceProviderId, shared.id)
    assert.equal(config.apiMode.sourceProviderId, shared.id)
    const saved = config.customApiModes.find((m) => m.providerId === child.id)
    assert.equal(saved.sourceProviderId, shared.id)
    const update = buildSelectedModeProviderSecretOverrideUpdate(
      config,
      child.id,
      'shared',
      child,
      config.customOpenAIProviders,
    )
    assert.equal(update.sessionMigration.toProviderId, shared.id)
    assert.equal(config.providerSecrets.xindu, 'builtin')
  }
})

test('clearing a builtin override does not follow an unrelated custom alias', async () => {
  const baseUrl = 'https://xindu.xyz/v1'
  const other = 'https://other.example.com'
  for (const parent of [
    { id: 'Xindu', baseUrl: other },
    { id: 'Xindu', baseUrl },
    { id: 'xindu', baseUrl: other },
    { id: 'previous', baseUrl: other, legacyProviderIds: ['xindu'] },
  ]) {
    const sourceProviderId = parent.id === 'previous' ? 'Xindu' : 'xindu'
    const mode = createCustomApiMode({ providerId: 'solo', sourceProviderId })
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      completedBuiltinProviderIdMigrations: ['xindu'],
      providerSecrets: { [parent.id]: 'other', solo: 'override' },
      xinduApiKey: 'builtin',
      customOpenAIProviders: [parent, { id: 'solo', sourceProviderId, baseUrl }],
      apiMode: mode,
      customApiModes: [mode],
    })

    const config = await getUserConfig()
    const [, child] = config.customOpenAIProviders
    assert.equal(child.sourceProviderId, 'xindu')
    assert.equal(config.apiMode.sourceProviderId, 'xindu')
    const update = buildSelectedModeProviderSecretOverrideUpdate(
      config,
      child.id,
      '',
      child,
      config.customOpenAIProviders,
    )
    await Browser.storage.local.set(update.configUpdate)
    const restored = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(restored, { apiMode: restored.apiMode })
    assert.equal(request.requestUrl, baseUrl + '/chat/completions')
    assert.equal(request.apiKey, '')
    assert.equal(restored.providerSecrets.xindu, 'builtin')
    assert.equal(update.sessionMigration, null)
  }
})

test('getUserConfig preserves builtin sourceProviderId when unrelated custom provider collides', async () => {
  const mode = createCustomApiMode({
    providerId: 'selected-mode-openai',
    sourceProviderId: 'openai',
  })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    apiMode: mode,
    customApiModes: [mode],
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'OpenAI',
        name: 'My OpenAI Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
      {
        id: 'Selected Mode OpenAI',
        name: 'Selected Mode OpenAI',
        chatCompletionsUrl: 'https://proxy2.example.com/v1/chat/completions',
        sourceProviderId: 'openai',
      },
    ],
  })

  const config = await getUserConfig()
  const migratedCollidingProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'My OpenAI Proxy',
  )
  const migratedMaterializedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode OpenAI',
  )

  assert.equal(migratedCollidingProvider.id, 'openai-2')
  assert.equal(migratedMaterializedProvider.sourceProviderId, 'openai')
  assert.equal(config.apiMode.sourceProviderId, 'openai')
  assert.equal(
    config.customApiModes.find((m) => m.providerId === mode.providerId).sourceProviderId,
    'openai',
  )
})

test('getUserConfig remaps colliding custom sourceProviderId instead of treating it as builtin', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'OpenAI',
        name: 'My OpenAI Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
      {
        id: 'Selected Mode OpenAI Clone',
        name: 'Selected Mode OpenAI Clone',
        chatCompletionsUrl: 'https://proxy2.example.com/v1/chat/completions',
        sourceProviderId: 'OpenAI',
      },
    ],
  })

  const config = await getUserConfig()
  const migratedCollidingProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'My OpenAI Proxy',
  )
  const migratedMaterializedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode OpenAI Clone',
  )

  assert.equal(migratedCollidingProvider.id, 'openai-2')
  assert.equal(migratedMaterializedProvider.sourceProviderId, 'openai-2')
})

test('getUserConfig preserves unchanged duplicate raw-id sourceProviderId targets', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'foo',
        name: 'Primary Foo Proxy',
        chatCompletionsUrl: 'https://proxy-a.example.com/v1/chat/completions',
      },
      {
        id: 'foo',
        name: 'Duplicate Foo Proxy',
        chatCompletionsUrl: 'https://proxy-b.example.com/v1/chat/completions',
      },
      {
        id: 'Selected Mode Foo',
        name: 'Selected Mode Foo',
        chatCompletionsUrl: 'https://proxy-c.example.com/v1/chat/completions',
        sourceProviderId: 'foo',
      },
    ],
  })

  const config = await getUserConfig()
  const primaryProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Primary Foo Proxy',
  )
  const duplicateProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Duplicate Foo Proxy',
  )
  const migratedMaterializedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode Foo',
  )

  assert.equal(primaryProvider.id, 'foo')
  assert.equal(duplicateProvider.id, 'foo-2')
  assert.equal(migratedMaterializedProvider.sourceProviderId, 'foo')
})

test('getUserConfig does not reuse builtin provider secret for renamed colliding custom provider', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      openai: 'builtin-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'OpenAI',
        name: 'My OpenAI Proxy',
        chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: 'OpenAI',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'My OpenAI Proxy',
  )
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'proxy-mode')

  assert.equal(migratedProvider.id, 'openai-2')
  assert.equal(migratedMode.providerId, 'openai-2')
  assert.equal(config.providerSecrets.openai, 'builtin-provider-secret')
  assert.equal(config.providerSecrets['openai-2'], undefined)
})

test('getUserConfig keeps a raw-id secret on unchanged and renamed duplicate providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      MyProxy: 'shared-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'MyProxy',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: 'MyProxy',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()
  const primaryProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Primary Proxy',
  )
  const duplicateProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Duplicate Proxy',
  )

  assert.equal(primaryProvider.id, 'myproxy')
  assert.equal(duplicateProvider.id, 'myproxy-2')
  assert.equal(config.providerSecrets.myproxy, 'shared-provider-secret')
  assert.equal(config.providerSecrets['myproxy-2'], 'shared-provider-secret')
  assert.equal(Object.hasOwn(config.providerSecrets, 'MyProxy'), false)
})

test('getUserConfig keeps a shared secret on already-normalized duplicate providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      myproxy: 'shared-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: 'myproxy',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.myproxy, 'shared-provider-secret')
  assert.equal(config.providerSecrets['myproxy-2'], 'shared-provider-secret')
})

test('getUserConfig keeps distinct secrets for canonically duplicate provider IDs', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      Foo: 'primary-provider-secret',
      foo: 'duplicate-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'Foo',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: 'foo',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.foo, 'primary-provider-secret')
  assert.equal(config.providerSecrets['foo-2'], 'duplicate-provider-secret')
  assert.equal(Object.hasOwn(config.providerSecrets, 'Foo'), false)
})

test('getUserConfig keeps asymmetric secrets on their raw canonical provider', async () => {
  const providers = [
    {
      id: 'Foo',
      name: 'Uppercase Proxy',
      chatCompletionsUrl: 'https://uppercase.example.com/v1/chat/completions',
    },
    {
      id: 'foo',
      name: 'Lowercase Proxy',
      chatCompletionsUrl: 'https://lowercase.example.com/v1/chat/completions',
    },
  ]

  for (const orderedProviders of [providers, [...providers].reverse()]) {
    for (const [secretId, secret, expectedUpperSecret, expectedLowerSecret] of [
      ['Foo', 'uppercase-secret', 'uppercase-secret', undefined],
      ['foo', 'lowercase-secret', undefined, 'lowercase-secret'],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 0,
        providerSecrets: { [secretId]: secret },
        customOpenAIProviders: orderedProviders,
      })

      const config = await getUserConfig()
      const uppercaseProvider = config.customOpenAIProviders.find(
        (provider) => provider.name === 'Uppercase Proxy',
      )
      const lowercaseProvider = config.customOpenAIProviders.find(
        (provider) => provider.name === 'Lowercase Proxy',
      )

      assert.equal(config.providerSecrets[uppercaseProvider.id], expectedUpperSecret)
      assert.equal(config.providerSecrets[lowercaseProvider.id], expectedLowerSecret)

      const remigratedConfig = await getUserConfig()
      assert.deepEqual(remigratedConfig.customOpenAIProviders, config.customOpenAIProviders)
      assert.deepEqual(remigratedConfig.providerSecrets, config.providerSecrets)
    }
  }
})

test('getUserConfig uses raw IDs to remap modes for canonically duplicate providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      Foo: 'primary-provider-secret',
      foo: 'duplicate-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'Foo',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: 'foo',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({ customName: 'Primary mode', providerId: 'Foo' }),
      createCustomApiMode({ customName: 'Duplicate mode', providerId: 'foo' }),
    ],
    apiMode: createCustomApiMode({ customName: 'Duplicate mode', providerId: 'foo' }),
  })

  const config = await getUserConfig()
  const primaryMode = config.customApiModes.find((mode) => mode.customName === 'Primary mode')
  const duplicateMode = config.customApiModes.find((mode) => mode.customName === 'Duplicate mode')

  assert.equal(primaryMode.providerId, 'foo')
  assert.equal(duplicateMode.providerId, 'foo-2')
  assert.equal(config.apiMode.providerId, 'foo-2')
  assert.equal(
    resolveOpenAICompatibleRequest(config, { apiMode: primaryMode })?.apiKey,
    'primary-provider-secret',
  )
  assert.equal(
    resolveOpenAICompatibleRequest(config, { apiMode: duplicateMode })?.apiKey,
    'duplicate-provider-secret',
  )
})

test('getUserConfig keeps selected raw provider ID distinct in matching mode signatures', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      Foo: 'primary-provider-secret',
      foo: 'duplicate-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'Foo',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: 'foo',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({ customName: 'Shared mode', providerId: 'Foo' }),
      createCustomApiMode({ customName: 'Shared mode', providerId: 'foo' }),
    ],
    apiMode: createCustomApiMode({ customName: 'Shared mode', providerId: 'Foo' }),
  })

  const config = await getUserConfig()

  assert.deepEqual(
    config.customApiModes
      .filter((mode) => mode.customName === 'Shared mode')
      .map((mode) => mode.providerId),
    ['foo', 'foo-2'],
  )
  assert.equal(config.apiMode.providerId, 'foo')
  assert.equal(config.providerSecrets[config.apiMode.providerId], 'primary-provider-secret')
})

test('getUserConfig preserves selected raw provider disambiguation without a listed match', async () => {
  for (const [listedProviderId, selectedProviderId, migratedListedId, migratedSelectedId] of [
    ['Foo', 'foo', 'foo', 'foo-2'],
    ['foo', 'Foo', 'foo-2', 'foo'],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 0,
      providerSecrets: {
        Foo: 'primary-provider-secret',
        foo: 'duplicate-provider-secret',
      },
      customOpenAIProviders: [
        {
          id: 'Foo',
          name: 'Primary Proxy',
          chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
        },
        {
          id: 'foo',
          name: 'Duplicate Proxy',
          chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
        },
      ],
      customApiModes: [
        createCustomApiMode({ customName: 'Shared mode', providerId: listedProviderId }),
      ],
      apiMode: createCustomApiMode({
        customName: 'Shared mode',
        providerId: selectedProviderId,
      }),
    })

    const config = await getUserConfig()
    const migratedMode = config.customApiModes.find((mode) => mode.customName === 'Shared mode')

    assert.equal(migratedMode.providerId, migratedListedId)
    assert.equal(config.apiMode.providerId, migratedSelectedId)
  }
})

test('getUserConfig reuses key promotion for canonically equivalent selected provider ID', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: { MyProxy: 'provider-key' },
    customOpenAIProviders: [
      {
        id: 'MyProxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'Shared mode',
        providerId: 'MyProxy',
        apiKey: 'mode-key',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'Shared mode',
      providerId: 'myproxy',
      apiKey: 'mode-key',
    }),
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'Shared mode')

  assert.equal(migratedMode.providerId, 'shared-mode')
  assert.equal(config.apiMode.providerId, migratedMode.providerId)
  assert.equal(config.providerSecrets[migratedMode.providerId], 'mode-key')
  assert.equal(
    config.customOpenAIProviders.some((provider) => provider.id === 'shared-mode-2'),
    false,
  )
})

test('getUserConfig remaps modes for duplicate newly reserved provider IDs', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    providerSecrets: {
      XAI: 'uppercase-provider-secret',
      xai: 'lowercase-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'XAI',
        name: 'Uppercase xAI Proxy',
        chatCompletionsUrl: 'https://uppercase.example.com/v1/chat/completions',
      },
      {
        id: 'xai',
        name: 'Lowercase xAI Proxy',
        chatCompletionsUrl: 'https://lowercase.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({ customName: 'Uppercase mode', providerId: 'XAI' }),
      createCustomApiMode({ customName: 'Lowercase mode', providerId: 'xai' }),
    ],
  })

  const config = await getUserConfig()
  const uppercaseMode = config.customApiModes.find((mode) => mode.customName === 'Uppercase mode')
  const lowercaseMode = config.customApiModes.find((mode) => mode.customName === 'Lowercase mode')

  assert.equal(uppercaseMode.providerId, 'xai-2')
  assert.equal(lowercaseMode.providerId, 'xai-3')
  assert.equal(
    resolveOpenAICompatibleRequest(config, { apiMode: uppercaseMode })?.apiKey,
    'uppercase-provider-secret',
  )
  assert.equal(
    resolveOpenAICompatibleRequest(config, { apiMode: lowercaseMode })?.apiKey,
    'lowercase-provider-secret',
  )
})

test('getUserConfig keeps a reserved canonical secret on its exact raw provider', async () => {
  for (const { id } of newlyReservedBuiltinProviders) {
    const canonicalAliasProvider = {
      id: id.toUpperCase(),
      name: 'Canonical alias provider',
      chatCompletionsUrl: 'https://alias.example.com/v1/chat/completions',
    }
    const exactProvider = {
      id,
      name: 'Exact provider',
      chatCompletionsUrl: 'https://exact.example.com/v1/chat/completions',
    }

    for (const customOpenAIProviders of [
      [canonicalAliasProvider, exactProvider],
      [exactProvider, canonicalAliasProvider],
    ]) {
      globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
        configSchemaVersion: 1,
        providerSecrets: { [id]: 'exact-provider-secret' },
        customOpenAIProviders,
      })

      const config = await getUserConfig()
      const canonicalAlias = config.customOpenAIProviders.find(
        (provider) => provider.name === canonicalAliasProvider.name,
      )
      const exact = config.customOpenAIProviders.find(
        (provider) => provider.name === exactProvider.name,
      )

      assert.equal(config.providerSecrets[canonicalAlias.id], undefined)
      assert.equal(config.providerSecrets[exact.id], 'exact-provider-secret')
    }
  }
})

test('getUserConfig prefers normalized provider secret when raw alias is explicitly empty', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      'My Proxy': '',
      'my-proxy': 'normalized-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'my-proxy',
        name: 'Primary Proxy',
        chatCompletionsUrl: 'https://primary.example.com/v1/chat/completions',
      },
      {
        id: ' My Proxy ',
        name: 'Duplicate Proxy',
        chatCompletionsUrl: 'https://duplicate.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()
  const duplicateProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Duplicate Proxy',
  )

  assert.equal(duplicateProvider.id, 'my-proxy-2')
  assert.equal(config.providerSecrets['my-proxy'], 'normalized-provider-secret')
  assert.equal(config.providerSecrets['my-proxy-2'], 'normalized-provider-secret')
  assert.equal(Object.hasOwn(config.providerSecrets, 'My Proxy'), false)
})

test('getUserConfig keeps empty providerSecrets entry instead of restoring legacy key', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      openai: '',
    },
    apiKey: 'legacy-openai-key',
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.openai, '')
  assert.equal(config.apiKey, '')
})

test('getUserConfig migrates raw-id provider secret when provider id is normalized only', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      MyProxy: 'raw-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'MyProxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: 'MyProxy',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'My Proxy',
  )
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'proxy-mode')

  assert.equal(migratedProvider.id, 'myproxy')
  assert.equal(migratedMode.providerId, 'myproxy')
  assert.equal(config.providerSecrets.myproxy, 'raw-provider-secret')
})

test('getUserConfig trims whitespace when normalizing custom provider ids in modes', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      MyProxy: 'raw-provider-secret',
    },
    customOpenAIProviders: [
      {
        id: 'MyProxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: ' myproxy ',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'selected-proxy-mode',
      providerId: ' MyProxy ',
    }),
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'proxy-mode')

  assert.equal(migratedMode.providerId, 'myproxy')
  assert.equal(config.apiMode.providerId, 'myproxy')
  assert.equal(config.providerSecrets.myproxy, 'raw-provider-secret')
})

test('getUserConfig reuses existing custom provider when legacy customUrl only differs by trailing slash', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-with-slash',
        customUrl: 'https://proxy.example.com/v1/chat/completions/',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'mode-with-slash')

  assert.equal(config.customOpenAIProviders.length, 1)
  assert.equal(migratedMode.providerId, 'myproxy')
  assert.equal(migratedMode.customUrl, '')
})

test('getUserConfig reuses existing custom provider for selected mode when legacy customUrl only differs by trailing slash', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    apiMode: createCustomApiMode({
      customName: 'selected-mode',
      customUrl: 'https://proxy.example.com/v1/chat/completions/',
    }),
  })

  const config = await getUserConfig()

  assert.equal(config.customOpenAIProviders.length, 1)
  assert.equal(config.apiMode.providerId, 'myproxy')
  assert.equal(config.apiMode.customUrl, '')
})

test('getUserConfig defaults custom provider allowLegacyResponseField to true when absent', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: 'myproxy',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.id === 'myproxy',
  )

  assert.equal(migratedProvider.allowLegacyResponseField, true)
})

test('getUserConfig preserves explicit false allowLegacyResponseField on custom providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
        allowLegacyResponseField: false,
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'proxy-mode',
        providerId: 'myproxy',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedProvider = config.customOpenAIProviders.find(
    (provider) => provider.id === 'myproxy',
  )

  assert.equal(migratedProvider.allowLegacyResponseField, false)
})

test('getUserConfig preserves distinct selected and listed custom mode apiKeys', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      myproxy: 'provider-level-key',
    },
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-key-override',
        providerId: 'myproxy',
        apiKey: 'mode-level-key',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'selected-mode-key-override',
      providerId: 'myproxy',
      apiKey: 'selected-mode-level-key',
    }),
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'mode-key-override')
  const selectedProviderId = config.apiMode.providerId

  assert.equal(config.providerSecrets.myproxy, 'provider-level-key')
  assert.notEqual(migratedMode.providerId, 'myproxy')
  assert.notEqual(selectedProviderId, 'myproxy')
  assert.notEqual(migratedMode.providerId, selectedProviderId)
  assert.equal(config.providerSecrets[migratedMode.providerId], 'mode-level-key')
  assert.equal(config.providerSecrets[selectedProviderId], 'selected-mode-level-key')
  assert.equal(migratedMode.apiKey, '')
  assert.equal(config.apiMode.apiKey, '')
})

test('getUserConfig splits conflicting custom mode apiKeys into separate providers', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-a',
        providerId: 'myproxy',
        apiKey: 'key-a',
      }),
      createCustomApiMode({
        customName: 'mode-b',
        providerId: 'myproxy',
        apiKey: 'key-b',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'mode-b',
      providerId: 'myproxy',
      apiKey: 'key-b',
    }),
  })

  const config = await getUserConfig()
  const modeA = config.customApiModes.find((mode) => mode.customName === 'mode-a')
  const modeB = config.customApiModes.find((mode) => mode.customName === 'mode-b')

  assert.equal(modeA.providerId, 'myproxy')
  assert.notEqual(modeB.providerId, 'myproxy')
  assert.equal(config.apiMode.providerId, modeB.providerId)
  assert.equal(config.providerSecrets.myproxy, 'key-a')
  assert.equal(config.providerSecrets[modeB.providerId], 'key-b')
  assert.equal(modeA.apiKey, '')
  assert.equal(modeB.apiKey, '')
  assert.equal(config.apiMode.apiKey, '')
})

test('getUserConfig materializes distinct providers for legacy custom default key conflicts', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customModelApiUrl: 'https://legacy.example.com/v1/chat/completions',
    customApiModes: [
      createCustomApiMode({
        customName: 'legacy-a',
        apiKey: 'key-a',
      }),
      createCustomApiMode({
        customName: 'legacy-b',
        apiKey: 'key-b',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'legacy-b',
      apiKey: 'key-b',
    }),
  })

  const config = await getUserConfig()
  const modeA = config.customApiModes.find((mode) => mode.customName === 'legacy-a')
  const modeB = config.customApiModes.find((mode) => mode.customName === 'legacy-b')
  const materializedProvider = config.customOpenAIProviders.find(
    (provider) => provider.id === modeB.providerId,
  )

  assert.equal(modeA.providerId, 'legacy-custom-default')
  assert.notEqual(modeB.providerId, 'legacy-custom-default')
  assert.equal(config.apiMode.providerId, modeB.providerId)
  assert.equal(config.providerSecrets['legacy-custom-default'], 'key-a')
  assert.equal(config.providerSecrets[modeB.providerId], 'key-b')
  assert.equal(materializedProvider.legacyProviderIds, undefined)
  assert.equal(
    materializedProvider.chatCompletionsUrl,
    'https://legacy.example.com/v1/chat/completions',
  )
  const resolvedModeA = resolveOpenAICompatibleRequest(config, {
    apiMode: createCustomApiMode({
      customName: 'legacy-a',
      providerId: 'legacy-custom-default',
    }),
  })
  const resolvedModeB = resolveOpenAICompatibleRequest(config, {
    apiMode: createCustomApiMode({
      customName: 'legacy-b',
      providerId: 'legacy-custom-default',
    }),
  })
  assert.equal(resolvedModeA?.providerId, 'legacy-custom-default')
  assert.equal(resolvedModeA?.apiKey, 'key-a')
  assert.equal(resolvedModeB?.providerId, modeB.providerId)
  assert.equal(resolvedModeB?.apiKey, 'key-b')
  assert.equal(modeA.apiKey, '')
  assert.equal(modeB.apiKey, '')
  assert.equal(config.apiMode.apiKey, '')
})

test('getUserConfig migrates custom mode apiKey into provider secret when provider secret is empty', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: 'myproxy',
        name: 'My Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-key-source',
        providerId: 'myproxy',
        apiKey: 'mode-level-key',
      }),
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find((mode) => mode.customName === 'mode-key-source')

  assert.equal(config.providerSecrets.myproxy, 'mode-level-key')
  assert.equal(migratedMode.apiKey, '')
})

test('getUserConfig keeps existing provider secret when imported legacy key differs', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      openai: 'existing-secret',
    },
    apiKey: 'imported-legacy-secret',
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.openai, 'existing-secret')
})

test('getUserConfig does not overwrite provider secret when imported legacy key is empty', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      openai: 'existing-secret',
    },
    apiKey: '',
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.openai, 'existing-secret')
})

test('getUserConfig clears non-custom mode providerId and migrates mode key to providerSecrets', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      {
        groupName: 'chatgptApiModelKeys',
        itemName: 'chatgptApi35',
        isCustom: false,
        customName: '',
        customUrl: '',
        apiKey: 'sk-from-mode',
        providerId: 'openai',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find(
    (mode) => mode.groupName === 'chatgptApiModelKeys' && mode.itemName === 'chatgptApi4oMini',
  )

  assert.equal(migratedMode.providerId, '')
  assert.equal(migratedMode.apiKey, '')
  assert.equal(config.providerSecrets.openai, 'sk-from-mode')
})

test('getUserConfig keeps empty providerSecrets entry when migrating non-custom mode key', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    providerSecrets: {
      openai: '',
    },
    customApiModes: [
      {
        groupName: 'chatgptApiModelKeys',
        itemName: 'chatgptApi35',
        isCustom: false,
        customName: '',
        customUrl: '',
        apiKey: 'sk-from-mode',
        providerId: 'openai',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()
  const migratedMode = config.customApiModes.find(
    (mode) => mode.groupName === 'chatgptApiModelKeys' && mode.itemName === 'chatgptApi4oMini',
  )

  assert.equal(migratedMode.providerId, '')
  assert.equal(migratedMode.apiKey, '')
  assert.equal(config.providerSecrets.openai, '')
})

test('getUserConfig writes current config schema version during migration', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(config.configSchemaVersion, 2)
  assert.equal(storage.configSchemaVersion, 2)
})

test('getUserConfig keeps untouched profiles on live defaults without persisting a baseline', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
  })

  const config = await getUserConfig()
  await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(config.activeApiModes, defaultApiModeIds)
  assert.deepEqual(config.knownApiModeDefaultIds, [])
  assert.equal(Object.hasOwn(storage, 'activeApiModes'), false)
  assert.equal(Object.hasOwn(storage, 'knownApiModeDefaultIds'), false)
})

test('getUserConfig treats imported null sentinels as an untouched live-default profile', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: null,
    customApiModes: null,
    knownApiModeDefaultIds: null,
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(config.activeApiModes, defaultApiModeIds)
  assert.deepEqual(config.customApiModes, [])
  assert.deepEqual(config.knownApiModeDefaultIds, [])
  assert.equal(Object.hasOwn(storage, 'activeApiModes'), false)
  assert.equal(Object.hasOwn(storage, 'knownApiModeDefaultIds'), false)
})

test('getUserConfig retries live-default sentinel cleanup after remove failure', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: null,
    customApiModes: null,
    knownApiModeDefaultIds: null,
  })

  const originalRemove = Browser.storage.local.remove
  let removeCalls = 0
  t.mock.method(Browser.storage.local, 'remove', async (keys) => {
    removeCalls += 1
    if (removeCalls === 1) throw new Error('remove failed')
    return originalRemove.call(Browser.storage.local, keys)
  })

  const firstConfig = await getUserConfig()
  const storageAfterFailure = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  const secondConfig = await getUserConfig()
  const storageAfterRetry = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(firstConfig.activeApiModes, defaultApiModeIds)
  assert.deepEqual(secondConfig.activeApiModes, defaultApiModeIds)
  assert.equal(storageAfterFailure.activeApiModes, null)
  assert.equal(storageAfterFailure.knownApiModeDefaultIds, null)
  assert.equal(Object.hasOwn(storageAfterRetry, 'activeApiModes'), false)
  assert.equal(Object.hasOwn(storageAfterRetry, 'knownApiModeDefaultIds'), false)
  assert.equal(removeCalls, 2)
})

test('getUserConfig establishes a baseline for old snapshots without backfilling missing defaults', async () => {
  const existingMode = modelNameToApiMode('chatgptFree35')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    activeApiModes: [],
    customApiModes: [existingMode],
  })

  const config = await getUserConfig()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(config.customApiModes, [existingMode])
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig materializes a legacy active-only profile', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    activeApiModes: ['chatgptFree35'],
  })

  const config = await getUserConfig()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(
    config.customApiModes.map((apiMode) => apiMode.itemName),
    ['chatgptFree35'],
  )
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
  assert.notEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig sanitizes malformed legacy active API mode ids before materializing', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    activeApiModes: [null, 1, '', ' chatgptFree35 '],
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(
    config.customApiModes.map((apiMode) => apiMode.itemName),
    ['chatgptFree35'],
  )
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
  assert.deepEqual(storage.activeApiModes, [])
  assert.deepEqual(
    storage.customApiModes.map((apiMode) => apiMode.itemName),
    ['chatgptFree35'],
  )
  assert.deepEqual(storage.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig sanitizes malformed active ids without rematerializing a current baseline', async () => {
  const existingMode = modelNameToApiMode('chatgptFree35')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [null, 1, ''],
    customApiModes: [existingMode],
    knownApiModeDefaultIds: defaultApiModeIds,
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(config.customApiModes, [existingMode])
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
  assert.deepEqual(storage.activeApiModes, [])
  assert.deepEqual(storage.customApiModes, [existingMode])
  assert.deepEqual(storage.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig keeps unresolved built-in defaults in the effective materialized list', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    activeApiModes: defaultApiModeIds,
    azureDeploymentName: '',
    ollamaModelName: '',
  })

  const config = await getUserConfig()
  const effectiveApiModes = getApiModesFromConfig(config, false)

  assert.equal(
    effectiveApiModes.some((apiMode) => apiMode.itemName === 'azureOpenAi'),
    true,
  )
  assert.equal(
    effectiveApiModes.some((apiMode) => apiMode.itemName === 'ollamaModel'),
    true,
  )
})

test('getUserConfig materializes live defaults before a legacy custom-only row', async () => {
  const customMode = createCustomApiMode({ customName: 'legacy-custom-only' })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    customApiModes: [customMode],
  })

  const config = await getUserConfig()

  assert.deepEqual(config.activeApiModes, [])
  assert.equal(config.customApiModes.at(-1).customName, 'legacy-custom-only')
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig treats a valid baseline as materialized when active modes are missing', async () => {
  const existingMode = modelNameToApiMode('chatgptFree35')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    customApiModes: [existingMode],
    knownApiModeDefaultIds: defaultApiModeIds,
  })

  const config = await getUserConfig()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(config.customApiModes, [existingMode])
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().activeApiModes, [])
})

test('getUserConfig does not restore removed defaults when only a valid baseline remains', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    customApiModes: [],
    knownApiModeDefaultIds: defaultApiModeIds,
  })

  const config = await getUserConfig()

  assert.deepEqual(config.activeApiModes, [])
  assert.deepEqual(config.customApiModes, [])
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig replaces a malformed baseline without backfilling the snapshot', async () => {
  const existingMode = modelNameToApiMode('chatgptFree35')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [existingMode],
    knownApiModeDefaultIds: [null],
  })

  const config = await getUserConfig()

  assert.deepEqual(config.customApiModes, [existingMode])
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig appends defaults added after the stored baseline', async () => {
  const newDefaultId = defaultApiModeIds.at(-1)
  const previousDefaultIds = defaultApiModeIds.slice(0, -1)
  const existingMode = modelNameToApiMode('chatgptFree35')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [existingMode],
    knownApiModeDefaultIds: previousDefaultIds,
  })

  const firstConfig = await getUserConfig()
  const secondConfig = await getUserConfig()

  assert.equal(firstConfig.customApiModes.at(-1).itemName, newDefaultId)
  assert.deepEqual(firstConfig.knownApiModeDefaultIds, defaultApiModeIds)
  assert.deepEqual(secondConfig.customApiModes, firstConfig.customApiModes)
})

test('getUserConfig retries future-default reconciliation deterministically after write failure', async (t) => {
  const newDefaultId = defaultApiModeIds.at(-1)
  const storedConfig = {
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [modelNameToApiMode('chatgptFree35')],
    knownApiModeDefaultIds: defaultApiModeIds.slice(0, -1),
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage(storedConfig)
  t.mock.method(Browser.storage.local, 'set', async () => {
    throw new Error('write failed')
  })

  const firstConfig = await getUserConfig()
  const secondConfig = await getUserConfig()

  assert.equal(firstConfig.customApiModes.at(-1).itemName, newDefaultId)
  assert.deepEqual(secondConfig.customApiModes, firstConfig.customApiModes)
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage(), storedConfig)
})

test('getUserConfig does not reactivate an equivalent inactive row for a new default', async () => {
  const newDefaultId = defaultApiModeIds.at(-1)
  const inactiveMode = { ...modelNameToApiMode(newDefaultId), active: false }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [inactiveMode],
    knownApiModeDefaultIds: defaultApiModeIds.slice(0, -1),
  })

  const config = await getUserConfig()

  assert.equal(config.customApiModes.length, 1)
  assert.equal(config.customApiModes[0].active, false)
  assert.deepEqual(config.knownApiModeDefaultIds, defaultApiModeIds)
})

test('getUserConfig does not restore a removed default whose id is already known', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [],
    knownApiModeDefaultIds: defaultApiModeIds,
  })

  const config = await getUserConfig()

  assert.deepEqual(config.customApiModes, [])
})

test('getUserConfig canonicalizes legacy ids while preserving the cumulative baseline', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [],
    knownApiModeDefaultIds: [...defaultApiModeIds, 'chatgptFree4o'],
  })

  const config = await getUserConfig()

  assert.equal(config.knownApiModeDefaultIds.includes('chatgptFree4o'), false)
  assert.equal(config.knownApiModeDefaultIds.includes('chatgptFree4oMini'), true)
  assert.deepEqual(config.customApiModes, [])
})

test('getUserConfig creates separate providers when same URL has different API keys', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-a',
        customUrl,
        apiKey: 'key-a',
      }),
      createCustomApiMode({
        customName: 'mode-b',
        customUrl,
        apiKey: 'key-b',
      }),
    ],
  })

  const config = await getUserConfig()
  const modeA = config.customApiModes.find((mode) => mode.customName === 'mode-a')
  const modeB = config.customApiModes.find((mode) => mode.customName === 'mode-b')

  assert.notEqual(
    modeA.providerId,
    modeB.providerId,
    'modes with different keys should get separate providers',
  )
  assert.equal(config.providerSecrets[modeA.providerId], 'key-a')
  assert.equal(config.providerSecrets[modeB.providerId], 'key-b')
  assert.equal(config.customOpenAIProviders.length, 2)
})

test('getUserConfig does not merge keyless mode into keyed provider for same URL', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-keyed',
        customUrl,
        apiKey: 'key-a',
      }),
      createCustomApiMode({
        customName: 'mode-keyless',
        customUrl,
        apiKey: '',
      }),
    ],
  })

  const config = await getUserConfig()
  const keyedMode = config.customApiModes.find((mode) => mode.customName === 'mode-keyed')
  const keylessMode = config.customApiModes.find((mode) => mode.customName === 'mode-keyless')

  assert.notEqual(
    keyedMode.providerId,
    keylessMode.providerId,
    'keyless mode should not be merged into a keyed provider',
  )
  assert.equal(config.providerSecrets[keyedMode.providerId], 'key-a')
  assert.equal(config.providerSecrets[keylessMode.providerId] || '', '')
})

test('getUserConfig keeps selected keyless mode separate from keyed provider for same URL', async () => {
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      createCustomApiMode({
        customName: 'mode-keyed',
        customUrl,
        apiKey: 'key-a',
      }),
    ],
    apiMode: createCustomApiMode({
      customName: 'selected-keyless',
      customUrl,
      apiKey: '',
    }),
  })

  const config = await getUserConfig()
  const keyedMode = config.customApiModes.find((mode) => mode.customName === 'mode-keyed')

  assert.notEqual(
    keyedMode.providerId,
    config.apiMode.providerId,
    'selected keyless mode should not reuse keyed provider',
  )
  assert.equal(config.providerSecrets[keyedMode.providerId], 'key-a')
  assert.equal(config.providerSecrets[config.apiMode.providerId] || '', '')
})

test('getUserConfig reverse-syncs providerSecrets to legacy fields for backward compatibility', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customApiModes: [
      {
        groupName: 'chatgptApiModelKeys',
        itemName: 'chatgptApi35',
        isCustom: false,
        customName: '',
        customUrl: '',
        apiKey: 'sk-from-mode',
        providerId: '',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(config.providerSecrets.openai, 'sk-from-mode')
  assert.equal(storage.apiKey, 'sk-from-mode', 'legacy apiKey field should be reverse-synced')
})

test('getUserConfig converges missing provider migration keys when schema version is current', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
  })

  await getUserConfig()
  const storageAfterFirst = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(storageAfterFirst.providerSecrets, {})
  assert.deepEqual(storageAfterFirst.customApiModes, [])
  assert.deepEqual(storageAfterFirst.customOpenAIProviders, [])

  const snapshot = JSON.stringify(storageAfterFirst)
  await getUserConfig()
  const storageAfterSecond = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(JSON.stringify(storageAfterSecond), snapshot)
})

test('getUserConfig persists generated custom provider ids when schema version is current', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    providerSecrets: {},
    customApiModes: [],
    customOpenAIProviders: [
      {
        name: 'Current Schema Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(config.customOpenAIProviders[0].id, 'custom-provider-1')
  assert.equal(storage.customOpenAIProviders[0].id, 'custom-provider-1')
})

test('getUserConfig migrates custom providers that collide with newly reserved IDs', async () => {
  for (const { id, legacyKey } of newlyReservedBuiltinProviders) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const customUrl = `https://${id}.example.com/v1/chat/completions`
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 1,
      providerSecrets: { [id]: `${id}-custom-secret` },
      customOpenAIProviders: [
        {
          id,
          name: `${id} proxy`,
          chatCompletionsUrl: customUrl,
        },
      ],
      customApiModes: [
        createCustomApiMode({
          customName: `${id} proxy`,
          providerId: id,
        }),
      ],
    })

    const config = await getUserConfig()
    const migratedProvider = config.customOpenAIProviders[0]
    const migratedMode = config.customApiModes.find(
      (apiMode) => apiMode.customName === `${id} proxy`,
    )

    assert.equal(migratedProvider.id, `${id}-2`)
    assert.deepEqual(migratedProvider.legacyProviderIds, [id])
    assert.equal(migratedMode.providerId, `${id}-2`)
    assert.deepEqual(migratedMode.legacyProviderIds, [id])
    assert.equal(config.providerSecrets[`${id}-2`], `${id}-custom-secret`)
    assert.equal(Object.hasOwn(config.providerSecrets, id), false)
    assert.equal(config[legacyKey], '')
    assert.ok(config.completedBuiltinProviderIdMigrations.includes(id))

    const resolved = resolveOpenAICompatibleRequest(config, {
      apiMode: createCustomApiMode({
        customName: `${id} proxy`,
        customUrl,
        providerId: id,
      }),
    })
    assert.equal(resolved?.providerId, `${id}-2`)
    assert.equal(resolved?.requestUrl, customUrl)
    assert.equal(resolved?.apiKey, `${id}-custom-secret`)

    const snapshot = JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage())
    await getUserConfig()
    assert.equal(JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage()), snapshot)

    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const rawId = id.toUpperCase()
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 1,
      providerSecrets: {
        [rawId]: `${id}-raw-secret`,
        [id]: `${id}-normalized-secret`,
      },
      customOpenAIProviders: [
        {
          id: rawId,
          name: `${id} raw proxy`,
          chatCompletionsUrl: customUrl,
        },
      ],
    })

    const rawIdConfig = await getUserConfig()

    assert.equal(rawIdConfig.providerSecrets[`${id}-2`], `${id}-raw-secret`)
    assert.equal(rawIdConfig.providerSecrets[id], `${id}-normalized-secret`)
    assert.equal(Object.hasOwn(rawIdConfig.providerSecrets, rawId), false)
  }
})

test('getUserConfig keeps a reserved provider from taking an existing ID and secret', async () => {
  for (const { id } of newlyReservedBuiltinProviders) {
    const firstUrl = 'https://first.example.com/v1/chat/completions'
    const secondUrl = 'https://second.example.com/v1/chat/completions'
    const secondId = `${id}-2`
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      providerSecrets: { [secondId]: 'second-provider-secret' },
      customOpenAIProviders: [
        { id, name: 'First proxy', chatCompletionsUrl: firstUrl },
        { id: secondId, name: 'Second proxy', chatCompletionsUrl: secondUrl },
      ],
    })

    const config = await getUserConfig()
    const first = resolveOpenAICompatibleRequest(config, {
      apiMode: createCustomApiMode({ providerId: id }),
    })
    assert.equal(first?.requestUrl, firstUrl)
    assert.equal(first?.apiKey, '')
    assert.equal(first?.providerId, `${id}-3`)
    const second = resolveOpenAICompatibleRequest(config, {
      apiMode: createCustomApiMode({ providerId: secondId }),
    })
    assert.equal(second?.requestUrl, secondUrl)
    assert.equal(second?.providerId, secondId)
    assert.equal(second?.apiKey, 'second-provider-secret')
  }
})

test('migrating a builtin collision preserves saved sessions that use a retained alias', async () => {
  const oldUrl = 'https://archived.example.com/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    providerSecrets: { archived: 'archived-key' },
    customOpenAIProviders: [
      { id: 'xindu', name: 'Proxy', baseUrl: 'https://proxy.example.com' },
      { id: 'archived', name: 'Old', legacyProviderIds: ['XINDU_2'], chatCompletionsUrl: oldUrl },
    ],
  })

  const savedSession = { apiMode: createCustomApiMode({ providerId: 'xindu-2' }) }
  for (let read = 0; read < 2; read++) {
    const config = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(config, savedSession)
    assert.equal(request?.requestUrl, oldUrl)
    assert.equal(request?.apiKey, 'archived-key')
    assert.deepEqual(
      config.customOpenAIProviders.map((provider) => provider.id),
      ['xindu-3', 'archived'],
    )
  }
})

test('renaming duplicate and builtin IDs leaves a later suffixed ID with its owner', async () => {
  for (const ids of [
    ['proxy', 'proxy', 'proxy-2'],
    ['openai', 'openai-2'],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const owner = ids.at(-1)
    const providers = ids.map((id, i) => ({
      id,
      name: `Provider ${i}`,
      chatCompletionsUrl: `https://provider-${i}.example.com/v1/chat/completions`,
    }))
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      providerSecrets: { [owner]: 'owner-key' },
      customOpenAIProviders: providers,
    })

    const config = await getUserConfig()
    const request = resolveOpenAICompatibleRequest(config, {
      apiMode: createCustomApiMode({ providerId: owner }),
    })
    assert.equal(request?.requestUrl, providers.at(-1).chatCompletionsUrl)
    assert.equal(request?.apiKey, 'owner-key')
    assert.equal(config.customOpenAIProviders.at(-2).id, `${ids[0]}-3`)
    assert.equal(config.providerSecrets[`${ids[0]}-3`], undefined)
  }
})

test('getUserConfig keeps builtin secrets out of colliding custom providers', async () => {
  for (const { id, legacyKey } of newlyReservedBuiltinProviders) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 1,
      [legacyKey]: `${id}-builtin-secret`,
      providerSecrets: { [id]: `${id}-builtin-secret` },
      customOpenAIProviders: [
        {
          id,
          name: `${id} proxy`,
          chatCompletionsUrl: `https://${id}.example.com/v1/chat/completions`,
        },
      ],
    })

    const config = await getUserConfig()

    assert.equal(config.customOpenAIProviders[0].id, `${id}-2`)
    assert.equal(config.providerSecrets[id], `${id}-builtin-secret`)
    assert.equal(Object.hasOwn(config.providerSecrets, `${id}-2`), false)
    assert.equal(config[legacyKey], `${id}-builtin-secret`)
  }
})

test('getUserConfig reruns a completed builtin ID migration for a new collision', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    providerSecrets: {
      xai: 'custom-xai-secret',
    },
    customOpenAIProviders: [
      {
        id: 'xai',
        name: 'Synced xAI Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
  assert.equal(config.providerSecrets['xai-2'], 'custom-xai-secret')
  assert.equal(Object.hasOwn(config.providerSecrets, 'xai'), false)
})

test('getUserConfig does not move a known builtin secret for a later custom collision', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    xaiApiKey: 'builtin-xai-secret',
    providerSecrets: {
      xai: 'builtin-xai-secret',
    },
    customOpenAIProviders: [
      {
        id: 'xai',
        name: 'Synced xAI Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.customOpenAIProviders[0].id, 'xai-2')
  assert.equal(config.providerSecrets.xai, 'builtin-xai-secret')
  assert.equal(Object.hasOwn(config.providerSecrets, 'xai-2'), false)
})

test('getUserConfig reconnects modes only for a unique enabled legacy provider match', async () => {
  const cases = [
    {
      providers: [{ id: 'xai-2', legacyProviderIds: ['xai'] }],
      expectedProviderId: 'xai-2',
      expectedModeKey: '',
      expectedProviderKey: 'custom-xai-secret',
    },
    {
      providers: [
        { id: 'xai-2', legacyProviderIds: ['xai'] },
        { id: 'xai-3', legacyProviderIds: ['xai'] },
      ],
      expectedProviderId: 'xai',
      expectedModeKey: 'custom-xai-secret',
      expectedProviderKey: undefined,
    },
    {
      providers: [{ id: 'xai-2', legacyProviderIds: ['xai'], enabled: false }],
      expectedProviderId: 'xai',
      expectedModeKey: 'custom-xai-secret',
      expectedProviderKey: undefined,
    },
  ]

  for (const testCase of cases) {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
      xaiApiKey: 'builtin-xai-secret',
      providerSecrets: {
        xai: 'builtin-xai-secret',
      },
      customOpenAIProviders: testCase.providers.map((provider) => ({
        ...provider,
        name: provider.id,
        chatCompletionsUrl: `https://${provider.id}.example.com/v1/chat/completions`,
      })),
      customApiModes: [
        createCustomApiMode({
          customName: 'Existing xAI Proxy mode',
          providerId: 'xai',
          apiKey: 'custom-xai-secret',
        }),
      ],
    })

    const config = await getUserConfig()
    const migratedMode = config.customApiModes.find(
      (apiMode) => apiMode.customName === 'Existing xAI Proxy mode',
    )

    assert.equal(migratedMode.providerId, testCase.expectedProviderId)
    assert.equal(migratedMode.apiKey, testCase.expectedModeKey)
    assert.equal(config.providerSecrets.xai, 'builtin-xai-secret')
    assert.equal(config.providerSecrets['xai-2'], testCase.expectedProviderKey)
    assert.equal(Object.hasOwn(config.providerSecrets, 'xai-3'), false)
  }
})

test('getUserConfig uses URLs to disambiguate unchanged and renamed provider IDs', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    providerSecrets: {
      proxy: 'first-key',
    },
    customOpenAIProviders: [
      {
        id: 'proxy',
        name: 'First proxy',
        baseUrl: 'https://first.example.com/v1',
        chatCompletionsPath: 'v1/chat/completions',
        completionsPath: 'v1/completions',
      },
      {
        id: 'proxy',
        name: 'Second proxy',
        baseUrl: 'https://second.example.com/v1',
        chatCompletionsPath: 'v1/chat/completions',
        completionsPath: 'v1/completions',
      },
    ],
    customApiModes: [
      createCustomApiMode({
        customName: 'Second proxy mode',
        customUrl: 'https://second.example.com/v1/chat/completions',
        apiKey: 'second-key',
        providerId: 'proxy',
      }),
    ],
  })

  const config = await getUserConfig()

  assert.deepEqual(
    config.customOpenAIProviders.map((provider) => provider.id),
    ['proxy', 'proxy-2', 'second-proxy-mode'],
  )
  const secondProxyMode = config.customApiModes.find(
    (apiMode) => apiMode.customName === 'Second proxy mode',
  )
  assert.equal(secondProxyMode.providerId, 'second-proxy-mode')
  assert.deepEqual(secondProxyMode.legacyProviderIds, ['proxy', 'proxy-2'])
  assert.equal(config.customOpenAIProviders[2].baseUrl, 'https://second.example.com/v1')
  assert.deepEqual(config.customOpenAIProviders[2].legacyProviderIds, ['proxy', 'proxy-2'])
  assert.equal(config.providerSecrets['second-proxy-mode'], 'second-key')
  assert.equal(config.customOpenAIProviders[0].chatCompletionsPath, '/v1/chat/completions')
  assert.equal(config.customOpenAIProviders[1].completionsPath, '/v1/completions')
})

test('getUserConfig normalizes providerSecrets when legacy data is not a plain object', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 1,
    providerSecrets: ['invalid-shape'],
  })

  await getUserConfig()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.deepEqual(storage.providerSecrets, {})
})
