import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { after, afterEach, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'
import { deferChanges, failCallback, warmConfigCache } from '../helpers/config-cache.mjs'
import { getUserConfig } from '../../../src/config/index.mjs'

const { setUserConfig: setWriterConfig } = await import(
  '../../../src/config/index.mjs?conversation-card-writer'
)
const shim = globalThis.__TEST_BROWSER_SHIM__

register(
  './tests/setup/conversation-card-lifecycle-loader-hooks.mjs',
  pathToFileURL(cwd() + '/').href,
)

const deferred = () => {
  let resolve
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

const createEvent = () => {
  const listeners = new Set()
  return {
    addListener(listener) {
      listeners.add(listener)
    },
    removeListener(listener) {
      listeners.delete(listener)
    },
    trigger(...args) {
      for (const listener of Array.from(listeners)) listener(...args)
    },
    clear() {
      listeners.clear()
    },
    size() {
      return listeners.size
    },
  }
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

const waitFor = async (predicate, message) => {
  for (let attempt = 0; attempt < 50; ++attempt) {
    if (predicate()) return
    await nextTask()
  }
  assert.fail(message)
}

let dom
let ConversationCard
let originalScrollToDescriptor
const originalDescriptors = new Map()
const globalNames = ['window', 'document', 'Node', 'HTMLElement', 'Event', 'MouseEvent', 'Blob']
const mountedContainers = new Set()

const defaultConfig = () => ({
  lockWhenAnswer: false,
  answerScrollMargin: 0,
  activeApiModes: [],
  customApiModes: [],
  azureDeploymentName: '',
  ollamaModelName: '',
  customOpenAIProviders: [],
  customModelName: '',
  autoRegenAfterSwitchModel: false,
  disableWebModeHistory: true,
})

const baseSession = () => ({
  conversationRecords: [],
  modelName: 'test-model',
  apiMode: null,
  question: null,
})

const geminiContinuationSession = () => ({
  conversationRecords: [{ question: 'Q1', answer: 'A1' }],
  modelName: 'bardWebFree',
  apiMode: { groupName: 'bardWebModelKeys', itemName: 'bardWebFree' },
  question: null,
  geminiWeb_conversation: {
    c: 'c-old',
    r: 'r-old',
    rc: 'rc-old',
    accountPath: '',
  },
})

const createRuntimePort = () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const onMessage = createEvent()
  const onDisconnect = createEvent()
  let disconnected = false
  let disconnectCount = 0
  const postedMessages = []
  const port = {
    onMessage,
    onDisconnect,
    postedMessages,
    postMessage(message) {
      postedMessages.push(message)
    },
    disconnect() {
      disconnectCount += 1
      if (disconnected) return
      disconnected = true
    },
    emitRemoteDisconnect() {
      if (disconnected) return
      disconnected = true
      onDisconnect.trigger()
    },
    get disconnectCount() {
      return disconnectCount
    },
    get disconnected() {
      return disconnected
    },
  }
  state.ports.push(port)
  return port
}

const resetState = () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = false
  state.isFirefox = false
  state.isMobile = false
  state.isSafari = false
  state.windowSize = [1000, 1000]
  state.config = defaultConfig()
  state.ports = []
  state.inputBoxProps = null
  state.conversationItemProps = null
  state.deleteButtonProps = null
  state.configReadCount = 0
  state.getUserConfig = async () => {
    state.configReadCount += 1
    return { bingAccessToken: 'token', allowEscToCloseAll: false }
  }
  state.createSession = async () => {}
  state.sentRuntimeMessages = []
  state.sendMessage = async (message) => {
    state.sentRuntimeMessages.push(message)
  }
  state.generateAnswersCount = 0
  state.generateAnswers = async () => {
    state.generateAnswersCount += 1
  }
  state.runtimeOnMessage.clear()
}

const mountCard = (container, props = {}) => {
  mountedContainers.add(container)
  act(() => {
    render(
      h(ConversationCard, {
        session: baseSession(),
        ...props,
      }),
      container,
    )
  })
}

const withDynamicViewportSupport = (supported, callback) => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'CSS')
  Object.defineProperty(window, 'CSS', {
    configurable: true,
    value: {
      supports: (property, value) => supported && property === 'max-height' && value === '100dvh',
    },
  })
  try {
    return callback()
  } finally {
    if (descriptor) Object.defineProperty(window, 'CSS', descriptor)
    else delete window.CSS
  }
}

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' })

  for (const name of globalNames) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: dom.window[name],
    })
  }

  originalScrollToDescriptor = Object.getOwnPropertyDescriptor(
    dom.window.HTMLElement.prototype,
    'scrollTo',
  )
  Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value() {},
  })

  globalThis.__CONVERSATION_LIFECYCLE_TEST__ = {
    runtimeOnMessage: createEvent(),
    createPort: createRuntimePort,
  }
  resetState()
  ;({ default: ConversationCard } = await import(
    '../../../src/components/ConversationCard/index.jsx'
  ))
})

afterEach(() => {
  act(() => {
    for (const container of mountedContainers) render(null, container)
  })
  for (const container of mountedContainers) container.remove()
  mountedContainers.clear()
  document.body.replaceChildren()
  resetState()
})

