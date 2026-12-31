import assert from 'node:assert/strict'
import { test } from 'node:test'
import { register } from 'node:module'
import { deferChanges, warmConfigCache } from '../../helpers/config-cache.mjs'

register(new URL('../../../setup/chatgpt-web-loader-hooks.mjs', import.meta.url))
const { getModels, sendWebsocketConversation } = await import(
  '../../../../src/services/apis/chatgpt-web.mjs'
)

const shim = globalThis.__TEST_BROWSER_SHIM__

test('standalone requests use the new endpoint before the storage event', async (t) => {
  await warmConfigCache(t, { customChatGptWebApiUrl: 'https://old.example' })
  deferChanges(t)
  shim.setStorage({ customChatGptWebApiUrl: 'https://new.example' })
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        JSON.stringify({
          models: [{ slug: 'test' }],
          conversation_id: 'id',
          websocket_request_id: 'ws',
        }),
      ),
  )
  t.mock.method(console, 'debug', () => {})
  assert.deepEqual(await getModels('TEST_TOKEN'), ['test'])
  shim.setStorage({ customChatGptWebApiUrl: 'https://next.example' })
  assert.deepEqual(await sendWebsocketConversation('TEST_TOKEN', { method: 'POST' }), {
    conversationId: 'id',
    wsRequestId: 'ws',
  })
  assert.deepEqual(
    fetch.mock.calls.map((call) => call.arguments[0]),
    ['https://new.example/backend-api/models', 'https://next.example/backend-api/conversation'],
  )
})
