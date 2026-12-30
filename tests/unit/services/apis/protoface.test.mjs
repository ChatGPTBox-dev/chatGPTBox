import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
  defaultApiModeIds,
  getUserConfig,
  isUsingProtofaceApiModel,
  Models,
  protofaceApiModelKeys,
} from '../../../../src/config/index.mjs'
import { getApiModesFromConfig } from '../../../../src/utils/model-name-convert.mjs'
import { generateAnswersWithOpenAICompatibleApi } from '../../../../src/services/apis/openai-api.mjs'
import { resolveOpenAICompatibleRequest } from '../../../../src/services/apis/provider-registry.mjs'
import { createFakePort } from '../../helpers/port.mjs'
import { createMockSseResponse } from '../../helpers/sse-response.mjs'

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
})

const publishedModels = [
  'deepseek/deepseek-v4.1-flash-1214',
  'moonshotai/kimi-k3.1-pro',
  'z-ai/glm-5.3',
  'z-ai/glm-5.3-flash',
]

test('Protoface exposes its chat presets and one DeepSeek default', async () => {
  assert.deepEqual(
    protofaceApiModelKeys.map((key) => Models[key].value),
    publishedModels,
  )
  assert.deepEqual(
    defaultApiModeIds.filter((key) => protofaceApiModelKeys.includes(key)),
    ['protoface_deepseek_v4_1_flash'],
  )
  const config = await getUserConfig()
  const visibleModes = getApiModesFromConfig(config, true)
  assert.ok(visibleModes.some((mode) => mode.itemName === 'protoface_deepseek_v4_1_flash'))
})

test('Protoface chat presets use their published IDs, stored key and shared streaming transport', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const config = {
    maxConversationContextLength: 3,
    maxResponseTokenLength: 256,
    providerSecrets: { protoface: 'protoface-test-key' },
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage(config)

  for (const itemName of protofaceApiModelKeys) {
    const session = {
      apiMode: { groupName: 'protofaceApiModelKeys', itemName },
      conversationRecords: [],
    }
    assert.equal(isUsingProtofaceApiModel(session), true)
    assert.equal(isUsingProtofaceApiModel({ modelName: itemName }), true)
    const request = resolveOpenAICompatibleRequest(config, session)
    assert.equal(request.providerId, 'protoface')
    assert.equal(request.endpointType, 'chat')
    const port = createFakePort()
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      assert.equal(url, 'https://llm.protoface.com/v1/chat/completions')
      assert.equal(init.headers.Authorization, 'Bearer protoface-test-key')
      assert.equal(Object.hasOwn(init.headers, 'X-AIMLAPI-Partner-ID'), false)
      const body = JSON.parse(init.body)
      assert.equal(body.model, Models[itemName].value)
      assert.equal(body.stream, true)
      assert.equal(body.max_tokens, 256)
      assert.deepEqual(body.messages.at(-1), { role: 'user', content: 'Q' })
      return createMockSseResponse([
        'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n',
      ])
    })
    await generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config)
    assert.deepEqual(session.conversationRecords.at(-1), { question: 'Q', answer: 'OK' })
    assert.ok(port.postedMessages.some((message) => message.done === true))
  }
})

test('adding Protoface preserves a colliding custom provider and its secret across reloads', async () => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    completedBuiltinProviderIdMigrations: ['xai', 'nvidia-nim', 'mistral'],
    providerSecrets: { protoface: 'existing-custom-key' },
    customOpenAIProviders: [
      {
        id: 'protoface',
        name: 'Existing custom service',
        chatCompletionsUrl: 'https://custom.example.com/v1/chat/completions',
      },
    ],
    customApiModes: [
      {
        groupName: 'customApiModelKeys',
        itemName: 'customModel',
        isCustom: true,
        customName: 'existing-model',
        providerId: 'protoface',
        active: true,
      },
    ],
  })
  const config = await getUserConfig()
  const mode = config.customApiModes.find((value) => value.customName === 'existing-model')
  assert.equal(mode.providerId, 'protoface-2')
  assert.equal(config.providerSecrets['protoface-2'], 'existing-custom-key')
  assert.equal(Object.hasOwn(config.providerSecrets, 'protoface'), false)
  const request = resolveOpenAICompatibleRequest(config, { apiMode: mode })
  assert.equal(request.requestUrl, 'https://custom.example.com/v1/chat/completions')
  assert.equal(request.apiKey, 'existing-custom-key')
  const snapshot = JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage())
  await getUserConfig()
  assert.equal(JSON.stringify(globalThis.__TEST_BROWSER_SHIM__.getStorage()), snapshot)
})
