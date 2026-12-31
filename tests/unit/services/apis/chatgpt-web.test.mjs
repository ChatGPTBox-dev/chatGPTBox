import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { before, beforeEach, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createFakePort } from '../../helpers/port.mjs'

register('./tests/setup/chatgpt-web-loader-hooks.mjs', pathToFileURL(cwd() + '/').href)

let generateAnswersWithChatgptWebApi
let getChatGptAccessToken
let getChatGptAccessTokenEntry
let handleChatGptTokenMessage
let updateChatGptToken
let clearOldAccessToken
let TOKEN_DURATION
let setAccessToken
let importDataIntoStorage
let prepareExportData
let Browser

before(async () => {
  const chatgptWeb = await import('../../../../src/services/apis/chatgpt-web.mjs')
  generateAnswersWithChatgptWebApi = chatgptWeb.generateAnswersWithChatgptWebApi
  ;({ clearOldAccessToken, setAccessToken, TOKEN_DURATION } = await import(
    '../../../../src/config/index.mjs'
  ))
  const wrappers = await import('../../../../src/services/wrappers.mjs')
  getChatGptAccessToken = wrappers.getChatGptAccessToken
  getChatGptAccessTokenEntry = wrappers.getChatGptAccessTokenEntry
  handleChatGptTokenMessage = wrappers.handleChatGptTokenMessage
  updateChatGptToken = wrappers.updateChatGptToken
  ;({ importDataIntoStorage, prepareExportData } = await import(
    '../../../../src/popup/sections/import-data-cleanup.mjs'
  ))
  Browser = (await import('webextension-polyfill')).default
})

const SESSION_URL = 'https://chatgpt.com/api/auth/session'

const tokenExpiredBody = {
  error: {
    message: 'Provided authentication token is expired. Please try signing in again.',
    type: 'invalid_request_error',
    code: 'token_expired',
    param: null,
  },
  status: 401,
  detail: {
    code: 'token_expired',
    message: 'Provided authentication token is expired. Please try signing in again.',
  },
}

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

function mockChatgptFetch(
  t,
  {
    conversation = () => jsonResponse(tokenExpiredBody, 401),
    session = () => jsonResponse({ accessToken: 'session-token' }),
    websocket = false,
    beforeRegister,
    stop,
  } = {},
) {
  t.mock.method(console, 'debug', () => {})
  t.mock.method(console, 'warn', () => {})
  const requests = []
  const bearers = []
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = String(input)
    requests.push(url)
    if (stop && url.endsWith('/stop_conversation')) return stop()
    if (url === SESSION_URL) return session(init)
    if (url.endsWith('/backend-api/conversation')) {
      bearers.push(init?.headers?.Authorization?.replace('Bearer ', ''))
      return conversation(init)
    }
    if (url.endsWith('/backend-api/accounts/check/v4-2023-04-27'))
      return new Response(websocket ? 'shared_websocket' : '{}')
    if (url.endsWith('/backend-api/register-websocket')) {
      await beforeRegister?.(url)
      return jsonResponse({
        wss_url: 'wss://ws.chatgpt.example',
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      })
    }
    return jsonResponse({})
  })
  return {
    sessionRequests: () => requests.filter((url) => url === SESSION_URL).length,
    conversationBearers: () => bearers,
  }
}

// Sends with the token getChatGptAccessToken hands out, as the background and the tab do.
const generate = async (entry) => {
  const { token, ...tokenEntry } = entry ?? (await getChatGptAccessTokenEntry())
  return generateAnswersWithChatgptWebApi(
    createFakePort(),
    'Question',
    { conversationRecords: [] },
    token,
    tokenEntry,
  )
}

// The token the next submission sends.
const storedToken = () => getChatGptAccessToken()

const recoveryRecord = () =>
  globalThis.__TEST_BROWSER_SHIM__.getStorage().chatgptRecoveredAccessToken

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    accessToken: 'expired-token',
    tokenSavedOn: Date.now(),
  })
})

