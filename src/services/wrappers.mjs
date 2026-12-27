import {
  CLEARED_TOKEN_SAVED_ON_KEY,
  clearOldAccessToken,
  getUserConfig,
  isUsingBingWebModel,
  isUsingClaudeWebModel,
  RECOVERED_TOKEN_KEY,
  setAccessToken,
  TOKEN_DURATION,
} from '../config/index.mjs'
import Browser from 'webextension-polyfill'
import { getFixedT, t } from 'i18next'
import {
  FETCH_REQUEST_FAILED,
  FETCH_RESPONSE_STREAM_FAILED,
  INVALID_API_ENDPOINT,
} from '../utils/fetch-sse.mjs'
import { isAbortError } from '../utils/abort-error.mjs'
import { formatErrorMessage, formatErrorText } from '../utils/error-text.mjs'
import {
  apiModeToModelName,
  modelNameToApiMode,
  modelNameToDesc,
  modelNameToPresetPart,
  normalizeApiMode,
} from '../utils/model-name-convert.mjs'
import { acknowledgePortStop } from './apis/shared.mjs'
import { getGeminiContinuationRevision } from './apis/gemini-web-continuation.mjs'

async function fetchChatGptSessionAccessToken(signal) {
  let cookie = ''
  if (Browser.cookies && Browser.cookies.getAll) {
    cookie = (await Browser.cookies.getAll({ url: 'https://chatgpt.com/' }))
      .map(({ name, value }) => {
        return `${name}=${value}`
      })
      .join('; ')
  }
  const resp = await fetch('https://chatgpt.com/api/auth/session', {
    signal,
    credentials: 'include',
    headers: {
      ...(cookie && { Cookie: cookie }),
    },
  })
  if (resp.status === 403) {
    throw new Error('CLOUDFLARE')
  }
  const data = await resp.json().catch(() => ({}))
  if (!data?.accessToken) {
    throw new Error('UNAUTHORIZED')
  }
  return data.accessToken
}

// How long recovery waits for /api/auth/session before it reports UNAUTHORIZED; the next send
// tries again.
const SESSION_REFRESH_TIMEOUT = 10 * 1000

// The cached `accessToken` entry, recovery's replacement for that entry (same save time, and the
// same token unless the age-based clear emptied it), if any, and the token to send: the
// replacement until it expires, else the cached token. A replacement ages from its own recovery,
// not from the entry it replaced. An emptied entry keeps the save time it had before the clear.
// One storage read, so the entry and the replacement come from the same storage state.
async function readCachedChatGptAccessToken() {
  const {
    accessToken,
    tokenSavedOn: storedSavedOn,
    [CLEARED_TOKEN_SAVED_ON_KEY]: clearedSavedOn = storedSavedOn,
    [RECOVERED_TOKEN_KEY]: recovered,
  } = await Browser.storage.local.get([
    'accessToken',
    'tokenSavedOn',
    CLEARED_TOKEN_SAVED_ON_KEY,
    RECOVERED_TOKEN_KEY,
  ])
  const tokenSavedOn = accessToken ? storedSavedOn : clearedSavedOn
  const replacement =
    recovered?.rejectedSavedOn === tokenSavedOn &&
    (!accessToken || recovered?.rejected === accessToken)
      ? recovered?.token
      : undefined
  const isReplaced = !!replacement && Date.now() - recovered.savedOn <= TOKEN_DURATION
  return {
    accessToken,
    tokenSavedOn,
    replacement,
    isReplaced,
    token: isReplaced ? replacement : accessToken,
  }
}

/**
 * The token to send, and the save time of the cache entry it came from. A conversation passes
 * that save time to refreshRejectedChatGptAccessToken if the token is rejected.
 * @returns {Promise<{ token: string, tokenSavedOn: number }>}
 */
export async function getChatGptAccessTokenEntry() {
  const cached = await readCachedChatGptAccessToken()
  if (cached.isReplaced) return { token: cached.token, tokenSavedOn: cached.tokenSavedOn }
  await clearOldAccessToken()
  const { token, tokenSavedOn } = await readCachedChatGptAccessToken()
  if (token) {
    return { token, tokenSavedOn }
  } else {
    let accessToken
    try {
      accessToken = await fetchChatGptSessionAccessToken()
    } catch (error) {
      // Recovery may have stored a replacement since the read above.
      const latest = await readCachedChatGptAccessToken()
      if (latest.isReplaced) return { token: latest.token, tokenSavedOn: latest.tokenSavedOn }
      throw error
    }
    return { token: accessToken, tokenSavedOn: await setAccessToken(accessToken) }
  }
}

