import Browser from 'webextension-polyfill'
import { v4 as uuidv4 } from 'uuid'
import { createSession, initDefaultSession } from '../services/local-session.mjs'
import { selectionToolPrompts } from '../content-script/selection-tools/prompts.mjs'
import { getPreferredLanguage } from '../config/language.mjs'
import { cropText } from '../utils/crop-text.mjs'
import { openUrl } from '../utils/open-url.mjs'

export const SIDE_PANEL_CHAT_REQUEST_TYPE = 'SIDE_PANEL_CHAT_REQUEST'
export const OPEN_SIDE_PANEL_CHAT_TYPE = 'OPEN_SIDE_PANEL_CHAT'
export const CONSUME_SIDE_PANEL_REQUEST_TYPE = 'CONSUME_SIDE_PANEL_REQUEST'
export const EXTRACT_PAGE_CONTENT_TYPE = 'EXTRACT_PAGE_CONTENT'
export const SIDE_PANEL_PRESENCE_PORT_NAME = 'side-panel-presence'
export const SIDE_PANEL_VISIBILITY_TYPE = 'SIDE_PANEL_VISIBILITY'
export const GET_SIDE_PANEL_VISIBILITY_TYPE = 'GET_SIDE_PANEL_VISIBILITY'

/**
 * Synchronously invokes chrome.sidePanel.open() so Chrome's user-gesture token
 * is preserved across extension boundaries. Never await before calling this.
 */
export function openSidePanelForTab(tab, { sidePanel = globalThis.chrome?.sidePanel } = {}) {
  if (!sidePanel || typeof sidePanel.open !== 'function') {
    return Promise.reject(new Error('chrome.sidePanel API is not available'))
  }
  const options = {}
  if (tab?.windowId != null) options.windowId = tab.windowId
  if (tab?.id != null) options.tabId = tab.id
  if (options.windowId == null && options.tabId == null) {
    return Promise.reject(new Error('chrome.sidePanel.open requires a tab with windowId or id'))
  }
  try {
    return Promise.resolve(sidePanel.open(options))
  } catch (error) {
    return Promise.reject(error)
  }
}

/**
 * Opens (or focuses) the standalone panel tab. Unlike the shared `openUrl`
 * helper, failures propagate so callers can report an unsuccessful launch.
 */
async function openStandalonePanelTab(url, tabs) {
  const matchingTabs = await tabs.query({ url, currentWindow: true })
  if (matchingTabs.length > 0) {
    await tabs.update(matchingTabs[0].id, { active: true })
  } else {
    await tabs.create({ url })
  }
}