test('a token_expired 401 refreshes the cached token from the session endpoint', async (t) => {
  const fetchMock = mockChatgptFetch(t)

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

test('any 401 from chatgpt.com refreshes the cached token', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    conversation: () => new Response('<html>Unauthorized</html>', { status: 401 }),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

function mockWebSocket(t) {
  const OriginalWebSocket = globalThis.WebSocket
  let socket
  globalThis.WebSocket = class {
    static OPEN = 1
    static CLOSING = 2
    constructor() {
      socket = this
      this.close = t.mock.fn(() => this.onclose())
      setTimeout(() => {
        this.readyState = WebSocket.OPEN
        this.onopen?.()
      }, 0)
    }
  }
  t.after(() => {
    socket?.close()
    globalThis.WebSocket = OriginalWebSocket
  })
  return () => socket
}

test('a token_expired 401 in WebSocket mode refreshes the cached token', async (t) => {
  mockWebSocket(t)
  const fetchMock = mockChatgptFetch(t, { websocket: true })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

// A chatgpt.com 401 whose body does not finish arriving. If the code waited for it, the body
// fails after one second, so the test fails on its assertions instead of hanging the file.
function openBody401(t) {
  const body = { cancelled: false }
  let timer
  t.after(() => clearTimeout(timer))
  body.response = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          timer = setTimeout(() => controller.error(new Error('body was awaited')), 1000)
        },
        cancel() {
          clearTimeout(timer)
          body.cancelled = true
        },
      }),
      { status: 401 },
    )
  return body
}

for (const websocket of [false, true]) {
  test(`a chatgpt.com 401 with an unfinished body refreshes (websocket: ${websocket})`, async (t) => {
    if (websocket) mockWebSocket(t)
    const body = openBody401(t)
    const fetchMock = mockChatgptFetch(t, { websocket, conversation: body.response })

    const started = Date.now()
    await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

    assert.ok(Date.now() - started < 1000, 'recovery waited for the body')
    assert.equal(body.cancelled, true)
    assert.equal(fetchMock.sessionRequests(), 1)
    assert.equal(await storedToken(), 'session-token')
  })
}

test('an HTML 401 from chatgpt.com in WebSocket mode refreshes the cached token', async (t) => {
  mockWebSocket(t)
  const fetchMock = mockChatgptFetch(t, {
    websocket: true,
    conversation: () => new Response('<html>Unauthorized</html>', { status: 401 }),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

test('a custom endpoint HTML 401 in WebSocket mode rejects and keeps the token', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://proxy.example' })
  mockWebSocket(t)
  const fetchMock = mockChatgptFetch(t, {
    websocket: true,
    conversation: () => new Response('<html>Proxy login required</html>', { status: 401 }),
  })

  await assert.rejects(generate(), SyntaxError)

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.equal(await storedToken(), 'expired-token')
})

test('a token saved while the session refresh fails is kept', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    session: () => {
      // The chatgpt.com content script saves a token while the 401 is being handled.
      globalThis.__TEST_BROWSER_SHIM__.setStorage({ accessToken: 'page-token' })
      return jsonResponse({})
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'page-token')
})

test('a token saved before the 401 is handled is kept without a session request', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    conversation: () => {
      globalThis.__TEST_BROWSER_SHIM__.setStorage({ accessToken: 'page-token' })
      return jsonResponse(tokenExpiredBody, 401)
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.equal(await storedToken(), 'page-token')
})

test('a token saved while the session response is pending is not overwritten', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    session: () => {
      globalThis.__TEST_BROWSER_SHIM__.setStorage({ accessToken: 'page-token' })
      return jsonResponse({ accessToken: 'session-token' })
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(recoveryRecord(), undefined)
  assert.equal(await storedToken(), 'page-token')
})

test('a token saved after the last check before the recovery write is used next', async (t) => {
  let sessionAnswered = false
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: () =>
      ++conversations === 1
        ? jsonResponse(tokenExpiredBody, 401)
        : jsonResponse({ detail: 'Too many requests' }, 429),
    session: () => {
      sessionAnswered = true
      return jsonResponse({ accessToken: 'session-token' })
    },
  })
  const storageLocal = globalThis.chrome.storage.local
  const set = storageLocal.set
  t.mock.method(storageLocal, 'set', (items, callback) => {
    if (sessionAnswered) {
      // The chatgpt.com content script saves a token right before recovery writes.
      sessionAnswered = false
      globalThis.__TEST_BROWSER_SHIM__.setStorage({ accessToken: 'page-token' })
    }
    return set.call(storageLocal, items, callback)
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  await assert.rejects(generate(), {
    message: JSON.stringify({ detail: 'Too many requests' }),
  })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'page-token'])
  // The late write stays unused until the next token save, and Export All Data leaves it out.
  assert.equal(recoveryRecord()?.token, 'session-token')
  const exported = prepareExportData(await Browser.storage.local.get(null))
  assert.equal(exported.accessToken, 'page-token')
  assert.equal('chatgptRecoveredAccessToken' in exported, false)
  assert.equal(JSON.stringify(exported).includes('session-token'), false)
})

test('a later save of the same token takes precedence over the replacement', async (t) => {
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: () =>
      ++conversations === 1
        ? jsonResponse(tokenExpiredBody, 401)
        : jsonResponse({ detail: 'Too many requests' }, 429),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  // The chatgpt.com content script saves the same token again.
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    accessToken: 'expired-token',
    tokenSavedOn: Date.now() + 1,
  })
  await assert.rejects(generate(), {
    message: JSON.stringify({ detail: 'Too many requests' }),
  })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'expired-token'])
})

test('a same-token save while the session request is pending takes precedence', async (t) => {
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: () =>
      ++conversations === 1
        ? jsonResponse(tokenExpiredBody, 401)
        : jsonResponse({ detail: 'Too many requests' }, 429),
    session: () => {
      // The chatgpt.com content script saves the same token again.
      globalThis.__TEST_BROWSER_SHIM__.setStorage({
        accessToken: 'expired-token',
        tokenSavedOn: Date.now() + 1,
      })
      return jsonResponse({ accessToken: 'session-token' })
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(recoveryRecord(), undefined)
  await assert.rejects(generate(), {
    message: JSON.stringify({ detail: 'Too many requests' }),
  })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'expired-token'])
})

test('a same-token save while the conversation request is pending takes precedence', async (t) => {
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: () => {
      if (++conversations > 1) return jsonResponse({ detail: 'Too many requests' }, 429)
      // The chatgpt.com content script saves the same token again before the 401 arrives.
      globalThis.__TEST_BROWSER_SHIM__.setStorage({
        accessToken: 'expired-token',
        tokenSavedOn: Date.now() + 1,
      })
      return jsonResponse(tokenExpiredBody, 401)
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  await assert.rejects(generate(), { message: JSON.stringify({ detail: 'Too many requests' }) })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'expired-token'])
})

test('a backup restoring the same token with an older save time is not replaced', async (t) => {
  const { tokenSavedOn } = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  const fetchMock = mockChatgptFetch(t, {
    conversation: async () => {
      // The backup is imported before the 401 arrives.
      await importDataIntoStorage(Browser.storage.local, {
        accessToken: 'expired-token',
        tokenSavedOn: tokenSavedOn - 1000,
      })
      return jsonResponse(tokenExpiredBody, 401)
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), 'expired-token')
})

test('a lookup after a same-token save does not let recovery replace it', async (t) => {
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: async () => {
      if (++conversations > 1) return jsonResponse({ detail: 'Too many requests' }, 429)
      // The page saves the same token again, then another request looks the token up.
      globalThis.__TEST_BROWSER_SHIM__.setStorage({
        accessToken: 'expired-token',
        tokenSavedOn: Date.now() + 1,
      })
      await getChatGptAccessTokenEntry()
      return jsonResponse(tokenExpiredBody, 401)
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  await assert.rejects(generate(), { message: JSON.stringify({ detail: 'Too many requests' }) })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'expired-token'])
})

