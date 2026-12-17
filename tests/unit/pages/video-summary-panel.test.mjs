import assert from 'node:assert'
import { test } from 'node:test'

import {
  createVideoSummaryPanelController,
  createVideoSummaryRequestHandler,
  observeActiveTab,
} from '../../../src/pages/IndependentPanel/video-summary-panel.mjs'
import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  VIDEO_SUMMARY_PANEL_PORT_NAME,
} from '../../../src/video-summary/side-panel-contract.mjs'

const createEvent = () => {
  const listeners = new Set()
  return {
    addListener: (listener) => listeners.add(listener),
    removeListener: (listener) => listeners.delete(listener),
    trigger: (...args) => {
      for (const listener of Array.from(listeners)) listener(...args)
    },
    size: () => listeners.size,
  }
}

function createPort() {
  const sent = []
  return {
    sent,
    onMessage: createEvent(),
    onDisconnect: createEvent(),
    postMessage: (message) => sent.push(message),
    disconnect() {
      this.onDisconnect.trigger()
    },
  }
}

function createTabs(ports = new Map()) {
  const connected = []
  return {
    connected,
    onActivated: createEvent(),
    onUpdated: createEvent(),
    onRemoved: createEvent(),
    async query() {
      return [{ id: 7 }]
    },
    connect(tabId, options) {
      connected.push({ tabId, options })
      // Chrome returns a fresh Port per connect(), like here.
      const port = createPort()
      ports.set(tabId, port)
      return port
    },
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('start connects to the active tab, subscribes first, and publishes view state', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const states = []
  const controller = createVideoSummaryPanelController({
    tabs,
    onStateChange: (state) => states.push(state),
  })

  await controller.start()
  assert.deepEqual(tabs.connected, [
    { tabId: 7, options: { name: VIDEO_SUMMARY_PANEL_PORT_NAME, frameId: 0 } },
  ])
  const port = ports.get(7)
  // The listener is installed before SUBSCRIBE so the first VIEW_STATE is never missed.
  assert.equal(port.onMessage.size(), 1)
  assert.deepEqual(port.sent, [{ type: 'SUBSCRIBE' }])
  assert.equal(controller.getSnapshot().connection, 'connecting')

  port.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 3,
    view: { platform: 'youtube', videoTitle: 'Title', loading: false },
  })
  assert.equal(controller.getSnapshot().connection, 'connected')
  assert.equal(controller.getSnapshot().generation, 3)
  assert.equal(controller.getSnapshot().view.videoTitle, 'Title')
  assert.equal(states.at(-1).connection, 'connected')
})

test('actions echo the latest generation and are refused while disconnected', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const controller = createVideoSummaryPanelController({ tabs })
  await controller.start()
  const port = ports.get(7)

  assert.equal(controller.sendAction('choose-source', 'asr'), false, 'not connected yet')

  port.onMessage.trigger({ type: 'VIEW_STATE', generation: 5, view: { platform: 'youtube' } })
  assert.equal(controller.sendAction('choose-source', 'native-subtitle'), true)
  assert.equal(controller.sendAction('seek', 1200), true)
  assert.equal(controller.sendAction('cancel-task'), true)
  assert.deepEqual(port.sent.slice(1), [
    { type: 'ACTION', generation: 5, action: 'choose-source', value: 'native-subtitle' },
    { type: 'ACTION', generation: 5, action: 'seek', value: 1200 },
    { type: 'ACTION', generation: 5, action: 'cancel-task' },
  ])

  port.onDisconnect.trigger()
  assert.equal(controller.getSnapshot().connection, 'disconnected')
  assert.equal(controller.sendAction('cancel-task'), false)
})

test('a null view marks a connected but unsupported page', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const controller = createVideoSummaryPanelController({ tabs })
  await controller.start()
  ports.get(7).onMessage.trigger({ type: 'VIEW_STATE', generation: 1, view: null })
  assert.equal(controller.getSnapshot().connection, 'connected')
  assert.equal(controller.getSnapshot().view, null)
})

test('activateTab clears displayed data and ignores stale ports', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const controller = createVideoSummaryPanelController({ tabs })
  await controller.start()
  const first = ports.get(7)
  first.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 2,
    view: { platform: 'youtube', videoTitle: 'First' },
  })

  await controller.activateTab(9)
  assert.equal(controller.getSnapshot().view, null, 'tab change clears displayed data')
  assert.equal(controller.getSnapshot().generation, 0)
  assert.equal(controller.getSnapshot().connection, 'connecting')

  // A late packet from the previous tab's port must not resurrect its data.
  first.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 2,
    view: { platform: 'youtube', videoTitle: 'Stale' },
  })
  assert.equal(controller.getSnapshot().view, null)

  const second = ports.get(9)
  second.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 1,
    view: { platform: 'bilibili', videoTitle: 'Second' },
  })
  assert.equal(controller.getSnapshot().view.videoTitle, 'Second')
  assert.equal(controller.sendAction('archive'), true)
  assert.deepEqual(second.sent.at(-1), { type: 'ACTION', generation: 1, action: 'archive' })
})

