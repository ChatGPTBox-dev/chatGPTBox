import Browser from 'webextension-polyfill'
import { createDiagnosticLogger } from '../utils/diagnostic-logger.mjs'
import { sanitizeVideoSummaryLogEntry } from '../video-summary/logging.mjs'
import {
  deleteConversation,
  generateAnswersWithChatgptWebApi,
  sendMessageFeedback,
} from '../services/apis/chatgpt-web'
import { generateAnswersWithBingWebApi } from '../services/apis/bing-web.mjs'
import { generateAnswersWithOpenAICompatibleApi } from '../services/apis/openai-api'
import { generateAnswersWithAzureOpenaiApi } from '../services/apis/azure-openai-api.mjs'
import { generateAnswersWithClaudeApi } from '../services/apis/claude-api.mjs'
import { generateAnswersWithWaylaidwandererApi } from '../services/apis/waylaidwanderer-api.mjs'
import {
  defaultConfig,
  getUserConfig,
  setUserConfig,
  isUsingChatgptWebModel,
  isUsingBingWebModel,
  isUsingGptCompletionApiModel,
  isUsingChatgptApiModel,
  isUsingCustomModel,
  isUsingOllamaApiModel,
  isUsingAzureOpenAiApiModel,
  isUsingClaudeApiModel,
  isUsingChatGLMApiModel,
  isUsingGithubThirdPartyApiModel,
  isUsingGeminiWebModel,
  isUsingClaudeWebModel,
  isUsingMoonshotApiModel,
  isUsingMistralApiModel,
  isUsingMoonshotWebModel,
  isUsingOpenRouterApiModel,
  isUsingAimlApiModel,
  isUsingDeepSeekApiModel,
  isUsingNvidiaNimApiModel,
  isUsingGoogleApiModel,
  isUsingXaiApiModel,
} from '../config/index.mjs'
import '../_locales/i18n'
import { openUrl } from '../utils/open-url'
import {
  getBardCookies,
  getBingAccessToken,
  getChatGptAccessToken,
  getClaudeSessionKey,
  registerPortListener,
} from '../services/wrappers.mjs'
import { refreshMenu, registerMenus } from './menus.mjs'
import { registerCommands } from './commands.mjs'
import { registerActionClick } from './action-click.mjs'
import {
  CONSUME_SIDE_PANEL_REQUEST_TYPE,
  GET_SIDE_PANEL_VISIBILITY_TYPE,
  OPEN_SIDE_PANEL_CHAT_TYPE,
  SIDE_PANEL_PRESENCE_PORT_NAME,
  SIDE_PANEL_VISIBILITY_TYPE,
  createSidePanelChatController,
} from './side-panel-chat.mjs'
import { OPEN_TOOLBAR_WORKSPACE_TYPE } from '../video-summary/side-panel-contract.mjs'
import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE,
  authenticateVideoSummaryOpenSender,
  createVideoSummarySidePanelController,
} from './side-panel-video-summary.mjs'
import { createSessionRouter, SESSION_STORE_REQUEST_TYPE } from './session-router.mjs'
import { initDefaultSession } from '../services/local-session.mjs'
import {
  applyProviderSecretOverrideSessionMigration,
  rollbackProviderSecretOverrideSessionMigration,
} from '../popup/sections/provider-secret-utils.mjs'
import { generateAnswersWithBardWebApi } from '../services/apis/bard-web.mjs'
import { generateAnswersWithClaudeWebApi } from '../services/apis/claude-web.mjs'
import { generateAnswersWithMoonshotWebApi } from '../services/apis/moonshot-web.mjs'
import { isUsingModelName } from '../utils/model-name-convert.mjs'
import {
  clearProxyReconnectErrorSuppression,
  consumeProxyReconnectErrorSuppression,
  forwardProxyMessage,
  interruptProxyGeneration,
  isCurrentProxyGenerationMessage,
  markProxyGenerationFinished,
  markProxyGenerationFinishedFromMessage,
  markProxyGenerationStarted,
  shouldSkipProxyReconnect,
  tagProxyRequestGeneration,
} from './proxy-generation-state.mjs'
import { createMediaKitGateway } from './media-kit-gateway.mjs'
import { createProviderRequestRuleRegistrar } from './request-rules.mjs'

import { createModelGateway } from './model-gateway.mjs'
import { createModelTextDispatcher } from './model-text-dispatcher.mjs'
import { createVideoSummaryChatgptProxy } from './video-summary-chatgpt-proxy.mjs'
import { createVideoSummaryOffscreenRpc } from './video-summary-offscreen-rpc.mjs'
import {
  VIDEO_SUMMARY_OFFSCREEN_PORT_NAME,
  closeVideoSummaryOffscreenDocument,
  createVideoSummaryOffscreenConnectionWaiter,
  ensureVideoSummaryOffscreenReady,
  resetVideoSummaryOffscreenDocument,
} from './offscreen.mjs'
import { createVideoSummaryCoordinator } from './video-summary-coordinator.mjs'
import { authenticateVideoSummaryOffscreenPort } from './video-summary-port-auth.mjs'
import { createVideoSummaryRouter } from './video-summary-router.mjs'
import { createYouTubePageDataReader, createYouTubePageDataResponse } from './youtube-page-data.mjs'