after(() => {
  if (originalScrollToDescriptor) {
    Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollTo', originalScrollToDescriptor)
  } else {
    delete dom.window.HTMLElement.prototype.scrollTo
  }
  dom.window.close()
  delete globalThis.__CONVERSATION_LIFECYCLE_TEST__

  for (const [name, descriptor] of originalDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('floating conversation caps its height and lets the body shrink in a short viewport', () => {
  withDynamicViewportSupport(false, () => {
    const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
    const container = document.createElement('div')
    container.style.width = '300px'
    document.body.append(container)
    state.isFirefox = true
    state.windowSize = [600, 350]

    mountCard(container, { draggable: true, closeable: true })

    const inner = container.querySelector('.gpt-inner')
    const header = container.querySelector('.gpt-header')
    const body = container.querySelector('.markdown-body')
    const dragHandle = container.querySelector('.draggable')
    assert.ok(inner)
    assert.ok(header)
    assert.ok(body)
    assert.ok(dragHandle)

    assert.equal(inner.style.maxHeight, '100vh')
    assert.equal(inner.style.boxSizing, 'border-box')
    assert.equal(header.style.flexWrap, 'wrap')
    assert.equal(dragHandle.style.flex, '0 0 24px')
    assert.equal(Number.parseFloat(body.style.maxHeight), state.windowSize[1] * 0.55)
    assert.equal(Number.parseFloat(body.style.minHeight), 0)
    assert.equal(body.style.flexShrink, '1')
  })
})

test('floating mobile conversation prefers the dynamic viewport height when supported', () => {
  withDynamicViewportSupport(true, () => {
    const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
    const container = document.createElement('div')
    document.body.append(container)
    state.isMobile = true

    mountCard(container, { draggable: true, closeable: true })

    const inner = container.querySelector('.gpt-inner')
    const dragHandle = container.querySelector('.draggable')
    assert.ok(inner)
    assert.ok(dragHandle)

    assert.equal(inner.style.maxHeight, '100dvh')
    assert.equal(inner.style.boxSizing, 'border-box')
    assert.equal(dragHandle.style.flex, '0 0 44px')
  })
})

test('independent conversation page keeps its existing unconstrained height behavior', () => {
  const container = document.createElement('div')
  document.body.append(container)

  mountCard(container, { draggable: true, notClampSize: true, pageMode: true })

  const inner = container.querySelector('.gpt-inner')
  const body = container.querySelector('.markdown-body')
  assert.ok(inner)
  assert.ok(body)

  assert.equal(inner.style.maxHeight, '')
  assert.equal(inner.style.boxSizing, '')
  assert.equal(body.style.maxHeight, '')
  assert.equal(body.style.flexGrow, '1')
  assert.equal(Number.parseFloat(body.style.minHeight), 0)
})

async function mountStoredConversation(t, original, receiptDelay) {
  const { default: App } = await import('../../../src/pages/IndependentPanel/App.jsx')
  const { handleLocalSessionMessage } = await import('../../../src/services/local-session.mjs')
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const storage = globalThis.__TEST_BROWSER_SHIM__
  const { runtime } = globalThis.chrome
  const sender = { id: runtime.id, url: runtime.getURL('IndependentPanel.html') }
  let receipt
  t.mock.method(runtime, 'sendMessage', async ({ data }, respond) => {
    const result = await handleLocalSessionMessage(structuredClone(data), sender)
    if (data.operation === 'updateSession') {
      receipt = result.value
      await receiptDelay
    }
    respond(result)
  })
  storage.setStorage({ sessions: [original] })
  window.history.replaceState(null, '', '?from=store')
  t.after(() => {
    storage.clearStorage()
    window.history.replaceState(null, '', '/')
  })
  const container = document.createElement('div')
  mountedContainers.add(container)
  act(() => render(h(App), container))
  await waitFor(() => state.conversationItemProps?.onRetry, 'saved conversation did not open')
  return { container, state, storage, getReceipt: () => receipt }
}

test('a second Bing answer can be saved while the first receipt is pending', async (t) => {
  const { pushRecord } = await import('../../../src/services/apis/shared.mjs')
  const original = {
    ...baseSession(),
    sessionId: 'bing',
    apiMode: { groupName: 'bingWebModelKeys', itemName: 'bingFree4' },
    conversationRecords: [{ question: 'Q1', answer: 'A1' }],
  }
  const delay = deferred()
  const { state, storage, getReceipt } = await mountStoredConversation(t, original, delay.promise)
  // The storage shim shares references, unlike a browser storage read.
  storage.setStorage({ sessions: [structuredClone(original)] })
  const conflict = t.mock.method(window, 'confirm', () => false)
  state.generateAnswers = async (port, question, session) => {
    const answer = 'Answer to ' + question
    pushRecord(session, question, answer)
    port.postMessage({ answer, done: true, session })
  }
  await state.inputBoxProps.onSubmit('Q2')
  await waitFor(() => getReceipt()?.matches, 'first answer was not committed')
  await state.inputBoxProps.onSubmit('Q3')
  delay.resolve()
  const records = () => storage.getStorage().sessions[0].conversationRecords
  await waitFor(() => records().length === 3 || conflict.mock.callCount(), 'second save stalled')
  assert.equal(conflict.mock.callCount(), 0)
  assert.deepEqual(
    records().map((record) => record.answer),
    ['A1', 'Answer to Q2', 'Answer to Q3'],
  )
})

test('reopening an active conversation reloads a newer saved turn', async (t) => {
  const original = { ...geminiContinuationSession(), sessionId: 'active' }
  const { container, storage, state } = await mountStoredConversation(t, original)
  // JSDOM does not implement extension page navigation.
  const realWindow = window
  const replace = t.mock.fn()
  Object.defineProperty(globalThis, 'window', { value: { location: { replace } } })
  try {
    const active = container.querySelector('.chat-list .active')
    active.click()
    await nextTask()
    assert.equal(replace.mock.callCount(), 0)
    const updated = {
      ...original,
      conversationRecords: [...original.conversationRecords, { question: 'Q2', answer: 'A2' }],
      geminiWeb_conversation: { ...original.geminiWeb_conversation, r: 'r2', rc: 'rc2' },
    }
    storage.setStorage({ sessions: [updated] })
    // A request can start while the sidebar is still reading the saved turn.
    active.click()
    await state.inputBoxProps.onSubmit('Local question')
    const port = state.ports[0]
    const { requestGenerationId } = port.postedMessages.at(-1)
    act(() => port.onMessage.trigger({ requestGenerationId, answer: 'partial' }))
    await nextTask()
    assert.equal(replace.mock.callCount(), 0)
    assert.equal(state.conversationItemProps.content, 'partial')

    act(() => port.onMessage.trigger({ requestGenerationId, error: 'Request failed' }))
    active.click()
    await nextTask()
    assert.equal(replace.mock.callCount(), 1)
    assert.equal(
      replace.mock.calls[0].arguments[0],
      globalThis.chrome.runtime.getURL('IndependentPanel.html') + '?from=store&sessionId=active',
    )
  } finally {
    Object.defineProperty(globalThis, 'window', { value: realWindow })
  }
})

test('a retry keeps its answer and a provider rollback committed during the request', async (t) => {
  const { resolveStoredProviderMode } = await import('../../../src/services/local-session.mjs')
  const apiMode = { groupName: 'customApiModelKeys', itemName: 'customModel', providerId: 'source' }
  const original = {
    sessionId: 'saved',
    apiMode,
    modelName: 'customModel',
    conversationRecords: [{ question: 'Q', answer: 'First' }],
  }
  const { state, storage, getReceipt } = await mountStoredConversation(t, original)
  const override = { ...apiMode, providerId: 'override' }
  storage.setStorage({ sessions: [{ ...original, apiMode: override }] })
  await state.conversationItemProps.onRetry()
  const port = state.ports[0]
  const request = port.postedMessages.at(-1)
  const context = await resolveStoredProviderMode(request.session, request.persistedApiMode)
  assert.equal(context.apiMode.providerId, 'override')
  const session = { ...request.session, apiMode: context.apiMode }
  act(() => port.onMessage.trigger({ session, providerReconciled: true }))

  storage.setStorage({ sessions: [original] })
  const conversationRecords = [{ question: 'Q', answer: 'Second' }]
  act(() => port.onMessage.trigger({ session: { ...session, conversationRecords }, done: true }))
  await waitFor(
    () => storage.getStorage().sessions[0]?.conversationRecords[0]?.answer === 'Second',
    'retry answer was not saved',
  )
  const receipt = getReceipt()
  assert.equal(receipt.matches, true)
  assert.equal(receipt.apiMode.providerId, 'source')
  assert.equal(storage.getStorage().sessions[0].apiMode.providerId, 'source')
})

test('unmount disconnects the owned runtime Port without reconnecting', () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)

  mountCard(container)
  assert.equal(state.ports.length, 1)
  const port = state.ports[0]
  assert.equal(port.onDisconnect.size(), 1)

  act(() => render(null, container))

  assert.equal(port.disconnectCount, 1)
  assert.equal(port.disconnected, true)
  assert.equal(port.onDisconnect.size(), 0)
  assert.equal(state.ports.length, 1)
})

test('a rendered Gemini answer is saved even if the panel unmounts before paint', async (t) => {
  const { container, state, storage } = await mountStoredConversation(t, {
    ...geminiContinuationSession(),
    sessionId: 'saved',
  })
  await state.inputBoxProps.onSubmit('Q2')
  const port = state.ports[0]
  const { session, requestGenerationId } = port.postedMessages.at(-1)
  const conversationRecords = [...session.conversationRecords, { question: 'Q2', answer: 'A2' }]
  // Let Preact render, then switch cards before passive effects run.
  port.onMessage.trigger({
    requestGenerationId,
    done: true,
    answer: 'A2',
    session: { ...session, conversationRecords },
  })
  await Promise.resolve()
  assert.equal(state.conversationItemProps.content, 'A2')
  render(null, container)
  await waitFor(
    () => storage.getStorage().sessions[0].conversationRecords.length === 2,
    'rendered answer was not saved',
  )
  assert.deepEqual(storage.getStorage().sessions[0].conversationRecords, conversationRecords)
})

test('a late aborted API snapshot cannot replace a restored Gemini answer', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  const session = { ...geminiContinuationSession(), geminiWeb_lastRecordIndex: 0 }
  let saved
  state.config.autoRegenAfterSwitchModel = true
  mountCard(container, {
    session,
    onUpdate: (_port, current, items) => {
      if (items.at(-1)?.done) saved = current
    },
  })
  const selector = container.querySelector('select')
  act(() => {
    selector.value = '-1'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const port = state.ports[0]
  const request = port.postedMessages.at(-1)
  assert.equal(request.session.modelName, 'customModel')
  const { requestGenerationId } = request
  act(() => port.onMessage.trigger({ requestGenerationId, answer: 'partial' }))
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => port.onMessage.trigger({ done: true }))
  assert.equal(state.conversationItemProps.content, 'A1')
  act(() =>
    port.onMessage.trigger({
      requestGenerationId,
      session: { ...request.session, conversationRecords: [{ question: 'Q1', answer: 'partial' }] },
    }),
  )
  assert.equal(state.conversationItemProps.content, 'A1')
  assert.equal(saved.modelName, 'customModel')
  assert.deepEqual(saved.conversationRecords, session.conversationRecords)
})

test('unmount after a submitted Gemini continuation persists unsafe state', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let persistedSession

  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      if (session.geminiWeb_conversationUnsafe === true) persistedSession = session
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  act(() => {
    state.ports[0].onMessage.trigger({ geminiWebContinuationSubmitted: true })
  })
  act(() => render(null, container))
  await submit

  assert.equal(persistedSession?.geminiWeb_conversationUnsafe, true)
  assert.equal(persistedSession?.geminiWeb_conversation?.c, 'c-old')
})

