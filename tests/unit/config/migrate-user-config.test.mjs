import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import Browser from 'webextension-polyfill'
import { defaultApiModeIds, getUserConfig } from '../../../src/config/index.mjs'
import { applyApiModeListEdit } from '../../../src/popup/api-mode-config-utils.mjs'
import {
  apiModeToModelName as modeNameToModelName,
  getApiModesFromConfig,
  getUniquelySelectedApiModeIndex,
  isApiModeSelected,
  modelNameToApiMode,
} from '../../../src/utils/model-name-convert.mjs'
import { resolveOpenAICompatibleRequest } from '../../../src/services/apis/provider-registry.mjs'

const newlyReservedBuiltinProviders = [
  { id: 'xai', legacyKey: 'xaiApiKey' },
  { id: 'nvidia-nim', legacyKey: 'nvidiaNimApiKey' },
  { id: 'mistral', legacyKey: 'mistralApiKey' },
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
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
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

test('getUserConfig remaps preserved custom sourceProviderId when provider ids are renamed', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 0,
    customOpenAIProviders: [
      {
        id: '',
        name: 'Generated Proxy',
        chatCompletionsUrl: 'https://proxy.example.com/v1/chat/completions',
      },
      {
        id: 'custom-provider-1',
        name: 'Renamed Proxy',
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
  const migratedRenamedSourceProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Renamed Proxy',
  )
  const migratedMaterializedProvider = config.customOpenAIProviders.find(
    (provider) => provider.name === 'Selected Mode Proxy',
  )

  assert.equal(migratedRenamedSourceProvider.id, 'custom-provider-1-2')
  assert.equal(migratedMaterializedProvider.sourceProviderId, 'custom-provider-1-2')
})

test('getUserConfig preserves builtin sourceProviderId when unrelated custom provider collides', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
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
  for (const { id } of newlyReservedBuiltinProviders) {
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
    assert.ok(config.completedBuiltinProviderIdMigrations.includes(id))

    const resolved = resolveOpenAICompatibleRequest(config, {
      apiMode: createCustomApiMode({
        customName: `${id} proxy`,
        customUrl,
        providerId: id,
      }),
    })
    assert.equal(resolved?.providerId, `${id}-2`)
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
  const apiKey = crypto.randomUUID()
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    xaiApiKey: apiKey,
    providerSecrets: { xai: apiKey },
    customApiModes: [
      { groupName: 'bingWebModelKeys', itemName: 'bingFree4', providerId: 'xai', apiKey },
    ],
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
  assert.equal(config.providerSecrets.xai, apiKey)
  assert.equal(Object.hasOwn(config.providerSecrets, 'xai-2'), false)
})

test('a matching endpoint alone cannot assign a retired key to a renamed proxy', async () => {
  const builtin = crypto.randomUUID()
  const apiKey = crypto.randomUUID()
  const customUrl = 'https://proxy.example/v1/chat/completions'
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    xaiApiKey: builtin,
    providerSecrets: { xai: builtin },
    customOpenAIProviders: [{ id: 'xai', name: 'Proxy', baseUrl: 'https://proxy.example/v1' }],
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        providerId: 'xai',
        apiKey,
        customUrl,
      },
    ],
  })
  assert.deepEqual((await getUserConfig()).providerSecrets, { xai: builtin })
  assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), {
    unresolvedBingProviderSecrets: [{ providerId: 'xai', apiKey }],
  })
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

test('getUserConfig maps retired Bing web keys onto a surviving web model', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    modelName: 'bingFree4-arbitrary-suffix',
    activeApiModes: [
      'bingWebModelKeys-my-model',
      'bingFree4',
      'bingFreeSydney-fast',
      'chatgptFree35',
    ],
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        isCustom: true,
        customName: 'fast',
        customUrl: '',
        apiKey: '',
        providerId: '',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.modelName, 'chatgptFree35')
  assert.equal(
    config.activeApiModes.some((modelName) => modelName.includes('bingFree')),
    false,
  )
  assert.equal(
    config.customApiModes.some((mode) => mode.groupName === 'bingWebModelKeys'),
    false,
  )
  assert.equal(
    config.customApiModes.some((mode) => mode.customName === 'fast'),
    false,
  )
  assert.deepEqual(
    [...new Set(getApiModesFromConfig(config, false).map(modeNameToModelName))],
    ['chatgptFree35'],
  )
})