test('a token fetched on a cache miss carries the save time stored with it', async (t) => {
  let now = Date.now()
  // The clock moves on while the token is being saved.
  t.mock.method(Date, 'now', () => (now += 5))
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ accessToken: '' })
  let conversations = 0
  const fetchMock = mockChatgptFetch(t, {
    conversation: () =>
      ++conversations === 1
        ? jsonResponse(tokenExpiredBody, 401)
        : jsonResponse({ detail: 'Too many requests' }, 429),
  })

  const entry = await getChatGptAccessTokenEntry()
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(entry.tokenSavedOn, stored.tokenSavedOn)
  // The page saves the same token again just after it.
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn: stored.tokenSavedOn + 2 })

  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
  await assert.rejects(generate(), { message: JSON.stringify({ detail: 'Too many requests' }) })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.deepEqual(fetchMock.conversationBearers(), ['session-token', 'session-token'])
})

test('a lookup never pairs an older cache entry with a later recovery result', async () => {
  const { tokenSavedOn } = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  const storageLocal = globalThis.chrome.storage.local
  const get = storageLocal.get
  let armed = true
  const lateWrites = () => {
    // Right after the lookup's first read: the page saves a token, then a recovery that
    // started before that save stores its result for the token the lookup just read.
    globalThis.__TEST_BROWSER_SHIM__.setStorage({
      accessToken: 'page-token',
      tokenSavedOn: tokenSavedOn + 1,
      chatgptRecoveredAccessToken: {
        rejected: 'expired-token',
        rejectedSavedOn: tokenSavedOn,
        token: 'session-token',
        savedOn: Date.now(),
      },
    })
  }
  const restore = () => {
    storageLocal.get = get
  }
  storageLocal.get = (keys, callback) =>
    get.call(storageLocal, keys, (result) => {
      if (armed) {
        armed = false
        lateWrites()
      }
      callback(result)
    })

  try {
    assert.equal(await getChatGptAccessToken(), 'page-token')
  } finally {
    restore()
  }
})

test('the replacement ages from its recovery, not from the token it replaced', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  // The rejected token is one second short of the age-based clear.
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn: now - TOKEN_DURATION + 1000 })
  let sessionToken = 'session-token'
  const fetchMock = mockChatgptFetch(t, {
    session: () => jsonResponse({ accessToken: sessionToken }),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  now += 2000
  assert.equal(await getChatGptAccessToken(), 'session-token')
  assert.equal(fetchMock.sessionRequests(), 1)
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(stored.accessToken, '')
  assert.equal(prepareExportData(stored).accessToken, '')

  now += TOKEN_DURATION
  sessionToken = 'new-session-token'
  assert.equal(await getChatGptAccessToken(), 'new-session-token')
  assert.equal(fetchMock.sessionRequests(), 2)
})

test('an expired replacement is not used when the replaced entry is saved in the future', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  // The entry's save time is ahead of the clock, so its age-based clear runs after the
  // replacement has expired.
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn: now + 60 * 1000 })
  let sessionToken = 'session-token'
  const fetchMock = mockChatgptFetch(t, {
    session: () => jsonResponse({ accessToken: sessionToken }),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  now += TOKEN_DURATION
  assert.equal(await getChatGptAccessToken(), 'session-token')
  now += 1
  assert.equal(await getChatGptAccessToken(), 'expired-token')

  sessionToken = 'new-session-token'
  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(fetchMock.sessionRequests(), 2)
  assert.equal(await getChatGptAccessToken(), 'new-session-token')
})

test('a rejected replacement token is replaced again', async (t) => {
  let sessionToken = 'session-token'
  const fetchMock = mockChatgptFetch(t, {
    session: () => jsonResponse({ accessToken: sessionToken }),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  sessionToken = 'second-session-token'
  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 2)
  assert.deepEqual(fetchMock.conversationBearers(), ['expired-token', 'session-token'])
  assert.equal(await storedToken(), 'second-session-token')
})

test('session recovery does not run the age-based clear', async (t) => {
  // The cached token passes the 30-day limit after the lookup: an age-based clear would erase
  // it, and with it a token another context saves between that check and the write.
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const tokenSavedOn = now - TOKEN_DURATION + 1000
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn })
  const fetchMock = mockChatgptFetch(t, { session: () => jsonResponse({}) })
  const entry = await getChatGptAccessTokenEntry()
  now += 2000

  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.deepEqual(
    {
      accessToken: globalThis.__TEST_BROWSER_SHIM__.getStorage().accessToken,
      tokenSavedOn: globalThis.__TEST_BROWSER_SHIM__.getStorage().tokenSavedOn,
    },
    { accessToken: 'expired-token', tokenSavedOn },
  )
})

test('a session response repeating the rejected token does not renew its cache age', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    session: () => jsonResponse({ accessToken: 'expired-token' }),
  })
  const savedOn = Date.now() - 1000
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn: savedOn })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  const { accessToken, tokenSavedOn, chatgptRecoveredAccessToken } =
    globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.deepEqual(
    { accessToken, tokenSavedOn, chatgptRecoveredAccessToken },
    { accessToken: 'expired-token', tokenSavedOn: savedOn, chatgptRecoveredAccessToken: undefined },
  )
})

test('a failed session refresh is tried once and reports UNAUTHORIZED', async (t) => {
  const fetchMock = mockChatgptFetch(t, { session: () => jsonResponse({}) })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'expired-token')
})

test('a session response with a null body reports UNAUTHORIZED', async (t) => {
  const fetchMock = mockChatgptFetch(t, { session: () => jsonResponse(null) })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'expired-token')
})

