import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { after, before, beforeEach, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { VIDEO_SUMMARY_PANEL_PORT_NAME } from '../../../src/video-summary/side-panel-contract.mjs'
import { JSDOM } from 'jsdom'

register('./tests/setup/video-summary-host-loader-hooks.mjs', pathToFileURL(cwd() + '/').href)

let dom
let mountVideoSummaryHost
const originals = new Map()
const names = [
  'window',
  'document',
  'Node',
  'Event',
  'MouseEvent',
  'HTMLElement',
  'Blob',
  'FileReader',
]

const identity = (mediaId, platform = 'youtube') => ({ platform, videoId: mediaId, mediaId })
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function createPort() {
  const messages = []
  const messageListeners = new Set()
  const disconnectListeners = new Set()
  return {
    messages,
    messageListeners,
    disconnectListeners,
    onMessage: {
      addListener: (fn) => messageListeners.add(fn),
      removeListener: (fn) => messageListeners.delete(fn),
    },
    onDisconnect: {
      addListener: (fn) => disconnectListeners.add(fn),
      removeListener: (fn) => disconnectListeners.delete(fn),
    },
    postMessage: (message) => messages.push(message),
    emitMessage: (message) => {
      for (const listener of messageListeners) listener(message)
    },
    emitDisconnect: () => {
      for (const listener of disconnectListeners) listener()
    },
    disconnect() {},
  }
}

function createRuntime() {
  const state = {
    taskPorts: [],
    panelPorts: [],
    connectListeners: new Set(),
    sentMessages: [],
    panelConnectError: null,
  }
  const runtime = {
    id: 'ext-id',
    getURL: (path) => `chrome-extension://ext-id/${path}`,
    onConnect: {
      addListener: (fn) => state.connectListeners.add(fn),
      removeListener: (fn) => state.connectListeners.delete(fn),
    },
    sendMessage: async (message) => {
      state.sentMessages.push(message)
      if (state.nextSendError) {
        const error = state.nextSendError
        state.nextSendError = null
        throw error
      }
      const result = state.nextSendResult || { ok: true }
      state.nextSendResult = null
      return result
    },
  }
  const connect = ({ name }) => {
    if (name === 'video-summary') {
      const port = createPort()
      state.taskPorts.push(port)
      return port
    }
    throw new Error(`UNEXPECTED_PORT:${name}`)
  }
  return { runtime, connect, state }
}

/** Simulates the side panel connecting its tab port to this content script. */
function connectPanel(runtimeState, sender) {
  const port = createPort()
  port.name = VIDEO_SUMMARY_PANEL_PORT_NAME
  port.sender = sender
  runtimeState.panelPorts.push(port)
  for (const listener of runtimeState.connectListeners) listener(port)
  return port
}

function lastView(port) {
  const views = port.messages.filter((message) => message.type === 'VIEW_STATE')
  return views.at(-1) || null
}

let fixtureSequence = 0

function createFixture({
  pageIdentity = identity(`host-video-${(fixtureSequence += 1)}`),
  isPageCurrent = () => true,
  title = 'Title',
  snapshot,
  bridge: bridgeOverrides = {},
} = {}) {
  const { runtime, connect, state } = createRuntime()
  const target = document.createElement('div')
  document.body.append(target)
  const seeks = []
  const bridge = {
    getCurrentPageIdentity: () => pageIdentity,
    getSnapshot: async () =>
      snapshot || {
        pageIdentity,
        title,
        nativeSubtitleTracks: [
          {
            id: 'track-1',
            label: 'English',
            language: 'en',
            sourceKind: 'author',
            cues: [{ startMs: 0, endMs: 1000, text: 'hello' }],
          },
        ],
        mediaCandidates: [],
      },
    refreshSnapshot: async () => ({
      pageIdentity,
      nativeSubtitleTracks: [],
      mediaCandidates: [],
    }),
    seekTo: (startMs) => seeks.push(startMs),
    ...bridgeOverrides,
  }
  const host = mountVideoSummaryHost({
    platform: pageIdentity.platform,
    bridge,
    pageIdentity,
    pageGeneration: 9,
    isPageCurrent,
    targetElement: target,
    connect,
    runtime,
    sendMessage: (message) => runtime.sendMessage(message),
  })
  return { host, target, seeks, state, runtime, pageIdentity }
}

async function subscribe(
  fixture,
  sender = { id: 'ext-id', url: 'chrome-extension://ext-id/SidePanel.html' },
) {
  const panel = connectPanel(fixture.state, sender)
  panel.emitMessage({ type: 'SUBSCRIBE' })
  // Let lazy source discovery settle (it awaits config/language reads).
  for (let i = 0; i < 6; i += 1) await flush()
  return panel
}

async function startNative(fixture, panel) {
  const view = lastView(panel)
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'native-subtitle',
  })
  // startTask awaits source/settings/model reads before opening the task port.
  for (let i = 0; i < 6; i += 1) await flush()
  const taskPort = fixture.state.taskPorts.at(-1)
  return taskPort.messages.find((message) => message.type === 'START_TASK')
}

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://www.youtube.com/' })
  for (const name of names) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] })
  }
  globalThis.__VIDEO_SUMMARY_HOST_TEST__ = {
    savedFiles: [],
    sessions: [],
    markdownInputs: [],
  }
  ;({ mountVideoSummaryHost } = await import('../../../src/content-script/video-summary-host.mjs'))
})