const EXTENSION_URL_PREFIX = Browser.runtime.getURL('')
const POPUP_PAGE_URL = Browser.runtime.getURL('popup.html')
const readYouTubePageData = createYouTubePageDataReader({
  executeScript: (details) => globalThis.chrome.scripting.executeScript(details),
})
// Only these video-summary codes may reach the console; anything else is dropped.
const SAFE_VIDEO_SUMMARY_CODES = new Set([
  'VIDEO_SUMMARY_OFFSCREEN_RESET_FAILED',
  'MODEL_GATEWAY_GENERATION_FAILED',
  'MEDIAKIT_KEY_MISSING',
  'MEDIAKIT_REQUEST_FAILED',
])
const logger = createDiagnosticLogger('background')
const videoSummaryDiagnosticLogger = createDiagnosticLogger('background', {
  allowedCodes: SAFE_VIDEO_SUMMARY_CODES,
})
// Video-summary entries are already allowlisted by sanitizeVideoSummaryLogEntry.
// Keep the event label and safe fields; info is silent by default.
const videoSummaryLogger = {
  info() {},
  warn(entry) {
    const safe = sanitizeVideoSummaryLogEntry(entry)
    videoSummaryDiagnosticLogger.warn(safe.event || 'video-summary.unlabeled', safe)
  },
  error(entry) {
    const safe = sanitizeVideoSummaryLogEntry(entry)
    videoSummaryDiagnosticLogger.error(safe.event || 'video-summary.unlabeled', safe)
  },
}

const providerRequestRules = createProviderRequestRuleRegistrar({
  declarativeNetRequest: Browser.declarativeNetRequest,
  runtime: Browser.runtime,
})
let providerRulesReadyPromise = null
function ensureProviderRulesReady() {
  if (!providerRulesReadyPromise) {
    providerRulesReadyPromise = providerRequestRules.ensureRegistered().catch((error) => {
      providerRulesReadyPromise = null
      throw error
    })
  }
  return providerRulesReadyPromise
}
async function backgroundFetch(input, init) {
  await ensureProviderRulesReady()
  return fetch(input, init)
}
if (Browser.runtime?.onStartup?.addListener) {
  Browser.runtime.onStartup.addListener(() => {
    ensureProviderRulesReady().catch(() => logger.error('provider-rules.startup-register.failed'))
  })
}
if (Browser.runtime?.onInstalled?.addListener) {
  Browser.runtime.onInstalled.addListener(() => {
    ensureProviderRulesReady().catch(() => logger.error('provider-rules.install-register.failed'))
  })
}
const mediaKitGateway = createMediaKitGateway({
  storageArea: Browser.storage.local,
  fetchImpl: fetch,
  logger: videoSummaryLogger,
})
const videoSummaryChatgptProxy = createVideoSummaryChatgptProxy({
  tabs: Browser.tabs,
  async getConfiguredTabId() {
    return (await getUserConfig()).chatgptTabId
  },
  logger: videoSummaryLogger,
})
const modelTextDispatcher = createModelTextDispatcher({
  getUserConfig,
  getChatGptAccessToken,
  getClaudeSessionKey,
  getBingAccessToken,
  getBardCookies,
  generateWithChatgptPageProxy: (args) => videoSummaryChatgptProxy.generate(args),
  generateAnswersWithChatgptWebApi,
  generateAnswersWithClaudeWebApi,
  generateAnswersWithMoonshotWebApi,
  generateAnswersWithBingWebApi: (
    port,
    question,
    session,
    accessToken,
    sydneyMode,
    config,
    adapterOptions,
  ) =>
    generateAnswersWithBingWebApi(
      port,
      question,
      session,
      accessToken,
      sydneyMode,
      config,
      adapterOptions,
      backgroundFetch,
    ),
  generateAnswersWithBardWebApi,
  generateAnswersWithOpenAICompatibleApi,
  generateAnswersWithClaudeApi,
  generateAnswersWithAzureOpenaiApi,
  generateAnswersWithWaylaidwandererApi,
  logger: videoSummaryLogger,
})
function describeModelTextSupport(_config, modelIdentity) {
  const candidate = modelIdentity || {}
  const supported =
    isUsingChatgptWebModel(candidate) ||
    isUsingClaudeWebModel(candidate) ||
    isUsingMoonshotWebModel(candidate) ||
    isUsingBingWebModel(candidate) ||
    isUsingGeminiWebModel(candidate) ||
    isUsingCustomModel(candidate) ||
    isUsingChatgptApiModel(candidate) ||
    isUsingGptCompletionApiModel(candidate) ||
    isUsingMoonshotApiModel(candidate) ||
    isUsingMistralApiModel(candidate) ||
    isUsingChatGLMApiModel(candidate) ||
    isUsingDeepSeekApiModel(candidate) ||
    isUsingNvidiaNimApiModel(candidate) ||
    isUsingOllamaApiModel(candidate) ||
    isUsingOpenRouterApiModel(candidate) ||
    isUsingAimlApiModel(candidate) ||
    isUsingGoogleApiModel(candidate) ||
    isUsingXaiApiModel(candidate) ||
    isUsingClaudeApiModel(candidate) ||
    isUsingAzureOpenAiApiModel(candidate) ||
    isUsingGithubThirdPartyApiModel(candidate)
  return supported
    ? { state: 'supported' }
    : { state: 'unsupported', reason: 'MODEL_GATEWAY_UNSUPPORTED' }
}
const modelGateway = createModelGateway({
  getUserConfig,
  describeModelTextSupport,
  generateTextWithModel: async (args) => {
    await ensureProviderRulesReady()
    return modelTextDispatcher.generateText(args)
  },
  logger: videoSummaryLogger,
})
const videoSummaryClock = {
  now: () => Date.now(),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
}
const videoSummaryMediaKitGateway = {
  ...mediaKitGateway,
  submitUploadedAsr: (args, options) => mediaKitGateway.submitDirectAsr(args, options),
}
const videoSummaryOffscreenState = { port: null }
const videoSummaryOffscreenConnection = createVideoSummaryOffscreenConnectionWaiter()
let videoSummaryOffscreenRpc

