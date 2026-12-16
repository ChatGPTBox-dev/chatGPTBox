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
