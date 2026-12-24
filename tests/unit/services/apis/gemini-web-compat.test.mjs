import assert from 'node:assert/strict'
import { test } from 'node:test'
import GeminiWebClient from '../../../../src/services/clients/gemini-web/index.mjs'
import { getGeminiRequestParams } from '../../../../src/services/apis/gemini-web-transport.mjs'

const bootstrap = '{"SNlM0e":"test-at"}'
const metadata = ['c_test', 'r_test']
const candidate = ['rc_test', ['answer']]
candidate[8] = [2]
const responsePayload = JSON.stringify([
  ['wrb.fr', null, JSON.stringify([null, metadata, null, null, [candidate]])],
])
const reply = `)]}'\n\n${responsePayload.length + 2}\n${responsePayload}\n`
const followupPayload = responsePayload.replace('c_test', 'c_old')
const followupReply = `)]}'\n\n${followupPayload.length + 2}\n${followupPayload}\n`

function mockFetch(t, redirect, forceConversationMismatch = false) {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const requestUrl = String(url)
    requests.push({ url: requestUrl, init })
    let response
    if (init.method !== 'POST') response = new Response(bootstrap)
    else if (requestUrl.includes('/batchexecute?')) {
      response = new Response(
        modelDiscoveryResponse([modelEntry('flash-id', 'Flash', 'Gemini Flash', 1)]),
      )
    } else {
      const submittedContinuation = init.body?.get('f.req')?.includes('c_old')
      response = new Response(
        submittedContinuation && !forceConversationMismatch ? followupReply : reply,
      )
    }
    if (redirect && init.method !== 'POST') {
      Object.defineProperty(response, 'url', { value: redirect })
    }
    return response
  })
  return requests
}

function autoConversationState(extra = {}) {
  return {
    modelState: {
      model: 'auto',
      extendedThinking: false,
      routing: null,
    },
    turnIndex: 1,
    ...extra,
  }
}

function hideProperty(t, object, key) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key)
  Object.defineProperty(object, key, { configurable: true, value: undefined })
  t.after(() => {
    if (descriptor) Object.defineProperty(object, key, descriptor)
    else delete object[key]
  })
}

for (const state of [
  { c: 'c_old' },
  { r: 'r_old' },
  { rc: 'rc_old' },
  { metadata: ['c_old', 'r_old', 'rc_old'] },
]) {
  test('rejects unscoped continuation before any request', async (t) => {
    const requests = mockFetch(t)
    await assert.rejects(new GeminiWebClient().ask('Q', state), /account route/)
    assert.equal(requests.length, 0)
  })
}

test('pins an explicitly saved default account route', async (t) => {
  const requests = mockFetch(t, 'https://gemini.google.com/u/1/app')
  await assert.rejects(
    new GeminiWebClient().ask(
      'Q',
      autoConversationState({
        c: 'c_old',
        r: 'r_old',
        rc: 'rc_old',
        accountPath: '',
      }),
      undefined,
      { model: 'auto' },
    ),
    /account route changed/,
  )
  assert.equal(requests.length, 1)
})

for (const state of [
  { c: 'c_old', accountPath: '' },
  { c: 'c_old', r: 'r_old', accountPath: '' },
  { metadata: ['c_old', 'r_old', ''], accountPath: '' },
  { metadata: 'BAD', accountPath: '' },
]) {
  test('rejects incomplete or malformed scoped continuation before any request', async (t) => {
    const requests = mockFetch(t)
    await assert.rejects(new GeminiWebClient().ask('Q', state), /Invalid conversation state/)
    assert.equal(requests.length, 0)
  })
}

test('allows an account-route-only first-turn snapshot', async (t) => {
  const requests = mockFetch(t)
  const result = await new GeminiWebClient().ask('Q', { accountPath: '/u/1' })

  assert.equal(result.answer, 'answer')
  assert.equal(result.conversationObj.turnIndex, 1)
  assert.deepEqual(result.conversationObj.modelState, {
    model: 'flash',
    extendedThinking: false,
    routing: {
      id: 'flash-id',
      modelNumber: 1,
      capacity: 2,
      capacityField: 12,
      standaloneThinking: false,
    },
  })
  assert.equal(requests.length, 3)
})