test('getUserConfig remaps a custom mode stored under the retired Bing group', async () => {
  const apiKey = crypto.randomUUID()
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'custom',
        isCustom: true,
        customName: 'my-variant',
        customUrl: 'https://proxy.example/v1/chat/completions',
        apiKey,
        providerId: 'proxy',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()

  assert.equal(config.providerSecrets.proxy, undefined)
  assert.deepEqual(await Browser.storage.local.get('unresolvedBingProviderSecrets'), {
    unresolvedBingProviderSecrets: [{ providerId: 'proxy', apiKey }],
  })
  assert.deepEqual(config.customApiModes, [
    {
      groupName: 'chatgptWebModelKeys',
      itemName: 'chatgptFree35',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    },
  ])
  assert.deepEqual(getApiModesFromConfig(config, false).map(modeNameToModelName), ['chatgptFree35'])
})

test('getUserConfig collapses several retired rows into one active row', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    customApiModes: [
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFree4',
        isCustom: true,
        customName: 'fast',
        customUrl: '',
        apiKey: '',
        providerId: '',
        active: false,
      },
      {
        groupName: 'bingWebModelKeys',
        itemName: 'bingFreeSydney',
        isCustom: true,
        customName: 'creative',
        customUrl: '',
        apiKey: '',
        providerId: '',
        active: true,
      },
    ],
  })

  const config = await getUserConfig()

  assert.deepEqual(config.customApiModes, [
    {
      groupName: 'chatgptWebModelKeys',
      itemName: 'chatgptFree35',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    },
  ])
  assert.deepEqual(getApiModesFromConfig(config, false).map(modeNameToModelName), ['chatgptFree35'])

  // The migrated config keeps its own default selection, so the selector is
  // resolved against an explicit choice of the surviving row. A single
  // surviving row is what makes the index unique; the duplicates produced -1.
  const selectingConfig = { ...config, modelName: 'chatgptFree35', apiMode: null }
  assert.equal(
    getUniquelySelectedApiModeIndex(getApiModesFromConfig(selectingConfig, false), selectingConfig),
    0,
  )
})

test('getUserConfig archives unregistered keys and leaves a single selectable Web fallback', async () => {
  const retired = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFreeSydney',
    customUrl: 'https://example.com',
    providerId: 'proxy',
    apiKey: crypto.randomUUID(),
  }
  const selected = { ...retired, providerId: 'other', apiKey: crypto.randomUUID() }
  const preset = { ...modelNameToApiMode('chatgptFree35'), active: false }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    activeApiModes: [],
    modelName: 'bingFreeSydney',
    apiMode: selected,
    customApiModes: [retired, preset, { ...retired, providerId: 'third' }],
    providerSecrets: { third: '' },
  })
  const config = await getUserConfig()
  assert.deepEqual(config.providerSecrets, { third: '' })
  const { unresolvedBingProviderSecrets } = await Browser.storage.local.get(null)
  assert.deepEqual(unresolvedBingProviderSecrets, [
    { providerId: 'other', apiKey: selected.apiKey },
    { providerId: 'proxy', apiKey: retired.apiKey },
  ])
  assert.deepEqual(config.apiMode, modelNameToApiMode('chatgptFree35'))
  const modes = getApiModesFromConfig(config, true)
  assert.deepEqual(modes, [config.apiMode])
  assert.equal(getUniquelySelectedApiModeIndex(modes, config), 0)
  assert.deepEqual((await getUserConfig()).customApiModes, config.customApiModes)
})

test('enabled Bing rows and the selected mode take precedence over inactive keys', async () => {
  const disabled = {
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    providerId: 'myproxy',
    apiKey: crypto.randomUUID(),
    active: false,
  }
  const enabled = { ...disabled, active: true, apiKey: crypto.randomUUID() }
  const selected = { ...enabled, apiKey: crypto.randomUUID() }
  for (const [apiMode, expected] of [
    [null, enabled.apiKey],
    [selected, selected.apiKey],
  ]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      customOpenAIProviders: [{ id: 'MyProxy', name: 'My Proxy' }],
      customApiModes: [disabled, enabled],
      apiMode,
      activeApiModes: [],
    })
    assert.deepEqual((await getUserConfig()).providerSecrets, { myproxy: expected })
  }
})