export async function getChatGptAccessToken() {
  return (await getChatGptAccessTokenEntry()).token
}

/**
 * Replace a token that ChatGPT rejected with a fresh one from /api/auth/session.
 * The replacement is used only while the cached `accessToken` entry is the one it replaced,
 * so any save by the chatgpt.com content script, even of the same token, takes precedence.
 * Nothing is refreshed if the cache entry's save time, newer or older, is not the one read with
 * the rejected token (rejectedTokenSavedOn, from getChatGptAccessTokenEntry), and the result is
 * dropped if the cache changed while the session request was pending. It expires TOKEN_DURATION
 * after the recovery, like a saved token, and any later token save clears it.
 * A session request answered with HTTP 403 rejects with CLOUDFLARE, and one that fails before
 * its response arrives rejects with that network error; one that gives no readable token or
 * takes longer than SESSION_REFRESH_TIMEOUT rejects with UNAUTHORIZED.
 * @param {string} rejectedToken
 * @param {number} [rejectedTokenSavedOn]
 */
export async function refreshRejectedChatGptAccessToken(rejectedToken, rejectedTokenSavedOn) {
  const before = await readCachedChatGptAccessToken()
  // A replacement that expired after it was sent is still the token that was rejected.
  if (rejectedToken !== before.token && rejectedToken !== before.replacement) return
  if (rejectedTokenSavedOn !== undefined && before.tokenSavedOn !== rejectedTokenSavedOn) return
  const controller = new AbortController()
  let timer
  // The deadline covers the whole wait (cookies, request, body), not only the fetch.
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('UNAUTHORIZED'))
    }, SESSION_REFRESH_TIMEOUT)
  })
  let token
  try {
    token = await Promise.race([fetchChatGptSessionAccessToken(controller.signal), deadline])
  } catch (error) {
    throw isAbortError(error) ? new Error('UNAUTHORIZED') : error
  } finally {
    clearTimeout(timer)
  }
  if (token === rejectedToken) return
  const after = await readCachedChatGptAccessToken()
  // The age-based clear empties the token but the entry's save time still matches: no new save.
  if (
    (after.accessToken && after.accessToken !== before.accessToken) ||
    after.tokenSavedOn !== before.tokenSavedOn ||
    after.replacement !== before.replacement
  )
    return
  await Browser.storage.local.set({
    [RECOVERED_TOKEN_KEY]: {
      rejected: before.accessToken,
      rejectedSavedOn: before.tokenSavedOn,
      token,
      savedOn: Date.now(),
    },
  })
}

export async function getBingAccessToken() {
  return (await Browser.cookies.get({ url: 'https://bing.com/', name: '_U' }))?.value
}

export async function getClaudeSessionKey() {
  return (await Browser.cookies.get({ url: 'https://claude.ai/', name: 'sessionKey' }))?.value
}

function isDisconnectedPortError(err) {
  if (!err || typeof err !== 'object') return false
  const message =
    typeof err.message === 'string' ? err.message.trim().toLowerCase().replace(/\.$/, '') : ''
  return (
    message === 'attempting to use a disconnected port object' ||
    message === 'attempt to postmessage on disconnected port' ||
    message === 'extension context invalidated'
  )
}

function formatErrorDetail(key, value, translate = t) {
  const label = translate(key) ?? key
  const detail = `\n\n${formatErrorText(value)}`
  return label.includes('%s') ? label.replace('%s', () => detail) : `${label}${detail}`
}

const transportErrorSummaryKeys = {
  [FETCH_REQUEST_FAILED]: 'The browser could not complete the request to the API endpoint.',
  [FETCH_RESPONSE_STREAM_FAILED]: 'The response stream from the API endpoint was interrupted.',
  [INVALID_API_ENDPOINT]: 'The configured API endpoint URL is invalid.',
}

const geminiWebDynamicErrors = [
  {
    pattern: /^Gemini Web: HTTP (\d+)\. Check your login and limits on Gemini\.$/,
    key: 'Gemini Web: HTTP {{status}}. Check your login and limits on Gemini.',
    valueKey: 'status',
  },
  {
    pattern: /^Gemini Web: This Google account cannot select models \((\d+)\)\.$/,
    key: 'Gemini Web: This Google account cannot select models ({{status}}).',
    valueKey: 'status',
  },
  {
    pattern:
      /^Gemini Web: The website rejected the request \((-?\d+)\)\. Check Gemini in your browser\.$/,
    key: 'Gemini Web: The website rejected the request ({{code}}). Check Gemini in your browser.',
    valueKey: 'code',
  },
]

