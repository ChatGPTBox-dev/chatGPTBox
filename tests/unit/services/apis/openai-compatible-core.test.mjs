import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateAnswersWithOpenAICompatibleApi } from '../../../../src/services/apis/openai-api.mjs'
import { createFakePort } from '../../helpers/port.mjs'
import { createMockSseResponse } from '../../helpers/sse-response.mjs'

const config = {
  maxConversationContextLength: 3,
  maxResponseTokenLength: 256,
  temperatureOverrideEnabled: false,
  temperature: 1,
  providerSecrets: { deepseek: 'ds-test', openrouter: 'or-test' },
}
const deepSeek = { groupName: 'deepSeekApiModelKeys', itemName: 'deepseek_chat' }
const openRouter = { groupName: 'openRouterApiModelKeys', itemName: 'openRouter_auto' }
const errorEvent = 'data: {"error":{"message":"private upstream detail"}}\n\n'

for (const { name, apiMode, chunks, isRetry, expectedMessages } of [
  {
    name: 'DeepSeek error followed by [DONE] does not append an empty answer',
    apiMode: deepSeek,
    chunks: [errorEvent + 'data: [DONE]\n\n'],
    isRetry: false,
    expectedMessages: [],
  },
  {
    name: 'OpenRouter error before EOF does not replace the previous answer on retry',
    apiMode: openRouter,
    chunks: ['data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n', errorEvent],
    isRetry: true,
    expectedMessages: [{ answer: 'Partial', done: false, session: null }],
  },
]) {
  test(name, async (t) => {
    t.mock.method(console, 'debug', () => {})
    const port = createFakePort()
    const session = { apiMode, isRetry, conversationRecords: [{ question: 'Q', answer: 'Old' }] }
    const fetch = t.mock.method(globalThis, 'fetch', async () => createMockSseResponse(chunks))

    await assert.rejects(generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config), {
      message: 'The API returned an error in the response stream.',
    })

    assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true)
    assert.deepEqual(port.postedMessages, expectedMessages)
    assert.deepEqual(session.conversationRecords, [{ question: 'Q', answer: 'Old' }])
    assert.deepEqual(port.listenerCounts(), { onMessage: 0, onDisconnect: 0 })
  })
}

test('null and false error fields allow normal streaming and completion', async (t) => {
  t.mock.method(console, 'debug', () => {})
  const port = createFakePort()
  const session = { apiMode: deepSeek, conversationRecords: [] }
  t.mock.method(globalThis, 'fetch', async () =>
    createMockSseResponse([
      'data: {"error":null,"choices":[{"delta":{"content":"O"}}]}\n\n',
      'data: {"error":false,"choices":[{"delta":{"content":"K"}}]}\n\n',
    ]),
  )

  await generateAnswersWithOpenAICompatibleApi(port, 'Q', session, config)

  assert.deepEqual(port.postedMessages, [
    { answer: 'O', done: false, session: null },
    { answer: 'OK', done: false, session: null },
    { answer: null, done: true, session },
  ])
  assert.deepEqual(session.conversationRecords, [{ question: 'Q', answer: 'OK' }])
  assert.deepEqual(port.listenerCounts(), { onMessage: 0, onDisconnect: 0 })
})