test('continues an explicitly scoped Google multi-login route', async (t) => {
  const requests = mockFetch(t)
  const result = await new GeminiWebClient().ask(
    'Q',
    autoConversationState({
      c: 'c_old',
      r: 'r_old',
      rc: 'rc_old',
      accountPath: '/u/1',
    }),
    undefined,
    { model: 'auto' },
  )
  assert.equal(result.answer, 'answer')
  assert.equal(result.conversationObj.accountPath, '/u/1')
  assert.match(requests[0].url, /gemini\.google\.com\/u\/1\/app$/)
  assert.match(requests[1].url, /gemini\.google\.com\/u\/1\/_\/BardChatUi\//)
})

test('drops obsolete Gaia identity state without querying Google accounts', async (t) => {
  const requests = mockFetch(t)
  const result = await new GeminiWebClient().ask(
    'Q',
    autoConversationState({
      c: 'c_old',
      r: 'r_old',
      rc: 'rc_old',
      accountPath: '',
      accountId: 'obsolete-gaia-id',
    }),
    undefined,
    { model: 'auto' },
  )
  assert.equal(result.answer, 'answer')
  assert.equal(Object.hasOwn(result.conversationObj, 'accountId'), false)
  assert.equal(requests.length, 2)
  assert.equal(
    requests.every(({ url }) => url.startsWith('https://gemini.google.com/')),
    true,
  )
})

test('rejects an older continuation without pinned Gemini model state before network', async (t) => {
  const requests = mockFetch(t)
  await assert.rejects(
    new GeminiWebClient().ask('Q', {
      c: 'c_old',
      r: 'r_old',
      rc: 'rc_old',
      accountPath: '',
      turnIndex: 1,
    }),
    /no stored Gemini model/,
  )
  assert.equal(requests.length, 0)
})

test('rejects switching Gemini models inside an existing continuation before network', async (t) => {
  const requests = mockFetch(t)
  await assert.rejects(
    new GeminiWebClient().ask(
      'Q',
      {
        c: 'c_old',
        r: 'r_old',
        rc: 'rc_old',
        accountPath: '',
        turnIndex: 1,
        modelState: {
          model: 'flash',
          extendedThinking: false,
          routing: {
            id: 'flash-id',
            modelNumber: 1,
            capacity: 2,
            capacityField: 12,
            standaloneThinking: false,
          },
        },
      },
      undefined,
      { model: 'pro' },
    ),
    /selected model does not match this conversation/,
  )
  assert.equal(requests.length, 0)
})

test('rejects pinned routing that contradicts the stored model before network', async (t) => {
  const requests = mockFetch(t)
  await assert.rejects(
    new GeminiWebClient().ask(
      'Q',
      {
        c: 'c_old',
        r: 'r_old',
        rc: 'rc_old',
        accountPath: '',
        turnIndex: 1,
        modelState: {
          model: 'pro',
          extendedThinking: false,
          routing: {
            id: 'flash-id',
            modelNumber: 1,
            capacity: 2,
            capacityField: 12,
            standaloneThinking: false,
          },
        },
      },
      undefined,
      { model: 'pro' },
    ),
    /Invalid conversation state/,
  )
  assert.equal(requests.length, 0)
})

test('uses browser credentials without manually setting cookies', async (t) => {
  const requests = mockFetch(t)
  const result = await new GeminiWebClient().ask('Q')
  assert.equal(result.answer, 'answer')
  assert.equal(requests.length, 3)
  for (const { url, init } of requests) {
    assert.equal(url.startsWith('https://gemini.google.com/'), true)
    assert.equal(init.credentials, 'include')
    assert.equal(new Headers(init.headers).has('Cookie'), false)
  }
})

test('does not retry a failed prompt request', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const requestUrl = String(url)
    requests.push({ url: requestUrl, init })
    if (init.method !== 'POST') return new Response(bootstrap)
    if (requestUrl.includes('/batchexecute?')) {
      return new Response(
        modelDiscoveryResponse([modelEntry('flash-id', 'Flash', 'Gemini Flash', 1)]),
      )
    }
    return new Response('private-body', { status: 429 })
  })

  await assert.rejects(new GeminiWebClient().ask('Q'), /HTTP 429/)
  assert.equal(requests.length, 3)
})

test('prompt POST redirect makes an existing continuation uncertain', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    const response = new Response(null)
    Object.defineProperty(response, 'type', { value: 'opaqueredirect' })
    return response
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }

  assert.match(rejected?.message || '', /Sign in to Gemini/)
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
  assert.equal(requests[1].init.redirect, 'manual')
})

