import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createFakePort } from '../../helpers/port.mjs'
import { createMockSseResponse } from '../../helpers/sse-response.mjs'

import { openRouterApiModelKeys, xinduApiModelKeys } from '../../../../src/config/index.mjs'
import { generateAnswersWithOpenAICompatibleApi } from '../../../../src/services/apis/openai-api.mjs'

const setStorage = (values) => {
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage(values)
}

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
})

const commonStorage = {
  maxConversationContextLength: 3,
  maxResponseTokenLength: 256,
  temperature: 0.5,
}

const makeSession = (apiMode) => ({
  apiMode,
  conversationRecords: [],
  isRetry: false,
})

const sseChunks = ['data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n']

const adapters = [
  {
    name: 'aiml-api',
    apiMode: { groupName: 'aimlModelKeys', itemName: 'aiml_openai_o3_2025_04_16' },
    providerId: 'aiml',
    expectedBaseUrl: 'https://api.aimlapi.com/v1',
    expectedApiKey: 'aiml-key',
  },
  {
    name: 'deepseek-api',
    apiMode: { groupName: 'deepSeekApiModelKeys', itemName: 'deepseek_chat' },
    providerId: 'deepseek',
    expectedBaseUrl: 'https://api.deepseek.com',
    expectedApiKey: 'ds-key',
  },
  {
    name: 'nvidia-nim-api',
    apiMode: {
      groupName: 'nvidiaNimApiModelKeys',
      itemName: 'nvidiaNim_nemotron_3_super',
    },
    providerId: 'nvidia-nim',
    expectedBaseUrl: 'https://integrate.api.nvidia.com/v1',
    expectedApiKey: 'nv-key',
  },
  {
    name: 'moonshot-api',
    apiMode: { groupName: 'moonshotApiModelKeys', itemName: 'moonshot_kimi_latest' },
    providerId: 'moonshot',
    expectedBaseUrl: 'https://api.moonshot.cn/v1',
    expectedApiKey: 'ms-key',
  },
  {
    name: 'mistral-api',
    apiMode: { groupName: 'mistralApiModelKeys', itemName: 'mistralMediumLatest' },
    providerId: 'mistral',
    expectedBaseUrl: 'https://api.mistral.ai/v1',
    expectedApiKey: 'mistral-key',
  },
  {
    name: 'openrouter-api',
    apiMode: { groupName: 'openRouterApiModelKeys', itemName: 'openRouter_openai_o3' },
    providerId: 'openrouter',
    expectedBaseUrl: 'https://openrouter.ai/api/v1',
    expectedApiKey: 'or-key',
  },
  {
    name: 'chatglm-api',
    apiMode: { groupName: 'chatglmApiModelKeys', itemName: 'chatglmTurbo' },
    providerId: 'chatglm',
    expectedBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    expectedApiKey: 'glm-key',
  },
  {
    name: 'xai-api',
    apiMode: { groupName: 'xaiApiModelKeys', itemName: 'xaiGrok4_5' },
    providerId: 'xai',
    expectedBaseUrl: 'https://api.x.ai/v1',
    expectedApiKey: 'xai-key',
  },
]

for (const adapter of adapters) {
  test(`${adapter.name}: passes correct base URL and API key`, async (t) => {
    t.mock.method(console, 'debug', () => {})

    const config = {
      ...commonStorage,
      providerSecrets: {
        [adapter.providerId]: adapter.expectedApiKey,
      },
    }
    setStorage(config)

    const session = makeSession(adapter.apiMode)
    const port = createFakePort()

    let capturedInput, capturedInit
    t.mock.method(globalThis, 'fetch', async (input, init) => {
      capturedInput = input
      capturedInit = init
      return createMockSseResponse(sseChunks)
    })

    await generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config)

    assert.equal(capturedInput, `${adapter.expectedBaseUrl}/chat/completions`)
    // Verify API key reaches the Authorization header
    assert.equal(capturedInit.headers.Authorization, `Bearer ${adapter.expectedApiKey}`)
  })

  test(`${adapter.name}: delegates to compat layer and produces output`, async (t) => {
    t.mock.method(console, 'debug', () => {})

    const config = {
      ...commonStorage,
      providerSecrets: {
        [adapter.providerId]: adapter.expectedApiKey,
      },
    }
    setStorage(config)

    const session = makeSession(adapter.apiMode)
    const port = createFakePort()

    t.mock.method(globalThis, 'fetch', async () => createMockSseResponse(sseChunks))

    await generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config)

    assert.equal(
      port.postedMessages.some((m) => m.done === true && m.session === session),
      true,
    )
    assert.deepEqual(session.conversationRecords.at(-1), {
      question: 'Q',
      answer: 'OK',
    })
  })
}

test('chatglm-api: reads chatglmApiKey from config', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const config = { ...commonStorage, chatglmApiKey: 'glm-secret' }
  setStorage(config)

  const session = makeSession({
    groupName: 'chatglmApiModelKeys',
    itemName: 'chatglmTurbo',
  })
  const port = createFakePort()

  let capturedInit
  t.mock.method(globalThis, 'fetch', async (_input, init) => {
    capturedInit = init
    return createMockSseResponse(sseChunks)
  })

  await generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config)

  assert.equal(capturedInit.headers.Authorization, 'Bearer glm-secret')
})

test('Xindu never sends an empty key or borrows an OpenAI key', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'))
  const session = makeSession({ groupName: 'xinduApiModelKeys', itemName: 'xindu_gpt_6_3_astra' })
  const config = {
    ...commonStorage,
    apiKey: 'other-key',
    providerSecrets: { openai: 'other-key', xindu: '   ' },
  }

  await assert.rejects(
    generateAnswersWithOpenAICompatibleApi(createFakePort(), 'Q', session, config),
    /Enter your API key in General settings/,
  )
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(session.conversationRecords, [])
})

