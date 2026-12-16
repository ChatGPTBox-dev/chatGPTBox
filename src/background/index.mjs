import Browser from 'webextension-polyfill'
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
import { refreshMenu } from './menus.mjs'
import { registerCommands } from './commands.mjs'
import { registerActionClick } from './action-click.mjs'
import {
  CONSUME_SIDE_PANEL_REQUEST_TYPE,
  OPEN_SIDE_PANEL_CHAT_TYPE,
  createSidePanelChatController,
} from './side-panel-chat.mjs'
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
import { redactSensitiveFields } from './redact.mjs'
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
const videoSummaryLogger = {
  info(entry) {
    console.info('[background]', entry)
  },
  warn(entry) {
    console.warn('[background]', entry)
  },
  error(entry) {
    console.error('[background]', entry)
  },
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
  generateAnswersWithBingWebApi,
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
  generateTextWithModel: (args) => modelTextDispatcher.generateText(args),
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
    event: 'video-summary-offscreen.initial-reset-failed',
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
    console.debug(`[background] Attempting to connect to proxy tab: ${proxyTabId}`)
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
      } catch (e) {
        console.warn(
          '[background] Error removing old listeners from previous port.proxy instance:',
          e,
        )
      }
      try {
        if (typeof previousProxy.disconnect === 'function') {
          previousProxy.disconnect()
        }
      } catch (e) {
        console.warn('[background] Error disconnecting previous port.proxy instance:', e)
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
    console.debug(`[background] Successfully connected to proxy tab: ${proxyTabId}`)

    port._proxyOnMessage = (msg) => {
      const redactedMsg = redactSensitiveFields(msg)
      console.debug('[background] Message from proxy tab (redacted):', redactedMsg)
      if (port._reconnectAttempts) {
        port._reconnectAttempts = 0
        console.debug('[background] Reset reconnect attempts after successful proxy message.')
      }
      if (port._isClosed) {
        console.debug('[background] Main port closed; skipping proxy message.')
        return
      }
      if (!isCurrentProxyGenerationMessage(port, msg)) {
        console.debug('[background] Ignoring a message from a superseded proxy generation.')
        return
      }
      markProxyGenerationFinishedFromMessage(port, msg)
      try {
        port.postMessage(msg)
      } catch (e) {
        console.warn('[background] Failed to post message to main port (likely disconnected):', e)
      }
    }
    port._portOnMessage = (msg) => {
      if (msg?.session && !msg?.stop) {
        console.debug('[background] Session message handled by executeApi; skipping proxy forward.')
        return
      }
      const redactedMsg = redactSensitiveFields(msg)
      console.debug('[background] Message to proxy tab (redacted):', redactedMsg)
      if (port.proxy) {
        try {
          forwardProxyMessage(port, msg)
        } catch (e) {
          console.error(
            '[background] Error posting message to proxy tab in _portOnMessage:',
            e,
            redactedMsg,
          )
          if (!msg?.stop) {
            try {
              // Attempt to notify the original sender about the failure
              port.postMessage({
                error:
                  'Failed to forward message to target tab. Tab might be closed or an extension error occurred.',
              })
            } catch (notifyError) {
              console.error(
                '[background] Error sending forwarding failure notification back to original sender:',
                notifyError,
              )
            }
          }
        }
      } else {
        if (msg?.stop) interruptProxyGeneration(port)
        console.warn('[background] Port proxy not available to send message:', redactedMsg)
      }
    }

    port._proxyOnDisconnect = () => {
      console.warn(`[background] Proxy tab ${proxyTabId} disconnected.`)

      const proxyRef = port.proxy
      port.proxy = null
      port._proxyTabId = null
      if (interruptProxyGeneration(port)) {
        if (!port._isClosed) {
          try {
            port.postMessage(
              tagProxyRequestGeneration(port, { done: true, proxyDisconnected: true }),
            )
          } catch (e) {
            console.warn('[background] Error posting done on proxy disconnect:', e)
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
          } catch (e) {
            console.warn(
              '[background] Error removing _proxyOnMessage from disconnected proxyRef:',
              e,
            )
          }
        }
        if (port._proxyOnDisconnect) {
          try {
            proxyRef.onDisconnect.removeListener(port._proxyOnDisconnect)
          } catch (e) {
            console.warn(
              '[background] Error removing _proxyOnDisconnect from disconnected proxyRef:',
              e,
            )
          }
        }
      }

      port._reconnectAttempts = (port._reconnectAttempts || 0) + 1
      if (port._reconnectAttempts >= RECONNECT_CONFIG.MAX_ATTEMPTS) {
        console.error(
          `[background] Max reconnect attempts (${RECONNECT_CONFIG.MAX_ATTEMPTS}) reached for tab ${proxyTabId}. Giving up.`,
        )
        if (port._portOnMessage) {
          try {
            port.onMessage.removeListener(port._portOnMessage)
          } catch (e) {
            console.warn('[background] Error removing _portOnMessage on max retries:', e)
          }
        }
        if (port._portOnDisconnect) {
          try {
            port.onDisconnect.removeListener(port._portOnDisconnect)
          } catch (e) {
            console.warn('[background] Error removing _portOnDisconnect on max retries:', e)
          }
        }
        if (consumeProxyReconnectErrorSuppression(port)) {
          console.debug(
            '[background] Skipping reconnect error because the interrupted generation was already completed.',
          )
        } else {
          try {
            port.postMessage(
              tagProxyRequestGeneration(port, {
                error: `Connection to ChatGPT tab lost after ${RECONNECT_CONFIG.MAX_ATTEMPTS} attempts. Please refresh the page.`,
              }),
            )
          } catch (e) {
            console.warn('[background] Error sending final error message on max retries:', e)
          }
        }
        return
      }

      const delay =
        Math.pow(RECONNECT_CONFIG.BACKOFF_MULTIPLIER, port._reconnectAttempts - 1) *
        RECONNECT_CONFIG.BASE_DELAY_MS
      console.log(
        `[background] Attempting reconnect #${port._reconnectAttempts} in ${
          delay / 1000
        }s for tab ${proxyTabId}.`,
      )

      port._reconnectTimerId = setTimeout(async () => {
        if (port._isClosed) {
          console.debug('[background] Main port closed; skipping proxy reconnect.')
          return
        }
        port._reconnectTimerId = null
        try {
          await Browser.tabs.get(proxyTabId)
        } catch (error) {
          console.warn(
            `[background] Proxy tab ${proxyTabId} no longer exists. Aborting reconnect.`,
            error,
          )
          return
        }
        if (shouldSkipProxyReconnect(port)) {
          console.debug('[background] Proxy already replaced; skipping stale reconnect callback.')
          return
        }
        console.debug(
          `[background] Retrying connection to tab ${proxyTabId}, attempt ${port._reconnectAttempts}.`,
        )
        try {
          setPortProxy(port, proxyTabId)
        } catch (error) {
          console.warn(`[background] Error reconnecting to tab ${proxyTabId}:`, error)
        }
      }, delay)
    }

    port._portOnDisconnect = () => {
      console.log(
        '[background] Main port disconnected (e.g. popup/sidebar closed). Cleaning up proxy connections and listeners.',
      )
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
        } catch (e) {
          console.warn('[background] Error removing _portOnMessage on main port disconnect:', e)
        }
      }
      const proxyRef = port.proxy
      if (proxyRef) {
        if (port._proxyOnMessage) {
          try {
            proxyRef.onMessage.removeListener(port._proxyOnMessage)
          } catch (e) {
            console.warn(
              '[background] Error removing _proxyOnMessage from proxyRef on main port disconnect:',
              e,
            )
          }
        }
        if (port._proxyOnDisconnect) {
          try {
            proxyRef.onDisconnect.removeListener(port._proxyOnDisconnect)
          } catch (e) {
            console.warn(
              '[background] Error removing _proxyOnDisconnect from proxyRef on main port disconnect:',
              e,
            )
          }
        }
        try {
          proxyRef.disconnect()
        } catch (e) {
          console.warn('[background] Error disconnecting proxyRef on main port disconnect:', e)
        }
        port.proxy = null
        port._proxyTabId = null
      }
      if (port._portOnDisconnect) {
        try {
          port.onDisconnect.removeListener(port._portOnDisconnect)
        } catch (e) {
          console.warn('[background] Error removing _portOnDisconnect on main port disconnect:', e)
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
        console.debug('[background] Reset reconnect attempts after stable proxy connection.')
      }
      clearProxyReconnectErrorSuppression(port)
    }, RECONNECT_CONFIG.STABLE_CONNECT_RESET_DELAY_MS)
  } catch (error) {
    console.error(`[background] Error in setPortProxy for tab ${proxyTabId}:`, error)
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
  console.log(
    `[background] executeApi called for model: ${session.modelName}, apiMode: ${session.apiMode}`,
  )
  const redactedSession = redactSensitiveFields(session)
  const redactedConfig = redactSensitiveFields(config)
  console.debug('[background] Full session details (redacted):', redactedSession)
  console.debug('[background] Full config details (redacted):', redactedConfig)
  if (session.apiMode) {
    console.debug(
      '[background] Session apiMode details (redacted):',
      redactSensitiveFields(session.apiMode),
    )
  }
  try {
    if (isUsingChatgptWebModel(session)) {
      console.debug('[background] Using ChatGPT Web Model')
      let tabId
      if (
        config.chatgptTabId &&
        config.customChatGptWebApiUrl === defaultConfig.customChatGptWebApiUrl
      ) {
        try {
          const tab = await Browser.tabs.get(config.chatgptTabId)
          if (tab) tabId = tab.id
        } catch (e) {
          console.warn(
            `[background] Failed to get ChatGPT tab with ID ${config.chatgptTabId}:`,
            e.message,
          )
        }
      }
      if (tabId) {
        const proxyPort = connectionPort
        if (!isLatestSessionRequest()) {
          console.debug('[background] Skipping a superseded ChatGPT Web session request.')
          return
        }
        console.debug(`[background] ChatGPT Tab ID ${tabId} found.`)
        const hasMatchingProxy = Boolean(proxyPort.proxy && proxyPort._proxyTabId === tabId)
        if (!hasMatchingProxy) {
          if (proxyPort.proxy) {
            console.debug(
              `[background] Existing proxy tab ${proxyPort._proxyTabId} does not match ${tabId}; reconnecting.`,
            )
          } else {
            console.debug('[background] port.proxy not found, calling setPortProxy.')
          }
          setPortProxy(proxyPort, tabId)
        }
        if (proxyPort.proxy && proxyPort._proxyTabId === tabId) {
          if (hasMatchingProxy) {
            console.debug('[background] Proxy already established; forwarding session.')
          }
          console.debug('[background] Posting message to proxy tab:', { session: redactedSession })
          try {
            postProxySession(proxyPort, session, requestGenerationId)
          } catch (e) {
            console.warn(
              '[background] Error posting message to existing proxy tab in executeApi (ChatGPT Web Model):',
              e,
              '. Attempting to reconnect.',
              { session: redactedSession },
            )
            setPortProxy(proxyPort, tabId)
            if (proxyPort.proxy) {
              console.debug('[background] Proxy re-established. Attempting to post message again.')
              try {
                postProxySession(proxyPort, session, requestGenerationId)
                console.info('[background] Successfully posted session after proxy reconnection.')
              } catch (e2) {
                console.error(
                  '[background] Error posting message even after proxy reconnection:',
                  e2,
                  { session: redactedSession },
                )
                try {
                  port.postMessage({
                    error:
                      'Failed to communicate with ChatGPT tab after reconnection attempt. Try refreshing the page.',
                  })
                } catch (notifyError) {
                  console.error(
                    '[background] Error sending final communication failure notification back:',
                    notifyError,
                  )
                }
              }
            } else {
              console.error(
                '[background] Failed to re-establish proxy connection. Cannot send session.',
              )
              try {
                port.postMessage({
                  error:
                    'Could not re-establish connection to ChatGPT tab. Try refreshing the page.',
                })
              } catch (notifyError) {
                console.error(
                  '[background] Error sending re-establishment failure notification back:',
                  notifyError,
                )
              }
            }
          }
        } else {
          console.error(
            '[background] Failed to send message: port.proxy is still not available after initial setPortProxy attempt.',
          )
          try {
            port.postMessage({
              error: 'Failed to initialize connection to ChatGPT tab. Try refreshing the page.',
            })
          } catch (notifyError) {
            console.error(
              '[background] Error sending initial connection failure notification back:',
              notifyError,
            )
          }
        }
      } else {
        console.debug('[background] No valid ChatGPT Tab ID found. Using direct API call.')
        const accessToken = await getChatGptAccessToken()
        if (!isLatestSessionRequest()) {
          console.debug('[background] Skipping a superseded direct ChatGPT Web session request.')
          return
        }
        await generateAnswersWithChatgptWebApi(port, session.question, session, accessToken)
      }
    } else if (isUsingClaudeWebModel(session)) {
      console.debug('[background] Using Claude Web Model')
      const sessionKey = await getClaudeSessionKey()
      if (!isLatestSessionRequest()) return
      await generateAnswersWithClaudeWebApi(port, session.question, session, sessionKey)
    } else if (isUsingMoonshotWebModel(session)) {
      console.debug('[background] Using Moonshot Web Model')
      await generateAnswersWithMoonshotWebApi(port, session.question, session, config)
    } else if (isUsingBingWebModel(session)) {
      console.debug('[background] Using Bing Web Model')
      const accessToken = await getBingAccessToken()
      if (!isLatestSessionRequest()) return
      if (isUsingModelName('bingFreeSydney', session)) {
        console.debug('[background] Using Bing Free Sydney model')
        await generateAnswersWithBingWebApi(port, session.question, session, accessToken, true)
      } else {
        await generateAnswersWithBingWebApi(port, session.question, session, accessToken)
      }
    } else if (isUsingGeminiWebModel(session)) {
      console.debug('[background] Using Gemini Web Model')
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
      console.debug('[background] Using OpenAI-compatible API provider')
      await generateAnswersWithOpenAICompatibleApi(port, session.question, session, config)
    } else if (isUsingClaudeApiModel(session)) {
      console.debug('[background] Using Anthropic API Model')
      await generateAnswersWithClaudeApi(port, session.question, session)
    } else if (isUsingAzureOpenAiApiModel(session)) {
      console.debug('[background] Using Azure OpenAI API Model')
      await generateAnswersWithAzureOpenaiApi(port, session.question, session)
    } else if (isUsingGithubThirdPartyApiModel(session)) {
      console.debug('[background] Using Github Third Party API Model')
      await generateAnswersWithWaylaidwandererApi(port, session.question, session)
    } else {
      console.warn('[background] Unknown model or session configuration:', redactedSession)
      port.postMessage({ error: 'Unknown model configuration' })
    }
  } catch (error) {
    console.error(`[background] Error in executeApi for model ${session.modelName}:`, error)
    throw error
  }
}