test('rejects a follow-up response that changes the conversation ID', async (t) => {
  const requests = mockFetch(t, undefined, true)
  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q2', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }
  assert.match(rejected?.message || '', /Conversation identifiers changed/)
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(conversation.c, 'c_old')
  assert.equal(requests.length, 2)
})

test('successful body-less prompt response marks an existing continuation uncertain', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    return new Response(null, { status: 204 })
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }

  assert.match(rejected?.message || '', /Empty website response/)
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('pre-stream HTTP rejection does not make an existing conversation uncertain', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    return new Response('private-body', { status: 429 })
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }
  assert.match(rejected?.message || '', /HTTP 429/)
  assert.equal(rejected?.geminiWebDefinitiveRejection, true)
  assert.notEqual(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('HTTP 500 after a prompt POST marks an existing continuation uncertain', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    return new Response('server failure', { status: 500 })
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }
  assert.match(rejected?.message || '', /HTTP 500/)
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('status-only provider rejection does not make an existing conversation uncertain', async (t) => {
  const providerError = ['er', null, null, null, null, [13, null, [[null, [1037]]]]]
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    return new Response(framed([providerError]))
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }
  assert.match(rejected?.message || '', /usage limit reached/)
  assert.equal(rejected?.geminiWebProviderCode, 1037)
  assert.equal(rejected?.geminiWebRemoteStateObserved, false)
  assert.notEqual(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('content-bearing provider rejection makes an existing conversation uncertain', async (t) => {
  const providerStatus = ['wrb.fr', null, null, null, null, [13, null, [[null, [1037]]]]]
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    const contentRecord = [
      'wrb.fr',
      null,
      JSON.stringify([null, ['c_new', 'r_new'], null, null, [candidate]]),
    ]
    return new Response(framed([contentRecord, providerStatus]))
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  let rejected
  try {
    await new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' })
  } catch (error) {
    rejected = error
  }
  assert.match(rejected?.message || '', /usage limit reached/)
  assert.equal(rejected?.geminiWebProviderCode, 1037)
  assert.equal(rejected?.geminiWebAnswerObserved, true)
  assert.equal(rejected?.geminiWebContinuationObserved, true)
  assert.equal(rejected?.geminiWebRemoteStateObserved, true)
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('abort after a submitted response is parsed marks the continuation uncertain', async (t) => {
  const requests = mockFetch(t)
  const controller = new AbortController()
  const client = new GeminiWebClient()
  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }

  t.mock.method(client, 'parseResponse', (text) => {
    const result = GeminiWebClient.prototype.parseResponse.call(client, text)
    controller.abort(new DOMException('stopped after parse', 'AbortError'))
    return result
  })

  let rejected
  try {
    await client.ask('Q2', conversation, controller.signal, { model: 'flash' })
  } catch (error) {
    rejected = error
  }

  assert.equal(rejected?.name, 'AbortError')
  assert.equal(rejected?.geminiWebConversationUncertain, true)
  assert.equal(requests.length, 2)
})

test('whole-turn timeout aborts an in-flight request with its timeout diagnostic', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  t.mock.method(globalThis, 'fetch', async (...[, init]) => {
    signal = init.signal
    return new Promise((...[, reject]) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })

  const pending = new GeminiWebClient().ask('Q')
  const rejected = assert.rejects(pending, /timed out/)
  t.mock.timers.tick(240000)
  await rejected
  assert.equal(signal.aborted, true)
})

test('works without AbortSignal.throwIfAborted', async (t) => {
  hideProperty(t, AbortSignal.prototype, 'throwIfAborted')
  const requests = mockFetch(t)
  assert.equal((await new GeminiWebClient().ask('Q')).answer, 'answer')
  assert.equal(requests.length, 3)
})

test('rejects a pre-aborted signal without newer AbortSignal helpers', async (t) => {
  hideProperty(t, AbortSignal.prototype, 'throwIfAborted')
  hideProperty(t, AbortSignal.prototype, 'reason')
  const requests = mockFetch(t)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(new GeminiWebClient().ask('Q', {}, controller.signal), {
    name: 'AbortError',
  })
  assert.equal(requests.length, 0)
})

test('creates a valid UUID without crypto.randomUUID', async (t) => {
  hideProperty(t, crypto, 'randomUUID')
  const requests = mockFetch(t)
  await new GeminiWebClient().ask('Q')
  const requestId = JSON.parse(requests[2].init.headers['x-goog-ext-525005358-jspb'])[0]
  assert.match(requestId, /^[\dA-F]{8}-[\dA-F]{4}-4[\dA-F]{3}-[89AB][\dA-F]{3}-[\dA-F]{12}$/)
})

function framed(records) {
  const payload = JSON.stringify(records)
  return `)]}'\n\n${payload.length + 2}\n${payload}\n`
}

function modelEntry(id, category, displayName, modelNumber) {
  const entry = Array(18).fill(null)
  entry[0] = id
  entry[1] = category
  entry[11] = displayName
  entry[17] = modelNumber
  return entry
}

function modeEntry(modeNumber, displayName, available = true) {
  const info = Array(8).fill(null)
  info[1] = modeNumber
  info[4] = displayName
  info[7] = available
  return [info]
}

function modelDiscoveryResponse(models, modes = []) {
  const status = Array(25).fill(null)
  status[14] = 1000
  status[15] = models
  status[16] = [8]
  status[24] = [null, modes]
  return framed([['wrb.fr', 'otAQ7b', JSON.stringify(status)]])
}

function mockModelFetch(
  t,
  discovery,
  nextReply = framed(
    JSON.parse(responsePayload.replace('r_test', 'r_next').replace('rc_test', 'rc_next')),
  ),
) {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const requestUrl = String(url)
    requests.push({ url: requestUrl, init })
    if (init.method !== 'POST') return new Response(bootstrap)
    if (requestUrl.includes('/batchexecute?')) return new Response(discovery)
    return new Response(init.body?.get('f.req')?.includes('c_test') ? nextReply : reply)
  })
  return requests
}

test('discovers the selected model and sends temporary extended-thinking fields', async (t) => {
  const discovery = modelDiscoveryResponse([
    modelEntry('flash-id', 'Flash', 'Gemini Flash', 1),
    modelEntry('pro-id', 'Pro', 'Gemini Pro', 3),
    modelEntry('lite-id', 'Flash-Lite', 'Gemini Flash-Lite', 6),
  ])
  const requests = mockModelFetch(t, discovery)

  const result = await new GeminiWebClient().ask('Q', {}, undefined, {
    model: 'pro',
    temporary: true,
    extendedThinking: true,
  })
  assert.equal(result.answer, 'answer')
  assert.equal(requests.length, 3)

  const discoveryRequest = requests[1]
  assert.equal(new URL(discoveryRequest.url).searchParams.get('rpcids'), 'otAQ7b')
  assert.equal(new URL(discoveryRequest.url).searchParams.get('source-path'), '/app')

  const generation = requests[2].init
  const modelHeader = JSON.parse(generation.headers['x-goog-ext-525001261-jspb'])
  assert.equal(modelHeader[4], 'pro-id')
  assert.equal(modelHeader[11], 2)
  assert.equal(modelHeader[14], 3)
  assert.equal(modelHeader.at(-2), 2)
  assert.match(modelHeader.at(-1), /^[\dA-F-]{36}$/)

  const inner = JSON.parse(JSON.parse(generation.body.get('f.req'))[1])
  assert.equal(inner[45], 1)
  assert.equal(inner[79], 3)
  assert.equal(inner[80], 2)
})

test('pins discovered model routing and increments turn index across a conversation', async (t) => {
  const discovery = modelDiscoveryResponse([
    modelEntry('flash-id', 'Flash', 'Gemini Flash', 1),
    modelEntry('pro-id', 'Pro', 'Gemini Pro', 3),
  ])
  const requests = mockModelFetch(t, discovery)
  const client = new GeminiWebClient()

  const first = await client.ask('Q1', {}, undefined, { model: 'pro' })
  assert.equal(first.conversationObj.turnIndex, 1)
  assert.deepEqual(first.conversationObj.modelState, {
    model: 'pro',
    extendedThinking: false,
    routing: {
      id: 'pro-id',
      modelNumber: 3,
      capacity: 2,
      capacityField: 12,
      standaloneThinking: false,
    },
  })

  const second = await client.ask('Q2', first.conversationObj, undefined, { model: 'pro' })
  assert.equal(second.conversationObj.turnIndex, 2)
  assert.equal(second.conversationObj.c, first.conversationObj.c)
  assert.equal(second.conversationObj.r, 'r_next')
  assert.equal(second.conversationObj.rc, 'rc_next')
  assert.equal(requests.length, 5)
  assert.equal(requests.filter(({ url }) => url.includes('/batchexecute?')).length, 1)

  const secondGeneration = requests[4].init
  const modelHeader = JSON.parse(secondGeneration.headers['x-goog-ext-525001261-jspb'])
  assert.equal(modelHeader[4], 'pro-id')
  const inner = JSON.parse(JSON.parse(secondGeneration.body.get('f.req'))[1])
  assert.deepEqual(inner[17], [[1]])
  assert.equal(inner[79], 3)
})

test('rejects a completed follow-up that repeats the submitted remote revision', async (t) => {
  const discovery = modelDiscoveryResponse([modelEntry('pro-id', 'Pro', 'Gemini Pro', 3)])
  const requests = mockModelFetch(t, discovery, reply)
  const client = new GeminiWebClient()
  const first = await client.ask('Q1', {}, undefined, { model: 'pro' })
  const { c, r, rc, ...metadataOnly } = first.conversationObj
  assert.deepEqual(metadataOnly.metadata.slice(0, 3), [c, r, rc])
  await assert.rejects(
    client.ask('Q2', metadataOnly, undefined, { model: 'pro' }),
    (error) =>
      error.geminiWebConversationUncertain === true &&
      /Invalid conversation state/.test(error.message),
  )
  assert.equal(first.conversationObj.turnIndex, 1)
  assert.equal(requests.length, 5)
})

test('supports extended thinking with Flash', async (t) => {
  const discovery = modelDiscoveryResponse([
    modelEntry('flash-id', 'Flash', 'Gemini Flash', 1),
    modelEntry('pro-id', 'Pro', 'Gemini Pro', 3),
  ])
  const requests = mockModelFetch(t, discovery)

  await new GeminiWebClient().ask('Q', {}, undefined, {
    model: 'flash',
    extendedThinking: true,
  })

  const generation = requests[2].init
  const modelHeader = JSON.parse(generation.headers['x-goog-ext-525001261-jspb'])
  assert.equal(modelHeader[4], 'flash-id')
  assert.equal(modelHeader.at(-2), 2)
  const inner = JSON.parse(JSON.parse(generation.body.get('f.req'))[1])
  assert.equal(inner[79], 1)
  assert.equal(inner[80], 2)
})

test('supports extended thinking with Flash-Lite', async (t) => {
  const discovery = modelDiscoveryResponse([
    modelEntry('lite-id', 'Flash-Lite', 'Gemini Flash-Lite', 6),
    modelEntry('flash-id', 'Flash', 'Gemini Flash', 1),
  ])
  const requests = mockModelFetch(t, discovery)

  await new GeminiWebClient().ask('Q', {}, undefined, {
    model: 'flash-lite',
    extendedThinking: true,
  })

  const generation = requests[2].init
  const modelHeader = JSON.parse(generation.headers['x-goog-ext-525001261-jspb'])
  assert.equal(modelHeader[4], 'lite-id')
  assert.equal(modelHeader.at(-2), 2)
  const inner = JSON.parse(JSON.parse(generation.body.get('f.req'))[1])
  assert.equal(inner[79], 6)
  assert.equal(inner[80], 2)
})

test('discovers the Workspace Thinking mode as a standalone model', async (t) => {
  const discovery = modelDiscoveryResponse(
    [modelEntry('flash-id', 'Flash', 'Gemini Flash', 1)],
    [modeEntry(5, '3.6 Thinking')],
  )
  const requests = mockModelFetch(t, discovery)

  await new GeminiWebClient().ask('Q', {}, undefined, {
    model: 'thinking',
    extendedThinking: true,
  })

  const generation = requests[2].init
  const modelHeader = JSON.parse(generation.headers['x-goog-ext-525001261-jspb'])
  assert.equal(modelHeader[4], 'e051ce1aa80aa576')
  assert.equal(modelHeader[11], 2)
  assert.equal(modelHeader[14], 5)
  assert.equal(modelHeader[15], null)
  assert.match(modelHeader[16], /^[\dA-F-]{36}$/)

  const inner = JSON.parse(JSON.parse(generation.body.get('f.req'))[1])
  assert.equal(inner[79], 5)
  assert.equal(inner[80], null)
})

test('rejects standalone Thinking when the account mode picker marks it unavailable', async (t) => {
  const discovery = modelDiscoveryResponse([], [modeEntry(5, '3.6 Thinking', false)])
  const requests = mockModelFetch(t, discovery)

  await assert.rejects(
    new GeminiWebClient().ask('Q', {}, undefined, { model: 'thinking' }),
    /selected model is not available/,
  )
  assert.equal(requests.length, 2)
})

test('does not enable extended thinking with automatic model routing', async (t) => {
  const requests = mockFetch(t)
  await new GeminiWebClient().ask('Q', {}, undefined, {
    model: 'auto',
    extendedThinking: true,
  })

  assert.equal(requests.length, 2)
  const generation = requests[1].init
  assert.equal(generation.headers['x-goog-ext-525001261-jspb'], undefined)
  const inner = JSON.parse(JSON.parse(generation.body.get('f.req'))[1])
  assert.equal(inner[79], null)
  assert.equal(inner[80], null)
})

test('rejects a model that is unavailable to the signed-in account', async (t) => {
  const discovery = modelDiscoveryResponse([modelEntry('flash-id', 'Flash', 'Gemini Flash', 1)])
  const requests = mockModelFetch(t, discovery)

  await assert.rejects(
    new GeminiWebClient().ask('Q', {}, undefined, { model: 'pro' }),
    /selected model is not available/,
  )
  assert.equal(requests.length, 2)
})

test('malformed UTF-8 in a successful generation response leaves continuation uncertain', async (t) => {
  const invalid = new TextEncoder().encode(followupReply)
  invalid[followupReply.indexOf('answer')] = 0xff
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    if (init.method !== 'POST') return new Response(bootstrap)
    return new Response(invalid)
  })

  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    turnIndex: 1,
    modelState: {
      model: 'flash',
      extendedThinking: false,
      routing: {
        id: 'flash-id',
        modelNumber: 1,
        capacity: 2,
        capacityField: 12,
        standaloneThinking: false,
      },
    },
  }
  await assert.rejects(
    new GeminiWebClient().ask('Q', conversation, undefined, { model: 'flash' }),
    (error) =>
      /Invalid response format/.test(error.message) &&
      error.geminiWebConversationUncertain === true,
  )
  assert.equal(requests.length, 2)
})

