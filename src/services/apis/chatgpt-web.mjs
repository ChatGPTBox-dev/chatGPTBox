// web version

import { fetchSSE } from '../../utils/fetch-sse.mjs'
import { isEmpty } from 'lodash-es'
import { getUserConfig, Models } from '../../config/index.mjs'
import { refreshRejectedChatGptAccessToken } from '../wrappers.mjs'
import { pushRecord, setAbortController } from './shared.mjs'
import Browser from 'webextension-polyfill'
import { v4 as uuidv4 } from 'uuid'
import { t } from 'i18next'
import { sha3_512 } from 'js-sha3'
import randomInt from 'random-int'
import { getModelValue } from '../../utils/model-name-convert.mjs'

async function request(token, method, path, data, config = null, signal) {
  const apiUrl = (config ?? (await getUserConfig())).customChatGptWebApiUrl
  const response = await fetch(`${apiUrl}/backend-api${path}`, {
    method,
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  })
  const responseText = await response.text()
  console.debug(`request: ${path}`, responseText)
  return { response, responseText }
}

const cleanupTimeout = 10_000

async function cleanupRequest(token, method, path, data, config) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), cleanupTimeout)
  try {
    const { response } = await request(token, method, path, data, config, controller.signal)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } finally {
    clearTimeout(timer)
  }
}

export async function sendMessageFeedback(token, data) {
  await request(token, 'POST', '/conversation/message_feedback', data)
}

export async function setConversationProperty(
  token,
  conversationId,
  propertyObject,
  config = null,
) {
  await cleanupRequest(token, 'PATCH', `/conversation/${conversationId}`, propertyObject, config)
}

export async function deleteConversation(token, conversationId, config = null) {
  if (conversationId)
    await setConversationProperty(token, conversationId, { is_visible: false }, config)
}

export async function sendModerations(token, question, conversationId, messageId) {
  await request(token, 'POST', `/moderations`, {
    conversation_id: conversationId,
    input: question,
    message_id: messageId,
    model: 'text-moderation-playground',
  })
}

export async function getModels(token, config = null) {
  const response = JSON.parse(
    (await request(token, 'GET', '/models', undefined, config)).responseText,
  )
  if (response.models) return response.models.map((m) => m.slug)
}

export async function getRequirements(accessToken, config = null) {
  const response = JSON.parse(
    (await request(accessToken, 'POST', '/sentinel/chat-requirements', undefined, config))
      .responseText,
  )
  if (response) {
    return response
  }
}

export async function getArkoseToken(config) {
  if (!config.chatgptArkoseReqUrl)
    throw new Error(
      t('Please login at https://chatgpt.com first') +
        '\n\n' +
        t(
          "Please keep https://chatgpt.com open and try again. If it still doesn't work, type some characters in the input box of chatgpt web page and try again.",
        ),
    )
  const arkoseToken = await fetch(
    config.chatgptArkoseReqUrl + '?' + config.chatgptArkoseReqParams,
    {
      method: 'POST',
      body: config.chatgptArkoseReqForm,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
    },
  )
    .then((resp) => resp.json())
    .then((resp) => resp.token)
    .catch(() => null)
  if (!arkoseToken)
    throw new Error(
      t('Failed to get arkose token.') +
        '\n\n' +
        t(
          "Please keep https://chatgpt.com open and try again. If it still doesn't work, type some characters in the input box of chatgpt web page and try again.",
        ),
    )
  return arkoseToken
}

// https://github.com/tctien342/chatgpt-proxy/blob/9147a4345b34eece20681f257fd475a8a2c81171/src/openai.ts#L103
// https://github.com/zatxm/aiproxy
function generateProofToken(seed, diff, userAgent) {
  const cores = [1, 2, 4]
  const screens = [3008, 4010, 6000]
  const reacts = [
    '_reactListeningcfilawjnerp',
    '_reactListening9ne2dfo1i47',
    '_reactListening410nzwhan2a',
  ]
  const acts = ['alert', 'ontransitionend', 'onprogress']

  const core = cores[randomInt(0, cores.length)]
  const screen = screens[randomInt(0, screens.length)] + core
  const react = cores[randomInt(0, reacts.length)]
  const act = screens[randomInt(0, acts.length)]

  const parseTime = new Date().toString()

  const config = [
    screen,
    parseTime,
    4294705152,
    0,
    userAgent,
    'https://tcr9i.chat.openai.com/v2/35536E1E-65B4-4D96-9D97-6ADB7EFF8147/api.js',
    'dpl=1440a687921de39ff5ee56b92807faaadce73f13',
    'en',
    'en-US',
    4294705152,
    'plugins−[object PluginArray]',
    react,
    act,
  ]

  const diffLen = diff.length

  for (let i = 0; i < 200000; i++) {
    config[3] = i
    const jsonData = JSON.stringify(config)
    // eslint-disable-next-line no-undef
    const base = Buffer.from(jsonData).toString('base64')
    const hashValue = sha3_512.create().update(seed + base)

    if (hashValue.hex().substring(0, diffLen) <= diff) {
      const result = 'gAAAAAB' + base
      return result
    }
  }

  // eslint-disable-next-line no-undef
  const fallbackBase = Buffer.from(`"${seed}"`).toString('base64')
  return 'gAAAAABwQ8Lk5FbGpA2NcR9dShT6gYjU7VxZ4D' + fallbackBase
}