test('a refresh blocked by Cloudflare reports CLOUDFLARE', async (t) => {
  const fetchMock = mockChatgptFetch(t, { session: () => new Response('', { status: 403 }) })

  await assert.rejects(generate(), { message: 'CLOUDFLARE' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'expired-token')
})

test('a session request that does not answer in time reports UNAUTHORIZED', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let sessionToken
  const fetchMock = mockChatgptFetch(t, {
    session: (init) => {
      if (sessionToken) return jsonResponse({ accessToken: sessionToken })
      // The session endpoint stalls until recovery gives up on it.
      const stalled = new Promise((resolve, reject) =>
        init.signal.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError')),
        ),
      )
      Promise.resolve().then(() => t.mock.timers.tick(10 * 1000))
      return stalled
    },
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(await storedToken(), 'expired-token')

  // The next rejected send tries again.
  sessionToken = 'session-token'
  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(fetchMock.sessionRequests(), 2)
  assert.equal(await storedToken(), 'session-token')
})

test('the refresh deadline also covers a stalled cookie read', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sessionSignals = []
  mockChatgptFetch(t, {
    session: (init) => {
      sessionSignals.push(init.signal.aborted)
      return jsonResponse({ accessToken: 'session-token' })
    },
  })
  let releaseCookies
  let cookieReads = 0
  let finished = false
  const answer = (value, callback) => (callback ? callback(value) : Promise.resolve(value))
  globalThis.chrome.cookies = {
    get: (details, callback) => answer({ name: 'oai-did', value: 'device-id' }, callback),
    getAll: (details, callback) => {
      // The conversation's cookie read answers; recovery's stalls until recovery gives up.
      if (finished || ++cookieReads === 1) return answer([], callback)
      const cookies = new Promise((resolve) => (releaseCookies = () => resolve([])))
      Promise.resolve().then(() => t.mock.timers.tick(10 * 1000))
      return callback ? cookies.then(callback) : cookies
    },
  }
  // The polyfill keeps its wrapper of chrome.cookies, so the stub stays inert after this test.
  t.after(() => {
    finished = true
    delete globalThis.chrome.cookies
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  // Cookies that arrive after the deadline lead only to an aborted request, and nothing is stored.
  releaseCookies()
  await new Promise((resolve) => globalThis.setImmediate(resolve))
  assert.deepEqual(sessionSignals, [true])
  assert.equal(recoveryRecord(), undefined)
  assert.equal(await storedToken(), 'expired-token')
})

// A recovery record left behind for the entry ('expired-token', rejectedSavedOn), while the
// cached entry has since moved on to `current`.
const retainRecoveryRecord = (rejectedSavedOn, current) =>
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    ...current,
    chatgptRecoveredAccessToken: {
      rejected: 'expired-token',
      rejectedSavedOn,
      token: 'session-token',
      savedOn: Date.now(),
    },
  })

for (const first of ['cleanup', 'recovery']) {
  test(`a page save supersedes delayed writes with ${first} first`, async (t) => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const entry = await getChatGptAccessTokenEntry()
    now += TOKEN_DURATION + 1
    const fetchMock = mockChatgptFetch(t)
    const pending = Promise.withResolvers()
    const local = globalThis.chrome.storage.local
    const set = local.set
    t.mock.method(local, 'set', (items, callback) => {
      const pause =
        first === 'cleanup' ? items.accessToken === '' : items.chatgptRecoveredAccessToken
      if (pause) pending.resolve(() => set.call(local, items, callback))
      else set.call(local, items, callback)
    })

    // Only one write can be in flight. Queue the other operation and the page save behind it.
    const clear = () => updateChatGptToken({ action: 'clear' })
    const recover = () => assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
    const active = first === 'cleanup' ? clear() : recover()
    const release = await pending.promise
    const other = first === 'cleanup' ? recover() : clear()
    await new Promise((resolve) => globalThis.setImmediate(resolve))
    const save = updateChatGptToken({ action: 'save', token: 'current-page' })
    await new Promise((resolve) => globalThis.setImmediate(resolve))
    release()
    await Promise.all([active, other, save])

    assert.equal(globalThis.__TEST_BROWSER_SHIM__.getStorage().accessToken, 'current-page')
    assert.equal(recoveryRecord(), null)
    assert.equal(await storedToken(), 'current-page')
    assert.equal(fetchMock.sessionRequests(), 1)
  })
}

test('a page save takes precedence over an import waiting for provider settings', async () => {
  const read = Promise.withResolvers()
  const started = Promise.withResolvers()
  const storage = {
    get: () => {
      started.resolve()
      return read.promise
    },
    set: (data) => Browser.storage.local.set(data),
  }
  const restore = importDataIntoStorage(storage, {
    accessToken: 'backup',
    customOpenAIProviders: [{ id: 'openai' }],
  })
  await started.promise
  const save = updateChatGptToken({ action: 'save', token: 'current-page' })
  read.resolve({})
  await Promise.all([restore, save])
  assert.equal(globalThis.__TEST_BROWSER_SHIM__.getStorage().accessToken, 'current-page')
})

test('a 401 after cleanup can still refresh the same entry', async (t) => {
  const shim = globalThis.__TEST_BROWSER_SHIM__
  const tokenSavedOn = Date.now() - TOKEN_DURATION - 1
  shim.setStorage({ tokenSavedOn })
  const fetchMock = mockChatgptFetch(t)
  await clearOldAccessToken()
  const entry = { token: 'expired-token', tokenSavedOn }
  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
  assert.equal(fetchMock.sessionRequests(), 1)
})

test('a replacement survives two age-based clears of the same entry', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const shim = globalThis.__TEST_BROWSER_SHIM__
  const tokenSavedOn = now - TOKEN_DURATION - 1
  const fetchMock = mockChatgptFetch(t)
  retainRecoveryRecord(tokenSavedOn, { tokenSavedOn })
  const record = recoveryRecord()
  await clearOldAccessToken()
  assert.equal(shim.getStorage().accessToken, '')
  assert.deepEqual(recoveryRecord(), record)
  assert.deepEqual(await getChatGptAccessTokenEntry(), {
    token: 'session-token',
    tokenSavedOn,
    entryId: undefined,
  })

  // Renew the replacement before the second clear so it still has time left.
  now += TOKEN_DURATION
  retainRecoveryRecord(tokenSavedOn, {})
  now += 1
  await clearOldAccessToken()
  assert.deepEqual(await getChatGptAccessTokenEntry(), {
    token: 'session-token',
    tokenSavedOn,
    entryId: undefined,
  })
  assert.equal(fetchMock.sessionRequests(), 0)
})

