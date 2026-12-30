import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createFakePort } from '../../helpers/port.mjs'
import { createMockSseResponse } from '../../helpers/sse-response.mjs'

import { openRouterApiModelKeys, trustedRouterApiModelKeys } from '../../../../src/config/index.mjs'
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

test('TrustedRouter chat presets use their published IDs', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const config = {
    ...commonStorage,
    providerSecrets: { openrouter: 'or-key', trustedrouter: 'tr-key' },
  }
  const presets = [
    ['trustedRouter_auto', 'trustedrouter/auto'],
    ['trustedRouter_verified', 'trustedrouter/verified'],
    ['trustedRouter_openai_gpt_6_3_astra', 'openai/gpt-6.3-astra'],
    ['trustedRouter_openai_gpt_6_2_astra', 'openai/gpt-6.2-astra'],
    ['trustedRouter_openai_gpt_6_2_sol', 'openai/gpt-6.2-sol'],
    ['trustedRouter_openai_gpt_6_1_sol', 'openai/gpt-6.1-sol'],
    ['trustedRouter_openai_gpt_6_1_terra', 'openai/gpt-6.1-terra'],
    ['trustedRouter_openai_gpt_6_astra', 'openai/gpt-6-astra'],
    ['trustedRouter_openai_gpt_6_sol', 'openai/gpt-6-sol'],
    ['trustedRouter_openai_gpt_6_luna', 'openai/gpt-6-luna'],
    ['trustedRouter_anthropic_claude_fable5_2', 'anthropic/claude-fable-5.2'],
    ['trustedRouter_anthropic_claude_fable5_1', 'anthropic/claude-fable-5.1'],
    ['trustedRouter_anthropic_claude_opus5_6', 'anthropic/claude-opus-5.6'],
    ['trustedRouter_anthropic_claude_opus5_5', 'anthropic/claude-opus-5.5'],
    ['trustedRouter_anthropic_claude_sonnet5_6', 'anthropic/claude-sonnet-5.6'],
    ['trustedRouter_anthropic_claude_sonnet5_5', 'anthropic/claude-sonnet-5.5'],
    ['trustedRouter_anthropic_claude_haiku5_5', 'anthropic/claude-haiku-5.5'],
    ['trustedRouter_google_gemini_4_carbon', 'google/gemini-4-carbon'],
    ['trustedRouter_google_gemini_4_neon', 'google/gemini-4-neon'],
    ['trustedRouter_google_gemini_4_hydrogen', 'google/gemini-4-hydrogen'],
    ['trustedRouter_google_gemini_helium', 'google/gemini-helium'],
    ['trustedRouter_google_gemini_3_8_flash', 'google/gemini-3.8-flash'],
    ['trustedRouter_google_gemini_3_5_flash_lite', 'google/gemini-3.5-flash-lite'],
    ['trustedRouter_xai_grok_4_7', 'x-ai/grok-4.7'],
    ['trustedRouter_xai_grok_4_6', 'x-ai/grok-4.6'],
    ['trustedRouter_deepseek_v4_1_flash', 'deepseek/deepseek-v4.1-flash'],
    ['trustedRouter_deepseek_v4_pro', 'deepseek/deepseek-v4-pro'],
    ['trustedRouter_deepseek_v4_flash', 'deepseek/deepseek-v4-flash'],
    ['trustedRouter_qwen4_max', 'qwen/qwen4-max'],
    ['trustedRouter_qwen3_8_max', 'qwen/qwen3.8-max'],
    ['trustedRouter_qwen3_8_flash', 'qwen/qwen3.8-flash'],
    ['trustedRouter_moonshot_kimi_k3_1_pro', 'moonshotai/kimi-k3.1-pro'],
    ['trustedRouter_moonshot_kimi_k3', 'moonshotai/kimi-k3'],
    ['trustedRouter_zai_glm_5_4', 'z-ai/glm-5.4'],
    ['trustedRouter_zai_glm_5_3', 'z-ai/glm-5.3'],
    ['trustedRouter_zai_glm_5_3_flash', 'z-ai/glm-5.3-flash'],
    ['trustedRouter_mistral_large_4', 'mistralai/mistral-large-4'],
    ['trustedRouter_mistral_5_flash', 'mistralai/mistral-5-flash'],
    ['trustedRouter_minimax_m4', 'minimax/minimax-m4'],
    ['trustedRouter_minimax_m3', 'minimax/minimax-m3'],
    ['trustedRouter_meta_llama_4_maverick', 'meta-llama/llama-4-maverick'],
    ['trustedRouter_meta_llama_3_3_70b', 'meta-llama/llama-3.3-70b-instruct'],
  ]
  assert.deepEqual(
    presets.map(([itemName]) => itemName),
    trustedRouterApiModelKeys,
  )

  for (const [itemName, model] of [...presets, ['custom', 'z-ai/glm-5.1']]) {
    await t.test(model, async (t) => {
      const session = makeSession({
        groupName: 'trustedRouterApiModelKeys',
        itemName,
        ...(itemName === 'custom' ? { isCustom: true, customName: model } : {}),
      })
      let headers
      let body
      t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, 'https://api.trustedrouter.com/v1/chat/completions')
        headers = init.headers
        body = JSON.parse(init.body)
        return createMockSseResponse(sseChunks)
      })

      await generateAnswersWithOpenAICompatibleApi(createFakePort(), 'Q', session, config)

      assert.equal(headers.Authorization, 'Bearer tr-key')
      assert.equal(body.model, model)
      assert.equal(body.max_tokens, commonStorage.maxResponseTokenLength)
      assert.equal(session.conversationRecords.at(-1).answer, 'OK')
    })
  }
})