test('unmount after switching providers preserves submitted Gemini uncertainty', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  let persistedSession

  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
      if (session.geminiWeb_conversationUnsafe === true) persistedSession = session
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  act(() => {
    state.ports[0].onMessage.trigger({ geminiWebContinuationSubmitted: true })
  })

  const selector = container.querySelector('select')
  assert.ok(selector)
  act(() => {
    selector.value = '-1'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await waitFor(
    () => latestSession?.modelName === 'customModel',
    'provider switch did not update the session',
  )

  act(() => render(null, container))
  await submit

  assert.equal(persistedSession?.modelName, 'customModel')
  assert.equal(persistedSession?.geminiWeb_conversationUnsafe, true)
  assert.equal(persistedSession?.geminiWeb_conversation?.c, 'c-old')
})

test('auto-regeneration after a provider switch waits for the Gemini outcome', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession

  state.config.autoRegenAfterSwitchModel = true
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, currentSession) => {
      latestSession = currentSession
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  const port = state.ports[0]
  const requestGenerationId = port.postedMessages.at(-1).requestGenerationId
  const notice = {
    requestGenerationId,
    geminiWebContinuationRevision: JSON.stringify(['c-old', 'r-old', 'rc-old', null]),
  }
  act(() => port.onMessage.trigger({ ...notice, geminiWebContinuationSubmitted: true }))
  const messageCount = port.postedMessages.length
  const selector = container.querySelector('select')
  act(() => {
    selector.value = '-1'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await waitFor(
    () => latestSession?.modelName === 'customModel',
    'provider switch did not update the session',
  )
  await waitFor(
    () =>
      port.postedMessages
        .slice(messageCount)
        .some((message) => message.session?.modelName === 'customModel'),
    'provider switch did not send a replacement request',
  )
  const replacement = port.postedMessages
    .slice(messageCount)
    .find((message) => message.session?.modelName === 'customModel')
  assert.notEqual(replacement.session.geminiWeb_conversationUnsafe, true)
  assert.notEqual(latestSession?.geminiWeb_conversationUnsafe, true)
  act(() => port.onMessage.trigger({ ...notice, geminiWebContinuationSafe: true }))
  act(() => render(null, container))
  assert.notEqual(latestSession?.geminiWeb_conversationUnsafe, true)
  await submit
})

test('unmount during a submitted Gemini retry preserves the original answer', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let persistedSession
  const session = geminiContinuationSession()
  session.conversationRecords.push({ question: 'Q2', answer: 'A2' })
  session.geminiWeb_previousConversation = {
    c: 'c-old',
    r: 'r-before',
    rc: 'rc-before',
    accountPath: '',
    turnIndex: 1,
  }
  session.geminiWeb_lastRecordIndex = 1

  mountCard(container, {
    session,
    onUpdate: (_port, nextSession) => {
      if (nextSession.geminiWeb_conversationUnsafe === true) {
        persistedSession = nextSession
      }
    },
  })
  await waitFor(
    () => typeof state.conversationItemProps?.onRetry === 'function',
    'Retry handler did not render',
  )

  let retry
  act(() => {
    retry = state.conversationItemProps.onRetry()
  })
  await retry
  const submitted = state.ports[0].postedMessages.at(-1)
  assert.deepEqual(
    submitted.session.geminiWeb_retryConversation,
    session.geminiWeb_previousConversation,
  )
  act(() => {
    state.ports[0].onMessage.trigger({
      geminiWebContinuationSubmitted: true,
      requestGenerationId: submitted.requestGenerationId,
    })
    render(null, container)
  })

  assert.equal(persistedSession?.geminiWeb_conversationUnsafe, true)
  assert.deepEqual(persistedSession?.conversationRecords, [
    { question: 'Q1', answer: 'A1' },
    { question: 'Q2', answer: 'A2' },
  ])
  assert.equal(Object.hasOwn(persistedSession, 'geminiWeb_retryConversation'), false)
})

test('delayed Gemini unsafe notice does not overwrite a finalized retry', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  const session = geminiContinuationSession()
  session.conversationRecords.push({ question: 'Q2', answer: 'A2' })
  session.geminiWeb_previousConversation = {
    c: 'c-old',
    r: 'r-before',
    rc: 'rc-before',
    accountPath: '',
    turnIndex: 1,
  }
  session.geminiWeb_lastRecordIndex = 1

  mountCard(container, {
    session,
    onUpdate: (_port, nextSession) => {
      latestSession = nextSession
    },
  })
  await waitFor(
    () => typeof state.conversationItemProps?.onRetry === 'function',
    'Retry handler did not render',
  )

  let retry
  act(() => {
    retry = state.conversationItemProps.onRetry()
  })
  await retry
  const submitted = state.ports[0].postedMessages.at(-1)
  assert.deepEqual(
    submitted.session.geminiWeb_retryConversation,
    session.geminiWeb_previousConversation,
  )
  act(() => {
    state.ports[0].onMessage.trigger({
      geminiWebContinuationSubmitted: true,
      requestGenerationId: submitted.requestGenerationId,
    })
    state.ports[0].onMessage.trigger({ done: true })
  })
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
  act(() => {
    state.ports[0].onMessage.trigger({ geminiWebConversationUnsafe: true })
  })
  await waitFor(
    () => latestSession?.geminiWeb_conversationUnsafe === true,
    'confirmed unsafe outcome was lost',
  )

  assert.deepEqual(latestSession?.conversationRecords, [
    { question: 'Q1', answer: 'A1' },
    { question: 'Q2', answer: 'A2' },
  ])
  assert.equal(Object.hasOwn(latestSession, 'geminiWeb_retryConversation'), false)
  assert.equal(latestSession?.geminiWeb_conversationUnsafe, true)
})

test('a late Gemini submission notice after Stop preserves continuation uncertainty', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('Q2')
  const port = state.ports[0]
  const generation = port.postedMessages.at(-1).requestGenerationId
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => port.onMessage.trigger({ done: true }))
  act(() =>
    port.onMessage.trigger({
      requestGenerationId: generation,
      geminiWebConversationUnsafe: true,
      geminiWebContinuationRevision: JSON.stringify(['c-old', 'r-old', 'rc-old', null]),
    }),
  )
  await waitFor(
    () => latestSession?.geminiWeb_conversationUnsafe === true,
    'Late Gemini unsafe outcome was lost',
  )
})

test('unmount before Gemini prompt submission keeps continuation retry-safe', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let unsafeUpdateCount = 0

  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      if (session.geminiWeb_conversationUnsafe === true) unsafeUpdateCount += 1
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  act(() => render(null, container))
  await submit

  assert.equal(unsafeUpdateCount, 0)
})

