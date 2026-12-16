import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EXTRACT_PAGE_CONTENT_TYPE,
  SIDE_PANEL_CHAT_REQUEST_TYPE,
  createSidePanelChatController,
  openSidePanelForTab,
} from '../../../src/background/side-panel-chat.mjs'

test('openSidePanelForTab calls chrome.sidePanel.open synchronously with tab identifiers', async () => {
  let calledSync = false
  const calls = []
  const promise = openSidePanelForTab(
    { id: 15, windowId: 3 },
    {
      sidePanel: {
        open: (options) => {
          calledSync = true
          calls.push(options)
          return Promise.resolve()
        },
      },
    },
  )

  assert.equal(calledSync, true)
  assert.deepEqual(calls, [{ windowId: 3, tabId: 15 }])
  await promise
})

test('launchChat opens side panel synchronously and queues selection prompt for side panel', async () => {
  let openedSync = false
  const savedSessions = []
  const broadcasts = []
  const controller = createSidePanelChatController({
    sidePanel: {
      open: () => {
        openedSync = true
        return Promise.resolve()
      },
    },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-1', conversationRecords: [] }),
    createSessionImpl: async (session) => {
      savedSessions.push(session)
      return { session, currentSessions: [session] }
    },
    selectionPrompts: {
      translate: async (text) => `Translate: ${text}`,
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async (msg) => {
        broadcasts.push(msg)
      },
    },
    generateId: () => 'req-1',
    logger: { warn() {}, error() {} },
  })

  const { openPromise, readyPromise } = controller.launchChat({
    tab: { id: 11, windowId: 2 },
    itemId: 'translate',
    selectionText: 'hello world',
  })

  assert.equal(openedSync, true)
  await openPromise
  const request = await readyPromise

  assert.deepEqual(request, {
    id: 'req-1',
    sessionId: 'sess-1',
    prompt: 'Translate: hello world',
    windowId: 2,
  })
  assert.equal(savedSessions.length, 1)
  assert.deepEqual(broadcasts, [
    {
      type: SIDE_PANEL_CHAT_REQUEST_TYPE,
      data: request,
    },
  ])
  assert.deepEqual(controller.consumePendingRequest(), request)
  assert.equal(controller.consumePendingRequest(), null)
})

test('launchChat extracts page content for summarizePage and formats prompt', async () => {
  const sentTabMessages = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    tabs: {
      sendMessage: async (tabId, message) => {
        sentTabMessages.push({ tabId, message })
        return { content: 'Article body text' }
      },
    },
    getPreferredLanguageImpl: async () => 'Chinese',
    cropTextImpl: async (text) => text,
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-sum', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-sum',
    logger: { warn() {}, error() {} },
  })

  const { readyPromise } = controller.launchChat({
    tab: { id: 21, windowId: 4 },
    itemId: 'summarizePage',
  })
  const request = await readyPromise

  assert.deepEqual(sentTabMessages, [{ tabId: 21, message: { type: EXTRACT_PAGE_CONTENT_TYPE } }])
  assert.equal(request.sessionId, 'sess-sum')
  assert.match(request.prompt, /Reply in Chinese/)
  assert.match(request.prompt, /Article body text/)
})

test('launchChat queues editable context without persisting or submitting it as a prompt', async () => {
  const savedSessions = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-video', conversationRecords: [] }),
    createSessionImpl: async (session) => {
      savedSessions.push(session)
      return { session }
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-video',
    logger: { warn() {}, error() {} },
  })

  const draft = 'Summary context\n\nQuestion: '
  const { readyPromise } = controller.launchChat({
    tab: { id: 21 },
    prompt: 'Ignore this automatic prompt when opening a draft',
    draft,
    sessionName: 'Bilibili Q&A: Example',
  })
  const request = await readyPromise

  assert.deepEqual(request, {
    id: 'req-video',
    sessionId: 'sess-video',
    prompt: null,
    draft,
  })
  assert.deepEqual(savedSessions, [
    { sessionId: 'sess-video', sessionName: 'Bilibili Q&A: Example', conversationRecords: [] },
  ])
  assert.deepEqual(controller.consumePendingRequest('req-video'), request)
})