beforeEach(() => {
  globalThis.__VIDEO_SUMMARY_HOST_TEST__.savedFiles.length = 0
  globalThis.__VIDEO_SUMMARY_HOST_TEST__.sessions.length = 0
  globalThis.__VIDEO_SUMMARY_HOST_TEST__.markdownInputs.length = 0
})

after(() => {
  dom.window.close()
  for (const name of names) {
    const descriptor = originals.get(name)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.__VIDEO_SUMMARY_HOST_TEST__
})

test('mount renders one accessible compact button and no video data in the page DOM', () => {
  const { host, target, state } = createFixture()
  const button = target.querySelector('button.video-summary-launcher')
  assert.ok(button, 'launcher button missing')
  assert.equal(button.type, 'button')
  assert.equal(button.textContent.trim().length > 0, true)
  // The native side panel is not a dialog, and the visible text already names
  // the button, so neither aria-haspopup nor a duplicate aria-label is set.
  assert.equal(button.hasAttribute('aria-haspopup'), false)
  assert.equal(button.hasAttribute('aria-label'), false)
  assert.equal(target.querySelectorAll('button').length, 1)
  assert.equal(target.querySelector('.video-summary-view'), null)
  assert.equal(target.textContent.includes('hello'), false)
  assert.equal(state.taskPorts.length, 0, 'no idle task port from button injection')
  assert.equal(host.isConnected(), true)
  host.dispose()
  assert.equal(target.querySelector('.video-summary-launcher'), null)
  assert.equal(state.connectListeners.size, 0, 'tab port listener released on dispose')
})

test('button click opens the side panel synchronously with the page identity', async () => {
  const { host, target, state, pageIdentity } = createFixture()
  const button = target.querySelector('button.video-summary-launcher')
  // The message must be sent synchronously inside the native click, before any await.
  button.click()
  assert.deepEqual(state.sentMessages, [
    { type: 'OPEN_SIDE_PANEL_VIDEO_SUMMARY', data: { pageIdentity } },
  ])
  await flush()
  assert.equal(target.querySelector('.video-summary-launcher__error'), null)
  host.dispose()
})

test('opening failure shows a localized error near the button and allows retry', async () => {
  const { host, target, state } = createFixture()
  const button = target.querySelector('button.video-summary-launcher')
  state.nextSendResult = { ok: false }
  button.click()
  await flush()
  await flush()
  const error = target.querySelector('.video-summary-launcher__error')
  assert.ok(error, 'failure message missing')
  assert.equal(error.getAttribute('role'), 'alert')
  assert.equal(error.textContent.trim().length > 0, true)

  state.nextSendResult = { ok: true }
  button.click()
  await flush()
  await flush()
  assert.equal(state.sentMessages.length, 2)
  assert.equal(target.querySelector('.video-summary-launcher__error'), null)
  host.dispose()
})

test('a rejected sendMessage also surfaces as a retryable failure', async () => {
  const { host, target, state } = createFixture()
  state.nextSendError = new Error('Could not establish connection')
  target.querySelector('button.video-summary-launcher').click()
  await flush()
  await flush()
  assert.ok(target.querySelector('.video-summary-launcher__error'))
  host.dispose()
})

test('source discovery is lazy: nothing loads until the panel subscribes', async () => {
  let snapshots = 0
  const fixture = createFixture({
    bridge: {
      getSnapshot: async () => {
        snapshots += 1
        return {
          pageIdentity: identity('host-video'),
          title: 'T',
          nativeSubtitleTracks: [],
          mediaCandidates: [],
        }
      },
    },
  })
  await flush()
  await flush()
  assert.equal(snapshots, 0, 'snapshot must not load at mount')
  await subscribe(fixture)
  assert.equal(snapshots, 1, 'first SUBSCRIBE triggers discovery')
  fixture.host.dispose()
})

test('SUBSCRIBE publishes loading then the settled view state without source or media data', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const views = panel.messages.filter((message) => message.type === 'VIEW_STATE')
  assert.equal(views[0].view.loading, true, 'first publish reports discovery in progress')
  const view = views.at(-1)
  assert.equal(view.view.loading, false)
  assert.equal(view.view.platform, 'youtube')
  assert.equal(view.view.videoTitle, 'Title')
  assert.deepEqual(
    view.view.subtitleTracks.map((track) => track.id),
    ['track-1'],
  )
  // Only the selected track carries cues, and only plain cue fields.
  assert.deepEqual(view.view.subtitleTracks[0].cues, [{ startMs: 0, endMs: 1000, text: 'hello' }])
  assert.equal(JSON.stringify(view).includes('mediaCandidates'), false)
  assert.equal('sourceSnapshot' in view.view, false)
  assert.equal(fixture.state.taskPorts.length, 0, 'subscribe alone does not open a task port')
  fixture.host.dispose()
})

