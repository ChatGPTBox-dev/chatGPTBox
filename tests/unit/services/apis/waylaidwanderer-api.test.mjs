import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalizeSessionModelFields } from '../../../../src/config/model-key-migrations.mjs'
import { generateAnswersWithWaylaidwandererApi } from '../../../../src/services/apis/waylaidwanderer-api.mjs'

function createFakePort() {
  const postedMessages = []
  return {
    postedMessages,
    postMessage(message) {
      postedMessages.push(message)
    },
    onMessage: { addListener() {}, removeListener() {} },
    onDisconnect: { addListener() {}, removeListener() {} },
  }
}

function createResponse(payload) {
  return {
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload))
        controller.close()
      },
    }),
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'content-type': 'text/event-stream' }),
  }
}

async function runTurn(session, requests) {
  const port = createFakePort()
  await generateAnswersWithWaylaidwandererApi(port, 'question', session)
  return requests
}

function createSession(overrides = {}) {
  return {
    conversationId: null,
    parentMessageId: null,
    conversationRecords: [],
    isRetry: false,
    ...overrides,
  }
}

test('Waylaidwanderer echoes back the signature the backend issued', async () => {
  const requests = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    requests.push(JSON.parse(init.body))
    const index = requests.length - 1
    return createResponse(
      index === 0
        ? 'data: {"encryptedConversationSignature":"sig-1","conversationId":"conv-1","clientId":"client-1","invocationId":"inv-1"}\n\ndata: [DONE]\n\n'
        : 'data: [DONE]\n\n',
    )
  }

  try {
    const session = createSession()
    await runTurn(session, requests)
    assert.deepEqual(requests[0], { message: 'question', stream: true })

    assert.equal(session.conversationId, null)
    await runTurn(session, requests)
    assert.deepEqual(requests[1], {
      message: 'question',
      stream: true,
      conversationId: 'conv-1',
      encryptedConversationSignature: 'sig-1',
      clientId: 'client-1',
      invocationId: 'inv-1',
    })
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('Waylaidwanderer still continues through a parent message id', async () => {
  const requests = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    requests.push(JSON.parse(init.body))
    return createResponse('data: [DONE]\n\n')
  }

  try {
    const session = canonicalizeSessionModelFields(
      createSession({
        modelName: 'bingFree4',
        conversationId: 'conv-9',
        bingWeb_conversationId: 'conv-9',
        parentMessageId: 'parent-9',
      }),
    )
    assert.equal(session.apiMode.itemName, 'chatgptFree35')
    assert.equal(session.conversationId, null)
    assert.equal(session.parentMessageId, null)
    await runTurn(session, requests)
    assert.deepEqual(requests[0], {
      message: 'question',
      stream: true,
      conversationId: 'conv-9',
      parentMessageId: 'parent-9',
    })
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('a legacy parent-only response continues without borrowing a ChatGPT message', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(JSON.parse(init.body))
    return createResponse('data: [DONE]\n\n')
  })
  const legacy = createSession({ modelName: 'waylaidwandererApi', parentMessageId: 'parent' })
  const previous = { ...legacy, messageId: null, wsRequestId: null, bingWeb_conversationId: null }
  for (const saved of [
    legacy,
    { ...previous, apiMode: { itemName: 'bingFree4' }, modelName: 'bingFree4' },
    { ...previous, apiMode: { itemName: 'claude2WebFree' }, modelName: 'claude2WebFree' },
  ]) {
    const migrated = canonicalizeSessionModelFields(saved)
    assert.equal(migrated.parentMessageId, null)
    assert.equal(canonicalizeSessionModelFields(migrated), migrated)
    await runTurn(migrated, requests)
    assert.deepEqual(requests.at(-1), {
      message: 'question',
      stream: true,
      conversationId: null,
      parentMessageId: 'parent',
    })
  }

  for (const chat of [
    { conversationId: 'chat' },
    { messageId: 'message', wsRequestId: 'ws' },
    { modelName: 'chatgptFree35', bingWeb_conversationId: null },
  ]) {
    const switched = canonicalizeSessionModelFields({ ...legacy, ...chat })
    assert.equal(switched.parentMessageId, 'parent')
    await runTurn(switched, requests)
    assert.deepEqual(requests.at(-1), { message: 'question', stream: true })
  }
})

test('a later Bing reply replaces its own ID but leaves the third-party parent intact', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(JSON.parse(init.body))
    return createResponse('data: [DONE]\n\n')
  })
  const legacy = createSession({
    modelName: 'bingFree4',
    conversationId: 'third',
    parentMessageId: 'parent',
    messageId: null,
    wsRequestId: null,
    bingWeb_conversationId: 'bing',
    bingWeb_encryptedConversationSignature: 'bing-only',
    bingWeb_clientId: 'client',
  })
  const migrated = canonicalizeSessionModelFields(legacy)
  assert.equal(migrated.conversationId, null)
  assert.equal(migrated.parentMessageId, null)
  assert.equal(canonicalizeSessionModelFields(migrated), migrated)
  await runTurn(migrated, requests)
  assert.deepEqual(requests.at(-1), {
    message: 'question',
    stream: true,
    conversationId: 'third',
    parentMessageId: 'parent',
  })

  // A ChatGPT request or an older backup without both slots is ambiguous.
  for (const fields of [
    { messageId: 'message' },
    { wsRequestId: 'ws' },
    { wsRequestId: undefined },
  ]) {
    const mixed = canonicalizeSessionModelFields({ ...legacy, ...fields })
    assert.equal(mixed.conversationId, 'third')
    assert.equal(mixed.parentMessageId, 'parent')
    await runTurn(mixed, requests)
    assert.deepEqual(requests.at(-1), { message: 'question', stream: true })
  }
})

test('a third-party signature survives a switch to Bing without reusing ChatGPT IDs', async (t) => {
  const session = canonicalizeSessionModelFields(
    createSession({
      apiMode: { groupName: 'bingWebModelKeys', itemName: 'bingFreeSydney' },
      conversationId: 'third',
      bingWeb_conversationId: 'third',
      bingWeb_encryptedConversationSignature: 'resume',
    }),
  )
  assert.equal(session.conversationId, null)
  assert.equal(session.thirdPartyConversationId, 'third')
  assert.equal(session.thirdPartySignature, 'resume')
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(JSON.parse(init.body))
    return createResponse(
      'data: {"conversationId":"next","parentMessageId":"parent"}\n\ndata: [DONE]\n\n',
    )
  })
  session.conversationId = 'chatgpt'
  session.parentMessageId = 'chatgpt-parent'
  await runTurn(session, requests)
  assert.deepEqual(requests[0], {
    message: 'question',
    stream: true,
    conversationId: 'third',
    encryptedConversationSignature: 'resume',
  })
  assert.equal(session.conversationId, 'chatgpt')
  assert.equal(session.parentMessageId, 'chatgpt-parent')
  assert.equal(session.thirdPartyConversationId, 'next')
  assert.equal(session.thirdPartyParentMessageId, 'parent')
})