function translateGeminiWebError(message, translate) {
  for (const { pattern, key, valueKey } of geminiWebDynamicErrors) {
    const match = pattern.exec(message)
    if (match) return translate(key, { [valueKey]: match[1] })
  }
  return translate(message)
}

export function handlePortError(session, port, err, translate = t) {
  const transportErrorSummaryKey = Object.prototype.hasOwnProperty.call(
    transportErrorSummaryKeys,
    err?.code,
  )
    ? transportErrorSummaryKeys[err.code]
    : undefined
  if (isAbortError(err)) return
  if (isDisconnectedPortError(err)) {
    console.warn('[handlePortError] Ignoring disconnected port error:', err.message)
    return
  }
  console.error(err)
  const postError = (error) => {
    try {
      port.postMessage({ error })
    } catch (postErr) {
      console.warn('[handlePortError] Failed to post error:', postErr)
    }
  }
  const message = typeof err?.message === 'string' ? err.message : ''
  if (transportErrorSummaryKey) {
    const details = [
      translate(transportErrorSummaryKey),
      translate('Check the API endpoint URL and service availability, then try again.'),
    ]
    if (err.requestOrigin)
      details.push(formatErrorDetail('API endpoint: %s', err.requestOrigin, translate))
    if (message) details.push(formatErrorDetail('Browser message: %s', message, translate))
    postError(details.join('\n\n'))
    return
  }
  if (err?.code === 'GEMINI_WEB_PROTOCOL_ERROR' && message) {
    postError(translateGeminiWebError(message, translate))
    return
  }
  const formattedMessage = formatErrorMessage(message)
  if (message) {
    if (
      ['message you submitted was too long', 'maximum context length'].some((m) =>
        message.includes(m),
      )
    )
      postError(translate('Exceeded maximum context length') + '\n\n' + formattedMessage)
    else if (['CaptchaChallenge', 'CAPTCHA'].some((m) => message.includes(m)))
      postError(translate('Bing CaptchaChallenge') + '\n\n' + formattedMessage)
    else if (['exceeded your current quota'].some((m) => message.includes(m)))
      postError(translate('Exceeded quota') + '\n\n' + formattedMessage)
    else if (['Rate limit reached'].some((m) => message.includes(m)))
      postError(translate('Rate limit') + '\n\n' + formattedMessage)
    else if (['authentication token has expired'].some((m) => message.includes(m)))
      postError('UNAUTHORIZED')
    else if (
      isUsingClaudeWebModel(session) &&
      ['Invalid authorization', 'Session key required'].some((m) => message.includes(m))
    )
      postError(
        translate('Please login at https://claude.ai first, and then click the retry button'),
      )
    else if (
      isUsingBingWebModel(session) &&
      ['/turing/conversation/create: failed to parse response body.'].some((m) =>
        message.includes(m),
      )
    )
      postError(translate('Please login at https://bing.com first'))
    else postError(formattedMessage)
  } else {
    const errMsg = JSON.stringify(err) ?? 'unknown error'
    if (isUsingBingWebModel(session) && errMsg.includes('isTrusted'))
      postError(translate('Please login at https://bing.com first'))
    else postError(formatErrorMessage(errMsg))
  }
}

export function claimLatestPortSessionRequest(port) {
  if (typeof port._abortSupersededSessionRequest === 'function') {
    port._abortSupersededSessionRequest()
  }
  const requestId = (port._latestSessionRequestId ?? 0) + 1
  port._latestSessionRequestId = requestId
  port._sessionRequestGeneration = (port._sessionRequestGeneration ?? 0) + 1
  port._stopAcknowledged = false
  return () => port._latestSessionRequestId === requestId
}

export function invalidateLatestPortSessionRequest(port) {
  port._latestSessionRequestId = (port._latestSessionRequestId ?? 0) + 1
}

function invalidateDisconnectedPortSessionRequests(port) {
  invalidateLatestPortSessionRequest(port)
  port._sessionRequestGeneration = (port._sessionRequestGeneration ?? 0) + 1
}