test('reconnect re-subscribes to the same tab and dispose releases the port', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const controller = createVideoSummaryPanelController({ tabs })
  await controller.start()
  const first = ports.get(7)
  first.onMessage.trigger({ type: 'VIEW_STATE', generation: 1, view: { platform: 'youtube' } })

  controller.reconnect()
  await flush()
  const second = ports.get(7)
  assert.notEqual(second, first)
  assert.equal(first.onMessage.size(), 0, 'stale port listeners are removed')
  assert.deepEqual(second.sent, [{ type: 'SUBSCRIBE' }])

  controller.dispose()
  assert.equal(second.onMessage.size(), 0)
  assert.equal(controller.sendAction('archive'), false)
})

test('an active tab reconnects after the previous video host closes its replacement port', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const controller = createVideoSummaryPanelController({ tabs })
  await controller.start()
  const first = ports.get(7)
  first.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 1,
    view: { platform: 'bilibili', videoTitle: 'First' },
  })

  // tabs.onUpdated can reconnect before the content adapter replaces its host.
  // The old host then disposes this new port instead of its original port.
  controller.reconnect()
  await flush()
  const replacement = ports.get(7)
  replacement.onDisconnect.trigger()
  await flush()

  const reconnected = ports.get(7)
  assert.notEqual(reconnected, replacement)
  assert.equal(tabs.connected.length, 3)
  assert.deepEqual(reconnected.sent, [{ type: 'SUBSCRIBE' }])
  assert.equal(controller.getSnapshot().connection, 'connecting')

  reconnected.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 1,
    view: { platform: 'bilibili', videoTitle: 'Next video' },
  })
  assert.equal(controller.getSnapshot().connection, 'connected')
  assert.equal(controller.getSnapshot().view.videoTitle, 'Next video')
  controller.dispose()
})

test('a silent subscription is retried after the new video host has mounted', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const timers = []
  let nextTimerId = 0
  const controller = createVideoSummaryPanelController({
    tabs,
    setTimeoutFn: (callback, delay) => {
      const timer = { id: ++nextTimerId, callback, delay, cleared: false }
      timers.push(timer)
      return timer.id
    },
    clearTimeoutFn: (id) => {
      const timer = timers.find((candidate) => candidate.id === id)
      if (timer) timer.cleared = true
    },
  })
  await controller.start()
  const first = ports.get(7)
  first.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 1,
    view: { platform: 'bilibili', videoTitle: 'First' },
  })

  controller.reconnect()
  await flush()
  const silentPort = ports.get(7)
  const retryTimer = timers.at(-1)
  assert.equal(retryTimer.delay, 1000)
  assert.equal(retryTimer.cleared, false)

  // The browser leaves this early SPA-navigation port open, but no host ever
  // receives its SUBSCRIBE. A later retry must not reuse this silent port.
  retryTimer.callback()
  await flush()
  const reconnected = ports.get(7)
  assert.notEqual(reconnected, silentPort)
  assert.equal(tabs.connected.length, 3)
  assert.deepEqual(reconnected.sent, [{ type: 'SUBSCRIBE' }])

  reconnected.onMessage.trigger({
    type: 'VIEW_STATE',
    generation: 1,
    view: { platform: 'bilibili', videoTitle: 'Next video' },
  })
  assert.equal(controller.getSnapshot().connection, 'connected')
  assert.equal(controller.getSnapshot().view.videoTitle, 'Next video')
  assert.equal(timers.at(-1).cleared, true)
  controller.dispose()
})

test('subscription retries stop at an unsupported page and while disposed', async () => {
  const ports = new Map()
  const tabs = createTabs(ports)
  const timers = new Map()
  let nextTimerId = 0
  const controller = createVideoSummaryPanelController({
    tabs,
    setTimeoutFn: (callback) => {
      timers.set(++nextTimerId, callback)
      return nextTimerId
    },
    clearTimeoutFn: (id) => timers.delete(id),
  })
  await controller.start()
  assert.equal(timers.size, 1)

  ports.get(7).onMessage.trigger({ type: 'VIEW_STATE', generation: 1, view: null })
  assert.equal(controller.getSnapshot().connection, 'connected')
  assert.equal(timers.size, 0)

  controller.reconnect()
  await flush()
  assert.equal(timers.size, 1)
  controller.dispose()
  assert.equal(timers.size, 0)
})