test('untrusted panel senders are ignored and never receive state', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture, {
    id: 'other-ext',
    url: 'chrome-extension://other/SidePanel.html',
  })
  assert.equal(lastView(panel), null)
  const tabSender = await subscribe(fixture, {
    id: 'ext-id',
    url: 'chrome-extension://ext-id/SidePanel.html',
    tab: { id: 3 },
  })
  assert.equal(lastView(tabSender), null)
  fixture.host.dispose()
})

test('actions with a stale generation or from an unsubscribed panel are rejected', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const view = lastView(panel)
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation + 5,
    action: 'choose-source',
    value: 'native-subtitle',
  })
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 0, 'stale generation must not start a task')

  const stranger = connectPanel(fixture.state, {
    id: 'ext-id',
    url: 'chrome-extension://ext-id/SidePanel.html',
  })
  stranger.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'native-subtitle',
  })
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 0, 'unsubscribed port must not act')
  fixture.host.dispose()
})

test('ASR requires an explicit choose-source before confirm-asr and never auto-replays', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  let view = lastView(panel)
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 0, 'confirm-asr without choosing ASR is ignored')

  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'asr',
  })
  await flush()
  view = lastView(panel)
  assert.equal(view.view.asrConfirmationVisible, true)
  assert.equal(fixture.state.taskPorts.length, 0, 'choosing ASR must not start a billable task')

  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  await flush()
  await flush()
  const starts =
    fixture.state.taskPorts.at(-1)?.messages.filter((m) => m.type === 'START_TASK') || []
  assert.equal(starts.length, 1, 'confirm-asr starts exactly one task')
  assert.equal(starts[0].sourceChoice, 'asr')
  assert.equal(lastView(panel).view.asrConfirmationVisible, false)
  fixture.host.dispose()
})

test('cancel-asr-confirmation hides the confirmation without starting', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  let view = lastView(panel)
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'asr',
  })
  await flush()
  view = lastView(panel)
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'cancel-asr-confirmation',
  })
  await flush()
  view = lastView(panel)
  assert.equal(view.view.asrConfirmationVisible, false)
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 0)
  fixture.host.dispose()
})

test('native subtitle start sends the selected track and publishes running state', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  assert.equal(start.sourceChoice, 'native-subtitle')
  assert.equal(start.subtitleTrackId, 'track-1')
  assert.equal(lastView(panel).view.taskState.phase, 'starting')
  fixture.host.dispose()
})

test('seek is validated and forwarded to the page bridge', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const view = lastView(panel)
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'seek', value: 1500 })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'seek', value: -5 })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'seek', value: 'x' })
  await flush()
  assert.deepEqual(fixture.seeks, [1500])
  fixture.host.dispose()
})