test('stop acknowledgement waits for the outcome of a submitted Gemini continuation', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession

  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  const port = state.ports[0]
  const generation = port.postedMessages.at(-1).requestGenerationId
  const revision = JSON.stringify(['c-old', 'r-old', 'rc-old', null])
  act(() => {
    port.onMessage.trigger({
      geminiWebContinuationSubmitted: true,
      requestGenerationId: generation,
      geminiWebContinuationRevision: revision,
    })
  })
  await state.inputBoxProps.postMessage({ stop: true })
  assert.equal(port.postedMessages.at(-1).stop, true)
  act(() => port.onMessage.trigger({ done: true }))
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
  assert.notEqual(latestSession.geminiWeb_conversationUnsafe, true)
  act(() =>
    port.onMessage.trigger({
      geminiWebContinuationSafe: true,
      requestGenerationId: generation,
      geminiWebContinuationRevision: revision,
    }),
  )
  act(() => render(null, container))
  assert.notEqual(latestSession.geminiWeb_conversationUnsafe, true)
  assert.equal(latestSession.geminiWeb_conversation.c, 'c-old')
  await submit
})

test('remote runtime disconnect marks an in-flight Gemini continuation unsafe in foreground state', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  let latestPort
  const geminiSession = geminiContinuationSession()

  mountCard(container, {
    session: geminiSession,
    onUpdate: (port, session) => {
      latestSession = session
      latestPort = port
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('Q2')
  await nextTask()
  const initialPort = state.ports[0]

  act(() => {
    initialPort.onMessage.trigger({ geminiWebContinuationSubmitted: true })
  })
  act(() => initialPort.emitRemoteDisconnect())
  await waitFor(
    () => latestSession?.geminiWeb_conversationUnsafe === true,
    'Gemini continuation was not marked unsafe after runtime disconnect',
  )

  assert.equal(state.ports.length, 2)
  assert.equal(latestPort, state.ports[1])
  assert.equal(latestSession.geminiWeb_conversation.c, 'c-old')
  await submit

  act(() => render(null, container))
})

test('remote runtime Port disconnect reconnects and unmount cleans the replacement', () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)

  mountCard(container)
  const initialPort = state.ports[0]

  act(() => initialPort.emitRemoteDisconnect())

  assert.equal(initialPort.disconnectCount, 0)
  assert.equal(initialPort.disconnected, true)
  assert.equal(state.ports.length, 2)
  const replacementPort = state.ports[1]
  assert.equal(replacementPort.disconnected, false)

  act(() => render(null, container))

  assert.equal(replacementPort.disconnectCount, 1)
  assert.equal(replacementPort.disconnected, true)
  assert.equal(state.ports.length, 2)
})

test('foreground sends observe a token update before its storage event', async (t) => {
  await warmConfigCache(t, { bingAccessToken: 'old-token' })
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  state.getUserConfig = getUserConfig
  let suppliedToken
  state.generateAnswers = async (_port, _question, _session, token) => {
    suppliedToken = token
  }
  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container)
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  deferChanges(t)
  await setWriterConfig({ bingAccessToken: 'new-token' })
  assert.ok(shim.pendingStorageEvents() > 0)
  await state.inputBoxProps.onSubmit('question')

  assert.equal(suppliedToken, 'new-token')
})

test('Escape observes preference changes before their storage events', async (t) => {
  await warmConfigCache(t, { allowEscToCloseAll: true })
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.getUserConfig = getUserConfig
  const onClose = t.mock.fn()
  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { closeable: true, onClose })

  deferChanges(t)
  await setWriterConfig({ allowEscToCloseAll: false })
  assert.ok(shim.pendingStorageEvents() > 0)
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTask()
  })

  assert.equal(onClose.mock.callCount(), 0)

  await setWriterConfig({ allowEscToCloseAll: true })
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTask()
  })
  assert.equal(onClose.mock.callCount(), 1)
})

test('Escape read failures keep the conversation open and allow retry', async (t) => {
  await warmConfigCache(t, { allowEscToCloseAll: true })
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.getUserConfig = getUserConfig
  const onClose = t.mock.fn()
  const warning = t.mock.method(console, 'warn', () => {})
  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { closeable: true, onClose })
  const get = t.mock.method(
    globalThis.chrome.storage.local,
    'get',
    failCallback('storage unavailable'),
  )

  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTask()
  })

  assert.equal(warning.mock.callCount(), 1)
  assert.match(warning.mock.calls[0].arguments[1].message, /storage unavailable/)
  assert.equal(onClose.mock.callCount(), 0)
  assert.equal(state.ports[0].disconnected, false)

  get.mock.restore()
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTask()
  })
  assert.equal(onClose.mock.callCount(), 1)
})

test('close button disposes foreground transport before onClose', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let closeCount = 0
  let disconnectedBeforeClose = false
  let foregroundDisconnectCount = 0
  state.foreground = true
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    return new Promise((resolve) => {
      fakePort.onDisconnect.addListener(() => {
        foregroundDisconnectCount += 1
        resolve()
      })
    })
  }

  mountCard(container, {
    closeable: true,
    onClose: () => {
      closeCount += 1
      disconnectedBeforeClose = state.ports[0].disconnected && foregroundDisconnectCount === 1
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('question')
  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')

  const closeButton = Array.from(container.querySelectorAll('.gpt-util-icon')).find(
    (element) => element.title === 'Close the Window',
  )
  assert.ok(closeButton)

  act(() => {
    closeButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await waitFor(() => foregroundDisconnectCount === 1, 'foreground Port was not disconnected')
  await submit

  const port = state.ports[0]
  assert.equal(disconnectedBeforeClose, true)
  assert.equal(closeCount, 1)
  assert.equal(foregroundDisconnectCount, 1)
  assert.equal(port.disconnectCount, 1)
  assert.equal(state.ports.length, 1)

  act(() => render(null, container))

  assert.equal(closeCount, 1)
  assert.equal(foregroundDisconnectCount, 1)
  assert.equal(port.disconnectCount, 1)
  assert.equal(state.ports.length, 1)
})

test('CLOSE_CHATS disposes foreground transport before onClose', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let closeCount = 0
  let disconnectedBeforeClose = false
  let foregroundDisconnectCount = 0
  state.foreground = true
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    return new Promise((resolve) => {
      fakePort.onDisconnect.addListener(() => {
        foregroundDisconnectCount += 1
        resolve()
      })
    })
  }

  mountCard(container, {
    closeable: true,
    onClose: () => {
      closeCount += 1
      disconnectedBeforeClose = state.ports[0].disconnected && foregroundDisconnectCount === 1
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('question')
  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')

  act(() => state.runtimeOnMessage.trigger({ type: 'CLOSE_CHATS' }))
  await waitFor(() => foregroundDisconnectCount === 1, 'foreground Port was not disconnected')
  await submit

  const port = state.ports[0]
  assert.equal(disconnectedBeforeClose, true)
  assert.equal(closeCount, 1)
  assert.equal(foregroundDisconnectCount, 1)
  assert.equal(port.disconnectCount, 1)
  assert.equal(state.ports.length, 1)

  act(() => render(null, container))

  assert.equal(closeCount, 1)
  assert.equal(foregroundDisconnectCount, 1)
  assert.equal(port.disconnectCount, 1)
  assert.equal(state.ports.length, 1)
})

test('Escape config continuation does not close after unmount', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const pendingConfig = deferred()
  const container = document.createElement('div')
  document.body.append(container)
  let closeCount = 0

  state.getUserConfig = () => {
    state.configReadCount += 1
    return pendingConfig.promise
  }

  mountCard(container, {
    closeable: true,
    onClose: () => {
      closeCount += 1
    },
  })

  act(() => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  await waitFor(() => state.configReadCount === 1, 'Escape configuration read did not start')

  act(() => render(null, container))
  const port = state.ports[0]
  assert.equal(port.disconnectCount, 1)

  pendingConfig.resolve({ allowEscToCloseAll: true })
  await pendingConfig.promise
  await nextTask()

  assert.equal(closeCount, 0)
  assert.equal(port.disconnectCount, 1)
  assert.equal(state.ports.length, 1)
})

test('successful clear replacement Port is disposed on unmount', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)

  mountCard(container)
  await waitFor(
    () => typeof state.deleteButtonProps?.onConfirm === 'function',
    'DeleteButton did not render',
  )

  const initialPort = state.ports[0]
  await act(async () => {
    await state.deleteButtonProps.onConfirm()
    await Promise.resolve()
  })

  assert.equal(state.ports.length, 2)
  const replacementPort = state.ports[1]
  assert.equal(initialPort.disconnectCount, 1)
  assert.equal(initialPort.disconnected, true)
  assert.equal(replacementPort.disconnectCount, 0)
  assert.equal(replacementPort.disconnected, false)

  act(() => render(null, container))

  assert.equal(replacementPort.disconnectCount, 1)
  assert.equal(replacementPort.disconnected, true)
  assert.equal(state.ports.length, 2)
})

test('clearing a submitted Gemini turn does not poison the replacement Port', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  let latestPort
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (port, session) => {
      latestPort = port
      latestSession = session
    },
  })
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )
  await state.inputBoxProps.onSubmit('Q2')
  act(() => state.ports[0].onMessage.trigger({ geminiWebContinuationSubmitted: true }))
  await act(async () => {
    await state.deleteButtonProps.onConfirm()
  })
  await waitFor(
    () => state.ports.length === 2 && latestSession?.conversationRecords.length === 0,
    'clear did not replace the Port',
  )
  act(() => state.ports[1].emitRemoteDisconnect())
  await waitFor(
    () => state.ports.length === 3 && latestPort === state.ports[2],
    'replacement Port did not publish its session',
  )
  assert.notEqual(latestSession.geminiWeb_conversationUnsafe, true)
})