function getVideoSummaryRuntime() {
  const chromeRuntime = globalThis.chrome?.runtime
  return {
    id: Browser.runtime.id,
    getURL: Browser.runtime.getURL.bind(Browser.runtime),
    getContexts:
      typeof chromeRuntime?.getContexts === 'function'
        ? chromeRuntime.getContexts.bind(chromeRuntime)
        : undefined,
  }
}

async function ensureVideoSummaryOffscreen() {
  await ensureVideoSummaryOffscreenReady({
    runtime: getVideoSummaryRuntime(),
    chromeOffscreen: globalThis.chrome?.offscreen,
    connection: videoSummaryOffscreenConnection,
  })
}

const videoSummaryStartupReady = closeVideoSummaryOffscreenDocument({
  runtime: getVideoSummaryRuntime(),
  chromeOffscreen: globalThis.chrome?.offscreen,
}).catch((error) => {
  videoSummaryLogger.warn({
    event: 'video-summary.offscreen.initial-reset-failed',
    error: error?.message || 'VIDEO_SUMMARY_OFFSCREEN_RESET_FAILED',
  })
})
const videoSummaryCoordinator = createVideoSummaryCoordinator({
  clock: videoSummaryClock,
  ensureOffscreen: ensureVideoSummaryOffscreen,
  sendOffscreen(command) {
    if (command.type === 'CANCEL_TASK') videoSummaryOffscreenRpc.cancelGeneration(command.fence)
    videoSummaryOffscreenRpc.postCommand(command)
  },
  sendContent(port, message) {
    port.postMessage(structuredClone(message))
  },
  resetOffscreen() {
    videoSummaryOffscreenConnection.detach(videoSummaryOffscreenState.port)
    videoSummaryOffscreenState.port = null
    return resetVideoSummaryOffscreenDocument({
      runtime: getVideoSummaryRuntime(),
      chromeOffscreen: globalThis.chrome?.offscreen,
    })
  },
})
videoSummaryOffscreenRpc = createVideoSummaryOffscreenRpc({
  mediaKitGateway: videoSummaryMediaKitGateway,
  modelGateway,
  coordinator: videoSummaryCoordinator,
  logger: videoSummaryLogger,
  onDisconnect(port) {
    videoSummaryOffscreenConnection.detach(port)
    if (videoSummaryOffscreenState.port === port) videoSummaryOffscreenState.port = null
  },
})
const videoSummaryRouter = createVideoSummaryRouter({
  runtime: getVideoSummaryRuntime(),
  coordinator: videoSummaryCoordinator,
  logger: videoSummaryLogger,
  startupReady: videoSummaryStartupReady,
})
const sessionRouter = createSessionRouter({
  storage: Browser.storage.local,
  defaultSessionFactory: initDefaultSession,
  runtimeId: Browser.runtime.id,
  migrationAppliers: {
    migrate: applyProviderSecretOverrideSessionMigration,
    rollback: rollbackProviderSecretOverrideSessionMigration,
  },
})
const sidePanelChat = createSidePanelChatController({
  logger: videoSummaryLogger,
  createSessionImpl: sessionRouter.store.create,
  initDefaultSessionImpl: initDefaultSession,
})
const videoSummarySidePanel = createVideoSummarySidePanelController({
  runtime: Browser.runtime,
  logger: videoSummaryLogger,
})

// The side panel keeps one presence port per open window. Page launchers hide
// while their window has a panel and return when the last port for that window
// disconnects (the panel closed, or the service worker restarted the port).
const sidePanelPortsByWindow = new Map()

function announceSidePanelVisibility(windowId, visible) {
  Browser.tabs
    .query({ windowId })
    .then((tabs) =>
      Promise.allSettled(
        tabs.map((tab) =>
          Browser.tabs.sendMessage(tab.id, {
            type: SIDE_PANEL_VISIBILITY_TYPE,
            data: { visible },
          }),
        ),
      ),
    )
    .catch(() => {})
}

Browser.runtime.onConnect.addListener((port) => {
  if (port.name !== SIDE_PANEL_PRESENCE_PORT_NAME || !isTrustedExtensionSender(port.sender)) {
    return
  }
  let windowId = null
  port.onMessage.addListener((message) => {
    if (!Number.isSafeInteger(message?.windowId)) return
    if (windowId !== null && windowId !== message.windowId) {
      const previousPorts = sidePanelPortsByWindow.get(windowId)
      previousPorts?.delete(port)
    }
    windowId = message.windowId
    const ports = sidePanelPortsByWindow.get(windowId) ?? new Set()
    const isFirst = ports.size === 0
    ports.add(port)
    sidePanelPortsByWindow.set(windowId, ports)
    if (isFirst) announceSidePanelVisibility(windowId, true)
  })
  port.onDisconnect.addListener(() => {
    if (windowId === null) return
    const ports = sidePanelPortsByWindow.get(windowId)
    ports?.delete(port)
    if (ports?.size === 0) {
      sidePanelPortsByWindow.delete(windowId)
      announceSidePanelVisibility(windowId, false)
    }
  })
})

function getSenderUrl(sender) {
  return sender?.url || sender?.documentUrl || sender?.origin || null
}

function isTrustedExtensionSender(sender) {
  const senderId = sender?.id
  const senderUrl = getSenderUrl(sender)
  return (
    senderId === Browser.runtime.id ||
    (!senderId && typeof senderUrl === 'string' && senderUrl.startsWith(EXTENSION_URL_PREFIX))
  )
}

function isPopupSender(sender) {
  const senderUrl = getSenderUrl(sender)
  return typeof senderUrl === 'string' && senderUrl === POPUP_PAGE_URL
}