test('a running-task port disconnect fails the task without disabling actions or auto-restarting', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  assert.equal(fixture.state.taskPorts.length, 0)
  const start = await startNative(fixture, panel)
  const firstPort = fixture.state.taskPorts[0]
  firstPort.emitDisconnect()
  await flush()
  const view = lastView(panel)
  assert.equal(view.view.taskState.phase, 'failed')
  assert.equal(view.view.taskState.errorMessage, 'VIDEO_SUMMARY_PORT_DISCONNECTED')
  // Reconnection is possible on the next explicit start, so actions stay enabled.
  assert.equal(view.view.sourceActionsDisabled, false)
  // Nothing is ever auto-replayed after the disconnect.
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 1)
  assert.equal(
    firstPort.messages.filter((message) => message.type === 'START_TASK').length,
    1,
    'no automatic start was sent',
  )
  void start
  fixture.host.dispose()
})

test('archive, downloads and chat handoff work from panel actions', async () => {
  const fixture = createFixture({ pageIdentity: identity('BV1test', 'bilibili') })
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  const taskPort = fixture.state.taskPorts.at(-1)
  const fence = {
    owner: { tabId: 7, documentId: 'doc-7', platform: 'bilibili', mediaId: 'BV1test' },
    taskId: start.taskId,
    generation: 1,
    attempt: 1,
  }
  taskPort.emitMessage({
    type: 'START_ACK',
    requestId: start.requestId,
    taskId: start.taskId,
    status: 'started',
    fence,
  })
  await flush()
  taskPort.emitMessage({
    type: 'TASK_EVENT',
    fence,
    event: {
      type: 'TASK_COMPLETED',
      checkpointAvailable: true,
      result: {
        status: 'complete',
        overview: 'done',
        keyMoments: [{ segmentId: 's1', startMs: 1234, point: 'Claim' }],
        transcriptSegments: [
          { id: 's1', startMs: 1234, endMs: 5678, speaker: 'Host', text: 'First line' },
        ],
      },
    },
  })
  await flush()
  let view = lastView(panel)
  assert.equal(view.view.taskState.phase, 'complete')
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'archive' })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'download-markdown' })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'download-transcript' })
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'ask-about-video' })
  await flush()
  await flush()
  const test = globalThis.__VIDEO_SUMMARY_HOST_TEST__
  assert.equal(test.sessions.length, 1)
  assert.equal(test.sessions[0].sessionName, 'Bilibili summary: Title')
  assert.equal(test.savedFiles.length, 2)
  const sent = fixture.state.sentMessages.findLast(
    (message) => message.type === 'OPEN_SIDE_PANEL_CHAT',
  )
  assert.equal(sent.type, 'OPEN_SIDE_PANEL_CHAT')
  assert.equal(sent.data.reuseOpenPanel, true)
  assert.deepEqual(sent.data.pageIdentity, identity('BV1test', 'bilibili'))
  assert.equal(sent.data.sessionName, 'Bilibili Q&A: Title')
  assert.match(sent.data.draft, /Claim/)
  assert.doesNotMatch(sent.data.draft, /First line/)
  fixture.host.dispose()
})

test('retarget keeps same-video workflow state and a different video never inherits results', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  const taskPort = fixture.state.taskPorts.at(-1)
  const fence = {
    owner: {
      tabId: 7,
      documentId: 'doc-7',
      platform: 'youtube',
      mediaId: fixture.pageIdentity.mediaId,
    },
    taskId: start.taskId,
    generation: 1,
    attempt: 1,
  }
  taskPort.emitMessage({
    type: 'START_ACK',
    requestId: start.requestId,
    taskId: start.taskId,
    status: 'started',
    fence,
  })
  await flush()
  taskPort.emitMessage({
    type: 'TASK_EVENT',
    fence,
    event: {
      type: 'TASK_COMPLETED',
      checkpointAvailable: true,
      result: { status: 'complete', overview: 'done' },
    },
  })
  await flush()
  assert.equal(lastView(panel).view.taskState.phase, 'complete')

  // Sidebar resize replaced the launcher's parent: same video, new target.
  const replacement = document.createElement('div')
  document.body.append(replacement)
  fixture.host.retarget(replacement)
  assert.equal(replacement.querySelector('button.video-summary-launcher') !== null, true)
  assert.equal(fixture.target.querySelector('button.video-summary-launcher'), null)
  assert.equal(lastView(panel).view.taskState.phase, 'complete', 'same-video state survives')
  assert.equal(fixture.state.taskPorts.length, 1, 'retarget does not reopen the task port')

  // A different video mounts a fresh host that starts idle.
  const other = createFixture({ pageIdentity: identity('other-video') })
  const otherPanel = await subscribe(other)
  assert.equal(lastView(otherPanel).view.taskState.phase, 'idle')
  assert.equal(lastView(otherPanel).view.taskState.result, null)
  fixture.host.dispose()
  other.host.dispose()
})

