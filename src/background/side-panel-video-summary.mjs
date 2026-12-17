import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE,
  SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  isTrustedVideoSummaryPanelSender,
  isTrustedToolbarPopupSender,
} from '../video-summary/side-panel-contract.mjs'
import { parsePageIdentity } from '../video-summary/protocol.mjs'
import { openSidePanelForTab } from './side-panel-chat.mjs'

// Re-exported so the background entry point imports every side-panel message type
// from this module alongside the controller that handles them.
export {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE,
  SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
}

// A queued request only needs to survive until the panel finishes booting.
export const VIDEO_SUMMARY_SIDE_PANEL_REQUEST_TTL_MS = 60_000
// Upper bound on queued windows so a long-lived worker cannot grow without limit.
export const VIDEO_SUMMARY_SIDE_PANEL_MAX_QUEUED_WINDOWS = 16

const UNAUTHORIZED = 'VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED'
const INVALID = 'VIDEO_SUMMARY_SIDE_PANEL_INVALID'

function reject(code) {
  throw new Error(code)
}

function parseSenderUrl(value, code) {
  if (typeof value !== 'string') reject(code)
  try {
    return new URL(value)
  } catch {
    return reject(code)
  }
}

function isPlatformHost(hostname, platform) {
  const domain = platform === 'bilibili' ? 'bilibili.com' : 'youtube.com'
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

/**
 * A "normal video document" is the top-level page a user actually watches a video on.
 * Anything else (iframes, embeds, live streams, non-video pages) is not a valid source
 * for a summary handoff.
 */
function isNormalVideoDocument(senderUrl, platform) {
  if (senderUrl.protocol !== 'https:') return false
  if (!isPlatformHost(senderUrl.hostname, platform)) return false
  if (platform === 'bilibili') {
    return senderUrl.pathname.startsWith('/video/')
  }
  // YouTube normal watch page: /watch with an 11-character video id.
  return (
    senderUrl.pathname === '/watch' &&
    /^[A-Za-z0-9_-]{11}$/.test(senderUrl.searchParams.get('v') || '')
  )
}

/** Whether the current page URL carries exactly the video named by the page identity. */
function currentUrlMatchesIdentity(senderUrl, pageIdentity) {
  if (pageIdentity.platform === 'bilibili') {
    return senderUrl.pathname.startsWith(`/video/${pageIdentity.videoId}`)
  }
  return senderUrl.searchParams.get('v') === pageIdentity.videoId
}

/**
 * Authenticates the content-script sender of an open/summary request and derives the
 * target window/tab from browser-provided sender metadata only. The payload's
 * `pageIdentity` is validated but never used to choose the destination.
 *
 * Chrome can keep `sender.url` at the document's initial URL after a same-document
 * (SPA) navigation, e.g. YouTube home -> /watch. When the browser provides
 * `sender.tab.url`, that is the authoritative current location and must be a normal
 * video document matching the page identity. `sender.url` is still validated as a
 * same-origin top-frame page for the platform. When `tab.url` is absent, `sender.url`
 * is used as before.
 */
export function authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity }) {
  if (sender?.id !== runtime?.id) reject(UNAUTHORIZED)
  if (!Number.isSafeInteger(sender?.tab?.id)) reject(UNAUTHORIZED)
  if (sender?.frameId !== 0) reject(UNAUTHORIZED)
  if (!Number.isSafeInteger(sender?.tab?.windowId)) reject(UNAUTHORIZED)

  let parsedPageIdentity
  try {
    parsedPageIdentity = parsePageIdentity(pageIdentity)
  } catch {
    return reject(UNAUTHORIZED)
  }

  const documentUrl = parseSenderUrl(sender?.url ?? sender?.documentUrl, UNAUTHORIZED)
  if (
    documentUrl.protocol !== 'https:' ||
    !isPlatformHost(documentUrl.hostname, parsedPageIdentity.platform)
  ) {
    reject(UNAUTHORIZED)
  }

  const currentUrl = sender?.tab?.url ? parseSenderUrl(sender.tab.url, UNAUTHORIZED) : documentUrl
  if (
    !isNormalVideoDocument(currentUrl, parsedPageIdentity.platform) ||
    !currentUrlMatchesIdentity(currentUrl, parsedPageIdentity)
  ) {
    reject(UNAUTHORIZED)
  }

  return {
    tabId: sender.tab.id,
    windowId: sender.tab.windowId,
    pageIdentity: parsedPageIdentity,
  }
}

/**
 * Authenticates the side panel asking for its queued request. Delegates to the shared
 * contract check (same extension, not in a tab, exact SidePanel.html URL) and surfaces
 * a failure as the background's unauthorized error code.
 */
export function authenticateVideoSummaryPanelSender({ sender, runtime }) {
  if (!isTrustedVideoSummaryPanelSender(sender, runtime)) reject(UNAUTHORIZED)
  return true
}

function isWindowId(value) {
  return Number.isSafeInteger(value)
}

/**
 * Queue of pending handoffs, keyed by window. Only the latest request per window is
 * kept, and each entry expires so a panel that never boots cannot strand a request.
 *
 * Every operation is scoped to `(windowId, id)` so that a late failure of an older
 * request can never remove a newer request queued for the same window.
 */