export async function isNeedWebsocket(accessToken, config = null) {
  return (
    await request(accessToken, 'GET', '/accounts/check/v4-2023-04-27', undefined, config)
  ).responseText.includes('shared_websocket')
}

function isOfficialChatGptWebUrl(apiUrl) {
  try {
    return new URL(apiUrl).origin === 'https://chatgpt.com'
  } catch {
    return false
  }
}

// A 401 from chatgpt.com, or a token_expired 401 from a custom endpoint, means the session
// token was rejected: fetch a fresh one from /api/auth/session for the next request. A refresh
// that fails for another reason (CLOUDFLARE, a network error) reports that error instead.
// readBody is only called for a custom endpoint: a chatgpt.com 401 is decided by its status, so
// recovery starts even if the error body never finishes, and the unread body is cancelled
// without waiting for the cancellation.
async function throwIfSessionRejected(resp, readBody, apiUrl, accessToken, tokenEntry) {
  if (resp.status !== 401) return
  if (isOfficialChatGptWebUrl(apiUrl)) {
    resp.body?.cancel().catch(() => {})
  } else {
    const body = await readBody()
    if (body?.detail?.code !== 'token_expired' && body?.error?.code !== 'token_expired') return
  }
  await refreshRejectedChatGptAccessToken(accessToken, tokenEntry)
  throw new Error('UNAUTHORIZED')
}

export async function sendWebsocketConversation(accessToken, options, tokenEntry, config = null) {
  const apiUrl = (config ?? (await getUserConfig())).customChatGptWebApiUrl
  const resp = await fetch(`${apiUrl}/backend-api/conversation`, options)
  let parseError
  let body
  const readBody = () =>
    (body ??= resp.json().catch((error) => {
      parseError = error
      return {}
    }))
  await throwIfSessionRejected(resp, readBody, apiUrl, accessToken, tokenEntry)
  const response = await readBody()
  if (parseError) throw parseError
  console.debug(`request: ws /conversation`, response)
  return { conversationId: response.conversation_id, wsRequestId: response.websocket_request_id }
}

export async function stopWebsocketConversation(
  accessToken,
  conversationId,
  wsRequestId,
  config = null,
) {
  await cleanupRequest(
    accessToken,
    'POST',
    '/stop_conversation',
    {
      conversation_id: conversationId,
      websocket_request_id: wsRequestId,
    },
    config,
  )
}

// Keep one reusable connection. An older generation may still be receiving
// messages on its own socket when another endpoint becomes active.
let currentConnection
const pendingCleanups = new Set()

export async function waitForChatGptCleanup(config, conversationId) {
  if (!conversationId) return
  for (const pending of pendingCleanups) {
    if (
      pending.endpoint === config.customChatGptWebApiUrl &&
      pending.conversationId === conversationId
    )
      await pending.done
  }
}

const connectionError = 'The browser could not complete the request to the API endpoint.'

export async function registerWebsocket(accessToken, config = null, callback) {
  config ??= await getUserConfig()
  const endpoint = config.customChatGptWebApiUrl
  if (
    currentConnection &&
    currentConnection.socket.readyState === WebSocket.OPEN &&
    currentConnection.endpoint === endpoint &&
    currentConnection.accessToken === accessToken &&
    Date.now() < currentConnection.expiresAt - 300000
  ) {
    if (callback) currentConnection.callbacks.add(callback)
    return currentConnection
  }

  const response = JSON.parse(
    (await request(accessToken, 'POST', '/register-websocket', undefined, config)).responseText,
  )
  if (!response.wss_url) throw new Error(connectionError)
  let socket
  try {
    socket = new WebSocket(response.wss_url)
  } catch {
    throw new Error(connectionError)
  }
  const connection = {
    endpoint,
    accessToken,
    socket,
    callbacks: new Set(),
    expiresAt: Date.parse(response.expires_at),
  }
  socket.onmessage = (event) => connection.callbacks.forEach((callback) => callback(event))
  await new Promise((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = () => reject(new Error(connectionError))
    socket.onclose = () => {
      connection.closed = true
      if (currentConnection === connection) currentConnection = null
      for (const listener of connection.callbacks) listener.onClose?.()
      connection.callbacks.clear()
      reject(new Error(connectionError))
    }
  })
  if (connection.closed || socket.readyState !== WebSocket.OPEN) throw new Error(connectionError)
  if (callback) connection.callbacks.add(callback)
  const previous = currentConnection
  currentConnection = connection
  if (previous && !previous.callbacks.size) previous.socket.close?.()
  return connection
}