test('an empty import invalidates recovery even after an age-based clear', async (t) => {
  const shim = globalThis.__TEST_BROWSER_SHIM__
  const tokenSavedOn = Date.now() - TOKEN_DURATION - 1
  shim.setStorage({ tokenSavedOn })
  mockChatgptFetch(t, {
    session: async () => {
      await clearOldAccessToken()
      await importDataIntoStorage(Browser.storage.local, { accessToken: '', tokenSavedOn })
      return jsonResponse({ accessToken: 'stale-recovery' })
    },
  })
  const entry = { token: 'expired-token', tokenSavedOn }
  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
  assert.equal(recoveryRecord(), null)
})

test('an undated backup inherits the clear time, not the time of import', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ tokenSavedOn: now - TOKEN_DURATION - 1 })
  await clearOldAccessToken()
  const clearedOn = now
  const exported = prepareExportData(await Browser.storage.local.get(null))
  assert.equal('chatgptClearedTokenSavedOn' in exported, false)
  now += 1000
  await importDataIntoStorage(Browser.storage.local, { accessToken: 'imported' })
  assert.deepEqual(await getChatGptAccessTokenEntry(), {
    token: 'imported',
    tokenSavedOn: clearedOn,
    entryId: globalThis.__TEST_BROWSER_SHIM__.getStorage().chatgptTokenEntryId,
  })
})

test('restoring a backup of the replaced entry does not reactivate the recovery record', async () => {
  const rejectedSavedOn = Date.now() - 1000
  retainRecoveryRecord(rejectedSavedOn, { accessToken: 'page-token', tokenSavedOn: Date.now() })
  assert.equal(await storedToken(), 'page-token')

  await importDataIntoStorage(Browser.storage.local, {
    accessToken: 'expired-token',
    tokenSavedOn: rejectedSavedOn,
  })

  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), 'expired-token')
})

test('restoring only the save time of the replaced entry does not reactivate the record', async () => {
  const rejectedSavedOn = Date.now() - 1000
  // The page saved the same token again later, so the record no longer applies.
  retainRecoveryRecord(rejectedSavedOn, { accessToken: 'expired-token', tokenSavedOn: Date.now() })
  assert.equal(await storedToken(), 'expired-token')

  await importDataIntoStorage(Browser.storage.local, { tokenSavedOn: rejectedSavedOn })

  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), 'expired-token')
})

test('an internal recovery key in a backup cannot replace a live recovery', async () => {
  const { tokenSavedOn } = await getChatGptAccessTokenEntry()
  retainRecoveryRecord(tokenSavedOn, {})

  await importDataIntoStorage(Browser.storage.local, {
    chatgptRecoveredAccessToken: {
      rejected: 'expired-token',
      rejectedSavedOn: tokenSavedOn,
      token: 'file-token',
      savedOn: Date.now(),
    },
  })

  assert.equal(await storedToken(), 'session-token')
})

test('a page save removes the recovery record', async (t) => {
  mockChatgptFetch(t)

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(recoveryRecord()?.token, 'session-token')
  await setAccessToken('page-token')

  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), 'page-token')
})

test('a custom endpoint 401 with token_expired in either field refreshes', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://proxy.example' })
  const body = { detail: { code: 'unauthorized' }, error: { code: 'token_expired' } }
  const fetchMock = mockChatgptFetch(t, { conversation: () => jsonResponse(body, 401) })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

test('a custom endpoint token_expired 401 in WebSocket mode refreshes', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://proxy.example' })
  mockWebSocket(t)
  const fetchMock = mockChatgptFetch(t, {
    websocket: true,
    conversation: () => jsonResponse({ error: { code: 'token_expired' } }, 401),
  })

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

test('a custom endpoint 401 that is not token_expired keeps its error and the token', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://proxy.example' })
  const proxyDenied = { error: { code: 'proxy_denied', message: 'Proxy key rejected' } }
  const fetchMock = mockChatgptFetch(t, { conversation: () => jsonResponse(proxyDenied, 401) })

  await assert.rejects(generate(), { message: JSON.stringify(proxyDenied) })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.equal(await storedToken(), 'expired-token')
})

test('a token_expired 401 from a custom endpoint refreshes the cached token', async (t) => {
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://proxy.example' })
  const fetchMock = mockChatgptFetch(t)

  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })

  assert.equal(fetchMock.sessionRequests(), 1)
  assert.equal(await storedToken(), 'session-token')
})

test('other conversation errors keep the cached token', async (t) => {
  const fetchMock = mockChatgptFetch(t, {
    conversation: () => jsonResponse({ detail: 'Too many requests' }, 429),
  })

  await assert.rejects(generate(), { message: JSON.stringify({ detail: 'Too many requests' }) })

  assert.equal(fetchMock.sessionRequests(), 0)
  assert.equal(await storedToken(), 'expired-token')
})

test('a token-only import waits for the pending write and cannot revive it after cleanup', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const shim = globalThis.__TEST_BROWSER_SHIM__
  shim.setStorage({ tokenSavedOn: now - TOKEN_DURATION + 1000 })
  let sessionToken = 'old-recovery'
  mockChatgptFetch(t, { session: () => jsonResponse({ accessToken: sessionToken }) })
  const pending = Promise.withResolvers()
  const local = globalThis.chrome.storage.local
  const set = local.set
  t.mock.method(local, 'set', (items, callback) => {
    const write = () => set.call(local, items, callback)
    if (items.chatgptRecoveredAccessToken) pending.resolve(write)
    else write()
  })
  const rejected = assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  const commit = await pending.promise
  const restore = importDataIntoStorage(Browser.storage.local, { accessToken: 'new-page' })
  await new Promise((resolve) => globalThis.setImmediate(resolve))
  assert.equal(shim.getStorage().accessToken, 'expired-token')
  commit()
  await Promise.all([rejected, restore])
  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), 'new-page')
  now += 2000
  sessionToken = 'new-session'
  assert.equal(await storedToken(), 'new-session')
})