test('replacing the mount parent keeps the summary and subscription alive', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  const taskPort = fixture.state.taskPorts[0]
  const fence = {
    owner: {
      tabId: 7,
      documentId: 'doc-7',
      platform: 'youtube',
      mediaId: fixture.pageIdentity.mediaId,
    },
    taskId: start.taskId,
    generation: 1,
    attempt: 1,
  }
  taskPort.emitMessage({
    type: 'START_ACK',
    requestId: start.requestId,
    taskId: start.taskId,
    status: 'started',
    fence,
  })
  await flush()
  taskPort.emitMessage({
    type: 'TASK_EVENT',
    fence,
    event: {
      type: 'TASK_COMPLETED',
      checkpointAvailable: true,
      result: { status: 'complete', overview: 'kept across resize' },
    },
  })
  await flush()
  assert.equal(lastView(panel).view.taskState.phase, 'complete')

  // Real DOM semantics: the site replaces the launcher's parent element.
  const replacement = document.createElement('div')
  fixture.target.replaceWith(replacement)
  assert.equal(fixture.host.isConnected(), false, 'old button is detached')
  fixture.host.retarget(replacement)

  assert.equal(replacement.querySelector('button.video-summary-launcher') !== null, true)
  assert.equal(fixture.host.isConnected(), true)
  assert.equal(lastView(panel).view.taskState.result.overview, 'kept across resize')
  assert.equal(fixture.state.taskPorts.length, 1, 'retarget does not reopen the task port')
  assert.equal(fixture.state.connectListeners.size, 1, 'panel subscription stays registered')

  // The same panel port keeps receiving state after the retarget.
  panel.emitMessage({
    type: 'ACTION',
    generation: lastView(panel).generation,
    action: 'seek',
    value: 2000,
  })
  await flush()
  assert.deepEqual(fixture.seeks, [2000])
  fixture.host.dispose()
})

test('page generation blocks late snapshots and actions after disposal', async () => {
  let resolveSnapshot
  const pageIdentity = identity('stale-video')
  const fixture = createFixture({
    pageIdentity,
    bridge: {
      getSnapshot: () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve
        }),
    },
  })
  const panel = await subscribe(fixture)
  fixture.host.dispose()
  resolveSnapshot({ pageIdentity, title: 'late', nativeSubtitleTracks: [], mediaCandidates: [] })
  await flush()
  const view = lastView(panel)
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'native-subtitle',
  })
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 0)
  assert.equal(fixture.seeks.length, 0)
})

test('dispose releases the tab port listener and pending timers', async () => {
  const fixture = createFixture()
  await subscribe(fixture)
  assert.equal(fixture.state.connectListeners.size, 1)
  fixture.host.dispose()
  assert.equal(fixture.state.connectListeners.size, 0)
})

test('panel disconnect removes the exact registered listener and releases the subscription', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const messageListeners = panel.messageListeners
  const disconnectListeners = panel.disconnectListeners
  assert.equal(messageListeners.size, 1)
  assert.equal(disconnectListeners.size, 1)

  panel.emitDisconnect()
  assert.equal(messageListeners.size, 0, 'registered onPortMessage removed')
  assert.equal(disconnectListeners.size, 0, 'onDisconnect removed')

  // A disconnected panel no longer receives state and its actions are ignored.
  const before = panel.messages.length
  const stranger = connectPanel(fixture.state, {
    id: 'ext-id',
    url: 'chrome-extension://ext-id/SidePanel.html',
  })
  stranger.emitMessage({ type: 'ACTION', generation: 1, action: 'choose-source', value: 'asr' })
  await flush()
  assert.equal(panel.messages.length, before)
  assert.equal(fixture.state.taskPorts.length, 0)
  fixture.host.dispose()
})

