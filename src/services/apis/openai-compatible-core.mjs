import { fetchSSE } from '../../utils/fetch-sse.mjs'
import { getConversationPairs } from '../../utils/get-conversation-pairs.mjs'
import { isEmpty } from 'lodash-es'
import { getCompletionPromptBase, pushRecord, setAbortController } from './shared.mjs'
import { getChatCompletionsTokenParams } from './openai-token-params.mjs'
import { getTemperatureParams } from './temperature-params.mjs'

function buildHeaders(apiKey, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  return headers
}

function buildMessageAnswer(answer, data, allowLegacyResponseField) {
  if (allowLegacyResponseField && typeof data?.response === 'string' && data.response) {
    return data.response
  }

  const delta = data?.choices?.[0]?.delta?.content
  const content = data?.choices?.[0]?.message?.content
  const text = data?.choices?.[0]?.text
  if (typeof delta === 'string') return answer + delta
  if (typeof content === 'string' && content) return content
  if (typeof text === 'string' && text) return answer + text
  return answer
}

function hasFinished(data) {
  return Boolean(data?.choices?.[0]?.finish_reason)
}

/**
 * @param {object} params
 * @param {Browser.Runtime.Port} params.port
 * @param {string} params.question
 * @param {Session} params.session
 * @param {'chat'|'completion'} params.endpointType
 * @param {string} params.requestUrl
 * @param {string} params.model
 * @param {string} params.apiKey
 * @param {UserConfig} params.config
 * @param {string} [params.provider]
 * @param {Record<string, any>} [params.extraBody]
 * @param {Record<string, string>} [params.extraHeaders]
 * @param {RequestRedirect} [params.redirect]
 * @param {boolean} [params.allowLegacyResponseField]
 */
export async function generateAnswersWithOpenAICompatible({
  port,
  question,
  session,
  endpointType,
  requestUrl,
  model,
  apiKey,
  config,
  provider = 'compat',
  extraBody = {},
  extraHeaders = {},
  redirect,
  allowLegacyResponseField = false,
}) {
  const {
    controller,
    messageListener,
    disconnectListener,
    getStopGenerationId,
    isCurrentSessionRequest,
  } = setAbortController(port)

  let requestBody
  const conversationRecords = Array.isArray(session.conversationRecords)
    ? session.conversationRecords
    : []
  session.conversationRecords = conversationRecords
  const contextRecords = conversationRecords.slice(-config.maxConversationContextLength)
  const preserveKimiReasoning = endpointType === 'chat' && model === 'kimi-k3'
  const safeExtraBody = { ...extraBody }
  delete safeExtraBody.temperature
  if (endpointType === 'completion') {
    const prompt =
      (await getCompletionPromptBase()) +
      getConversationPairs(contextRecords, true) +
      `Human: ${question}\nAI: `
    requestBody = {
      prompt,
      model,
      stream: true,
      max_tokens: config.maxResponseTokenLength,
      ...getTemperatureParams(config, model),
      stop: '\nHuman',
      ...safeExtraBody,
    }
  } else {
    const messages = getConversationPairs(contextRecords, false)
    if (preserveKimiReasoning) {
      contextRecords.forEach((record, index) => {
        if (typeof record.reasoningContent === 'string') {
          messages[index * 2 + 1].reasoning_content = record.reasoningContent
        }
      })
    }
    messages.push({ role: 'user', content: question })
    const tokenParams = getChatCompletionsTokenParams(
      provider,
      model,
      config.maxResponseTokenLength,
    )
    const conflictingTokenParamKey =
      'max_completion_tokens' in tokenParams ? 'max_tokens' : 'max_completion_tokens'
    delete safeExtraBody[conflictingTokenParamKey]
    requestBody = {
      messages,
      model,
      stream: true,
      ...tokenParams,
      ...getTemperatureParams(config, model),
      ...safeExtraBody,
    }
  }

  let answer = ''
  let reasoningContent
  let finished = false
  const pushAnswerRecord = () => {
    pushRecord(session, question, answer)
    if (!preserveKimiReasoning) return
    const record = session.conversationRecords.at(-1)
    if (!record) return
    if (typeof reasoningContent === 'string') record.reasoningContent = reasoningContent
    else delete record.reasoningContent
  }
  const finish = () => {
    if (finished) return
    finished = true
    pushAnswerRecord()
    port.postMessage({ answer: null, done: true, session: session })
  }

  await fetchSSE(requestUrl, {
    method: 'POST',
    ...(redirect === undefined ? {} : { redirect }),
    signal: controller.signal,
    headers: buildHeaders(apiKey, extraHeaders),
    body: JSON.stringify(requestBody),
    onMessage(message) {
      if (finished) return
      if (message.trim() === '[DONE]') {
        finish()
        return
      }
      let data
      try {
        data = JSON.parse(message)
      } catch (error) {
        console.debug('json error', error)
        return
      }

      if (preserveKimiReasoning) {
        const delta = data?.choices?.[0]?.delta?.reasoning_content
        const content = data?.choices?.[0]?.message?.reasoning_content
        if (typeof delta === 'string') reasoningContent = (reasoningContent || '') + delta
        else if (typeof content === 'string') reasoningContent = content
      }
      answer = buildMessageAnswer(answer, data, allowLegacyResponseField)
      port.postMessage({ answer: answer, done: false, session: null })

      if (hasFinished(data)) {
        finish()
      }
    },
    async onStart() {},
    async onEnd(aborted = false) {
      try {
        if (!finished) {
          if (aborted) {
            const shouldPostSession = Boolean(answer) || session.isRetry
            if (shouldPostSession && isCurrentSessionRequest()) {
              if (answer) pushAnswerRecord()
              session.isRetry = false
              try {
                const stoppedGenerationId = getStopGenerationId()
                port.postMessage({
                  session,
                  ...(stoppedGenerationId === undefined ? {} : { stoppedGenerationId }),
                })
              } catch (e) {
                console.warn('[openai-compatible-core] Failed to post session on abort:', e)
              }
            }
          } else {
            finish()
          }
        }
      } finally {
        port.onMessage.removeListener(messageListener)
        port.onDisconnect.removeListener(disconnectListener)
      }
    },
    async onError(resp) {
      port.onMessage.removeListener(messageListener)
      port.onDisconnect.removeListener(disconnectListener)
      if (resp instanceof Error) throw resp
      const error = await resp.json().catch(() => ({}))
      throw new Error(!isEmpty(error) ? JSON.stringify(error) : `${resp.status} ${resp.statusText}`)
    },
  })
}
