import Browser from 'webextension-polyfill'
import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  VIDEO_SUMMARY_PANEL_PORT_NAME,
  VIDEO_SUMMARY_PANEL_VIEW_STATE_TYPE,
} from '../../video-summary/side-panel-contract.mjs'

/**
 * Side-panel video-summary binding.
 *
 * The panel owns no task state. It connects a long-lived port to the content
 * script of the active tab in its own browser window and forwards user intents
 * as `{ type: 'ACTION', generation, action, value }` messages. Every state change
 * arrives as `{ type: 'VIEW_STATE', generation, view }`; the panel echoes the
 * latest `generation` so the content script can reject stale intents.
 *
 * Nothing here starts a summary or transcription: the panel only subscribes and
 * relays explicit user actions.
 */
export function createVideoSummaryPanelController({
  tabs = Browser.tabs,
  connectTab,
  onStateChange = () => {},
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  const connect =
    connectTab ||
    ((tabId) => tabs.connect(tabId, { name: VIDEO_SUMMARY_PANEL_PORT_NAME, frameId: 0 }))

  let active = false
  let disposed = false
  let tabId = null
  let port = null
  let portEpoch = 0
  let subscriptionRetryTimer = null
  let subscriptionRetryDelay = 1000
  let generation = 0
  let view = null
  let connection = 'idle' // idle | connecting | connected | disconnected

  function emit() {
    if (disposed) return
    onStateChange({
      tabId,
      connection,
      view,
      generation,
    })
  }

  function releasePort() {
    clearSubscriptionRetry()
    if (!port) return
    const stale = port
    port = null
    try {
      stale.onMessage.removeListener(handleMessage)
      stale.onDisconnect.removeListener(handleDisconnect)
      stale.disconnect()
    } catch {
      /* empty */
    }
  }

  function clearSubscriptionRetry() {
    if (subscriptionRetryTimer !== null) clearTimeoutFn(subscriptionRetryTimer)
    subscriptionRetryTimer = null
  }

  function scheduleSubscriptionRetry() {
    clearSubscriptionRetry()
    subscriptionRetryTimer = setTimeoutFn(() => {
      subscriptionRetryTimer = null
      if (disposed || !active || connection !== 'connecting') return
      subscriptionRetryDelay = Math.min(subscriptionRetryDelay * 2, 4000)
      reconnect()
    }, subscriptionRetryDelay)
  }

  function handleMessage(message) {
    if (disposed || !port) return
    if (message?.type !== VIDEO_SUMMARY_PANEL_VIEW_STATE_TYPE) return
    clearSubscriptionRetry()
    subscriptionRetryDelay = 1000
    if (!message.view) {
      // The page is not a supported video document (or stopped being one).
      view = null
      generation = Number.isSafeInteger(message.generation) ? message.generation : generation
      connection = 'connected'
      emit()
      return
    }
    view = message.view
    generation = Number.isSafeInteger(message.generation) ? message.generation : generation
    connection = 'connected'
    emit()
  }

  function handleDisconnect() {
    if (disposed || !port) return
    const reconnectPendingSubscription = active && connection === 'connecting'
    // Only the current port may flip the connection state; a stale port's
    // disconnect event (fired after we already reconnected) is ignored.
    const stale = port
    port = null
    try {
      stale.onMessage.removeListener(handleMessage)
      stale.onDisconnect.removeListener(handleDisconnect)
    } catch {
      /* empty */
    }
    connection = 'disconnected'
    emit()
    // During an in-place navigation, the previous video host can dispose after
    // the panel has already opened its replacement port. Reconnect while this
    // tab is still active so the new host receives a fresh SUBSCRIBE.
    if (reconnectPendingSubscription && Number.isSafeInteger(tabId)) reconnect()
  }

  function sendAction(action, value) {
    if (!port || connection !== 'connected') return false
    const message = { type: 'ACTION', generation, action }
    if (value !== undefined) message.value = value
    try {
      port.postMessage(message)
      return true
    } catch {
      return false
    }
  }

  async function bindToTab(nextTabId) {
    if (disposed) return
    if (nextTabId === tabId && (port || connection === 'connecting')) return
    tabId = nextTabId
    releasePort()
    view = null
    generation = 0
    if (!Number.isSafeInteger(tabId)) {
      connection = 'idle'
      emit()
      return
    }
    connection = 'connecting'
    emit()
    const epoch = ++portEpoch
    let nextPort
    try {
      nextPort = connect(tabId)
    } catch {
      if (epoch !== portEpoch || disposed) return
      connection = 'disconnected'
      emit()
      return
    }
    if (epoch !== portEpoch || disposed) {
      try {
        nextPort.disconnect()
      } catch {
        /* empty */
      }
      return
    }
    port = nextPort
    port.onMessage.addListener(handleMessage)
    port.onDisconnect.addListener(handleDisconnect)
    try {
      port.postMessage({ type: 'SUBSCRIBE' })
    } catch {
      releasePort()
      connection = 'disconnected'
      emit()
      return
    }
    // During SPA navigation Chrome can keep a port open even though its early
    // SUBSCRIBE was sent between the old host's disposal and the new host's
    // listener registration. No VIEW_STATE or disconnect will arrive in that
    // case, so a later subscription must use a fresh port.
    scheduleSubscriptionRetry()
  }

  function reconnect() {
    if (disposed || !Number.isSafeInteger(tabId)) return
    const current = tabId
    tabId = null
    void bindToTab(current)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    active = false
    releasePort()
  }

  return {
    /** Subscribes to the active tab in this window. Idempotent. */
    async start() {
      if (disposed) return
      active = true
      if (Number.isSafeInteger(tabId)) return
      let list = []
      try {
        list = await tabs.query({ active: true, currentWindow: true })
      } catch {
        list = []
      }
      if (!active || disposed || Number.isSafeInteger(tabId)) return
      const nextTabId = list?.[0]?.id
      await bindToTab(Number.isSafeInteger(nextTabId) ? nextTabId : null)
    },
    /** Re-binds after the active tab changed. Clears previously displayed data. */
    async activateTab(nextTabId) {
      if (disposed) return
      active = true
      await bindToTab(Number.isSafeInteger(nextTabId) ? nextTabId : null)
    },
    /** Re-subscribes to the same tab (e.g. after it navigated or reloaded). */
    reconnect,
    getSnapshot() {
      return { tabId, connection, view, generation }
    },
    sendAction,
    dispose,
  }
}

/**
 * Installs the browser event wiring the panel needs:
 * - active tab changes in this window
 * - tab URL / status updates (navigation, reload) for the bound tab
 * - window focus changes (the panel is per window, but the active tab can change
 *   when the user switches windows)
 *
 * Returns a cleanup function.
 */
export function observeActiveTab({ tabs = Browser.tabs, onActivated, onUpdated, onRemoved } = {}) {
  const listeners = []
  const add = (event, listener) => {
    if (!event?.addListener) return
    event.addListener(listener)
    listeners.push(() => event.removeListener(listener))
  }
  add(tabs.onActivated, (info) => onActivated?.(info))
  add(tabs.onUpdated, (tabId, changeInfo, tab) => onUpdated?.(tabId, changeInfo, tab))
  add(tabs.onRemoved, (tabId) => onRemoved?.(tabId))
  return () => {
    for (const remove of listeners.reverse()) remove()
  }
}

/**
 * Handles the queued/live handoff from the content script's launcher button.
 *
 * The background queues one request per window. On cold start the panel pulls it
 * with `{ windowId }`; while open it receives live `{ id, tabId, windowId }`
 * messages and acknowledges them with `{ windowId, id }` so the queue is drained.
 */
export function createVideoSummaryRequestHandler({
  runtime = Browser.runtime,
  windows = Browser.windows,
  onActivate,
} = {}) {
  const handled = new Set()
  let windowId = null
  let resolvingWindow = null

  /** Resolves the owning panel window once; `null` when the API is unavailable. */
  function resolveWindow() {
    if (windowId !== null) return Promise.resolve(windowId)
    if (resolvingWindow) return resolvingWindow
    resolvingWindow = Promise.resolve()
      .then(() => windows.getCurrent())
      .then(
        (current) => {
          windowId = Number.isSafeInteger(current?.id) ? current.id : null
          return windowId
        },
        () => null,
      )
      .then((resolved) => {
        resolvingWindow = null
        return resolved
      })
    return resolvingWindow
  }

  /** A request is relevant only when it targets this panel's window. */
  function isRelevant(request) {
    if (!request || typeof request !== 'object') return false
    if (!request.id) return false
    if (!Number.isSafeInteger(windowId)) return false
    return request.windowId === windowId
  }

  async function consume(payload) {
    try {
      return await runtime.sendMessage({
        type: CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
        data: payload,
      })
    } catch {
      return null
    }
  }

  function activate(request) {
    if (!request || handled.has(request.id)) return
    handled.add(request.id)
    onActivate?.(request)
  }

  return {
    /** Call once on mount, after the live listener is installed. */
    async consumeQueued() {
      const id = await resolveWindow()
      if (!Number.isSafeInteger(id)) return
      // The background returns the queued request for this window, or null.
      const request = await consume({ windowId: id })
      if (isRelevant(request)) activate(request)
    },
    /**
     * Live request from the background while the panel is already open. The
     * background only sends it when it is still the latest for this window, but
     * the consume round-trip is authoritative: it returns the request only when
     * it is still queued, which also dedupes against a cold-start consume.
     */
    async handleLive(request) {
      const id = await resolveWindow()
      if (!Number.isSafeInteger(id)) return
      if (!isRelevant(request)) return
      if (handled.has(request.id)) return
      const queued = await consume({ windowId: id, id: request.id })
      // A null answer means a newer request replaced it (or it was already
      // consumed): never flip the view for a stale request.
      activate(queued || null)
    },
    getWindowId() {
      return windowId
    },
  }
}