test('a definitive 429 remains definitive when abort occurs during body cleanup', async (t) => {
  const controller = new AbortController()
  const response = new Response(null, { status: 429 })
  Object.defineProperty(response, 'body', {
    value: {
      async cancel() {
        controller.abort(new Error('Interrupted during cleanup'))
      },
    },
  })
  t.mock.method(globalThis, 'fetch', async (_url, init) =>
    init.method === 'POST' ? response : new Response(bootstrap),
  )
  const conversation = autoConversationState({
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
  })
  await assert.rejects(
    new GeminiWebClient().ask('Q', conversation, controller.signal, { model: 'auto' }),
    (error) =>
      error.geminiWebDefinitiveRejection === true && error.geminiWebConversationUncertain !== true,
  )
})

test('rejects a nonzero turn index without continuation IDs before network', async (t) => {
  const requests = mockFetch(t)
  await assert.rejects(
    new GeminiWebClient().ask('Q', { accountPath: '', turnIndex: 3 }),
    /Invalid conversation state/,
  )
  assert.equal(requests.length, 0)
})

test('rejects contradictory pinned Auto routing before network', async (t) => {
  const requests = mockFetch(t)
  const conversation = autoConversationState({
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
    modelState: { model: 'auto', extendedThinking: false, routing: { modelNumber: 3 } },
  })
  await assert.rejects(
    new GeminiWebClient().ask('Q', conversation, undefined, { model: 'auto' }),
    /Invalid conversation state/,
  )
  assert.equal(requests.length, 0)
})