export function createSidePanelChatController({
  sidePanel = globalThis.chrome?.sidePanel,
  tabs = Browser.tabs,
  runtime = Browser.runtime,
  createSessionImpl = createSession,
  initDefaultSessionImpl = initDefaultSession,
  selectionPrompts = selectionToolPrompts,
  getPreferredLanguageImpl = getPreferredLanguage,
  cropTextImpl = cropText,
  openUrlImpl = null,
  generateId = uuidv4,
  logger = console,
} = {}) {
  let pendingRequest = null

  /**
   * Returns and clears the pending request. `requestId` pins a specific request and
   * `windowId` pins a specific window; both are optional so the standalone panel tab
   * and the fallback flow, which have no window, keep working unchanged.
   */
  function consumePendingRequest(requestId, windowId) {
    if (!pendingRequest) return null
    if (requestId && pendingRequest.id !== requestId) return null
    // Only compare when both sides know their window: a request without a windowId
    // (e.g. opened without a tab) is intentionally window-agnostic.
    if (windowId !== undefined && pendingRequest.windowId !== undefined) {
      if (pendingRequest.windowId !== windowId) return null
    }
    const request = pendingRequest
    pendingRequest = null
    return request
  }

  async function resolveSummaryPrompt(tab) {
    let targetTab = tab
    if (targetTab?.id == null && typeof tabs?.query === 'function') {
      const activeTabs = await tabs.query({ active: true, currentWindow: true })
      targetTab = activeTabs?.[0]
    }
    if (targetTab?.id == null) return ''
    let extracted = ''
    try {
      const response = await tabs.sendMessage(targetTab.id, {
        type: EXTRACT_PAGE_CONTENT_TYPE,
      })
      extracted = typeof response?.content === 'string' ? response.content : ''
    } catch (error) {
      logger.warn('[background] Failed to extract page content for side panel summary:', error)
      return ''
    }
    if (!extracted) return ''
    const preferredLanguage = await getPreferredLanguageImpl()
    const rawPrompt =
      `Reply in ${preferredLanguage}.\n` +
      `You are an expert summarizer. Carefully analyze the following web page content and provide a concise summary focusing on the key points:\n` +
      extracted
    return await cropTextImpl(rawPrompt)
  }

  async function buildRequest({ tab, itemId, selectionText, prompt, draft, session, sessionName }) {
    if (session && typeof session === 'object') {
      const saved = await createSessionImpl(session)
      return {
        id: generateId(),
        sessionId: saved.session.sessionId,
        prompt: null,
      }
    }

    let resolvedPrompt = !draft && typeof prompt === 'string' ? prompt : ''
    if (!draft && !resolvedPrompt && itemId) {
      if (itemId === 'summarizePage') {
        resolvedPrompt = await resolveSummaryPrompt(tab)
      } else if (itemId in selectionPrompts) {
        resolvedPrompt = await selectionPrompts[itemId](selectionText || '')
      }
    }

    const baseSession = await initDefaultSessionImpl()
    if (sessionName) baseSession.sessionName = sessionName
    const saved = await createSessionImpl(baseSession)
    return {
      id: generateId(),
      sessionId: saved.session.sessionId,
      prompt: resolvedPrompt || null,
      ...(draft ? { draft } : {}),
    }
  }

  /**
   * Opens the browser Side Panel synchronously (preserving the user gesture),
   * prepares the session/prompt asynchronously, and delivers the request to
   * the Side Panel (either live via runtime messaging or via pending queue on boot).
   *
   * `focusOnly` requests carry no session or prompt. They are queued
   * synchronously (before `open()` settles) so a cold-boot panel can consume
   * them, and only ask the panel to show its Chat workspace.
   *
   * `reuseOpenPanel` is for callers that already have the panel open (e.g. a
   * sidebar action relayed through the content script). That relay can lose the
   * user gesture, so neither `chrome.sidePanel.open()` nor the standalone-tab
   * fallback is attempted; the request is just prepared and delivered in place.
   */
  function launchChat({
    tab,
    itemId = null,
    selectionText = '',
    prompt = null,
    draft = null,
    session = null,
    sessionName = null,
    focusOnly = false,
    reuseOpenPanel = false,
  } = {}) {
    const resolvedSidePanel = sidePanel ?? globalThis.chrome?.sidePanel
    const focusOnlyRequestId = focusOnly ? generateId() : null
    const openPromise = reuseOpenPanel
      ? Promise.resolve()
      : openSidePanelForTab(tab, { sidePanel: resolvedSidePanel })

    const fallbackOpenPromise = reuseOpenPanel
      ? openPromise
      : openPromise.catch((error) => {
          logger.warn(
            '[background] chrome.sidePanel.open failed, falling back to panel tab:',
            error,
          )
          const url = runtime.getURL('IndependentPanel.html?from=store')
          if (openUrlImpl) return openUrlImpl(url)
          // Focus-only launches report the fallback result, so they must observe
          // real tab errors instead of the shared helper's swallowed failure.
          return focusOnly ? openStandalonePanelTab(url, tabs) : openUrl(url)
        })

    const preparePromise = (async () => {
      const request = focusOnly
        ? { id: focusOnlyRequestId, focusOnly: true }
        : await buildRequest({
            tab,
            itemId,
            selectionText,
            prompt,
            draft,
            session,
            sessionName,
          })
      // Lets the panel ignore requests that belong to a different window.
      if (Number.isSafeInteger(tab?.windowId)) request.windowId = tab.windowId
      pendingRequest = request
      await fallbackOpenPromise
      try {
        if (typeof runtime?.sendMessage === 'function') {
          await runtime.sendMessage({
            type: SIDE_PANEL_CHAT_REQUEST_TYPE,
            data: request,
          })
        }
      } catch {
        // Side panel may still be booting and will call CONSUME_SIDE_PANEL_REQUEST on mount.
      }
      return request
    })().catch((error) => {
      logger.error('[background] Failed to launch side panel chat:', error)
      // A focus-only request that never reached a panel must not be consumed by
      // a later cold boot.
      if (pendingRequest?.id === focusOnlyRequestId) pendingRequest = null
      return null
    })

    return {
      openPromise,
      // Settles once the panel is open or the standalone-tab fallback opened.
      panelOpenPromise: fallbackOpenPromise,
      readyPromise: preparePromise,
    }
  }

  return {
    launchChat,
    consumePendingRequest,
    getPendingRequest: () => pendingRequest,
  }
}