async function handleRuntimeMessage(message, sender) {
  console.debug('[background] Received message type:', message?.type, 'from sender:', sender?.id)
  try {
    switch (message.type) {
      case 'FEEDBACK': {
        console.log('[background] Processing FEEDBACK message')
        const token = await getChatGptAccessToken()
        await sendMessageFeedback(token, message.data)
        break
      }
      case 'DELETE_CONVERSATION': {
        console.log('[background] Processing DELETE_CONVERSATION message')
        const token = await getChatGptAccessToken()
        await deleteConversation(token, message.data.conversationId)
        break
      }
      case 'NEW_URL': {
        console.log('[background] Processing NEW_URL message:', message.data)
        await Browser.tabs.create({
          url: message.data.url,
          pinned: message.data.pinned,
        })
        if (message.data.jumpBack) {
          const jumpBackTabId = sender.tab?.id
          if (!jumpBackTabId) {
            console.warn('[background] NEW_URL jumpBack missing sender tab id:', sender)
            return null
          }
          console.debug('[background] Setting jumpBackTabId:', jumpBackTabId)
          await setUserConfig({
            notificationJumpBackTabId: jumpBackTabId,
          })
        }
        break
      }
      case 'SET_CHATGPT_TAB': {
        const chatgptTabId = sender.tab?.id
        console.log('[background] Processing SET_CHATGPT_TAB message. Tab ID:', chatgptTabId)
        if (!chatgptTabId) {
          console.warn('[background] SET_CHATGPT_TAB missing sender tab id:', sender)
          break
        }
        await setUserConfig({
          chatgptTabId,
        })
        break
      }
      case 'ACTIVATE_URL':
        console.log('[background] Processing ACTIVATE_URL message:', message.data)
        await Browser.tabs.update(message.data.tabId, { active: true })
        break
      case 'OPEN_URL':
        console.log('[background] Processing OPEN_URL message:', message.data)
        openUrl(message.data.url)
        break
      case 'OPEN_CHAT_WINDOW': {
        console.log('[background] Processing OPEN_CHAT_WINDOW message')
        const config = await getUserConfig()
        const url = Browser.runtime.getURL('IndependentPanel.html')
        const tabs = await Browser.tabs.query({ url: url, windowType: 'popup' })
        if (!config.alwaysCreateNewConversationWindow && tabs.length > 0) {
          console.debug('[background] Focusing existing chat window:', tabs[0].windowId)
          await Browser.windows.update(tabs[0].windowId, { focused: true })
        } else {
          console.debug('[background] Creating new chat window.')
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
        console.log('[background] Processing REFRESH_MENU message')
        refreshMenu()
        break
      case 'PIN_TAB': {
        console.log('[background] Processing PIN_TAB message:', message.data)
        const data = message.data ?? {}
        let tabId = data.tabId ?? sender.tab?.id
        if (tabId) {
          await Browser.tabs.update(tabId, { pinned: true })
          if (data.saveAsChatgptConfig) {
            console.debug('[background] Saving pinned tab as ChatGPT config tab:', tabId)
            await setUserConfig({ chatgptTabId: tabId })
          }
        } else {
          console.warn('[background] No tabId found for PIN_TAB message.')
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
          console.warn(
            '[background] Rejecting VIDEO_SUMMARY_MEDIAKIT_KEY_STATE from non-popup sender:',
            sender,
          )
          return { message: 'Unauthorized sender' }
        }
        return mediaKitGateway.getKeyState()
      }
      case 'VIDEO_SUMMARY_SET_MEDIAKIT_KEY': {
        if (!isPopupSender(sender)) {
          console.warn(
            '[background] Rejecting VIDEO_SUMMARY_SET_MEDIAKIT_KEY from non-popup sender:',
            sender,
          )
          return { message: 'Unauthorized sender' }
        }
        await mediaKitGateway.setKey(message.data?.apiKey)
        return mediaKitGateway.getKeyState()
      }
      case 'VIDEO_SUMMARY_DELETE_MEDIAKIT_KEY': {
        if (!isPopupSender(sender)) {
          console.warn(
            '[background] Rejecting VIDEO_SUMMARY_DELETE_MEDIAKIT_KEY from non-popup sender:',
            sender,
          )
          return { message: 'Unauthorized sender' }
        }
        await mediaKitGateway.deleteKey()
        return mediaKitGateway.getKeyState()
      }
      case 'FETCH': {
        if (!isTrustedExtensionSender(sender)) {
          console.warn('[background] Rejecting FETCH message from untrusted sender:', sender)
          return [null, { message: 'Unauthorized sender' }]
        }

        const fetchInput =
          message.data?.input instanceof URL ? message.data.input.toString() : message.data?.input
        if (typeof fetchInput !== 'string') {
          console.warn('[background] Invalid FETCH input:', message.data?.input)
          return [null, { message: 'Invalid fetch input' }]
        }
        let validatedUrl
        try {
          const url = new URL(fetchInput)
          if (url.protocol !== 'https:' && url.protocol !== 'http:') {
            console.warn('[background] Rejecting FETCH for non-http(s) URL:', fetchInput)
            return [null, { message: 'Unsupported fetch protocol' }]
          }
          validatedUrl = url.toString()
        } catch (error) {
          console.warn('[background] Invalid FETCH input URL:', fetchInput, error)
          return [null, { message: 'Invalid fetch URL' }]
        }

        console.log('[background] Processing FETCH message for URL:', validatedUrl)
        if (validatedUrl.includes('bing.com')) {
          console.debug('[background] Fetching Bing access token for FETCH message.')
          const accessToken = await getBingAccessToken()
          await setUserConfig({ bingAccessToken: accessToken })
        }

        try {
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
            console.warn(
              `[background] FETCH received error status: ${response.status} for ${validatedUrl}`,
            )
          }
          console.debug(
            `[background] FETCH successful for ${validatedUrl}, status: ${response.status}`,
          )
          return [responseObject, null]
        } catch (error) {
          console.error(`[background] FETCH error for ${validatedUrl}:`, error)
          return [null, { message: error.message }]
        }
      }
      case 'GET_COOKIE': {
        const senderId = sender?.id
        if (!senderId || senderId !== Browser.runtime.id) {
          console.warn('[background] Rejecting GET_COOKIE message from untrusted sender:', sender)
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
          console.warn('[background] Rejecting GET_COOKIE with invalid payload:', message.data)
          return null
        }

        let cookieUrl
        try {
          cookieUrl = new URL(cookieUrlInput.trim())
        } catch (error) {
          console.warn('[background] Rejecting GET_COOKIE with invalid URL:', cookieUrlInput)
          return null
        }
        if (cookieUrl.protocol !== 'http:' && cookieUrl.protocol !== 'https:') {
          console.warn(
            '[background] Rejecting GET_COOKIE with disallowed protocol:',
            cookieUrl.protocol,
          )
          return null
        }

        const cookieName = cookieNameInput.trim()
        console.debug('[background] Processing GET_COOKIE message for:', cookieUrl.href)
        try {
          const cookie = await Browser.cookies.get({
            url: cookieUrl.href,
            name: cookieName,
          })
          console.debug('[background] Cookie found:', cookie ? 'yes' : 'no')
          return cookie?.value
        } catch (error) {
          console.error(
            `[background] Error getting cookie ${cookieName} for ${cookieUrl.href}:`,
            error,
          )
          return null
        }
      }
      default:
        console.warn('[background] Unknown message type received:', message.type)
    }
  } catch (error) {
    console.error(
      `[background] Error processing message type ${message.type}:`,
      error,
      'Original message:',
      message,
    )
    if (message.type === 'FETCH') {
      return [null, { message: error.message }]
    }
  }
}

Browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === SESSION_STORE_REQUEST_TYPE) {
    return sessionRouter.handle(message, sender)
  }
  if (message?.type === OPEN_SIDE_PANEL_CHAT_TYPE) {
    if (!isTrustedExtensionSender(sender)) {
      console.warn('[background] Rejecting OPEN_SIDE_PANEL_CHAT from untrusted sender:', sender)
      return Promise.resolve({ ok: false })
    }
    const data = message.data && typeof message.data === 'object' ? message.data : {}
    // Call synchronously to preserve Chrome's user gesture for chrome.sidePanel.open().
    const { openPromise } = sidePanelChat.launchChat({
      tab: sender?.tab,
      itemId: typeof data.itemId === 'string' ? data.itemId : null,
      selectionText: typeof data.selectionText === 'string' ? data.selectionText : '',
      prompt: typeof data.prompt === 'string' ? data.prompt : null,
      session: data.session && typeof data.session === 'object' ? data.session : null,
      sessionName: typeof data.sessionName === 'string' ? data.sessionName : null,
    })
    return openPromise.then(() => ({ ok: true })).catch(() => ({ ok: false }))
  }
  if (message?.type === CONSUME_SIDE_PANEL_REQUEST_TYPE) {
    if (!isTrustedExtensionSender(sender)) {
      console.warn(
        '[background] Rejecting CONSUME_SIDE_PANEL_REQUEST from untrusted sender:',
        sender,
      )
      return Promise.resolve(null)
    }
    return Promise.resolve(sidePanelChat.consumePendingRequest(message.data?.id))
  }
  return handleRuntimeMessage(message, sender)
})