test('preserves definitive rejection with an immutable abort reason', async (t) => {
  const controller = new AbortController()
  const response = new Response(null, { status: 429 })
  Object.defineProperty(response, 'body', {
    value: {
      async cancel() {
        controller.abort(Object.freeze(new Error('Interrupted during cleanup')))
      },
    },
  })
  t.mock.method(globalThis, 'fetch', async (_url, init) =>
    init.method === 'POST' ? response : new Response(bootstrap),
  )
  const conversation = autoConversationState({
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
  })
  await assert.rejects(
    new GeminiWebClient().ask('Q', conversation, controller.signal, { model: 'auto' }),
    (error) =>
      error.geminiWebDefinitiveRejection === true && error.geminiWebConversationUncertain !== true,
  )
})

test('an abort overlapping a classified provider rejection preserves safe release', async (t) => {
  const controller = new AbortController()
  const client = new GeminiWebClient()
  const parseResponse = client.parseResponse.bind(client)
  t.mock.method(client, 'parseResponse', (text) => {
    try {
      return parseResponse(text)
    } catch (error) {
      controller.abort(new DOMException('Stopped', 'AbortError'))
      throw error
    }
  })
  const rejection = ['er', null, null, null, null, [13, null, [[null, [1037]]]]]
  t.mock.method(
    globalThis,
    'fetch',
    async (_url, init) => new Response(init.method === 'POST' ? framed([rejection]) : bootstrap),
  )
  const conversation = autoConversationState({
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    accountPath: '',
  })
  await assert.rejects(
    client.ask('Q', conversation, controller.signal, { model: 'auto' }),
    (error) =>
      error.name === 'AbortError' &&
      error.geminiWebDefinitiveRejection === true &&
      error.geminiWebConversationUncertain !== true,
  )
})