test('retiring Bing preserves the Web preset name draft and the selected row', async () => {
  const web = { ...modelNameToApiMode('chatgptFree35'), customName: 'unused' }
  const other = modelNameToApiMode('claude2WebFree')
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  for (const apiMode of [null, retired, web, other]) {
    const unrelated = apiMode === other
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      modelName: apiMode?.itemName || 'bingFree4',
      apiMode,
      activeApiModes: [],
      customApiModes: unrelated ? [web, { ...retired, active: false }, other] : [web, retired],
    })
    for (const config of [await getUserConfig(), await getUserConfig()]) {
      const modes = getApiModesFromConfig(config, true)
      assert.deepEqual(modes, unrelated ? [web, other] : [web])
      assert.equal(isApiModeSelected(unrelated ? other : web, config), true)
      assert.equal(getUniquelySelectedApiModeIndex(modes, config), unrelated ? 1 : 0)
    }
  }
  const session = { apiMode: modelNameToApiMode('chatgptFree35') }
  assert.equal(isApiModeSelected(web, session), false)
  assert.equal(getUniquelySelectedApiModeIndex([web], session), 0)
  assert.equal(getUniquelySelectedApiModeIndex([web], session, { sessionCompat: true }), 0)
  const ambiguous = [web, { ...web, customName: 'another' }]
  assert.equal(getUniquelySelectedApiModeIndex(ambiguous, session, { sessionCompat: true }), -1)
})

test('editing another Web preset does not change the selected row during or after migration', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const hidden = { ...web, customName: 'unused' }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  for (const apiMode of [web, hidden, retired, null]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      modelName: apiMode?.itemName || retired.itemName,
      apiMode,
      activeApiModes: [],
      customApiModes: apiMode === retired || !apiMode ? [hidden, web, retired] : [hidden, web],
    })
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, true)
    const selected = apiMode === hidden ? 0 : 1
    assert.deepEqual(rows, [hidden, web])
    assert.equal(getUniquelySelectedApiModeIndex(rows, config), selected)
    for (const edit of [
      { kind: 'replace', replacement: modelNameToApiMode('claude2WebFree') },
      { kind: 'toggle', active: false },
      { kind: 'remove' },
    ]) {
      const patch = applyApiModeListEdit(config, { ...edit, rows, index: 1 - selected })
      assert.equal('apiMode' in patch, false)
      assert.equal('modelName' in patch, false)
    }
  }
})

test('a retired selection follows the sole enabled Web preset without renaming other rows', async () => {
  const disabled = { ...modelNameToApiMode('chatgptFree35'), active: false }
  const enabled = { ...disabled, customName: 'unused', active: true }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  for (const selection of [{ apiMode: retired }, { modelName: retired.itemName }]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      ...selection,
      activeApiModes: [],
      customApiModes: [disabled, enabled, retired],
    })
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, false)
    assert.deepEqual(rows, [disabled, enabled])
    assert.equal(getUniquelySelectedApiModeIndex(rows, config), 1)
    const patch = applyApiModeListEdit(config, { kind: 'remove', rows, index: 0 })
    assert.equal('modelName' in patch, false)
    assert.equal('apiMode' in patch, false)
  }
})

test('a model-only Bing selection follows a Web preset enabled via activeApiModes', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const disabled = { ...web, active: false }
  const hidden = { ...disabled, customName: 'unused' }
  for (const activeId of ['bingFree4', 'chatgptFree35']) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      modelName: 'bingFree4',
      activeApiModes: [activeId],
      customApiModes: [disabled, hidden],
    })
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, false)
    assert.deepEqual(rows, [web, disabled, hidden])
    assert.equal(getUniquelySelectedApiModeIndex(rows, config), 0)
    const patch = applyApiModeListEdit(config, { kind: 'remove', rows, index: 1 })
    assert.equal('apiMode' in patch, false)
    assert.equal('modelName' in patch, false)
  }
})

test('a migrated Web selection follows the first preset added or enabled later', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const disabled = { ...web, customName: 'draft', customUrl: 'https://a.example', active: false }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    modelName: 'bingFree4',
    activeApiModes: [],
    customApiModes: [disabled],
  })
  const config = await getUserConfig()
  const rows = getApiModesFromConfig(config, false)
  assert.deepEqual(rows, [disabled])
  assert.deepEqual(config.apiMode, web)
  for (const edit of [
    { kind: 'add', index: -1, replacement: web },
    { kind: 'toggle', index: 0, active: true },
  ]) {
    const next = { ...config, ...applyApiModeListEdit(config, { ...edit, rows }) }
    const updated = getApiModesFromConfig(next, false)
    const index = updated.length - 1
    assert.deepEqual(next.apiMode, updated[index])
    const removed = applyApiModeListEdit(next, { kind: 'remove', rows: updated, index })
    assert.equal(removed.apiMode, null)
    assert.equal(removed.modelName, 'customModel')
  }
})