test('clear continuation does not reconnect after unmount', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)

  mountCard(container)
  await waitFor(
    () => typeof state.deleteButtonProps?.onConfirm === 'function',
    'DeleteButton did not render',
  )

  const clear = state.deleteButtonProps.onConfirm()
  act(() => render(null, container))
  await clear

  assert.equal(state.ports.length, 1)
  assert.equal(state.ports[0].disconnectCount, 1)
})

test('Stop cancels a foreground request waiting for configuration', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const pendingConfig = deferred()
  state.foreground = true
  state.getUserConfig = () => {
    state.configReadCount += 1
    return pendingConfig.promise
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container)
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  const submit = state.inputBoxProps.onSubmit('question')
  await waitFor(() => state.configReadCount === 1, 'foreground configuration read did not start')
  await waitFor(
    () => state.inputBoxProps?.enabled === false,
    'input did not enter generating state',
  )

  await act(async () => {
    await state.inputBoxProps.postMessage({ stop: true })
    await Promise.resolve()
  })
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore input readiness')
  assert.equal(state.generateAnswersCount, 0)

  pendingConfig.resolve({ bingAccessToken: 'token' })
  await submit
  await nextTask()

  assert.equal(state.generateAnswersCount, 0)
  assert.equal(state.inputBoxProps.enabled, true)
  assert.equal(state.ports.length, 1)
})

test('clear supersedes a foreground request waiting for configuration', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const pendingConfig = deferred()
  state.foreground = true
  state.getUserConfig = () => {
    state.configReadCount += 1
    return pendingConfig.promise
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container)
  await waitFor(
    () => typeof state.inputBoxProps?.postMessage === 'function',
    'InputBox did not render',
  )
  await waitFor(
    () => typeof state.deleteButtonProps?.onConfirm === 'function',
    'DeleteButton did not render',
  )

  const pendingRequest = state.inputBoxProps.postMessage({
    session: { ...baseSession(), question: 'stale question' },
  })
  await waitFor(() => state.configReadCount === 1, 'foreground configuration read did not start')

  await act(async () => {
    await state.deleteButtonProps.onConfirm()
    await Promise.resolve()
  })
  assert.equal(state.generateAnswersCount, 0)

  pendingConfig.resolve({ bingAccessToken: 'token' })
  await pendingRequest
  await nextTask()

  assert.equal(state.generateAnswersCount, 0)
  assert.equal(state.ports.length, 1)
})

test('unmount while foreground config is pending prevents provider startup', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const pendingConfig = deferred()
  state.foreground = true
  state.getUserConfig = () => {
    state.configReadCount += 1
    return pendingConfig.promise
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { question: 'question' })

  await waitFor(() => state.configReadCount === 1, 'foreground configuration read did not start')
  act(() => render(null, container))

  pendingConfig.resolve({ bingAccessToken: 'token' })
  await pendingConfig.promise
  await nextTask()
  await nextTask()

  assert.equal(state.generateAnswersCount, 0)
  assert.equal(state.ports.length, 1)
  assert.equal(state.ports[0].disconnectCount, 1)
})

test('unmount emits foreground disconnect so an active request can abort', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  let disconnectCount = 0
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    return new Promise((resolve) => {
      fakePort.onDisconnect.addListener(() => {
        disconnectCount += 1
        resolve()
      })
    })
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { question: 'question' })
  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')

  assert.equal(state.generateAnswersCount, 1)
  act(() => render(null, container))
  await nextTask()

  assert.equal(disconnectCount, 1)
  assert.equal(state.ports.length, 1)
  assert.equal(state.ports[0].disconnectCount, 1)
})

test('foreground disconnect cleanup survives a throwing listener', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  let survivingDisconnectCount = 0
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    return new Promise((resolve) => {
      fakePort.onDisconnect.addListener(() => {
        throw new Error('disconnect listener failed')
      })
      fakePort.onDisconnect.addListener(() => {
        survivingDisconnectCount += 1
        resolve()
      })
    })
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { question: 'question' })
  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')

  const runtimePort = state.ports[0]
  act(() => render(null, container))

  await waitFor(() => survivingDisconnectCount === 1, 'later disconnect listener did not run')
  assert.equal(runtimePort.disconnectCount, 1)
  assert.equal(runtimePort.disconnected, true)
})

test('foreground stop reaches listeners that remove themselves during dispatch', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  const stoppedRequests = []
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    const requestNumber = state.generateAnswersCount
    return new Promise((resolve) => {
      const stopListener = (message) => {
        if (!message.stop) return
        fakePort.onMessage.removeListener(stopListener)
        stoppedRequests.push(requestNumber)
        resolve()
      }
      fakePort.onMessage.addListener(stopListener)
    })
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container)
  await waitFor(
    () => typeof state.inputBoxProps?.postMessage === 'function',
    'InputBox did not render',
  )

  let firstSettled = false
  let secondSettled = false
  state.inputBoxProps
    .postMessage({ session: { ...baseSession(), question: 'first' } })
    .finally(() => {
      firstSettled = true
    })
  await waitFor(() => state.generateAnswersCount === 1, 'first foreground request did not start')

  state.inputBoxProps
    .postMessage({ session: { ...baseSession(), question: 'second' } })
    .finally(() => {
      secondSettled = true
    })
  await waitFor(() => state.generateAnswersCount === 2, 'second foreground request did not start')

  await state.inputBoxProps.postMessage({ stop: true, stopGenerationId: 1 })
  await waitFor(() => stoppedRequests.length === 2, 'stop did not reach every foreground request')
  await waitFor(
    () => firstSettled && secondSettled,
    'foreground requests did not settle after stop',
  )

  assert.deepEqual(stoppedRequests, [1, 2])
})