function postProxySession(port, session, requestGenerationId) {
  const proxyGenerationId = (port._proxyGenerationId ?? 0) + 1
  port.proxy.postMessage({
    session,
    proxyGenerationId,
    ...(requestGenerationId === undefined ? {} : { requestGenerationId }),
  })
  markProxyGenerationStarted(port, proxyGenerationId, requestGenerationId)
}

const RECONNECT_CONFIG = {
  MAX_ATTEMPTS: 5,
  BASE_DELAY_MS: 1000, // Base delay in milliseconds
  BACKOFF_MULTIPLIER: 2, // Multiplier for exponential backoff
  STABLE_CONNECT_RESET_DELAY_MS: 3000, // Reset retries only after connection stays stable
}
function setPortProxy(port, proxyTabId) {
  try {
    if (port._reconnectTimerId) {
      clearTimeout(port._reconnectTimerId)
      port._reconnectTimerId = null
    }
    if (port._reconnectStabilityTimerId) {
      clearTimeout(port._reconnectStabilityTimerId)
      port._reconnectStabilityTimerId = null
    }

    if (port.proxy) {
      const previousProxy = port.proxy
      try {
        if (port._proxyOnMessage) previousProxy.onMessage.removeListener(port._proxyOnMessage)
        if (port._proxyOnDisconnect) {
          previousProxy.onDisconnect.removeListener(port._proxyOnDisconnect)
        }
      } catch {
        logger.warn('proxy.old-listener-remove.failed')
      }
      try {
        if (typeof previousProxy.disconnect === 'function') {
          previousProxy.disconnect()
        }
      } catch {
        logger.warn('proxy.previous-disconnect-failed')
      } finally {
        port.proxy = null
        port._proxyTabId = null
      }
    }

    if (port._portOnMessage) port.onMessage.removeListener(port._portOnMessage)
    if (port._portOnDisconnect) port.onDisconnect.removeListener(port._portOnDisconnect)

    port.proxy = Browser.tabs.connect(proxyTabId, { name: 'background-to-content-script-proxy' })
    port._proxyTabId = proxyTabId
    port._isClosed = false

    port._proxyOnMessage = (msg) => {
      if (port._reconnectAttempts) {
        port._reconnectAttempts = 0
      }
      if (port._isClosed) {
        return
      }
      if (!isCurrentProxyGenerationMessage(port, msg)) {
        return
      }
      markProxyGenerationFinishedFromMessage(port, msg)
      try {
        port.postMessage(msg)
      } catch {
        logger.warn('proxy.post.failed')
      }
    }
    port._portOnMessage = (msg) => {
      if (msg?.session && !msg?.stop) {
        return
      }
      if (port.proxy) {
        try {
          forwardProxyMessage(port, msg)
        } catch {
          logger.error('proxy.post.failed')
          if (!msg?.stop) {
            try {
              // Attempt to notify the original sender about the failure
              port.postMessage({
                error:
                  'Failed to forward message to target tab. Tab might be closed or an extension error occurred.',
              })
            } catch (notifyError) {
              logger.error('proxy.forward-failure-notify.failed')
            }
          }
        }
      } else {
        if (msg?.stop) interruptProxyGeneration(port)
        logger.warn('proxy.post.unavailable')
      }
    }

    port._proxyOnDisconnect = () => {
      logger.warn('proxy.tab.disconnected')

      const proxyRef = port.proxy
      port.proxy = null
      port._proxyTabId = null
      if (interruptProxyGeneration(port)) {
        if (!port._isClosed) {
          try {
            port.postMessage(
              tagProxyRequestGeneration(port, { done: true, proxyDisconnected: true }),
            )
          } catch {
            logger.warn('proxy.done-post-failed')
          }
        }
      }
      if (port._reconnectTimerId) {
        clearTimeout(port._reconnectTimerId)
        port._reconnectTimerId = null
      }
      if (port._reconnectStabilityTimerId) {
        clearTimeout(port._reconnectStabilityTimerId)
        port._reconnectStabilityTimerId = null
      }

      if (proxyRef) {
        if (port._proxyOnMessage) {
          try {
            proxyRef.onMessage.removeListener(port._proxyOnMessage)
          } catch {
            logger.warn('proxy.listener-remove.failed')
          }
        }
        if (port._proxyOnDisconnect) {
          try {
            proxyRef.onDisconnect.removeListener(port._proxyOnDisconnect)
          } catch {
            logger.warn('proxy.listener-remove.failed')
          }
        }
      }

      port._reconnectAttempts = (port._reconnectAttempts || 0) + 1
      if (port._reconnectAttempts >= RECONNECT_CONFIG.MAX_ATTEMPTS) {
        logger.error('proxy.reconnect.exhausted')
        if (port._portOnMessage) {
          try {
            port.onMessage.removeListener(port._portOnMessage)
          } catch {
            logger.warn('port.listener-remove.failed')
          }
        }
        if (port._portOnDisconnect) {
          try {
            port.onDisconnect.removeListener(port._portOnDisconnect)
          } catch {
            logger.warn('port.listener-remove.failed')
          }
        }
        if (!consumeProxyReconnectErrorSuppression(port)) {
          try {
            port.postMessage(
              tagProxyRequestGeneration(port, {
                error: `Connection to ChatGPT tab lost after ${RECONNECT_CONFIG.MAX_ATTEMPTS} attempts. Please refresh the page.`,
              }),
            )
          } catch {
            logger.warn('proxy.final-error-post-failed')
          }
        }
        return
      }

      const delay =
        Math.pow(RECONNECT_CONFIG.BACKOFF_MULTIPLIER, port._reconnectAttempts - 1) *
        RECONNECT_CONFIG.BASE_DELAY_MS

      port._reconnectTimerId = setTimeout(async () => {
        if (port._isClosed) {
          return
        }
        port._reconnectTimerId = null
        try {
          await Browser.tabs.get(proxyTabId)
        } catch {
          logger.warn('proxy.tab.missing')
          return
        }
        if (shouldSkipProxyReconnect(port)) {
          return
        }

        try {
          setPortProxy(port, proxyTabId)
        } catch {
          logger.warn('proxy.reconnect.failed')
        }
      }, delay)
    }

    port._portOnDisconnect = () => {
      port._isClosed = true
      markProxyGenerationFinished(port)
      if (port._reconnectTimerId) {
        clearTimeout(port._reconnectTimerId)
        port._reconnectTimerId = null
      }
      if (port._reconnectStabilityTimerId) {
        clearTimeout(port._reconnectStabilityTimerId)
        port._reconnectStabilityTimerId = null
      }
      if (port._portOnMessage) {
        try {
          port.onMessage.removeListener(port._portOnMessage)
        } catch {
          logger.warn('port.listener-remove.failed')
        }
      }
      const proxyRef = port.proxy
      if (proxyRef) {
        if (port._proxyOnMessage) {
          try {
            proxyRef.onMessage.removeListener(port._proxyOnMessage)
          } catch {
            logger.warn('proxy.listener-remove.failed')
          }
        }
        if (port._proxyOnDisconnect) {
          try {
            proxyRef.onDisconnect.removeListener(port._proxyOnDisconnect)
          } catch {
            logger.warn('proxy.listener-remove.failed')
          }
        }
        try {
          proxyRef.disconnect()
        } catch {
          logger.warn('proxy.disconnect-failed')
        }
        port.proxy = null
        port._proxyTabId = null
      }
      if (port._portOnDisconnect) {
        try {
          port.onDisconnect.removeListener(port._portOnDisconnect)
        } catch {
          logger.warn('port.listener-remove.failed')
        }
      }
      port._reconnectAttempts = 0
    }

    port.proxy.onMessage.addListener(port._proxyOnMessage)
    port.onMessage.addListener(port._portOnMessage)
    port.proxy.onDisconnect.addListener(port._proxyOnDisconnect)
    port.onDisconnect.addListener(port._portOnDisconnect)

    // A connect() call can succeed and then disconnect immediately if the tab isn't ready.
    // Only reset retries after the new proxy remains connected for a short stable window.
    const connectedProxy = port.proxy
    port._reconnectStabilityTimerId = setTimeout(() => {
      port._reconnectStabilityTimerId = null
      if (port._isClosed || port.proxy !== connectedProxy) {
        return
      }
      if (port._reconnectAttempts) {
        port._reconnectAttempts = 0
      }
      clearProxyReconnectErrorSuppression(port)
    }, RECONNECT_CONFIG.STABLE_CONNECT_RESET_DELAY_MS)
  } catch {
    logger.error('proxy.setup.failed')
  }
}