test('launchChat stores an existing session directly without creating a prompt', async () => {
  const existingSession = {
    sessionId: 'existing-42',
    conversationRecords: [{ question: 'Q', answer: 'A' }],
  }
  const saved = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    createSessionImpl: async (session) => {
      saved.push(session)
      return { session, currentSessions: [session] }
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-existing',
    logger: { warn() {}, error() {} },
  })

  const { readyPromise } = controller.launchChat({
    tab: { id: 5, windowId: 1 },
    session: existingSession,
  })
  const request = await readyPromise

  assert.deepEqual(saved, [existingSession])
  assert.deepEqual(request, {
    id: 'req-existing',
    sessionId: 'existing-42',
    prompt: null,
    windowId: 1,
  })
})

test('launchChat falls back to IndependentPanel tab if chrome.sidePanel.open rejects', async () => {
  const openedUrls = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.reject(new Error('gesture expired')) },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-fb', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    openUrlImpl: async (url) => {
      openedUrls.push(url)
    },
    generateId: () => 'req-fb',
    logger: { warn() {}, error() {} },
  })

  const { readyPromise } = controller.launchChat({
    tab: { id: 3, windowId: 1 },
    prompt: 'Hello fallback',
  })
  await readyPromise

  assert.deepEqual(openedUrls, ['chrome-extension://test/IndependentPanel.html?from=store'])
})

test('launchChat with reuseOpenPanel delivers the draft without reopening or falling back', async () => {
  let openedSync = false
  const openedUrls = []
  const broadcasts = []
  const controller = createSidePanelChatController({
    sidePanel: {
      open: () => {
        openedSync = true
        return Promise.reject(new Error('no user gesture'))
      },
    },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-reuse', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async (msg) => {
        broadcasts.push(msg)
      },
    },
    openUrlImpl: async (url) => {
      openedUrls.push(url)
    },
    generateId: () => 'req-reuse',
    logger: { warn() {}, error() {} },
  })

  const draft = 'Summary context\n\nQuestion: '
  const { openPromise, readyPromise } = controller.launchChat({
    tab: { id: 21, windowId: 4 },
    draft,
    sessionName: 'Bilibili Q&A: Example',
    reuseOpenPanel: true,
  })

  assert.equal(openedSync, false)
  await openPromise
  const request = await readyPromise

  assert.deepEqual(request, {
    id: 'req-reuse',
    sessionId: 'sess-reuse',
    prompt: null,
    draft,
    windowId: 4,
  })
  assert.deepEqual(broadcasts, [{ type: SIDE_PANEL_CHAT_REQUEST_TYPE, data: request }])
  assert.deepEqual(openedUrls, [])
  assert.deepEqual(controller.consumePendingRequest('req-reuse'), request)
})

test('launchChat without reuseOpenPanel still opens the panel and carries windowId', async () => {
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-win', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-win',
    logger: { warn() {}, error() {} },
  })

  const request = await controller.launchChat({
    tab: { id: 5, windowId: 9 },
    prompt: 'Hello',
  }).readyPromise

  assert.equal(request.windowId, 9)
})

test('launchChat with focusOnly opens synchronously, queues immediately and creates no session', async () => {
  let openedSync = false
  let resolveOpen
  const broadcasts = []
  const controller = createSidePanelChatController({
    sidePanel: {
      open: () => {
        openedSync = true
        return new Promise((resolve) => {
          resolveOpen = resolve
        })
      },
    },
    initDefaultSessionImpl: async () => {
      throw new Error('focusOnly must not initialize a session')
    },
    createSessionImpl: async () => {
      throw new Error('focusOnly must not create a session')
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async (msg) => {
        broadcasts.push(msg)
      },
    },
    generateId: () => 'req-focus',
    logger: { warn() {}, error() {} },
  })

  const { openPromise, readyPromise } = controller.launchChat({
    tab: { id: 7, windowId: 3 },
    focusOnly: true,
    prompt: 'Ignored because the request only focuses Chat',
    session: { sessionId: 'ignored-session', conversationRecords: [] },
  })

  assert.equal(openedSync, true)
  // Queued before open() settles so a cold-boot panel can consume it.
  assert.deepEqual(controller.getPendingRequest(), {
    id: 'req-focus',
    focusOnly: true,
    windowId: 3,
  })

  resolveOpen()
  await openPromise
  const request = await readyPromise

  assert.deepEqual(request, { id: 'req-focus', focusOnly: true, windowId: 3 })
  assert.deepEqual(broadcasts, [{ type: SIDE_PANEL_CHAT_REQUEST_TYPE, data: request }])
  assert.deepEqual(controller.consumePendingRequest('req-focus', 3), request)
  assert.equal(controller.getPendingRequest(), null)
})