test('foreground submit can settle safely after unmount', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  let disconnectCount = 0
  state.generateAnswers = (fakePort) => {
    state.generateAnswersCount += 1
    return new Promise((resolve) => {
      fakePort.onDisconnect.addListener(() => {
        disconnectCount += 1
        resolve()
      })
    })
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container)
  await waitFor(
    () => typeof state.inputBoxProps?.onSubmit === 'function',
    'InputBox did not render',
  )

  let submitSettled = false
  let submitError
  const submit = state.inputBoxProps.onSubmit('question')
  submit.then(
    () => {
      submitSettled = true
    },
    (error) => {
      submitError = error
      submitSettled = true
    },
  )
  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')
  act(() => render(null, container))
  await waitFor(() => submitSettled, 'foreground submit did not settle after unmount')
  if (submitError) throw submitError

  assert.equal(disconnectCount, 1)
  assert.equal(state.generateAnswersCount, 1)
  assert.equal(state.ports[0].disconnectCount, 1)
})

test('provider failure disconnects fake Port and removes stale listeners', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  let disconnectCount = 0
  let staleMessageCount = 0
  state.generateAnswers = async (fakePort) => {
    state.generateAnswersCount += 1
    fakePort.onMessage.addListener(() => {
      staleMessageCount += 1
    })
    fakePort.onDisconnect.addListener(() => {
      disconnectCount += 1
    })
    throw new Error('provider failed before cleanup')
  }

  const container = document.createElement('div')
  document.body.append(container)
  mountCard(container, { question: 'question' })

  await waitFor(() => state.generateAnswersCount === 1, 'foreground provider did not start')
  await waitFor(() => disconnectCount === 1, 'foreground fake Port was not disconnected')
  await waitFor(
    () => typeof state.inputBoxProps?.postMessage === 'function',
    'InputBox did not render',
  )

  await state.inputBoxProps.postMessage({ stop: true, stopGenerationId: 1 })

  assert.equal(staleMessageCount, 0)
  assert.equal(disconnectCount, 1)

  act(() => render(null, container))
})

test('retry after a pre-submit rejection replaces the same completed Gemini turn', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  const session = geminiContinuationSession()
  session.question = 'Q2'
  session.conversationRecords.push({ question: 'Q2', answer: 'A2' })
  session.geminiWeb_previousConversation = { c: 'c-old', r: 'r-before', rc: 'rc-before' }
  session.geminiWeb_lastRecordIndex = 1

  mountCard(container, { session })
  await waitFor(
    () => typeof state.conversationItemProps?.onRetry === 'function',
    'Retry handler did not render',
  )
  let retry
  act(() => {
    retry = state.conversationItemProps.onRetry()
  })
  await retry
  const port = state.ports[0]
  const firstRequest = port.postedMessages.at(-1).session
  assert.deepEqual(firstRequest.geminiWeb_retryConversation, session.geminiWeb_previousConversation)

  act(() => port.onMessage.trigger({ error: 'Model mismatch' }))
  await waitFor(() => state.conversationItemProps?.type === 'error', 'Retry error did not render')
  const messageCount = port.postedMessages.length
  act(() => {
    retry = state.conversationItemProps.onRetry()
  })
  await retry
  assert.ok(port.postedMessages.length > messageCount)
  const secondRequest = port.postedMessages.at(-1).session
  assert.deepEqual(
    secondRequest.geminiWeb_retryConversation,
    firstRequest.geminiWeb_retryConversation,
  )
  assert.deepEqual(secondRequest.conversationRecords, [{ question: 'Q1', answer: 'A1' }])
  assert.equal(secondRequest.question, 'Q2')
})

test('a rejected archive write preserves the active conversation and does not navigate', async (t) => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  const session = { ...geminiContinuationSession(), sessionId: 'original' }
  let latestSession
  state.createSession = async () => {
    throw new Error('Storage unavailable')
  }
  const alert = t.mock.method(window, 'alert', () => {})
  t.mock.method(console, 'error', () => {})

  mountCard(container, {
    session,
    onUpdate: (_port, nextSession) => {
      latestSession = nextSession
    },
  })
  await waitFor(() => latestSession, 'Conversation did not render')
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  assert.ok(archive)
  act(() => archive.click())
  await waitFor(() => alert.mock.callCount() === 1, 'Archive failure was not surfaced')
  assert.equal(latestSession.sessionId, 'original')
  assert.deepEqual(state.sentRuntimeMessages, [])
})

test('the first in-flight Gemini turn cannot be archived before its answer arrives', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let saves = 0
  state.createSession = async () => {
    saves += 1
  }
  mountCard(container, {
    session: {
      ...baseSession(),
      modelName: 'bardWebFree',
      apiMode: { groupName: 'bardWebModelKeys' },
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('First question')
  await waitFor(() => state.inputBoxProps?.enabled === false, 'Generation did not start')
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  assert.ok(archive)
  act(() => archive.click())
  await nextTask()
  assert.equal(saves, 0)
  assert.deepEqual(state.sentRuntimeMessages, [])
})

test('a superseded Gemini submission notice remains relevant after another request starts', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('Q2')
  const port = state.ports[0]
  const generation = port.postedMessages.at(-1).requestGenerationId
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => port.onMessage.trigger({ done: true }))
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
  const messageCount = port.postedMessages.length
  await state.inputBoxProps.onSubmit('Q3')
  const replacement = port.postedMessages
    .slice(messageCount)
    .find((message) => message.session?.question === 'Q3')
  assert.ok(replacement)
  assert.notEqual(replacement.requestGenerationId, generation)
  act(() =>
    port.onMessage.trigger({
      requestGenerationId: generation,
      geminiWebConversationUnsafe: true,
      geminiWebContinuationRevision: JSON.stringify(['c-old', 'r-old', 'rc-old', null]),
    }),
  )
  await waitFor(
    () => latestSession?.geminiWeb_conversationUnsafe === true,
    'Late Gemini unsafe outcome was lost',
  )
})

test('archive navigation failure retries opening without duplicating the saved conversation', async (t) => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let saves = 0
  let opens = 0
  state.createSession = async () => {
    saves += 1
  }
  state.sendMessage = async (message) => {
    if (message.type === 'OPEN_URL' && ++opens === 1) throw new Error('Navigation failed')
  }
  const alert = t.mock.method(window, 'alert', () => {})
  t.mock.method(console, 'error', () => {})
  mountCard(container, { session: geminiContinuationSession() })
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  assert.ok(archive)
  act(() => archive.click())
  await waitFor(() => alert.mock.callCount() === 1, 'navigation failure was not surfaced')
  act(() => archive.click())
  await waitFor(() => opens === 2, 'navigation was not retried')
  assert.equal(saves, 1)
})

for (const answer of ['A', '']) {
  test(`redundant completion notifications preserve the retry target with ${
    answer ? 'nonempty' : 'empty'
  } answers`, async () => {
    const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
    const container = document.createElement('div')
    document.body.append(container)
    mountCard(container)
    await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
    await state.inputBoxProps.onSubmit('Q')
    const port = state.ports[0]
    const request = port.postedMessages.at(-1)
    const completed = { ...request.session, conversationRecords: [{ question: 'Q', answer }] }
    act(() =>
      port.onMessage.trigger({
        answer: answer || null,
        done: true,
        session: completed,
        requestGenerationId: request.requestGenerationId,
      }),
    )
    await waitFor(
      () => state.inputBoxProps?.enabled === true,
      'Completion did not restore readiness',
    )
    act(() =>
      port.onMessage.trigger({ done: true, requestGenerationId: request.requestGenerationId }),
    )
    await nextTask()
    const count = port.postedMessages.length
    let retry
    act(() => {
      retry = state.conversationItemProps.onRetry()
    })
    await retry
    assert.ok(port.postedMessages.length > count)
    assert.deepEqual(port.postedMessages.at(-1).session.conversationRecords, [])
    assert.equal(port.postedMessages.at(-1).session.question, 'Q')
  })
}