test('an identical backup invalidates a pending session request', async (t) => {
  const { accessToken, tokenSavedOn } = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  mockChatgptFetch(t, {
    session: async () => {
      await importDataIntoStorage(Browser.storage.local, { accessToken, tokenSavedOn })
      return jsonResponse({ accessToken: 'old-recovery' })
    },
  })
  await assert.rejects(generate(), { message: 'UNAUTHORIZED' })
  assert.equal(recoveryRecord(), null)
  assert.equal(await storedToken(), accessToken)
})

test('a same-millisecond save supersedes a rejected request', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  await setAccessToken('same')
  const entry = await getChatGptAccessTokenEntry()
  const fetchMock = mockChatgptFetch(t)
  await setAccessToken('same')
  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
  assert.equal(fetchMock.sessionRequests(), 0)
})

test('a late cache miss cannot replace a successful recovery', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const entry = await getChatGptAccessTokenEntry()
  now += TOKEN_DURATION + 1
  const pending = Promise.withResolvers()
  const answer = Promise.withResolvers()
  let first = true
  mockChatgptFetch(t, {
    session: () => {
      if (!first) return jsonResponse({ accessToken: 'recovered' })
      first = false
      pending.resolve()
      return answer.promise
    },
  })
  const lookup = storedToken()
  await pending.promise
  await assert.rejects(generate(entry), { message: 'UNAUTHORIZED' })
  answer.resolve(jsonResponse({ accessToken: entry.token }))
  assert.equal(await lookup, 'recovered')
  assert.equal(await storedToken(), 'recovered')
})

test('a cleared backup preserves the age of a subsequent undated import', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const shim = globalThis.__TEST_BROWSER_SHIM__
  shim.setStorage({ tokenSavedOn: now - TOKEN_DURATION - 1 })
  await clearOldAccessToken()
  const clearedOn = now
  const backup = prepareExportData(shim.getStorage())
  shim.clearStorage()
  now += 1000
  await importDataIntoStorage(Browser.storage.local, backup)
  await importDataIntoStorage(Browser.storage.local, { accessToken: 'new-page' })
  assert.equal(shim.getStorage().tokenSavedOn, clearedOn)
})

test('a ChatGPT tab and the background serialize competing replacements', async () => {
  const sender = { id: Browser.runtime.id, url: 'https://chatgpt.com/' }
  const before = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  const data = { action: 'recover', token: 'first', before }
  assert.equal(await handleChatGptTokenMessage(data, { ...sender, id: 'other' }), false)
  assert.equal(
    await handleChatGptTokenMessage(data, { ...sender, url: 'https://example.org/' }),
    false,
  )
  assert.equal(recoveryRecord(), undefined)
  const first = handleChatGptTokenMessage(data, sender)
  const second = updateChatGptToken({ ...data, token: 'second' })
  assert.equal(await first, true)
  await second
  assert.equal(await storedToken(), 'first')
  assert.equal(await handleChatGptTokenMessage({ action: 'save', token: '' }, sender), false)
  await updateChatGptToken({ action: 'save', token: 'next' })
  assert.equal(await storedToken(), 'next')
  assert.equal(
    'chatgptTokenEntryId' in prepareExportData(globalThis.__TEST_BROWSER_SHIM__.getStorage()),
    false,
  )
})

for (const outcome of ['success', 'failure']) {
  test(`an expired import cannot satisfy a pending cache miss on session ${outcome}`, async (t) => {
    globalThis.__TEST_BROWSER_SHIM__.clearStorage()
    const tokenSavedOn = Date.now() - TOKEN_DURATION - 1
    const fetchMock = mockChatgptFetch(t, {
      session: async () => {
        await importDataIntoStorage(Browser.storage.local, {
          accessToken: 'old-backup',
          tokenSavedOn,
        })
        if (outcome === 'failure') throw new Error('offline')
        return jsonResponse({ accessToken: 'previous-session' })
      },
    })
    await assert.rejects(storedToken(), {
      message: outcome === 'failure' ? 'offline' : 'UNAUTHORIZED',
    })
    assert.equal(fetchMock.sessionRequests(), 1)
    assert.equal(globalThis.__TEST_BROWSER_SHIM__.getStorage().accessToken, 'old-backup')
  })
}

test('a restore during token lookup cannot pair a new token with an old endpoint', async (t) => {
  const shim = globalThis.__TEST_BROWSER_SHIM__
  shim.setStorage({ accessToken: '', customChatGptWebApiUrl: 'https://old.example' })
  mockChatgptFetch(t, {
    session: async () => {
      shim.setStorage({
        customChatGptWebApiUrl: 'https://new.example',
        accessToken: 'restored',
        tokenSavedOn: Date.now(),
      })
      return jsonResponse({ accessToken: 'late' })
    },
  })
  await assert.rejects(
    getChatGptAccessTokenEntry({ customChatGptWebApiUrl: 'https://old.example' }),
    /Check the API endpoint URL/,
  )
  const entry = await getChatGptAccessTokenEntry({ customChatGptWebApiUrl: 'https://new.example' })
  assert.equal(entry.token, 'restored')
  shim.setStorage({ customChatGptWebApiPath: '/another-path' })
  await assert.rejects(
    getChatGptAccessTokenEntry({
      customChatGptWebApiUrl: 'https://new.example',
      customChatGptWebApiPath: '/backend-api/conversation',
    }),
    /Check the API endpoint URL/,
  )
})