test('a new fallback row preserves a Web draft stored only in the selection', async () => {
  const web = {
    ...modelNameToApiMode('chatgptFree35'),
    customName: 'draft',
    customUrl: 'https://saved.example',
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    apiMode: web,
    activeApiModes: [],
    customApiModes: [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4' }],
  })
  const config = await getUserConfig()
  assert.deepEqual(config.apiMode, web)
  assert.deepEqual(getApiModesFromConfig(config, true), [web])
})

test('an explicitly empty Web URL identifies the selected preset after enabling a peer', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const peer = { ...web, customUrl: 'https://b.example', active: false }
  const replacement = modelNameToApiMode('claude2WebFree')
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    modelName: 'bingFree4',
    activeApiModes: [],
    customApiModes: [web, peer],
  })
  const config = await getUserConfig()
  const rows = getApiModesFromConfig(config, false)
  const edit = applyApiModeListEdit(config, { kind: 'toggle', rows, index: 1, active: true })
  const updated = { ...config, ...edit }
  const enabled = getApiModesFromConfig(updated, true)
  assert.equal(getUniquelySelectedApiModeIndex(enabled, updated), 0)
  assert.equal(getUniquelySelectedApiModeIndex([web, web], updated), -1)
  const missing = { apiMode: { ...web, customUrl: undefined } }
  assert.equal(getUniquelySelectedApiModeIndex(enabled, missing), -1)
  for (const change of [
    { kind: 'replace', replacement },
    { kind: 'remove' },
    { kind: 'toggle', active: false },
  ]) {
    const apply = (index) => applyApiModeListEdit(updated, { ...change, rows: enabled, index })
    assert.deepEqual(apply(0).apiMode, change.replacement ?? null)
    assert.equal('apiMode' in apply(1), false)
  }
})

test('a migrated selection uses the only distinct Web preset among repeated URLs', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  const first = { ...web, customUrl: 'https://a.example' }
  const second = { ...first, customUrl: first.customUrl + '/' }
  for (const unique of [web, { ...first, customName: 'draft' }]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      modelName: 'bingFree4',
      activeApiModes: [],
      customApiModes: [first, second, unique],
    })
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, true)
    assert.equal(getUniquelySelectedApiModeIndex(rows, config), 2)
    const remove = (index) => applyApiModeListEdit(config, { kind: 'remove', rows, index })
    assert.equal('apiMode' in remove(0), false)
    assert.equal(remove(2).apiMode, null)
  }
})

test('enabling another Web preset keeps the migrated URL when editing a different row', async () => {
  const web = { ...modelNameToApiMode('chatgptFree35'), customUrl: 'https://a.example' }
  const other = { ...web, customUrl: 'https://b.example', active: false }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    modelName: 'bingFree4',
    activeApiModes: [],
    customApiModes: [web, other, { ...web, active: false }],
  })
  let config = await getUserConfig()
  for (const index of [1, 2]) {
    const rows = getApiModesFromConfig(config, false)
    const change = applyApiModeListEdit(config, { kind: 'toggle', rows, index, active: true })
    config = { ...config, ...change }
    const updated = getApiModesFromConfig(config, false)
    assert.deepEqual(config.apiMode, web)
    // With both copies of the first URL enabled, neither copy is unique.
    assert.equal(getUniquelySelectedApiModeIndex(updated, config), index === 1 ? 0 : -1)
    const removed = applyApiModeListEdit(config, { kind: 'remove', rows: updated, index: 1 })
    assert.equal('apiMode' in removed, false)
    assert.equal('modelName' in removed, false)
  }
})

test('a disabled row is not the replacement for a model-only Bing selection', async () => {
  const web = modelNameToApiMode('chatgptFree35')
  for (const mode of [web, { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }]) {
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      modelName: 'bingFree4',
      activeApiModes: [],
      customApiModes: [{ ...mode, active: false }],
    })
    const config = await getUserConfig()
    const rows = getApiModesFromConfig(config, false)
    assert.deepEqual(rows, [{ ...web, active: false }])
    assert.deepEqual(config.apiMode, web)
    const patch = applyApiModeListEdit(config, { kind: 'remove', rows, index: 0 })
    assert.equal('apiMode' in patch, false)
    assert.equal('modelName' in patch, false)
  }
})