test('retrying an archive after an uncertain write uses the original archive ID', async (t) => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  const saves = []
  state.createSession = async (session) => {
    saves.push(session)
    if (saves.length === 1) throw new Error('Write response lost')
  }
  const alert = t.mock.method(window, 'alert', () => {})
  t.mock.method(console, 'error', () => {})
  mountCard(container, { session: geminiContinuationSession() })
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  assert.ok(archive)
  act(() => archive.click())
  await waitFor(() => alert.mock.callCount() === 1, 'write failure was not surfaced')
  act(() => archive.click())
  await waitFor(
    () => state.sentRuntimeMessages.some((message) => message.type === 'OPEN_URL'),
    'archive did not open',
  )
  assert.equal(saves.length, 2)
  assert.ok(saves[0].sessionId)
  assert.equal(saves[0].sessionId, saves[1].sessionId)
})

async function prepareArchiveRetry(t, session) {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  const saves = []
  let opens = 0
  state.createSession = async (session) => {
    saves.push(structuredClone(session))
  }
  state.sendMessage = async (message) => {
    if (message.type === 'OPEN_URL' && ++opens === 1) throw new Error('Navigation failed')
  }
  const alert = t.mock.method(window, 'alert', () => {})
  t.mock.method(console, 'error', () => {})
  mountCard(container, { session })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  const store = () => act(() => archive.click())
  const retry = async () => {
    store()
    await waitFor(() => opens === 2, 'updated archive did not open')
    assert.equal(saves.length, 2)
    assert.notEqual(saves[0].sessionId, saves[1].sessionId)
    return saves[1]
  }
  const failNavigation = async () => {
    store()
    await waitFor(() => alert.mock.callCount() === 1, 'navigation failure was not surfaced')
  }
  return { state, failNavigation, retry }
}

test('archive retry includes a Claude continuation received after the first answer', async (t) => {
  const { state, failNavigation, retry } = await prepareArchiveRetry(t, {
    ...baseSession(),
    modelName: 'claude2WebFree',
    claude_conversation: null,
  })
  await state.inputBoxProps.onSubmit('Q')
  const port = state.ports[0]
  const { session, requestGenerationId } = port.postedMessages.at(-1)
  const done = (conversation) =>
    act(() =>
      port.onMessage.trigger({
        requestGenerationId,
        answer: 'A',
        done: true,
        session: {
          ...session,
          conversationRecords: [{ question: 'Q', answer: 'A' }],
          claude_conversation: conversation,
        },
      }),
    )
  done(null)
  await failNavigation()
  done({ conversationId: 'claude-id' })
  assert.equal((await retry()).claude_conversation.conversationId, 'claude-id')
})

test('archive retry saves a new snapshot after the conversation changes', async (t) => {
  const { state, failNavigation, retry } = await prepareArchiveRetry(t, geminiContinuationSession())
  await failNavigation()
  await state.inputBoxProps.onSubmit('New question')
  const port = state.ports[0]
  const request = port.postedMessages.at(-1)
  act(() =>
    port.onMessage.trigger({
      answer: 'New answer',
      done: true,
      session: {
        ...request.session,
        conversationRecords: [
          ...request.session.conversationRecords,
          { question: 'New question', answer: 'New answer' },
        ],
      },
      requestGenerationId: request.requestGenerationId,
    }),
  )
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Completion did not restore readiness')
  assert.deepEqual((await retry()).conversationRecords.at(-1), {
    question: 'New question',
    answer: 'New answer',
  })
})

test('an old safe notice cannot clear a newer submitted continuation', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('Q2')
  const port = state.ports[0]
  const oldGeneration = port.postedMessages.at(-1).requestGenerationId
  const revision = JSON.stringify(['c-old', 'r-old', 'rc-old', null])
  const notice = { geminiWebContinuationRevision: revision }
  act(() =>
    port.onMessage.trigger({
      ...notice,
      requestGenerationId: oldGeneration,
      geminiWebContinuationSubmitted: true,
    }),
  )
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => port.onMessage.trigger({ done: true }))
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
  act(() =>
    port.onMessage.trigger({
      ...notice,
      requestGenerationId: oldGeneration,
      geminiWebContinuationSafe: true,
    }),
  )
  await state.inputBoxProps.onSubmit('Q3')
  const newGeneration = port.postedMessages.at(-1).requestGenerationId
  assert.notEqual(newGeneration, oldGeneration)
  act(() => {
    port.onMessage.trigger({
      ...notice,
      requestGenerationId: newGeneration,
      geminiWebContinuationSubmitted: true,
    })
    port.onMessage.trigger({
      ...notice,
      requestGenerationId: oldGeneration,
      geminiWebContinuationSafe: true,
    })
  })
  act(() => render(null, container))
  assert.equal(latestSession.geminiWeb_conversationUnsafe, true)
})