test('a closed WebSocket ends its active request and releases listeners once', async (t) => {
  const socket = mockWebSocket(t)
  mockChatgptFetch(t, {
    websocket: true,
    conversation: () => jsonResponse({ conversation_id: 'test', websocket_request_id: 'request' }),
  })
  const port = createFakePort()
  await generateAnswersWithChatgptWebApi(
    port,
    'Question',
    { conversationRecords: [], autoClean: true },
    'close-test',
  )
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ customChatGptWebApiUrl: 'https://new.example' })
  socket().onclose()
  assert.ok(!port.postedMessages.some((message) => message.error))
  socket().onclose()
  assert.ok(!globalThis.fetch.mock.calls.some((call) => call.arguments[1]?.method === 'PATCH'))
  await new Promise((resolve) => globalThis.setImmediate(resolve))
  const stops = globalThis.fetch.mock.calls.filter((call) =>
    call.arguments[0].endsWith('/stop_conversation'),
  )
  assert.equal(stops.length, 1)
  assert.equal(stops[0].arguments[0], 'https://chatgpt.com/backend-api/stop_conversation')
  assert.deepEqual(JSON.parse(stops[0].arguments[1].body), {
    conversation_id: 'test',
    websocket_request_id: 'request',
  })
  const cleanup = globalThis.fetch.mock.calls.filter(
    (call) => call.arguments[1]?.method === 'PATCH',
  )
  assert.equal(cleanup.length, 1)
  assert.equal(cleanup[0].arguments[0], 'https://chatgpt.com/backend-api/conversation/test')
  assert.deepEqual(JSON.parse(cleanup[0].arguments[1].body), { is_visible: false })
  assert.deepEqual(port.listenerCounts(), { onMessage: 0, onDisconnect: 0 })
  assert.equal(port.postedMessages.filter((message) => message.error).length, 1)
})

for (const cancel of ['stop', 'stop existing', 'stop rejected', 'disconnect', 'close then stop']) {
  test(`pending POST recovers only the current turn IDs on ${cancel}`, async (t) => {
    const port = createFakePort()
    const socket = mockWebSocket(t)
    let sent
    let rejectStop = cancel === 'stop rejected'
    mockChatgptFetch(t, {
      websocket: true,
      stop: () => {
        const response = jsonResponse({}, rejectStop ? 409 : 200)
        rejectStop = false
        return response
      },
      conversation: ({ signal, body }) => {
        if (cancel.startsWith('stop ')) sent = JSON.parse(body)
        if (cancel === 'close then stop') socket().onclose()
        if (cancel === 'disconnect') port.emitDisconnect()
        else port.emitMessage({ stop: true })
        signal.throwIfAborted()
        return jsonResponse({ conversation_id: 'new', websocket_request_id: 'current' })
      },
    })
    const session = { conversationRecords: [], autoClean: true }
    if (cancel !== 'stop') session.conversationId = 'previous'
    await generateAnswersWithChatgptWebApi(port, 'Question', session, 'pending-test')
    assert.deepEqual(port.postedMessages, cancel === 'disconnect' ? [] : [{ done: true }])
    const actions = globalThis.fetch.mock.calls.filter(
      ({ arguments: [url, init] }) => url.endsWith('/stop_conversation') || init.method === 'PATCH',
    )
    const stopOnly = cancel.startsWith('stop')
    assert.equal(actions.length, stopOnly && cancel !== 'stop rejected' ? 1 : 2)
    const [stop, cleanup] = actions
    assert.ok(stop.arguments[0].endsWith('/stop_conversation'))
    assert.deepEqual(JSON.parse(stop.arguments[1].body), {
      conversation_id: sent?.conversation_id ?? 'new',
      websocket_request_id: sent?.websocket_request_id ?? 'current',
    })
    if (cancel === 'stop rejected') {
      assert.ok(cleanup.arguments[0].endsWith('/stop_conversation'))
      assert.deepEqual(JSON.parse(cleanup.arguments[1].body), {
        conversation_id: 'new',
        websocket_request_id: 'current',
      })
    }
    if (stopOnly) return
    assert.equal(cleanup.arguments[1].method, 'PATCH')
    assert.equal(cleanup.arguments[0], 'https://chatgpt.com/backend-api/conversation/new')
  })
}

test('token lookup tolerates an unpersisted legacy endpoint migration', async (t) => {
  const { getUserConfig } = await import('../../../../src/config/index.mjs')
  const shim = globalThis.__TEST_BROWSER_SHIM__
  shim.setStorage({ customChatGptWebApiUrl: 'https://chat.openai.com' })
  t.mock.method(globalThis.chrome.storage.local, 'set', (_items, callback) => {
    globalThis.chrome.runtime.lastError = { message: 'quota exceeded' }
    try {
      callback()
    } finally {
      delete globalThis.chrome.runtime.lastError
    }
  })
  const config = await getUserConfig()
  assert.equal(config.customChatGptWebApiUrl, 'https://chatgpt.com')
  assert.equal(shim.getStorage().customChatGptWebApiUrl, 'https://chat.openai.com')
  assert.equal((await getChatGptAccessTokenEntry(config)).token, 'expired-token')
})

test('requests and cleanup reuse the supplied endpoint without storage reads', async (t) => {
  const {
    getModels,
    getRequirements,
    isNeedWebsocket,
    sendWebsocketConversation,
    stopWebsocketConversation,
    deleteConversation,
  } = await import('../../../../src/services/apis/chatgpt-web.mjs')
  const config = { customChatGptWebApiUrl: 'https://snapshot.example' }
  const reads = t.mock.method(globalThis.chrome.storage.local, 'get')
  const fetch = t.mock.method(globalThis, 'fetch', async () => jsonResponse({}))
  t.mock.method(console, 'debug', () => {})
  await getModels('test', config)
  await getRequirements('test', config)
  await isNeedWebsocket('test', config)
  await sendWebsocketConversation('test', { method: 'POST' }, undefined, config)
  await stopWebsocketConversation('test', 'id', 'ws', config)
  await deleteConversation('test', 'id', config)
  assert.equal(reads.mock.callCount(), 0)
  assert.deepEqual(
    fetch.mock.calls.map((call) => call.arguments[0]),
    [
      'models',
      'sentinel/chat-requirements',
      'accounts/check/v4-2023-04-27',
      'conversation',
      'stop_conversation',
      'conversation/id',
    ].map((path) => config.customChatGptWebApiUrl + '/backend-api/' + path),
  )
})