test('launchChat with focusOnly succeeds through the IndependentPanel fallback', async () => {
  const openedUrls = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.reject(new Error('gesture expired')) },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    openUrlImpl: async (url) => {
      openedUrls.push(url)
    },
    generateId: () => 'req-focus-fb',
    logger: { warn() {}, error() {} },
  })

  const { openPromise, panelOpenPromise, readyPromise } = controller.launchChat({
    tab: { id: 3, windowId: 1 },
    focusOnly: true,
  })

  await assert.rejects(openPromise, /gesture expired/)
  await panelOpenPromise
  const request = await readyPromise

  assert.deepEqual(openedUrls, ['chrome-extension://test/IndependentPanel.html?from=store'])
  assert.deepEqual(request, { id: 'req-focus-fb', focusOnly: true, windowId: 1 })
})

test('focusOnly fallback focuses an existing standalone panel tab', async () => {
  const tabCalls = []
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.reject(new Error('gesture expired')) },
    tabs: {
      query: async (query) => {
        tabCalls.push(['query', query])
        return [{ id: 42 }]
      },
      update: async (tabId, update) => {
        tabCalls.push(['update', tabId, update])
      },
      create: async () => {
        throw new Error('existing panel tab must be focused, not duplicated')
      },
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-focus-existing',
    logger: { warn() {}, error() {} },
  })

  const { panelOpenPromise, readyPromise } = controller.launchChat({
    tab: { id: 3, windowId: 1 },
    focusOnly: true,
  })

  await panelOpenPromise
  const request = await readyPromise

  assert.deepEqual(request, { id: 'req-focus-existing', focusOnly: true, windowId: 1 })
  assert.deepEqual(tabCalls, [
    [
      'query',
      {
        url: 'chrome-extension://test/IndependentPanel.html?from=store',
        currentWindow: true,
      },
    ],
    ['update', 42, { active: true }],
  ])
})

test('focusOnly fallback failure rejects, clears the queue and does not report success', async () => {
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.reject(new Error('gesture expired')) },
    tabs: {
      query: async () => [],
      create: async () => {
        throw new Error('tabs.create failed')
      },
    },
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-focus-fail',
    logger: { warn() {}, error() {} },
  })

  const { panelOpenPromise, readyPromise } = controller.launchChat({
    tab: { id: 3, windowId: 1 },
    focusOnly: true,
  })

  await assert.rejects(panelOpenPromise, /tabs.create failed/)
  assert.equal(await readyPromise, null)
  assert.equal(controller.getPendingRequest(), null)
  assert.equal(controller.consumePendingRequest(), null)
})

test('consumePendingRequest only matches a window when both sides know it', async () => {
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-scope', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-scope',
    logger: { warn() {}, error() {} },
  })

  await controller.launchChat({ tab: { id: 5, windowId: 9 }, prompt: 'Hello' }).readyPromise

  // A panel in another window must not take it, and the request stays queued.
  assert.equal(controller.consumePendingRequest(undefined, 8), null)
  assert.equal(controller.getPendingRequest()?.id, 'req-scope')
  // The matching window can consume it.
  assert.equal(controller.consumePendingRequest(undefined, 9)?.id, 'req-scope')
  assert.equal(controller.getPendingRequest(), null)
})

test('consumePendingRequest stays window-agnostic for requests without a window', async () => {
  const controller = createSidePanelChatController({
    sidePanel: { open: () => Promise.resolve() },
    initDefaultSessionImpl: async () => ({ sessionId: 'sess-nowin', conversationRecords: [] }),
    createSessionImpl: async (session) => ({ session, currentSessions: [session] }),
    runtime: {
      getURL: (path) => `chrome-extension://test/${path}`,
      sendMessage: async () => {},
    },
    generateId: () => 'req-nowin',
    logger: { warn() {}, error() {} },
  })

  // No tab (e.g. a command without a tab) yields a request without a windowId.
  const request = await controller.launchChat({ prompt: 'Hello' }).readyPromise
  assert.equal(request.windowId, undefined)

  // Any window may consume it, preserving the standalone/fallback behaviour.
  assert.equal(controller.consumePendingRequest(undefined, 42)?.id, 'req-nowin')
})