test('auto-regeneration switches from Bing foreground to Gemini background transport', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  state.foreground = true
  state.config.autoRegenAfterSwitchModel = true
  state.config.customApiModes = [{ groupName: 'bardWebModelKeys', itemName: 'bardWebFree' }]
  mountCard(container, {
    session: {
      ...baseSession(),
      question: 'Q',
      conversationRecords: [{ question: 'Q', answer: 'A' }],
    },
  })
  await waitFor(() => container.querySelector('option[value="0"]'), 'Gemini mode did not render')
  const selector = container.querySelector('select')
  act(() => {
    selector.value = '0'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await waitFor(
    () =>
      state.ports[0].postedMessages.some(
        (msg) => msg.session?.apiMode?.groupName === 'bardWebModelKeys',
      ),
    'Gemini request did not use the runtime port',
  )
  assert.equal(state.generateAnswersCount, 0)
  await state.inputBoxProps.postMessage({ stop: true })
  assert.equal(state.ports[0].postedMessages.at(-1).stop, true)
})

test('Gemini results preserve a newer provider selection with or without Stop', async (t) => {
  for (const outcome of ['sent', 'failed', 'late Gemini completion', 'Gemini completion']) {
    const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
    const container = document.createElement('div')
    document.body.append(container)
    let latestSession
    mountCard(container, {
      session: geminiContinuationSession(),
      onUpdate: (_port, session) => {
        latestSession = session
      },
    })
    await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
    await state.inputBoxProps.onSubmit('Q2')
    const port = state.ports.at(-1)
    const first = port.postedMessages.at(-1)
    const revision = JSON.stringify(['c-old', 'r-old', 'rc-old', null])
    act(() =>
      port.onMessage.trigger({
        requestGenerationId: first.requestGenerationId,
        geminiWebContinuationRevision: revision,
        geminiWebContinuationSubmitted: true,
      }),
    )
    const stopped = outcome !== 'Gemini completion'
    if (stopped) {
      await state.inputBoxProps.postMessage({ stop: true })
      act(() => port.onMessage.trigger({ done: true }))
      await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
    }
    const selector = container.querySelector('select')
    act(() => {
      selector.value = '-1'
      selector.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await waitFor(() => latestSession?.modelName === 'customModel', 'Provider did not switch')
    if (outcome === 'late Gemini completion' || !stopped) {
      const { aiName } = latestSession
      act(() =>
        port.onMessage.trigger({
          requestGenerationId: first.requestGenerationId,
          geminiWebContinuationRevision: revision,
          answer: 'A2',
          done: true,
          session: {
            ...first.session,
            geminiWeb_conversationUnsafe: stopped,
            conversationRecords: [
              ...first.session.conversationRecords,
              { question: 'Q2', answer: 'A2' },
            ],
          },
        }),
      )
      await waitFor(() => latestSession.conversationRecords.at(-1)?.answer === 'A2', 'Lost answer')
      assert.equal(latestSession.modelName, 'customModel')
      assert.equal(latestSession.apiMode, null)
      assert.equal(latestSession.aiName, aiName)
      assert.equal(latestSession.geminiWeb_conversationUnsafe, stopped)
    }
    if (outcome === 'failed') {
      t.mock.method(port, 'postMessage', () => {
        throw new Error('Disconnected')
      })
    }
    await state.inputBoxProps.onSubmit('Q3')
    if (outcome !== 'failed') {
      const next = port.postedMessages.at(-1)
      assert.equal(next.session.modelName, 'customModel')
      act(() =>
        port.onMessage.trigger({
          requestGenerationId: next.requestGenerationId,
          answer: 'A3',
          done: true,
          session: {
            ...next.session,
            conversationRecords: [
              ...next.session.conversationRecords,
              { question: 'Q3', answer: 'A3' },
            ],
          },
        }),
      )
      await waitFor(
        () => state.inputBoxProps?.enabled === true,
        'Completion did not restore readiness',
      )
    }
    act(() => render(null, container))
    assert.equal(latestSession.geminiWeb_conversationUnsafe, stopped)
    container.remove()
  }
})

test('archive retry after a provider switch saves the changed provider selection', async (t) => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  const saves = []
  let opens = 0
  state.createSession = async (session) => {
    saves.push(structuredClone(session))
  }
  state.sendMessage = async (message) => {
    if (message.type === 'OPEN_URL' && ++opens === 1) throw new Error('Navigation failed')
  }
  const alert = t.mock.method(window, 'alert', () => {})
  t.mock.method(console, 'error', () => {})
  let latestSession
  mountCard(container, {
    session: geminiContinuationSession(),
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  const archive = container.querySelector('[title="Store to Independent Conversation Page"]')
  assert.ok(archive)
  act(() => archive.click())
  await waitFor(() => alert.mock.callCount() === 1, 'Navigation failure was not surfaced')
  const selector = container.querySelector('select')
  act(() => {
    selector.value = '-1'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await waitFor(() => latestSession?.modelName === 'customModel', 'Provider did not switch')
  act(() => archive.click())
  await waitFor(() => opens === 2, 'Updated archive did not open')
  assert.equal(saves.length, 2)
  assert.equal(saves[1].modelName, 'customModel')
  assert.notEqual(saves[0].sessionId, saves[1].sessionId)
})

test('a delayed background Stop cannot discard the new foreground retry', async () => {
  const { acknowledgePortStop, pushRecord } = await import('../../../src/services/apis/shared.mjs')
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.config.autoRegenAfterSwitchModel = true
  state.config.customApiModes = [{ groupName: 'bingWebModelKeys', itemName: 'bingFree4' }]
  const container = document.createElement('div')
  const pending = deferred()
  let foreground
  state.generateAnswers = async (port, question, session) => {
    foreground = { port, question, session }
    await pending.promise
  }
  mountCard(container, {
    session: { ...geminiContinuationSession(), geminiWeb_lastRecordIndex: 0 },
  })
  await waitFor(() => container.querySelector('option[value="0"]'), 'Bing did not render')
  await state.conversationItemProps.onRetry()
  const port = state.ports[0]
  await state.inputBoxProps.postMessage({ stop: true })
  const stop = port.postedMessages.at(-1)
  assert.ok(stop.stop)
  const selector = container.querySelector('select')
  act(() => {
    selector.value = '0'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  try {
    await waitFor(() => foreground, 'Bing did not start')
    act(() => acknowledgePortStop({ postMessage: (msg) => port.onMessage.trigger(msg) }, stop))
    assert.equal(state.inputBoxProps.enabled, false)
    pushRecord(foreground.session, foreground.question, 'Bing answer')
    act(() =>
      foreground.port.postMessage({
        answer: 'Bing answer',
        done: true,
        session: foreground.session,
      }),
    )
    assert.equal(state.conversationItemProps.content, 'Bing answer')
    assert.equal(state.inputBoxProps.enabled, true)
  } finally {
    pending.resolve()
  }
})

test('background disconnect does not interrupt a foreground retry', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  state.foreground = true
  const pending = deferred()
  let requestPort
  let submittedSession
  state.generateAnswers = async (port, _question, session) => {
    state.generateAnswersCount += 1
    requestPort = port
    submittedSession = session
    await pending.promise
  }
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  mountCard(container, {
    session: {
      ...baseSession(),
      question: 'Q',
      conversationRecords: [{ question: 'Q', answer: 'Old answer' }],
    },
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(() => state.conversationItemProps?.onRetry, 'Retry did not render')
  let retry
  act(() => {
    retry = state.conversationItemProps.onRetry()
  })
  try {
    await waitFor(() => Boolean(requestPort), 'Foreground retry did not start')
    await waitFor(
      () => state.inputBoxProps?.enabled === false,
      'Retry did not enter generating state',
    )
    assert.deepEqual(submittedSession.conversationRecords, [])
    assert.deepEqual(latestSession.conversationRecords, [{ question: 'Q', answer: 'Old answer' }])
    act(() => state.ports[0].emitRemoteDisconnect())
    await waitFor(() => state.ports.length === 2, 'Background port did not reconnect')
    assert.equal(state.inputBoxProps.enabled, false)
    assert.deepEqual(latestSession.conversationRecords, [{ question: 'Q', answer: 'Old answer' }])
    act(() => requestPort.postMessage({ done: true }))
    await waitFor(
      () => state.inputBoxProps?.enabled === true,
      'Foreground completion did not restore readiness',
    )
    await waitFor(
      () => latestSession?.conversationRecords[0]?.answer === 'Old answer',
      'Interrupted foreground retry did not restore the answer',
    )
    assert.deepEqual(latestSession.conversationRecords, [{ question: 'Q', answer: 'Old answer' }])
  } finally {
    pending.resolve()
    await retry
  }
})

test('a superseded submission remains guarded when its outcome is lost on disconnect', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  const session = geminiContinuationSession()
  session.geminiWeb_conversation.turnIndex = 1
  mountCard(container, {
    session,
    onUpdate: (_port, nextSession) => {
      latestSession = nextSession
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('Q2')
  const port = state.ports[0]
  const generation = port.postedMessages.at(-1).requestGenerationId
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => port.onMessage.trigger({ done: true }))
  await waitFor(() => state.inputBoxProps?.enabled === true, 'Stop did not restore readiness')
  await state.inputBoxProps.onSubmit('Q3')
  const replacement = port.postedMessages.at(-1)
  assert.equal(replacement.session?.question, 'Q3')
  assert.notEqual(replacement.requestGenerationId, generation)
  act(() =>
    port.onMessage.trigger({
      requestGenerationId: generation,
      geminiWebContinuationSubmitted: true,
      geminiWebContinuationRevision: JSON.stringify(['c-old', 'r-old', 'rc-old', 1]),
    }),
  )
  act(() => port.emitRemoteDisconnect())
  await waitFor(
    () => latestSession?.geminiWeb_conversationUnsafe === true,
    'Disconnect lost the late submission marker',
  )
  assert.deepEqual(latestSession.conversationRecords, [{ question: 'Q1', answer: 'A1' }])
})

test('ordinary background Stop preserves queued answer text until a replacement starts', async () => {
  const state = globalThis.__CONVERSATION_LIFECYCLE_TEST__
  const container = document.createElement('div')
  document.body.append(container)
  let latestSession
  mountCard(container, {
    onUpdate: (_port, session) => {
      latestSession = session
    },
  })
  await waitFor(() => state.inputBoxProps?.onSubmit, 'InputBox did not render')
  await state.inputBoxProps.onSubmit('Q1')
  const port = state.ports[0]
  const requestGenerationId = port.postedMessages.at(-1).requestGenerationId
  act(() => port.onMessage.trigger({ answer: 'A', requestGenerationId }))
  await state.inputBoxProps.postMessage({ stop: true })
  act(() => {
    port.onMessage.trigger({ answer: 'AB', requestGenerationId })
    port.onMessage.trigger({ done: true })
  })
  await waitFor(
    () => latestSession?.conversationRecords.at(-1)?.answer === 'AB',
    'Stop lost queued answer text',
  )
  await state.inputBoxProps.onSubmit('Q2')
  act(() => port.onMessage.trigger({ answer: 'stale', done: true, requestGenerationId }))
  assert.deepEqual(latestSession.conversationRecords, [{ question: 'Q1', answer: 'AB' }])
})