test('observeActiveTab wires activation, update and removal events', () => {
  const tabs = createTabs()
  const calls = []
  const stop = observeActiveTab({
    tabs,
    onActivated: (info) => calls.push(['activated', info.tabId]),
    onUpdated: (tabId, changeInfo) => calls.push(['updated', tabId, changeInfo.status]),
    onRemoved: (tabId) => calls.push(['removed', tabId]),
  })
  tabs.onActivated.trigger({ tabId: 4, windowId: 1 })
  tabs.onUpdated.trigger(4, { status: 'complete' })
  tabs.onRemoved.trigger(4)
  assert.deepEqual(calls, [
    ['activated', 4],
    ['updated', 4, 'complete'],
    ['removed', 4],
  ])
  stop()
  assert.equal(tabs.onActivated.size(), 0)
  assert.equal(tabs.onUpdated.size(), 0)
  assert.equal(tabs.onRemoved.size(), 0)
})

function createRequestHarness({ windowId = 11, consumeResult } = {}) {
  const sent = []
  const runtime = {
    async sendMessage(message) {
      sent.push(message)
      return typeof consumeResult === 'function' ? consumeResult(message) : consumeResult
    },
  }
  const windows = { getCurrent: async () => ({ id: windowId }) }
  const activated = []
  const handler = createVideoSummaryRequestHandler({
    runtime,
    windows,
    onActivate: (request) => activated.push(request),
  })
  return { handler, sent, activated }
}

test('cold start consumes the queued request for its own window only', async () => {
  const request = { id: 'req-1', tabId: 7, windowId: 11 }
  const { handler, sent, activated } = createRequestHarness({ consumeResult: request })

  await handler.consumeQueued()
  assert.deepEqual(sent, [
    { type: CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE, data: { windowId: 11 } },
  ])
  assert.deepEqual(activated, [request])
})

test('a queued request for another window is ignored', async () => {
  const request = { id: 'req-1', tabId: 7, windowId: 12 }
  const { handler, activated } = createRequestHarness({ consumeResult: request })
  await handler.consumeQueued()
  assert.deepEqual(activated, [], 'never flips the view for another window')
})

test('live requests are consumed before activating and deduped against cold start', async () => {
  const request = { id: 'req-1', tabId: 7, windowId: 11 }
  // Model the background queue: a consume takes the request, so a second one
  // returns null (the live copy of an already-consumed request is stale).
  let queued = request
  const { handler, sent, activated } = createRequestHarness({
    consumeResult: () => {
      const taken = queued
      queued = null
      return taken
    },
  })

  await handler.consumeQueued()
  await handler.handleLive(request)
  assert.deepEqual(activated, [request], 'the same request activates once')
  // The already-handled id short-circuits before any consume round-trip.
  assert.equal(sent.length, 1)
})

test('a live request activates when the panel was already open (no cold start)', async () => {
  const request = { id: 'req-live', tabId: 7, windowId: 11 }
  const { handler, sent, activated } = createRequestHarness({ consumeResult: request })
  await handler.handleLive(request)
  assert.deepEqual(activated, [request])
  // The live path acknowledges with { windowId, id } so the background drops it.
  assert.deepEqual(sent, [
    {
      type: CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
      data: { windowId: 11, id: 'req-live' },
    },
  ])
})

test('a live request the background no longer holds does not activate', async () => {
  const request = { id: 'req-stale', tabId: 7, windowId: 11 }
  const { handler, activated } = createRequestHarness({ consumeResult: null })
  await handler.handleLive(request)
  assert.deepEqual(activated, [], 'consume returned null: a newer request won')
})

test('live requests from other windows are ignored before any consume', async () => {
  const { handler, sent, activated } = createRequestHarness()
  await handler.handleLive({ id: 'req-x', tabId: 7, windowId: 12 })
  assert.deepEqual(sent, [])
  assert.deepEqual(activated, [])
})

test('the window is resolved once and shared by cold and live paths', async () => {
  let calls = 0
  const runtime = { sendMessage: async () => null }
  const windows = {
    async getCurrent() {
      calls += 1
      return { id: 11 }
    },
  }
  const handler = createVideoSummaryRequestHandler({ runtime, windows })
  await handler.consumeQueued()
  await handler.handleLive({ id: 'req-1', windowId: 11 })
  assert.equal(calls, 1)
  assert.equal(handler.getWindowId(), 11)
})