function createSessionRequestPort(port, proxyGenerationId, requestGenerationId, geminiRevision) {
  const sessionRequestGeneration = port._sessionRequestGeneration
  return new Proxy(port, {
    get(target, property, receiver) {
      if (property === 'postMessage') {
        return (message) => {
          if (
            target._sessionRequestGeneration !== sessionRequestGeneration &&
            message.geminiWebConversationUnsafe !== true &&
            message.geminiWebContinuationSubmitted !== true &&
            message.geminiWebContinuationSafe !== true
          ) {
            return
          }
          const safetyNotice =
            message.geminiWebConversationUnsafe === true ||
            message.geminiWebContinuationSubmitted === true ||
            message.geminiWebContinuationSafe === true
          target.postMessage({
            ...message,
            ...((safetyNotice || (message.done && message.session)) && geminiRevision
              ? { geminiWebContinuationRevision: geminiRevision }
              : {}),
            ...(proxyGenerationId === undefined ? {} : { proxyGenerationId }),
            ...(requestGenerationId === undefined ? {} : { requestGenerationId }),
          })
        }
      }
      return Reflect.get(target, property, receiver)
    },
  })
}

export function registerPortListener(executor, resolveStoredProviderMode) {
  Browser.runtime.onConnect.addListener((port) => {
    console.debug('connected')
    const onMessage = async (msg) => {
      console.debug('received msg', msg)
      if (msg.stop) {
        invalidateLatestPortSessionRequest(port)
        acknowledgePortStop(port, msg)
        return
      }
      const session = msg.session
      if (!session) return
      const isLatestSessionRequest = claimLatestPortSessionRequest(port)
      const revision = getGeminiContinuationRevision(
        session.geminiWeb_conversation ?? session.bard_conversationObj,
      )
      if (revision && port._geminiUnsafeRevisions?.has(revision)) {
        session.geminiWeb_conversationUnsafe = true
      }
      const requestPort = createSessionRequestPort(
        port,
        msg.proxyGenerationId,
        msg.requestGenerationId,
        revision,
      )
      let translate = t
      try {
        let config
        let providerReconciled = false
        if (
          resolveStoredProviderMode &&
          (msg.storedSession === true ||
            (msg.persistedApiMode?.groupName === 'customApiModelKeys' &&
              session.apiMode?.groupName === 'customApiModelKeys' &&
              session.sessionId))
        ) {
          const context = await resolveStoredProviderMode(session, msg.persistedApiMode)
          config = context.config
          const nextMode = context.apiMode
          if (!isLatestSessionRequest()) return
          if (context.geminiWeb_conversationUnsafe === true)
            session.geminiWeb_conversationUnsafe = true
          if (nextMode !== session.apiMode) {
            providerReconciled = nextMode?.providerId !== session.apiMode?.providerId
            session.apiMode = nextMode
            session.aiName = null
          }
        } else {
          config = await getUserConfig()
        }
        if (!isLatestSessionRequest()) return
        const language =
          config.preferredLanguage === 'auto' ? config.userLanguage : config.preferredLanguage
        translate = getFixedT(language)
        const requestedModelName = session.modelName
        if (!requestedModelName) session.modelName = config.modelName
        if (!session.apiMode && session.modelName !== 'customModel') {
          const usesGeminiPreset = modelNameToPresetPart(session.modelName) === 'bardWebFree'
          session.apiMode =
            usesGeminiPreset && (requestedModelName || !config.apiMode)
              ? modelNameToApiMode(session.modelName)
              : config.apiMode
        }
        if (session.apiMode) session.apiMode = normalizeApiMode(session.apiMode)
        if (!session.aiName)
          session.aiName = modelNameToDesc(
            session.apiMode ? apiModeToModelName(session.apiMode) : session.modelName,
            translate,
            config.customModelName,
          )
        requestPort.postMessage({ session, ...(providerReconciled ? { providerReconciled } : {}) })
        await executor(
          session,
          requestPort,
          config,
          isLatestSessionRequest,
          msg.requestGenerationId,
          port,
        )
      } catch (err) {
        if (isLatestSessionRequest()) handlePortError(session, requestPort, err, translate)
      }
    }

    const onDisconnect = () => {
      invalidateDisconnectedPortSessionRequests(port)
      console.debug('port disconnected, remove listener')
      port.onMessage.removeListener(onMessage)
      port.onDisconnect.removeListener(onDisconnect)
    }

    port.onMessage.addListener(onMessage)
    port.onDisconnect.addListener(onDisconnect)
  })
}