function isUsingOpenAICompatibleApiSession(session) {
  return (
    isUsingCustomModel(session) ||
    isUsingChatgptApiModel(session) ||
    isUsingMoonshotApiModel(session) ||
    isUsingMistralApiModel(session) ||
    isUsingChatGLMApiModel(session) ||
    isUsingDeepSeekApiModel(session) ||
    isUsingNvidiaNimApiModel(session) ||
    isUsingOllamaApiModel(session) ||
    isUsingOpenRouterApiModel(session) ||
    isUsingAimlApiModel(session) ||
    isUsingGoogleApiModel(session) ||
    isUsingXaiApiModel(session) ||
    isUsingGptCompletionApiModel(session)
  )
}

async function executeApi(
  session,
  port,
  config,
  isLatestSessionRequest = () => true,
  requestGenerationId,
  connectionPort = port,
) {
  try {
    // Cold service-worker wake-ups do not fire onStartup. ChatGPT/Claude web
    // adapters call fetch directly, so gate every provider dispatch here.
    await ensureProviderRulesReady()
    if (!isLatestSessionRequest()) {
      return
    }
    if (isUsingChatgptWebModel(session)) {
      let tabId
      if (
        config.chatgptTabId &&
        config.customChatGptWebApiUrl === defaultConfig.customChatGptWebApiUrl
      ) {
        try {
          const tab = await Browser.tabs.get(config.chatgptTabId)
          if (tab) tabId = tab.id
        } catch {
          logger.warn('chatgpt-tab.query.failed')
        }
      }
      if (tabId) {
        const proxyPort = connectionPort
        if (!isLatestSessionRequest()) {
          return
        }

        const hasMatchingProxy = Boolean(proxyPort.proxy && proxyPort._proxyTabId === tabId)
        if (!hasMatchingProxy) {
          setPortProxy(proxyPort, tabId)
        }
        if (proxyPort.proxy && proxyPort._proxyTabId === tabId) {
          try {
            postProxySession(proxyPort, session, requestGenerationId)
          } catch {
            logger.warn('proxy.post-existing-failed')
            setPortProxy(proxyPort, tabId)
            if (proxyPort.proxy) {
              try {
                postProxySession(proxyPort, session, requestGenerationId)
              } catch (e2) {
                logger.error('proxy.post-after-reconnect.failed')
                try {
                  port.postMessage({
                    error:
                      'Failed to communicate with ChatGPT tab after reconnection attempt. Try refreshing the page.',
                  })
                } catch (notifyError) {
                  logger.error('proxy.final-failure-notify.failed')
                }
              }
            } else {
              logger.error('proxy.reestablish.failed')
              try {
                port.postMessage({
                  error:
                    'Could not re-establish connection to ChatGPT tab. Try refreshing the page.',
                })
              } catch (notifyError) {
                logger.error('proxy.reestablish-notify.failed')
              }
            }
          }
        } else {
          logger.error('proxy.send.failed')
          try {
            port.postMessage({
              error: 'Failed to initialize connection to ChatGPT tab. Try refreshing the page.',
            })
          } catch (notifyError) {
            logger.error('proxy.initial-failure-notify.failed')
          }
        }
      } else {
        const accessToken = await getChatGptAccessToken()
        if (!isLatestSessionRequest()) {
          return
        }
        await generateAnswersWithChatgptWebApi(port, session.question, session, accessToken)
      }
    } else if (isUsingClaudeWebModel(session)) {
      const sessionKey = await getClaudeSessionKey()
      if (!isLatestSessionRequest()) return
      await generateAnswersWithClaudeWebApi(port, session.question, session, sessionKey)
    } else if (isUsingMoonshotWebModel(session)) {
      await generateAnswersWithMoonshotWebApi(port, session.question, session, config)
    } else if (isUsingBingWebModel(session)) {
      const accessToken = await getBingAccessToken()
      if (!isLatestSessionRequest()) return
      if (isUsingModelName('bingFreeSydney', session)) {
        await generateAnswersWithBingWebApi(
          port,
          session.question,
          session,
          accessToken,
          true,
          undefined,
          undefined,
          backgroundFetch,
        )
      } else {
        await generateAnswersWithBingWebApi(
          port,
          session.question,
          session,
          accessToken,
          false,
          undefined,
          undefined,
          backgroundFetch,
        )
      }
    } else if (isUsingGeminiWebModel(session)) {
      const cookies = await getBardCookies()
      if (!isLatestSessionRequest()) return
      await generateAnswersWithBardWebApi(
        port,
        session.question,
        session,
        cookies,
        isLatestSessionRequest,
      )
    } else if (isUsingOpenAICompatibleApiSession(session)) {
      await generateAnswersWithOpenAICompatibleApi(port, session.question, session, config)
    } else if (isUsingClaudeApiModel(session)) {
      await generateAnswersWithClaudeApi(port, session.question, session)
    } else if (isUsingAzureOpenAiApiModel(session)) {
      await generateAnswersWithAzureOpenaiApi(port, session.question, session)
    } else if (isUsingGithubThirdPartyApiModel(session)) {
      await generateAnswersWithWaylaidwandererApi(port, session.question, session)
    } else {
      logger.warn('api.dispatch.unknown-model')
      port.postMessage({ error: 'Unknown model configuration' })
    }
  } catch (error) {
    logger.error('api.execute.failed')
    throw error
  }
}