/**
 * @param {Runtime.Port} port
 * @param {string} question
 * @param {Session} session
 * @param {string} accessToken
 * @param {{tokenSavedOn?: number, entryId?: string}} [tokenEntry] identity of the cached token
 * @param {UserConfig} [config]
 */
export async function generateAnswersWithChatgptWebApi(
  port,
  question,
  session,
  accessToken,
  tokenEntry,
  config = null,
) {
  let connection
  let wsCallback
  let interrupted = false
  let cancelled = false
  let canCleanUp = false
  let cancelPendingPost
  let cleanController = () => {}
  const removeWebsocketCallback = () => {
    if (!wsCallback) return
    connection.callbacks.delete(wsCallback)
    if (!connection.closed && connection !== currentConnection && !connection.callbacks.size)
      connection.socket.close?.()
    wsCallback = null
  }
  const stopWebsocketRequest = async (conversationId, wsRequestId) => {
    if (!conversationId || !wsRequestId) return false
    try {
      await stopWebsocketConversation(accessToken, conversationId, wsRequestId, config)
      return true
    } catch (error) {
      console.warn('[chatgpt-web] Failed to stop WebSocket conversation:', error)
      return false
    }
  }
  const autoClean = (conversationId) => {
    if (!session.autoClean || !conversationId) return
    return deleteConversation(accessToken, conversationId, config).catch((error) => {
      console.warn('[chatgpt-web] Failed to clean up conversation:', error)
    })
  }
  const cancel = (disconnect) => {
    cancelled = true
    removeWebsocketCallback()
    cleanController()
    // An interrupted turn owns its POST and cleanup until it finishes or times out.
    if (!canCleanUp || interrupted) return
    if (cancelPendingPost) return cancelPendingPost(disconnect)
    if (disconnect) autoClean(session.conversationId)
    else stopWebsocketRequest(session.conversationId, session.wsRequestId)
  }
  const abortControllerState = setAbortController(
    port,
    () => cancel(false),
    () => cancel(true),
  )
  const { controller } = abortControllerState
  cleanController = abortControllerState.cleanController

  // Listen for cancellation during lookup, before any request needs cleanup.
  if (!config) {
    try {
      config = await getUserConfig()
    } catch (error) {
      cleanController()
      if (controller.signal.aborted) return
      throw error
    }
    if (controller.signal.aborted) return
  }
  // Stop can enable retry while a previous interruption is still hiding this conversation.
  if (session.conversationId) {
    await waitForChatGptCleanup(config, session.conversationId)
    if (controller.signal.aborted) return
  }
  canCleanUp = true
  let arkoseError
  const [models, requirements, arkoseToken, useWebsocket] = await Promise.all([
    getModels(accessToken, config).catch(() => undefined),
    getRequirements(accessToken, config).catch(() => undefined),
    getArkoseToken(config).catch((e) => {
      arkoseError = e
    }),
    isNeedWebsocket(accessToken, config).catch(() => undefined),
  ])
  console.debug('models', models)
  const selectedModel = getModelValue(session)
  const usedModel =
    models && models.includes(selectedModel) ? selectedModel : Models.chatgptFree35.value
  console.debug('usedModel', usedModel)
  const needArkoseToken = requirements && requirements.arkose?.required
  if (arkoseError && needArkoseToken) throw arkoseError

  let proofToken
  if (requirements?.proofofwork?.required) {
    proofToken = generateProofToken(
      requirements.proofofwork.seed,
      requirements.proofofwork.difficulty,
      navigator.userAgent,
    )
  }

  let cookie
  let oaiDeviceId
  if (Browser.cookies && Browser.cookies.getAll) {
    cookie = (await Browser.cookies.getAll({ url: 'https://chatgpt.com/' }))
      .map((cookie) => {
        return `${cookie.name}=${cookie.value}`
      })
      .join('; ')
    oaiDeviceId = (
      await Browser.cookies.get({
        url: 'https://chatgpt.com/',
        name: 'oai-did',
      })
    ).value
  }

  const url = `${config.customChatGptWebApiUrl}${config.customChatGptWebApiPath}`
  session.messageId = uuidv4()
  session.wsRequestId = uuidv4()
  if (session.parentMessageId == null) {
    session.parentMessageId = uuidv4()
  }
  const options = {
    method: 'POST',
    signal: controller.signal,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(cookie && { Cookie: cookie }),
      ...(needArkoseToken && { 'Openai-Sentinel-Arkose-Token': arkoseToken }),
      ...(requirements && { 'Openai-Sentinel-Chat-Requirements-Token': requirements.token }),
      ...(proofToken && { 'Openai-Sentinel-Proof-Token': proofToken }),
      'Oai-Device-Id': oaiDeviceId,
      'Oai-Language': 'en-US',
    },
    body: JSON.stringify({
      action: 'next',
      conversation_id: session.conversationId || undefined,
      messages: [
        {
          id: session.messageId,
          author: {
            role: 'user',
          },
          content: {
            content_type: 'text',
            parts: [question],
          },
        },
      ],
      conversation_mode: {
        kind: 'primary_assistant',
      },
      force_paragen: false,
      force_rate_limit: false,
      suggestions: [],
      model: usedModel,
      parent_message_id: session.parentMessageId,
      timezone_offset_min: new Date().getTimezoneOffset(),
      history_and_training_disabled: config.disableWebModeHistory,
      websocket_request_id: session.wsRequestId,
    }),
  }

  let answer = ''
  let generationPrefixAnswer = ''
  let generatedImageUrl = ''

  if (useWebsocket) {
    if (controller.signal.aborted) {
      cleanController()
      return
    }
    const callback = async (event) => {
      let wsData
      try {
        wsData = JSON.parse(event.data)
      } catch (error) {
        console.debug('json error', error)
        return
      }
      if (wsData.type === 'http.response.body') {
        let body
        try {
          body = atob(wsData.body).replace(/^data:/, '')
          const data = JSON.parse(body)
          console.debug('ws message', data)
          if (wsData.conversation_id === session.conversationId) {
            handleMessage(data)
          }
        } catch (error) {
          if (body && body.trim() === '[DONE]') {
            console.debug('ws message', '[DONE]')
            if (wsData.conversation_id === session.conversationId) {
              finishMessage()
            }
          } else {
            console.debug('json error', error)
          }
        }
      }
    }
    // The session may still hold IDs from a previous turn while the POST is pending.
    let activeRequest
    let postController
    let earlyStop
    let cleanAfterStop = false
    let responseTimer
    let pendingCleanup
    let releaseCleanup
    const completeCleanup = () => {
      if (!pendingCleanup) return
      pendingCleanups.delete(pendingCleanup)
      releaseCleanup()
    }
    const finishInterruption = async (request) => {
      // A failed stop may leave the conversation running and available for retry.
      const alreadyStopped = earlyStop && (await earlyStop)
      if (request && !alreadyStopped) {
        const stopped = await stopWebsocketRequest(request.conversationId, request.wsRequestId)
        if (stopped && cleanAfterStop) await autoClean(request.conversationId)
      }
      completeCleanup()
      cleanController()
      if (cancelled || port._stopAcknowledged) return
      // Reporting an error enables retry, which can reuse this conversation.
      try {
        port.postMessage({ error: 'The response stream from the API endpoint was interrupted.' })
      } catch {
        // The port may already have disconnected.
      }
    }
    const interrupt = (clean) => {
      if (interrupted) return
      interrupted = true
      cleanAfterStop = clean && session.autoClean
      const conversationId = activeRequest?.conversationId ?? session.conversationId
      if (conversationId) {
        pendingCleanup = {
          endpoint: config.customChatGptWebApiUrl,
          conversationId,
          done: new Promise((resolve) => {
            releaseCleanup = resolve
          }),
        }
        pendingCleanups.add(pendingCleanup)
      }
      if (activeRequest) return finishInterruption(activeRequest)
      // Let an outstanding POST return the IDs needed to stop this turn.
      if (postController) responseTimer = setTimeout(() => postController.abort(), cleanupTimeout)
    }
    callback.onClose = () => {
      if (!controller.signal.aborted) return interrupt(true)
    }
    try {
      connection = await registerWebsocket(accessToken, config, callback)
      wsCallback = callback
      if (controller.signal.aborted || interrupted) {
        removeWebsocketCallback()
        if (interrupted) await finishInterruption()
        else cleanController()
        return
      }
      postController = new AbortController()
      const submitted = { conversationId: session.conversationId, wsRequestId: session.wsRequestId }
      cancelPendingPost = (disconnect) => {
        interrupt(disconnect)
        // A server may reject Stop before registering the turn. Keep the POST
        // alive in that case so we can try once more with the confirmed IDs.
        if (!disconnect && submitted.conversationId) {
          earlyStop = stopWebsocketRequest(submitted.conversationId, submitted.wsRequestId)
          earlyStop.then((stopped) => {
            if (stopped) postController.abort()
          })
        }
      }
      const { conversationId, wsRequestId } = await sendWebsocketConversation(
        accessToken,
        { ...options, signal: postController.signal },
        tokenEntry,
        config,
      )
      cancelPendingPost = null
      if (interrupted) {
        removeWebsocketCallback()
        clearTimeout(responseTimer)
        return finishInterruption({ conversationId, wsRequestId })
      }
      activeRequest = { conversationId, wsRequestId }
      session.conversationId = conversationId
      session.wsRequestId = wsRequestId
      port.postMessage({ session: session })
    } catch (error) {
      removeWebsocketCallback()
      cleanController()
      if (
        earlyStop ||
        (interrupted && postController?.signal.aborted && error?.name === 'AbortError')
      )
        return finishInterruption()
      completeCleanup()
      if (cancelled) return
      throw error
    } finally {
      clearTimeout(responseTimer)
    }
  } else {
    try {
      await fetchSSE(url, {
        ...options,
        onMessage(message) {
          console.debug('sse message', message)
          if (message.trim() === '[DONE]') {
            finishMessage()
            return
          }
          let data
          try {
            data = JSON.parse(message)
          } catch (error) {
            console.debug('json error', error)
            return
          }
          handleMessage(data)
        },
        async onStart() {
          // sendModerations(accessToken, question, session.conversationId, session.messageId)
        },
        async onEnd(aborted) {
          try {
            if (!aborted) {
              port.postMessage({ done: true })
            }
          } finally {
            cleanController()
          }
        },
        async onError(resp) {
          cleanController()
          if (resp instanceof Error) throw resp
          if (resp.status === 403) {
            throw new Error('CLOUDFLARE')
          }
          let body
          const readBody = () => (body ??= resp.json().catch(() => ({})))
          await throwIfSessionRejected(
            resp,
            readBody,
            config.customChatGptWebApiUrl,
            accessToken,
            tokenEntry,
          )
          const error = await readBody()
          throw new Error(
            !isEmpty(error) ? JSON.stringify(error) : `${resp.status} ${resp.statusText}`,
          )
        },
      })
    } finally {
      cleanController()
    }
  }

  function handleMessage(data) {
    if (controller.signal.aborted) return
    if (data.error) {
      throw new Error(JSON.stringify(data.error))
    }

    if (data.conversation_id) session.conversationId = data.conversation_id
    if (data.message?.id) session.parentMessageId = data.message.id

    const respAns = data.message?.content?.parts?.[0]
    const contentType = data.message?.content?.content_type
    if (contentType === 'text' && respAns) {
      answer =
        generationPrefixAnswer +
        (generatedImageUrl && `\n\n![](${generatedImageUrl})\n\n`) +
        respAns
    } else if (contentType === 'code' && data.message?.status === 'in_progress') {
      const generationText = '\n\n' + t('Generating...')
      if (answer && !answer.endsWith(generationText)) generationPrefixAnswer = answer
      answer = generationPrefixAnswer + generationText
    } else if (
      contentType === 'multimodal_text' &&
      respAns?.content_type === 'image_asset_pointer'
    ) {
      const imageAsset = respAns?.asset_pointer || ''
      if (imageAsset) {
        fetch(
          `${config.customChatGptWebApiUrl}/backend-api/files/${imageAsset.replace(
            'file-service://',
            '',
          )}/download`,
          {
            credentials: 'include',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              ...(cookie && { Cookie: cookie }),
            },
          },
        ).then((r) => r.json().then((json) => (generatedImageUrl = json?.download_url)))
      }
    }

    if (answer) {
      port.postMessage({ answer: answer, done: false, session: null })
    }
  }

  function finishMessage() {
    removeWebsocketCallback()
    cleanController()
    if (controller.signal.aborted) return
    pushRecord(session, question, answer)
    console.debug('conversation history', { content: session.conversationRecords })
    port.postMessage({ answer: answer, done: true, session: session })
  }
}