test('Xindu sends bare model IDs through the shared chat adapter', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const config = {
    ...commonStorage,
    temperatureOverrideEnabled: true,
    providerSecrets: { xindu: 'xindu-key', openai: 'other-key' },
  }
  for (const [itemName, model] of [
    ['xindu_gpt_6_3_astra', 'gpt-6.3-astra'],
    ['xindu_claude_opus_5_6', 'claude-opus-5-6'],
    ['xindu_gemini_4_argon', 'gemini-4-argon'],
  ]) {
    await t.test(model, async (t) => {
      assert.ok(xinduApiModelKeys.includes(itemName))
      const session = makeSession({ groupName: 'xinduApiModelKeys', itemName })
      const fetch = t.mock.method(globalThis, 'fetch', async () => createMockSseResponse(sseChunks))

      await generateAnswersWithOpenAICompatibleApi(createFakePort(), 'Q', session, config)

      assert.equal(fetch.mock.callCount(), 1)
      const [url, init] = fetch.mock.calls[0].arguments
      assert.equal(url, 'https://xindu.xyz/v1/chat/completions')
      assert.equal(init.headers.Authorization, 'Bearer xindu-key')
      const body = JSON.parse(init.body)
      assert.equal(body.model, model)
      assert.equal(body.stream, true)
      assert.equal('temperature' in body, false)
      assert.equal(session.conversationRecords.at(-1).answer, 'OK')
    })
  }
})

test('OpenRouter chat presets use their published IDs and token limits', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const config = {
    ...commonStorage,
    temperatureOverrideEnabled: true,
    providerSecrets: { openrouter: 'or-key' },
  }

  for (const [itemName, model] of [
    ['openRouter_openai_gpt_6_3_astra', 'openai/gpt-6.3-astra'],
    ['openRouter_openai_gpt_6_2_astra', 'openai/gpt-6.2-astra'],
    ['openRouter_openai_gpt_6_2_astra_pro', 'openai/gpt-6.2-astra-pro'],
    ['openRouter_openai_gpt_6_2_sol', 'openai/gpt-6.2-sol'],
    ['openRouter_openai_gpt_6_2_sol_pro', 'openai/gpt-6.2-sol-pro'],
    ['openRouter_openai_gpt_6_1_sol', 'openai/gpt-6.1-sol'],
    ['openRouter_openai_gpt_6_1_sol_pro', 'openai/gpt-6.1-sol-pro'],
    ['openRouter_openai_gpt_6_1_terra', 'openai/gpt-6.1-terra'],
    ['openRouter_openai_gpt_6_1_terra_pro', 'openai/gpt-6.1-terra-pro'],
    ['openRouter_openai_gpt_6_astra', 'openai/gpt-6-astra'],
    ['openRouter_openai_gpt_6_astra_pro', 'openai/gpt-6-astra-pro'],
    ['openRouter_openai_gpt_6_sol', 'openai/gpt-6-sol'],
    ['openRouter_openai_gpt_6_sol_pro', 'openai/gpt-6-sol-pro'],
    ['openRouter_openai_gpt_6_luna', 'openai/gpt-6-luna'],
    ['openRouter_openai_gpt_6_luna_pro', 'openai/gpt-6-luna-pro'],
    ['openRouter_anthropic_claude_fable5_2', 'anthropic/claude-fable-5.2'],
    ['openRouter_anthropic_claude_fable5_1', 'anthropic/claude-fable-5.1'],
    ['openRouter_anthropic_claude_fable5', 'anthropic/claude-fable-5'],
    ['openRouter_anthropic_claude_opus5_6', 'anthropic/claude-opus-5.6'],
    ['openRouter_anthropic_claude_opus5_5', 'anthropic/claude-opus-5.5'],
    ['openRouter_anthropic_claude_opus5', 'anthropic/claude-opus-5'],
    ['openRouter_anthropic_claude_sonnet5_6', 'anthropic/claude-sonnet-5.6'],
    ['openRouter_anthropic_claude_sonnet5_5', 'anthropic/claude-sonnet-5.5'],
    ['openRouter_anthropic_claude_sonnet5', 'anthropic/claude-sonnet-5'],
    ['openRouter_anthropic_claude_haiku5_5', 'anthropic/claude-haiku-5.5'],
    ['openRouter_google_gemini_4_carbon', 'google/gemini-4-carbon'],
    ['openRouter_google_gemini_4_neon', 'google/gemini-4-neon'],
    ['openRouter_google_gemini_helium', 'google/gemini-helium'],
    ['openRouter_google_gemini_4_hydrogen', 'google/gemini-4-hydrogen'],
    ['openRouter_google_gemini_3_8_flash', 'google/gemini-3.8-flash'],
    ['openRouter_google_gemini_3_5_flash_lite', 'google/gemini-3.5-flash-lite'],
  ]) {
    await t.test(model, async (t) => {
      assert.ok(openRouterApiModelKeys.includes(itemName))
      const session = makeSession({ groupName: 'openRouterApiModelKeys', itemName })
      let body
      t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
        body = JSON.parse(init.body)
        return createMockSseResponse(sseChunks)
      })

      await generateAnswersWithOpenAICompatibleApi(createFakePort(), 'Q', session, config)

      assert.equal(body.model, model)
      assert.equal(body.max_tokens, commonStorage.maxResponseTokenLength)
      assert.equal(Object.hasOwn(body, 'max_completion_tokens'), false)
      assert.equal(Object.hasOwn(body, 'temperature'), false)
      assert.equal(session.conversationRecords.at(-1).answer, 'OK')
    })
  }
})