async function handleRuntimeMessage(message, sender) {
  try {
    switch (message.type) {
      case 'FEEDBACK': {
        await ensureProviderRulesReady()
        const token = await getChatGptAccessToken()
        await sendMessageFeedback(token, message.data)
        break
      }
      case 'DELETE_CONVERSATION': {
        await ensureProviderRulesReady()
        const token = await getChatGptAccessToken()
        await deleteConversation(token, message.data.conversationId)
        break
      }
      case 'NEW_URL': {
        await Browser.tabs.create({
          url: message.data.url,
          pinned: message.data.pinned,
        })
        if (message.data.jumpBack) {
          const jumpBackTabId = sender.tab?.id
          if (!jumpBackTabId) {
            logger.warn('new-url.jumpback.rejected.sender')
            return null
          }

          await setUserConfig({
            notificationJumpBackTabId: jumpBackTabId,
          })
        }
        break
      }
      case 'SET_CHATGPT_TAB': {
        const chatgptTabId = sender.tab?.id

        if (!chatgptTabId) {
          logger.warn('chatgpt-tab.set.rejected.sender')
          break
        }
        await setUserConfig({
          chatgptTabId,
        })
        break
      }
      case 'ACTIVATE_URL':
        await Browser.tabs.update(message.data.tabId, { active: true })
        break
      case 'OPEN_URL':
        openUrl(message.data.url)
        break
      case 'OPEN_CHAT_WINDOW': {
        const config = await getUserConfig()
        const url = Browser.runtime.getURL('IndependentPanel.html')
        const tabs = await Browser.tabs.query({ url: url, windowType: 'popup' })
        if (!config.alwaysCreateNewConversationWindow && tabs.length > 0) {
          await Browser.windows.update(tabs[0].windowId, { focused: true })
        } else {
          await Browser.windows.create({
            url: url,
            type: 'popup',
            width: 500,
            height: 650,
          })
        }
        break
      }
      case 'REFRESH_MENU':
        await refreshMenu()
        break
      case 'PIN_TAB': {
        const data = message.data ?? {}
        let tabId = data.tabId ?? sender.tab?.id
        if (tabId) {
          await Browser.tabs.update(tabId, { pinned: true })
          if (data.saveAsChatgptConfig) {
            await setUserConfig({ chatgptTabId: tabId })
          }
        } else {
          logger.warn('pin-tab.rejected.no-tab')
        }
        break
      }
      case 'YOUTUBE_PAGE_PLAYER_RESPONSE':
        return createYouTubePageDataResponse(
          () =>
            readYouTubePageData({
              sender,
              expectedVideoId: message.data?.expectedVideoId,
            }),
          'player-response',
        )
      case 'YOUTUBE_PAGE_CAPTURE_CAPTION':
        return createYouTubePageDataResponse(
          () =>
            readYouTubePageData.captureCaption({
              sender,
              expectedVideoId: message.data?.expectedVideoId,
              language: message.data?.language,
              sourceKind: message.data?.sourceKind,
              vssId: message.data?.vssId,
              mode: message.data?.mode,
            }),
          'caption-request',
        )
      case 'VIDEO_SUMMARY_MEDIAKIT_KEY_STATE': {
        if (!isPopupSender(sender)) {
          logger.warn('mediakit.key-state.rejected.sender')
          return { message: 'Unauthorized sender' }
        }
        return mediaKitGateway.getKeyState()
      }
      case 'VIDEO_SUMMARY_SET_MEDIAKIT_KEY': {
        if (!isPopupSender(sender)) {
          logger.warn('mediakit.set-key.rejected.sender')
          return { message: 'Unauthorized sender' }
        }
        await mediaKitGateway.setKey(message.data?.apiKey)
        return mediaKitGateway.getKeyState()
      }
      case 'VIDEO_SUMMARY_DELETE_MEDIAKIT_KEY': {
        if (!isPopupSender(sender)) {
          logger.warn('mediakit.delete-key.rejected.sender')
          return { message: 'Unauthorized sender' }
        }
        await mediaKitGateway.deleteKey()
        return mediaKitGateway.getKeyState()
      }
      case 'FETCH': {
        if (!isTrustedExtensionSender(sender)) {
          logger.warn('fetch.request.rejected.sender')
          return [null, { message: 'Unauthorized sender' }]
        }

        const fetchInput =
          message.data?.input instanceof URL ? message.data.input.toString() : message.data?.input
        if (typeof fetchInput !== 'string') {
          logger.warn('fetch.request.rejected.invalid-input')
          return [null, { message: 'Invalid fetch input' }]
        }
        let validatedUrl
        try {
          const url = new URL(fetchInput)
          if (url.protocol !== 'https:' && url.protocol !== 'http:') {
            logger.warn('fetch.request.rejected.protocol')
            return [null, { message: 'Unsupported fetch protocol' }]
          }
          validatedUrl = url.toString()
        } catch {
          logger.warn('fetch.request.rejected.invalid-url')
          return [null, { message: 'Invalid fetch URL' }]
        }

        if (validatedUrl.includes('bing.com')) {
          const accessToken = await getBingAccessToken()
          await setUserConfig({ bingAccessToken: accessToken })
        }

        try {
          await ensureProviderRulesReady()
          const response = await fetch(validatedUrl, message.data?.init)
          const text = await response.text()
          const responseObject = {
            // Defined for clarity before conditional error property
            body: text,
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            headers: Object.fromEntries(response.headers),
          }
          if (!response.ok) {
            responseObject.error = `HTTP error ${response.status}: ${response.statusText}`
            logger.warn('fetch.response.not-ok')
          }

          return [responseObject, null]
        } catch (error) {
          logger.error('fetch.failed')
          return [null, { message: error.message }]
        }
      }
      case 'GET_COOKIE': {
        const senderId = sender?.id
        if (!senderId || senderId !== Browser.runtime.id) {
          logger.warn('cookie.request.rejected.sender')
          return null
        }

        const cookieUrlInput = message?.data?.url
        const cookieNameInput = message?.data?.name
        if (
          typeof cookieUrlInput !== 'string' ||
          !cookieUrlInput.trim() ||
          typeof cookieNameInput !== 'string' ||
          !cookieNameInput.trim()
        ) {
          logger.warn('cookie.request.rejected.invalid-payload')
          return null
        }

        let cookieUrl
        try {
          cookieUrl = new URL(cookieUrlInput.trim())
        } catch {
          logger.warn('cookie.request.rejected.invalid-payload')
          return null
        }
        if (cookieUrl.protocol !== 'http:' && cookieUrl.protocol !== 'https:') {
          logger.warn('cookie.request.rejected.protocol')
          return null
        }

        const cookieName = cookieNameInput.trim()

        try {
          const cookie = await Browser.cookies.get({
            url: cookieUrl.href,
            name: cookieName,
          })

          return cookie?.value
        } catch {
          logger.error('cookie.get.failed')
          return null
        }
      }
      default:
        logger.warn('message.unknown-type')
    }
  } catch (error) {
    logger.error('message.handle.failed')
    if (message.type === 'FETCH') {
      return [null, { message: error.message }]
    }
    if (
      message?.type === 'YOUTUBE_PAGE_PLAYER_RESPONSE' ||
      message?.type === 'YOUTUBE_PAGE_CAPTURE_CAPTION'
    ) {
      return createYouTubePageDataResponse(
        () => Promise.reject(error),
        message.type === 'YOUTUBE_PAGE_PLAYER_RESPONSE' ? 'player-response' : 'caption-request',
      )
    }
  }
}

Browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === SESSION_STORE_REQUEST_TYPE) {
    return sessionRouter.handle(message, sender)
  }
  if (message?.type === OPEN_SIDE_PANEL_CHAT_TYPE) {
    if (!isTrustedExtensionSender(sender)) {
      logger.warn('side-panel.open.rejected.sender')
      return Promise.resolve({ ok: false })
    }
    const data = message.data && typeof message.data === 'object' ? message.data : {}
    const focusOnly = data.focusOnly === true
    // Only an authenticated top-frame video page may skip re-opening the panel.
    // The sidebar -> content relay can lose the user gesture, so the panel is
    // already open and the request is simply delivered in place.
    let reuseOpenPanel = false
    if (data.reuseOpenPanel === true) {
      try {
        authenticateVideoSummaryOpenSender({
          sender,
          runtime: Browser.runtime,
          pageIdentity: data.pageIdentity,
        })
        reuseOpenPanel = true
      } catch {
        logger.warn('side-panel.open.rejected.reuse-sender')
        return Promise.resolve({ ok: false })
      }
    }
    // Call synchronously to preserve Chrome's user gesture for chrome.sidePanel.open().
    const { openPromise, panelOpenPromise } = sidePanelChat.launchChat({
      tab: sender?.tab,
      itemId: typeof data.itemId === 'string' ? data.itemId : null,
      selectionText: typeof data.selectionText === 'string' ? data.selectionText : '',
      prompt: typeof data.prompt === 'string' ? data.prompt : null,
      draft: typeof data.draft === 'string' ? data.draft : null,
      session: data.session && typeof data.session === 'object' ? data.session : null,
      sessionName: typeof data.sessionName === 'string' ? data.sessionName : null,
      focusOnly,
      reuseOpenPanel,
    })
    // A focus-only launch succeeds as long as the Chat workspace is reachable,
    // including when the standalone panel tab is used as the fallback.
    const completionPromise = focusOnly ? panelOpenPromise : openPromise
    return completionPromise.then(() => ({ ok: true })).catch(() => ({ ok: false }))
  }
  if (message?.type === CONSUME_SIDE_PANEL_REQUEST_TYPE) {
    if (!isTrustedExtensionSender(sender)) {
      logger.warn('side-panel.consume.rejected.sender')
      return Promise.resolve(null)
    }
    return Promise.resolve(
      sidePanelChat.consumePendingRequest(message.data?.id, message.data?.windowId),
    )
  }
  if (message?.type === GET_SIDE_PANEL_VISIBILITY_TYPE) {
    if (!isTrustedExtensionSender(sender)) return Promise.resolve({ visible: false })
    return Promise.resolve({
      visible: sidePanelPortsByWindow.has(sender?.tab?.windowId),
    })
  }
  if (message?.type === OPEN_TOOLBAR_WORKSPACE_TYPE) {
    const { tabId, windowId, workspace } = message.data ?? {}
    return videoSummarySidePanel.openToolbarWorkspace({ sender, tabId, windowId, workspace })
      .openPromise
  }
  if (message?.type === OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE) {
    // Must run synchronously inside the message listener: Chrome only honours
    // chrome.sidePanel.open() while the user-gesture token is still active.
    const { openPromise } = videoSummarySidePanel.open({
      sender,
      pageIdentity: message.data?.pageIdentity,
    })
    return openPromise
  }
  if (message?.type === CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE) {
    return Promise.resolve(
      videoSummarySidePanel.consume({
        sender,
        windowId: message.data?.windowId,
        id: message.data?.id,
      }),
    )
  }
  return handleRuntimeMessage(message, sender)
})