try {
  Browser.webRequest.onBeforeRequest.addListener(
    (details) => {
      try {
        console.debug('[background] onBeforeRequest triggered for URL:', details.url)
        if (
          details.url.includes('/public_key') &&
          !details.url.includes(defaultConfig.chatgptArkoseReqParams)
        ) {
          console.log('[background] Capturing Arkose public_key request:', details.url)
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
            console.warn(
              '[background] Arkose request captured without body; skipping config update.',
            )
            return
          }

          setUserConfig({
            chatgptArkoseReqUrl: details.url,
            chatgptArkoseReqForm: formString,
          })
            .then(() => {
              console.log('[background] Arkose req url and form saved successfully.')
            })
            .catch((e) => console.error('[background] Error saving Arkose req url and form:', e))
        }
      } catch (error) {
        console.error('[background] Error in onBeforeRequest listener callback:', error, details)
      }
    },
    {
      urls: ['https://*.openai.com/*', 'https://*.chatgpt.com/*'],
      types: ['xmlhttprequest'],
    },
    ['requestBody'],
  )

  Browser.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    const outerTryCatchError = (error) => {
      console.error(
        '[background] Error in tabs.onUpdated listener callback (outer):',
        error,
        tabId,
        info,
      )
    }
    try {
      if (!tab.url) {
        console.debug(
          `[background] Skipping side panel update for tabId: ${tabId}. Tab URL: ${tab.url}, Info Status: ${info.status}`,
        )
        return
      }
      console.debug(
        `[background] tabs.onUpdated event for tabId: ${tabId}, status: ${info.status}, url: ${tab.url}. Proceeding with side panel update.`,
      )

      let sidePanelSet = false
      try {
        if (Browser.sidePanel && typeof Browser.sidePanel.setOptions === 'function') {
          await Browser.sidePanel.setOptions({
            tabId,
            path: 'IndependentPanel.html',
            enabled: true,
          })
          console.debug(
            `[background] Side panel options set for tab ${tabId} using Browser.sidePanel`,
          )
          sidePanelSet = true
        }
      } catch (browserError) {
        console.warn('[background] Browser.sidePanel.setOptions failed:', browserError.message)
      }

      if (!sidePanelSet) {
        console.debug('[background] Attempting chrome.sidePanel.setOptions as fallback.')
        const chromeApi = globalThis.chrome
        if (chromeApi?.sidePanel && typeof chromeApi.sidePanel.setOptions === 'function') {
          try {
            await chromeApi.sidePanel.setOptions({
              tabId,
              path: 'IndependentPanel.html',
              enabled: true,
            })
            console.debug(
              `[background] Side panel options set for tab ${tabId} using chrome.sidePanel`,
            )
            sidePanelSet = true
          } catch (chromeError) {
            console.error(
              '[background] chrome.sidePanel.setOptions also failed:',
              chromeError.message,
            )
          }
        }
      }

      if (!sidePanelSet) {
        console.warn(
          '[background] SidePanel API (Browser.sidePanel or chrome.sidePanel) not available or setOptions failed in this browser. Side panel options not set for tab:',
          tabId,
        )
      }
    } catch (error) {
      outerTryCatchError(error)
    }
  })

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
} catch (error) {
  console.error('[background] Error setting up webRequest or tabs listeners:', error)
}

try {
  registerPortListener(
    async (session, port, config, isLatestSessionRequest, requestGenerationId, connectionPort) => {
      console.debug(
        `[background] Port listener triggered for session: ${session.modelName}, port: ${port.name}`,
      )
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
  console.log('[background] Port listener registered successfully.')
} catch (error) {
  console.error('[background] Error registering port listener:', error)
}

try {
  registerCommands({ launchSidePanelChat: sidePanelChat.launchChat })
  console.log('[background] Commands registered successfully.')
} catch (error) {
  console.error('[background] Error registering commands:', error)
}

try {
  registerActionClick({ launchSidePanelChat: sidePanelChat.launchChat })
  console.log('[background] Action click handler registered successfully.')
} catch (error) {
  console.error('[background] Error registering action click handler:', error)
}

try {
  refreshMenu({ launchSidePanelChat: sidePanelChat.launchChat })
  console.log('[background] Menu refreshed successfully.')
} catch (error) {
  console.error('[background] Error refreshing menu:', error)
}
