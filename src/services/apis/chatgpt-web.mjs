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

async function request(token, method, path, data) {
  const apiUrl = (await getUserConfig()).customChatGptWebApiUrl
  const response = await fetch(`${apiUrl}/backend-api${path}`, {
    method,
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

export async function sendMessageFeedback(token, data) {
  await request(token, 'POST', '/conversation/message_feedback', data)
}

export async function setConversationProperty(token, conversationId, propertyObject) {
  await request(token, 'PATCH', `/conversation/${conversationId}`, propertyObject)
}

export async function deleteConversation(token, conversationId) {
  if (conversationId) await setConversationProperty(token, conversationId, { is_visible: false })
}

export async function sendModerations(token, question, conversationId, messageId) {
  await request(token, 'POST', `/moderations`, {
    conversation_id: conversationId,
    input: question,
    message_id: messageId,
    model: 'text-moderation-playground',
  })
}

export async function getModels(token) {
  const response = JSON.parse((await request(token, 'GET', '/models')).responseText)
  if (response.models) return response.models.map((m) => m.slug)
}

export async function getRequirements(accessToken) {
  const response = JSON.parse(
    (await request(accessToken, 'POST', '/sentinel/chat-requirements')).responseText,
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

export async function isNeedWebsocket(accessToken) {
  return (await request(accessToken, 'GET', '/accounts/check/v4-2023-04-27')).responseText.includes(
    'shared_websocket',
  )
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
async function throwIfSessionRejected(resp, readBody, apiUrl, accessToken, accessTokenSavedOn) {
  if (resp.status !== 401) return
  if (isOfficialChatGptWebUrl(apiUrl)) {
    resp.body?.cancel().catch(() => {})
  } else {
    const body = await readBody()
    if (body?.detail?.code !== 'token_expired' && body?.error?.code !== 'token_expired') return
  }
  await refreshRejectedChatGptAccessToken(accessToken, accessTokenSavedOn)
  throw new Error('UNAUTHORIZED')
}

export async function sendWebsocketConversation(accessToken, options, accessTokenSavedOn) {
  const apiUrl = (await getUserConfig()).customChatGptWebApiUrl
  const resp = await fetch(`${apiUrl}/backend-api/conversation`, options)
  let parseError
  let body
  const readBody = () =>
    (body ??= resp.json().catch((error) => {
      parseError = error
      return {}
    }))
  await throwIfSessionRejected(resp, readBody, apiUrl, accessToken, accessTokenSavedOn)
  const response = await readBody()
  if (parseError) throw parseError
  console.debug(`request: ws /conversation`, response)
  return { conversationId: response.conversation_id, wsRequestId: response.websocket_request_id }
}

export async function stopWebsocketConversation(accessToken, conversationId, wsRequestId) {
  await request(accessToken, 'POST', '/stop_conversation', {
    conversation_id: conversationId,
    websocket_request_id: wsRequestId,
  })
}

/**
 * @type {WebSocket}
 */
let websocket
/**
 * @type {Date}
 */
let expires_at
let wsCallbacks = []

export async function registerWebsocket(accessToken) {
  if (websocket && new Date() < expires_at - 300000) return

  const response = JSON.parse(
    (await request(accessToken, 'POST', '/register-websocket')).responseText,
  )
  let resolve
  if (response.wss_url) {
    websocket = new WebSocket(response.wss_url)
    websocket.onopen = () => {
      console.debug('global websocket opened')
      resolve()
    }
    websocket.onclose = () => {
      websocket = null
      expires_at = null
      console.debug('global websocket closed')
    }
    websocket.onmessage = (event) => {
      wsCallbacks.forEach((cb) => cb(event))
    }
    expires_at = new Date(response.expires_at)
  }
  return new Promise((r) => (resolve = r))
}

/**
 * @param {Runtime.Port} port
 * @param {string} question
 * @param {Session} session
 * @param {string} accessToken
 * @param {number} [accessTokenSavedOn] save time of the cache entry accessToken came from
 */
export async function generateAnswersWithChatgptWebApi(
  port,
  question,
  session,
  accessToken,
  accessTokenSavedOn,
) {
  let wsCallback
  let cleanController = () => {}
  const removeWebsocketCallback = () => {
    if (!wsCallback) return
    wsCallbacks = wsCallbacks.filter((callback) => callback !== wsCallback)
    wsCallback = null
  }
  const stopWebsocketRequest = (conversationId, wsRequestId) => {
    if (!wsRequestId) return
    stopWebsocketConversation(accessToken, conversationId, wsRequestId).catch((error) => {
      console.warn('[chatgpt-web] Failed to stop WebSocket conversation:', error)
    })
  }
  const abortControllerState = setAbortController(
    port,
    () => {
      stopWebsocketRequest(session.conversationId, session.wsRequestId)
      removeWebsocketCallback()
      cleanController()
    },
    () => {
      removeWebsocketCallback()
      cleanController()
      if (session.autoClean) deleteConversation(accessToken, session.conversationId)
    },
  )
  const { controller } = abortControllerState
  cleanController = abortControllerState.cleanController

  const config = await getUserConfig()
  let arkoseError
  const [models, requirements, arkoseToken, useWebsocket] = await Promise.all([
    getModels(accessToken).catch(() => undefined),
    getRequirements(accessToken).catch(() => undefined),
    getArkoseToken(config).catch((e) => {
      arkoseError = e
    }),
    isNeedWebsocket(accessToken).catch(() => undefined),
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
    await registerWebsocket(accessToken)
    if (controller.signal.aborted) {
      cleanController()
      return
    }
    wsCallback = async (event) => {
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
    wsCallbacks.push(wsCallback)
    try {
      const { conversationId, wsRequestId } = await sendWebsocketConversation(
        accessToken,
        options,
        accessTokenSavedOn,
      )
      if (controller.signal.aborted) {
        removeWebsocketCallback()
        cleanController()
        stopWebsocketRequest(conversationId, wsRequestId)
        return
      }
      session.conversationId = conversationId
      session.wsRequestId = wsRequestId
      port.postMessage({ session: session })
    } catch (error) {
      removeWebsocketCallback()
      cleanController()
      if (controller.signal.aborted) return
      throw error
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
            accessTokenSavedOn,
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