test('rejects a continuation whose turn index cannot safely advance before network', async (t) => {
  const requests = mockFetch(t)
  for (const turnIndex of [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    const conversation = autoConversationState({
      c: 'c_old',
      r: 'r_old',
      rc: 'rc_old',
      accountPath: '',
      turnIndex,
    })
    await assert.rejects(
      new GeminiWebClient().ask('Q', conversation, undefined, { model: 'auto' }),
      /Invalid conversation state/,
    )
  }
  assert.equal(requests.length, 0)
})

test(
  'classified cancellations sharing an immutable reason retain independent outcomes',
  { timeout: 2000 },
  async (t) => {
    const controller = new AbortController()
    const reason = Object.freeze(new DOMException('Stopped', 'AbortError'))
    const uncertain = new GeminiWebClient()
    const definitive = new GeminiWebClient()
    const response = new Response(null, { status: 429 })
    let release429
    const waitForParse = new Promise((resolve) => {
      release429 = resolve
    })
    let entered429
    const started429 = new Promise((resolve) => {
      entered429 = resolve
    })
    t.after(() => {
      controller.abort(reason)
      entered429()
      release429()
    })
    Object.defineProperty(response, 'body', {
      value: {
        cancel: () => {
          entered429()
          return waitForParse
        },
      },
    })
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      if (init.method !== 'POST') return new Response(bootstrap)
      const question = JSON.parse(JSON.parse(init.body.get('f.req'))[1])[0][0]
      if (question === 'rejected') return response
      await started429
      return new Response(followupReply)
    })
    t.mock.method(uncertain, 'parseResponse', (text) => {
      const result = GeminiWebClient.prototype.parseResponse.call(uncertain, text)
      controller.abort(reason)
      release429()
      return result
    })
    const conversation = autoConversationState({
      c: 'c_old',
      r: 'r_old',
      rc: 'rc_old',
      accountPath: '',
    })
    const results = await Promise.allSettled([
      definitive.ask('rejected', conversation, controller.signal, { model: 'auto' }),
      uncertain.ask('completed', conversation, controller.signal, { model: 'auto' }),
    ])
    assert.deepEqual(
      results.map((result) => result.status),
      ['rejected', 'rejected'],
    )
    const [safe, unsafe] = results.map((result) => result.reason)
    assert.equal(safe.geminiWebDefinitiveRejection, true)
    assert.notEqual(safe.geminiWebConversationUncertain, true)
    assert.equal(unsafe.geminiWebConversationUncertain, true)
    assert.notEqual(unsafe.geminiWebDefinitiveRejection, true)
    assert.equal(safe.cause, reason)
    assert.equal(unsafe.cause, reason)
    assert.notEqual(safe, unsafe)
    assert.notEqual(reason.geminiWebConversationUncertain, true)
    assert.notEqual(reason.geminiWebDefinitiveRejection, true)
  },
)

test('a long unterminated bootstrap token reports a protocol error', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{"SNlM0e":"' + 'a'.repeat(8 * 1024 * 1024)),
  )
  await assert.rejects(getGeminiRequestParams(), /Invalid website session data/)
  assert.equal(fetch.mock.callCount(), 1)
})

test('bootstrap string scanning preserves JSON escapes', async (t) => {
  const token = 'quoted "token" with \\ and \n'
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(JSON.stringify({ SNlM0e: token, cfb2h: 'build' })),
  )
  const params = await getGeminiRequestParams()
  assert.equal(params.at, token)
  assert.equal(params.bl, 'build')
})