export function createVideoSummarySidePanelQueue({
  now = () => Date.now(),
  ttlMs,
  maxQueuedWindows,
} = {}) {
  const lifetimeMs =
    Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : VIDEO_SUMMARY_SIDE_PANEL_REQUEST_TTL_MS
  const maxWindows =
    Number.isSafeInteger(maxQueuedWindows) && maxQueuedWindows > 0
      ? maxQueuedWindows
      : VIDEO_SUMMARY_SIDE_PANEL_MAX_QUEUED_WINDOWS
  const pending = new Map()

  function prune() {
    const time = now()
    for (const [windowId, entry] of pending) {
      if (time - entry.createdAt >= lifetimeMs) pending.delete(windowId)
    }
  }

  function set(request) {
    prune()
    if (!isWindowId(request?.windowId)) reject(INVALID)
    if (!pending.has(request.windowId) && pending.size >= maxWindows) {
      // Evict the oldest entry rather than refuse the newest request.
      let oldestWindowId = null
      let oldestCreatedAt = Infinity
      for (const [windowId, entry] of pending) {
        if (entry.createdAt < oldestCreatedAt) {
          oldestCreatedAt = entry.createdAt
          oldestWindowId = windowId
        }
      }
      pending.delete(oldestWindowId)
    }
    pending.set(request.windowId, request)
  }

  /** Removes and returns the request for `windowId`, but only if it is still the latest. */
  function take(windowId, id) {
    prune()
    if (!isWindowId(windowId)) return null
    const entry = pending.get(windowId)
    if (!entry) return null
    if (id !== undefined && entry.id !== id) return null
    pending.delete(windowId)
    return entry
  }

  /**
   * Whether `id` is still the latest queued request for `windowId`. Used to decide
   * whether a live delivery is still relevant after an async gap.
   */
  function isLatest(windowId, id) {
    prune()
    return isWindowId(windowId) && pending.get(windowId)?.id === id
  }

  /** Drops a request only when it is still the latest one for its window. */
  function drop(windowId, id) {
    if (!isLatest(windowId, id)) return false
    pending.delete(windowId)
    return true
  }

  return { set, take, isLatest, drop, size: () => (prune(), pending.size) }
}

/**
 * Owns the video-summary side-panel handoff.
 *
 * `open` must be called synchronously from the runtime message listener so Chrome's
 * user-gesture token is still valid for `chrome.sidePanel.open()`. The request is
 * queued before the open promise settles so a panel that boots quickly can already
 * consume it, and is dropped again if the open fails so nothing stale lingers.
 */
export function createVideoSummarySidePanelController({
  runtime,
  sidePanel = globalThis.chrome?.sidePanel,
  queue = createVideoSummarySidePanelQueue(),
  generateId = () => globalThis.crypto?.randomUUID?.() ?? `vs-${Date.now()}-${Math.random()}`,
  logger = console,
} = {}) {
  function logWarn(code) {
    if (typeof logger?.warn === 'function') logger.warn({ event: 'video-summary.side-panel', code })
  }

  /**
   * Opens the panel for the authenticated sender's window and queues the request.
   * Returns `{ openPromise }`; `openPromise` settles with `{ ok }` so the caller can
   * reply to the content script once the outcome is known. An unauthenticated sender
   * settles with `{ ok: false }` without touching the side panel.
   */
  function open({ sender, pageIdentity }) {
    let context
    try {
      context = authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity })
    } catch (error) {
      logWarn(error?.message || UNAUTHORIZED)
      return { openPromise: Promise.resolve({ ok: false }) }
    }

    return openRequest(context)
  }

  // This route only chooses the initial workspace. Video task commands still
  // belong to the current authenticated video host.
  function openToolbarWorkspace({ sender, tabId, windowId, workspace }) {
    if (
      !isTrustedToolbarPopupSender(sender, runtime) ||
      !Number.isSafeInteger(tabId) ||
      tabId < 0 ||
      !isWindowId(windowId) ||
      windowId < 0 ||
      !['chat', 'summary'].includes(workspace)
    )
      return { openPromise: Promise.resolve({ ok: false }) }

    return openRequest({ tabId, windowId, workspace })
  }

  function openRequest(context) {
    const request = { ...context, id: generateId() }

    // Queue first: the panel may boot and consume before `open` resolves.
    queue.set({ ...request, createdAt: Date.now() })

    let openPromise
    try {
      openPromise = openSidePanelForTab(
        { id: context.tabId, windowId: context.windowId },
        { sidePanel },
      )
    } catch (error) {
      queue.drop(context.windowId, request.id)
      logWarn(error?.message || 'VIDEO_SUMMARY_SIDE_PANEL_OPEN_FAILED')
      return { openPromise: Promise.resolve({ ok: false }) }
    }

    // `openSidePanelForTab` reports a missing API or a throwing `open()` as a
    // rejected promise, so the outcome is only known once it settles.
    const settled = openPromise.then(
      async () => {
        // Deliver live in case the panel is already open. A cold panel instead pulls
        // the request on boot via CONSUME; if that already happened, or a newer
        // request replaced this one, the live message would be stale and is skipped.
        if (queue.isLatest(context.windowId, request.id)) {
          try {
            await runtime.sendMessage({
              type: SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
              data: request,
            })
          } catch {
            // Panel is still booting; it will consume the queued request on mount.
          }
        }
        return { ok: true }
      },
      () => {
        // Scoped to this request so a newer request in the same window survives.
        queue.drop(context.windowId, request.id)
        logWarn('VIDEO_SUMMARY_SIDE_PANEL_OPEN_FAILED')
        return { ok: false }
      },
    )

    return { openPromise: settled }
  }

  /** Called by the panel on boot. Only the panel in the matching window may consume. */
  function consume({ sender, windowId, id }) {
    try {
      authenticateVideoSummaryPanelSender({ sender, runtime })
    } catch (error) {
      logWarn(error?.message || UNAUTHORIZED)
      return null
    }
    return queue.take(windowId, id)
  }

  return { open, openToolbarWorkspace, consume }
}