try {
  Browser.webRequest.onBeforeRequest.addListener(
    (details) => {
      try {
        if (
          details.url.includes('/public_key') &&
          !details.url.includes(defaultConfig.chatgptArkoseReqParams)
        ) {
          let formData = new URLSearchParams()
          if (details.requestBody?.formData) {
            for (const k in details.requestBody.formData) {
              const values = details.requestBody.formData[k]
              if (Array.isArray(values)) {
                for (const value of values) {
                  formData.append(k, value)
                }
              } else if (values != null) {
                formData.append(k, values)
              }
            }
          }
          const formString =
            formData.toString() ||
            (details.requestBody?.raw?.[0]?.bytes
              ? new TextDecoder('utf-8').decode(new Uint8Array(details.requestBody.raw[0].bytes))
              : '')

          if (!formString) {
            logger.warn('arkose.request.missing-body')
            return
          }

          setUserConfig({
            chatgptArkoseReqUrl: details.url,
            chatgptArkoseReqForm: formString,
          }).catch(() => logger.error('arkose.config-save.failed'))
        }
      } catch {
        logger.error('web-request.listener.failed')
      }
    },
    {
      urls: ['https://*.openai.com/*', 'https://*.chatgpt.com/*'],
      types: ['xmlhttprequest'],
    },
    ['requestBody'],
  )

  // The side panel is a single global panel per window supplied by the manifest's
  // side_panel.default_path. Do not call sidePanel.setOptions({ tabId }) here: a
  // tab-specific option set creates a distinct panel instance per tab, which would
  // split Chat/Summary state across tabs of the same window.

  if (Browser.runtime?.onConnect?.addListener) {
    Browser.runtime.onConnect.addListener((port) => {
      if (port?.name === VIDEO_SUMMARY_OFFSCREEN_PORT_NAME) {
        try {
          authenticateVideoSummaryOffscreenPort({ port, runtime: getVideoSummaryRuntime() })
          videoSummaryOffscreenState.port = port
          videoSummaryOffscreenRpc.attachPort(port)
          videoSummaryOffscreenConnection.attach(port)
        } catch {
          port.disconnect()
        }
        return
      }

      videoSummaryRouter.handleConnect(port)
    })
  }

  if (Browser.tabs?.onRemoved?.addListener) {
    Browser.tabs.onRemoved.addListener((tabId) => {
      videoSummaryRouter.handleTabRemoved(tabId)
    })
  }
} catch {
  logger.error('listeners.setup.failed')
}

try {
  registerPortListener(
    async (session, port, config, isLatestSessionRequest, requestGenerationId, connectionPort) => {
      await executeApi(
        session,
        port,
        config,
        isLatestSessionRequest,
        requestGenerationId,
        connectionPort,
      )
    },
  )
} catch {
  logger.error('port-listener.register.failed')
}

try {
  registerCommands({ launchSidePanelChat: sidePanelChat.launchChat })
} catch {
  logger.error('commands.register.failed')
}

try {
  registerActionClick({ launchSidePanelChat: sidePanelChat.launchChat })
} catch {
  logger.error('action-click.register.failed')
}

registerMenus({ launchSidePanelChat: sidePanelChat.launchChat })