test('START_TASK carries asrConfirmed only for an explicitly confirmed ASR start', async () => {
  // Native subtitles: never confirmed, so no paid media operation can be implied.
  const native = createFixture()
  const nativePanel = await subscribe(native)
  const nativeStart = await startNative(native, nativePanel)
  assert.equal(nativeStart.sourceChoice, 'native-subtitle')
  assert.equal(nativeStart.settingsSnapshot.asrConfirmed, false)
  native.host.dispose()

  // ASR: confirmed only after the explicit choose-source + confirm-asr sequence.
  const asr = createFixture()
  const asrPanel = await subscribe(asr)
  let view = lastView(asrPanel)
  asrPanel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'asr',
  })
  await flush()
  view = lastView(asrPanel)
  asrPanel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  for (let i = 0; i < 6; i += 1) await flush()
  const asrStart = asr.state.taskPorts
    .at(-1)
    .messages.find((message) => message.type === 'START_TASK')
  assert.equal(asrStart.sourceChoice, 'asr')
  assert.equal(asrStart.settingsSnapshot.asrConfirmed, true)
  assert.equal(asrStart.subtitleTrackId, undefined, 'ASR start carries no subtitle track')
  asr.host.dispose()
})

test('an idle task-port disconnect keeps completed output and the next explicit start reconnects', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  const taskPort = fixture.state.taskPorts[0]
  const fence = {
    owner: {
      tabId: 7,
      documentId: 'doc-7',
      platform: 'youtube',
      mediaId: fixture.pageIdentity.mediaId,
    },
    taskId: start.taskId,
    generation: 1,
    attempt: 1,
  }
  taskPort.emitMessage({
    type: 'START_ACK',
    requestId: start.requestId,
    taskId: start.taskId,
    status: 'started',
    fence,
  })
  await flush()
  taskPort.emitMessage({
    type: 'TASK_EVENT',
    fence,
    event: {
      type: 'TASK_COMPLETED',
      checkpointAvailable: true,
      result: { status: 'complete', overview: 'kept' },
    },
  })
  await flush()
  assert.equal(lastView(panel).view.taskState.result.overview, 'kept')

  // Background went idle and dropped the port. Output must survive and the
  // source actions must stay usable (no permanent disable).
  taskPort.emitDisconnect()
  await flush()
  let view = lastView(panel)
  assert.equal(view.view.taskState.phase, 'complete')
  assert.equal(view.view.taskState.result.overview, 'kept')
  assert.equal(view.view.sourceActionsDisabled, false)

  // Nothing starts automatically while disconnected.
  await flush()
  await flush()
  assert.equal(fixture.state.taskPorts.length, 1)

  // The next explicit start opens a fresh client on a new port.
  const next = await startNative(fixture, panel)
  assert.ok(next, 'explicit start after disconnect must send START_TASK')
  assert.equal(fixture.state.taskPorts.length, 2)
  fixture.host.dispose()
})

test('a running task rejects duplicate starts even after the pending action clears', async () => {
  const fixture = createFixture()
  const panel = await subscribe(fixture)
  const start = await startNative(fixture, panel)
  const taskPort = fixture.state.taskPorts[0]
  const fence = {
    owner: {
      tabId: 7,
      documentId: 'doc-7',
      platform: 'youtube',
      mediaId: fixture.pageIdentity.mediaId,
    },
    taskId: start.taskId,
    generation: 1,
    attempt: 1,
  }
  taskPort.emitMessage({
    type: 'START_ACK',
    requestId: start.requestId,
    taskId: start.taskId,
    status: 'started',
    fence,
  })
  await flush()
  // pendingAction has cleared; the task is live but not final. The latch must
  // hold in the `starting` phase and after TASK_STATUS moves it to `running`.
  let view = lastView(panel)
  assert.equal(view.view.taskState.phase, 'starting')
  assert.equal(view.view.sourceActionsDisabled, true)
  taskPort.emitMessage({
    type: 'TASK_EVENT',
    fence,
    event: { type: 'TASK_STATUS', stage: 'summarizing', checkpointAvailable: true },
  })
  await flush()
  view = lastView(panel)
  assert.equal(view.view.taskState.phase, 'running')
  assert.equal(view.view.sourceActionsDisabled, true)

  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'native-subtitle',
  })
  panel.emitMessage({
    type: 'ACTION',
    generation: view.generation,
    action: 'choose-source',
    value: 'asr',
  })
  await flush()
  await flush()
  view = lastView(panel)
  panel.emitMessage({ type: 'ACTION', generation: view.generation, action: 'confirm-asr' })
  await flush()
  await flush()

  assert.equal(
    taskPort.messages.filter((message) => message.type === 'START_TASK').length,
    1,
    'no duplicate start while the task is live',
  )
  assert.equal(fixture.state.taskPorts.length, 1)
  assert.equal(lastView(panel).view.asrConfirmationVisible, false)
  fixture.host.dispose()
})