test('a delayed request registers on its own endpoint after another opens', async (t) => {
  const { registerWebsocket } = await import('../../../../src/services/apis/chatgpt-web.mjs')
  mockWebSocket(t)
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  mockChatgptFetch(t, {
    beforeRegister: (url) => (url.startsWith('https://old.example/') ? pending : undefined),
  })
  const first = { customChatGptWebApiUrl: 'https://old.example' }
  const second = { customChatGptWebApiUrl: 'https://new.example' }
  const receive = t.mock.fn()
  const waiting = registerWebsocket('TEST_TOKEN', first)
  const active = await registerWebsocket('TEST_TOKEN', second, receive)
  release()
  const delayed = await waiting
  assert.equal(active.socket.close.mock.callCount(), 0)
  await registerWebsocket('TEST_TOKEN', first)
  delayed.socket.onmessage({})
  assert.equal(receive.mock.callCount(), 0)
  active.socket.onmessage({})
  assert.equal(receive.mock.callCount(), 1)
  active.socket.onclose()
  assert.equal(await registerWebsocket('TEST_TOKEN', first), delayed)
  delayed.socket.readyState = WebSocket.CLOSING
  assert.notEqual(await registerWebsocket('TEST_TOKEN', first), delayed)
  assert.equal(delayed.socket.close.mock.callCount(), 1)
  await registerWebsocket('ANOTHER_TOKEN', first)
  assert.deepEqual(
    globalThis.fetch.mock.calls.map((call) => call.arguments[0]),
    [
      'https://old.example/backend-api/register-websocket',
      'https://new.example/backend-api/register-websocket',
      'https://old.example/backend-api/register-websocket',
      'https://old.example/backend-api/register-websocket',
    ],
  )
})

test('a stalled POST is aborted after the socket closes', async (t) => {
  const socket = mockWebSocket(t)
  let pendingSignal
  mockChatgptFetch(t, {
    websocket: true,
    conversation: ({ signal }) => {
      pendingSignal = signal
      t.mock.timers.enable({ apis: ['setTimeout'] })
      socket().onclose()
      t.mock.timers.tick(10_000)
      signal.throwIfAborted()
      return jsonResponse({})
    },
  })
  const port = createFakePort()
  await generateAnswersWithChatgptWebApi(port, 'Question', { conversationRecords: [] }, 'stalled')
  assert.equal(pendingSignal.aborted, true)
  assert.equal(port.postedMessages.filter((message) => message.error).length, 1)
})

test('stop and cleanup report HTTP failures', async (t) => {
  const { stopWebsocketConversation, deleteConversation } = await import(
    '../../../../src/services/apis/chatgpt-web.mjs'
  )
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  await assert.rejects(stopWebsocketConversation('test', 'id', 'request'), /HTTP 503/)
  await assert.rejects(deleteConversation('test', 'id'), /HTTP 503/)
})

test('disconnect during initial settings lookup starts no requests', async (t) => {
  const port = createFakePort()
  const fetch = t.mock.method(globalThis, 'fetch', async () => jsonResponse({}))
  const session = { autoClean: true, conversationId: 'previous', conversationRecords: [] }
  const pending = generateAnswersWithChatgptWebApi(port, 'Question', session, 'test')
  port.emitDisconnect()
  await pending
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(port.listenerCounts(), { onMessage: 0, onDisconnect: 0 })
})

test('Stop acknowledges once and a retry waits for interrupted cleanup', async (t) => {
  const socket = mockWebSocket(t)
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  mockChatgptFetch(t, {
    websocket: true,
    stop: () => pending,
    conversation: () => {
      return jsonResponse({ conversation_id: 'id', websocket_request_id: 'request' })
    },
  })
  const port = createFakePort()
  const session = { conversationRecords: [], autoClean: true }
  const send = () => generateAnswersWithChatgptWebApi(port, 'Question', session, 'stop')
  await send()
  socket().onclose()
  port.emitMessage({ stop: true })
  assert.deepEqual(port.postedMessages.slice(1), [{ done: true }])
  const beforeRetry = globalThis.fetch.mock.callCount()
  const retry = send()
  const closed = createFakePort()
  const abandoned = generateAnswersWithChatgptWebApi(closed, 'Question', session, 'stop')
  await new Promise((resolve) => globalThis.setImmediate(resolve))
  closed.emitDisconnect()
  const whileStopping = globalThis.fetch.mock.callCount()
  release(jsonResponse({}))
  assert.equal(whileStopping, beforeRetry)
  await Promise.all([retry, abandoned])
  const calls = globalThis.fetch.mock.calls.map((call) => call.arguments[0].split('/').at(-1))
  assert.deepEqual(
    calls.filter((path) => ['conversation', 'stop_conversation', 'id'].includes(path)),
    ['conversation', 'stop_conversation', 'id', 'conversation'],
  )
  assert.equal(port.postedMessages.filter((message) => message.error).length, 0)
  port.emitMessage({ stop: true })
})

test('a failed stop leaves the interrupted conversation visible', async (t) => {
  const socket = mockWebSocket(t)
  mockChatgptFetch(t, {
    websocket: true,
    stop: () => jsonResponse({}, 503),
    conversation: () => jsonResponse({ conversation_id: 'id', websocket_request_id: 'request' }),
  })
  const port = createFakePort()
  const session = { conversationRecords: [], autoClean: true }
  await generateAnswersWithChatgptWebApi(port, 'Question', session, 'failed-stop')
  socket().onclose()
  await new Promise((resolve) => globalThis.setImmediate(resolve))
  assert.ok(port.postedMessages.at(-1).error)
  assert.ok(globalThis.fetch.mock.calls.at(-1).arguments[0].endsWith('/stop_conversation'))
  assert.ok(!globalThis.fetch.mock.calls.some((call) => call.arguments[1]?.method === 'PATCH'))
})

for (const error of [null, new TypeError('Session request failed')]) {
  test(`socket interruption preserves ${error?.message ?? 'UNAUTHORIZED'}`, async (t) => {
    const socket = mockWebSocket(t)
    mockChatgptFetch(t, {
      websocket: true,
      conversation: () => jsonResponse(tokenExpiredBody, 401),
      session: () => {
        socket().onclose()
        if (error) throw error
        return jsonResponse({ accessToken: 'new-token' })
      },
    })
    await assert.rejects(generate(), error ?? { message: 'UNAUTHORIZED' })
  })
}
