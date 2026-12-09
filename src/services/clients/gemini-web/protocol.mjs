const RESPONSE_LIMIT = 16 * 1024 * 1024

export function protocolError(message) {
  const error = new Error(`Gemini Web: ${message}`)
  error.code = 'GEMINI_WEB_PROTOCOL_ERROR'
  return error
}

const NON_FATAL_COMPLETED_STATUS_CODES = new Set([1096])
// A translated error message alone is not evidence of a pre-commit rejection.
const DEFINITIVE_PROVIDER_REJECTION_CODES = new Set([1037, 1050, 1052, 1060])

const providerErrorMessages = new Map([
  [1013, 'Gemini encountered a temporary generation error. Please retry.'],
  [1037, 'Gemini usage limit reached for the selected model. Check Gemini before retrying.'],
  [1050, 'The selected model does not match this conversation. Start a new conversation.'],
  [1052, 'The selected model is unavailable or the Gemini website protocol changed.'],
  [1060, 'Gemini temporarily blocked requests from this network. Try again later.'],
  [1096, 'This conversation can no longer be continued. Start a new conversation.'],
])

function providerError(
  code,
  {
    answerObserved = false,
    continuationObserved = false,
    terminalStatusObserved = false,
    uncertainStatusObserved = false,
  } = {},
) {
  const error = providerErrorMessages.has(code)
    ? protocolError(providerErrorMessages.get(code))
    : protocolError(
        `The website rejected the request${
          typeof code === 'number' ? ` (${code})` : ''
        }. Check Gemini in your browser.`,
      )
  error.geminiWebProviderRejection = true
  error.geminiWebAnswerObserved = answerObserved
  error.geminiWebContinuationObserved = continuationObserved
  error.geminiWebRemoteStateObserved = answerObserved || continuationObserved
  if (typeof code === 'number') error.geminiWebProviderCode = code
  if (
    !DEFINITIVE_PROVIDER_REJECTION_CODES.has(code) ||
    terminalStatusObserved ||
    uncertainStatusObserved
  )
    error.geminiWebConversationUncertain = true
  return error
}

export function isDefinitiveProviderRejection(error) {
  return (
    !error?.geminiWebConversationUncertain &&
    (error?.geminiWebDefinitiveRejection === true ||
      (error?.geminiWebProviderRejection === true && error?.geminiWebRemoteStateObserved !== true))
  )
}

// Abort reasons can be shared by several requests, or be immutable.
export function classifiedGeminiError(reason, classification) {
  const error = new Error(reason?.message ?? String(reason), { cause: reason })
  error.name = reason?.name || 'Error'
  if (reason?.code !== undefined) error.code = reason.code
  return Object.assign(error, classification)
}

function decodeJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    // Do not expose response bodies, prompts or session tokens in diagnostics.
    throw protocolError('Invalid response format. The website protocol may have changed.')
  }
}

export function decodeEnvelopes(text) {
  let rest = text.trimStart()
  if (rest.startsWith(")]}'")) rest = rest.slice(4).trimStart()
  const envelopes = []
  while (rest) {
    const marker = /^(\d+)\n/.exec(rest)
    let frame
    if (marker) {
      const length = Number(marker[1])
      // Google counts the leading LF, JSON payload, and trailing LF in UTF-16 units.
      const start = marker[1].length
      if (!Number.isSafeInteger(length) || length <= 0 || length > RESPONSE_LIMIT) {
        throw protocolError('Invalid response frame length.')
      }
      if (rest.length < start + length) throw protocolError('Truncated response frame.')
      const frameText = rest.slice(start, start + length)
      if (frameText[0] !== '\n' || frameText.at(-1) !== '\n') {
        throw protocolError('Invalid response frame length.')
      }
      frame = decodeJson(frameText.slice(1, -1))
      rest = rest.slice(start + length).trimStart()
    } else {
      const end = rest.indexOf('\n')
      frame = decodeJson(end < 0 ? rest : rest.slice(0, end))
      rest = end < 0 ? '' : rest.slice(end + 1).trimStart()
    }
    if (!Array.isArray(frame) || !frame.every(Array.isArray)) {
      throw protocolError('Invalid response envelope.')
    }
    for (const envelope of frame) envelopes.push(envelope)
  }
  return envelopes
}

function mergeConversationMetadata(metadata, incoming) {
  if (incoming == null) return
  if (!Array.isArray(incoming)) throw protocolError('Invalid response payload.')
  for (const index of [0, 1]) {
    const value = incoming[index]
    if (value == null || value === '') continue
    if (typeof value !== 'string') throw protocolError('Invalid conversation identifier.')
    if (metadata[index] != null && metadata[index] !== '' && metadata[index] !== value) {
      throw protocolError('Conversation identifiers changed during generation.')
    }
    metadata[index] = value
  }
  incoming.forEach((value, index) => {
    if (index < 2 || value == null) return
    metadata[index] = value
  })
}

function readGenerationStatus(envelope) {
  let status = envelope[5]
  if (status == null) return undefined
  for (const index of [2, 0, 1]) {
    if (!Array.isArray(status)) {
      throw classifiedGeminiError(protocolError('Invalid response payload.'), {
        geminiWebConversationUncertain: true,
      })
    }
    status = status[index]
  }
  // An explicit null code slot is supported, but a missing intermediate
  // field in a populated status wrapper is not proof of a safe rejection.
  if (status === null) return undefined
  if (!Array.isArray(status) || (status[0] !== null && !Number.isSafeInteger(status[0]))) {
    throw classifiedGeminiError(protocolError('Invalid response payload.'), {
      geminiWebConversationUncertain: true,
    })
  }
  return status[0]
}

// A completion-only frame may repeat diagnostics but cannot replace conflicting
// evidence from an earlier generation frame.
function mergeServedModelDiagnostic(previous, value) {
  if (previous !== undefined && previous !== value) {
    throw classifiedGeminiError(protocolError('Invalid response payload.'), {
      geminiWebConversationUncertain: true,
    })
  }
  return value
}

export function parseAnswer(text) {
  let answer
  let answerObserved = false
  let continuationObserved = false
  const metadata = Array(10).fill(null)
  const providerStatusCodes = []
  let candidateId
  let completion
  let context
  let servedModelId
  let servedModelLabel
  let servedModelNumber
  let servedModelVariant
  let explicitErrorSeen = false
  let explicitErrorCode
  let terminalStatusObserved = false
  let uncertainStatusObserved = false
  const getProviderObservation = () => ({
    answerObserved,
    continuationObserved,
    terminalStatusObserved,
    uncertainStatusObserved,
  })
  for (const envelope of decodeEnvelopes(text)) {
    if (envelope[1] != null || !['er', 'wrb.fr'].includes(envelope[0])) continue
    const errorCode = readGenerationStatus(envelope)
    if (errorCode === 1096) terminalStatusObserved = true
    if (envelope[0] === 'er' && !NON_FATAL_COMPLETED_STATUS_CODES.has(errorCode)) {
      explicitErrorSeen = true
      if (
        !DEFINITIVE_PROVIDER_REJECTION_CODES.has(errorCode) ||
        (envelope[2] != null && envelope[2] !== '')
      )
        uncertainStatusObserved = true
      explicitErrorCode = errorCode
      continue
    }
    if (typeof errorCode === 'number') {
      providerStatusCodes.push(errorCode)
      if (!DEFINITIVE_PROVIDER_REJECTION_CODES.has(errorCode)) uncertainStatusObserved = true
    }
    if (envelope[0] === 'er' || envelope[2] == null || envelope[2] === '') continue
    if (typeof envelope[2] !== 'string') throw protocolError('Invalid response payload.')
    const payload = decodeJson(envelope[2])
    if (!Array.isArray(payload)) throw protocolError('Invalid response payload.')
    mergeConversationMetadata(metadata, payload[1])
    if (metadata.slice(0, 3).some((value) => value != null && value !== '')) {
      continuationObserved = true
    }
    if (typeof payload[25] === 'string') context = payload[25]
    if (typeof payload[39] === 'string' && payload[39])
      servedModelId = mergeServedModelDiagnostic(servedModelId, payload[39])
    if (typeof payload[42] === 'string' && payload[42])
      servedModelLabel = mergeServedModelDiagnostic(servedModelLabel, payload[42])
    if (Number.isInteger(payload[58]))
      servedModelNumber = mergeServedModelDiagnostic(servedModelNumber, payload[58])
    if (Number.isInteger(payload[59]))
      servedModelVariant = mergeServedModelDiagnostic(servedModelVariant, payload[59])
    const candidateContainer = payload[4]
    if (candidateContainer == null) continue
    if (!Array.isArray(candidateContainer)) throw protocolError('Invalid response payload.')
    const candidate = candidateContainer[0]
    if (candidate == null) continue
    if (!Array.isArray(candidate)) throw protocolError('Invalid text candidate.')
    const id = candidate[0]
    if (id == null) {
      if (candidate[1] != null || candidate[8] != null) {
        throw protocolError('Invalid candidate identifier.')
      }
      continue
    }
    if (typeof id !== 'string') throw protocolError('Invalid candidate identifier.')
    if (id && candidateId != null && candidateId !== id) {
      throw protocolError('Candidate changed during generation.')
    }
    if (id) {
      if (candidateId == null) completion = undefined
      candidateId = id
      continuationObserved = true
    } else {
      completion = undefined
    }
    const completionContainer = candidate[8]
    if (completionContainer != null && !Array.isArray(completionContainer)) {
      throw protocolError('Invalid response payload.')
    }
    const frameCompletion = id ? completionContainer?.[0] : undefined
    const contentContainer = candidate[1]
    if (contentContainer == null) {
      if (frameCompletion != null) completion = frameCompletion
      continue
    }
    if (!Array.isArray(contentContainer)) throw protocolError('Invalid text candidate.')
    const content = contentContainer[0]
    if (content == null) {
      if (frameCompletion != null) completion = frameCompletion
      continue
    }
    if (typeof content !== 'string') throw protocolError('Invalid text candidate.')
    if (content.trim()) answerObserved = true
    // Unidentified text cannot be confirmed by a later identified completion-only record.
    if (!id) {
      answer = undefined
      completion = undefined
      continue
    }
    // Each frame is a full snapshot, not a text delta. Completion belongs to the latest snapshot.
    if (answer !== content) completion = frameCompletion
    else if (frameCompletion != null) completion = frameCompletion
    answer = content
  }
  if (explicitErrorSeen) throw providerError(explicitErrorCode, getProviderObservation())
  const fatalProviderStatusCodes = providerStatusCodes.filter(
    (code) => !NON_FATAL_COMPLETED_STATUS_CODES.has(code),
  )
  const throwLatestFatalProviderError = () => {
    if (fatalProviderStatusCodes.length > 0) {
      throw providerError(fatalProviderStatusCodes.at(-1), getProviderObservation())
    }
  }
  const throwLatestProviderError = () => {
    const code = fatalProviderStatusCodes.at(-1) ?? providerStatusCodes.at(-1)
    if (code != null) throw providerError(code, getProviderObservation())
  }
  if (typeof answer !== 'string' || !answer.trim()) {
    throwLatestProviderError()
    throw protocolError('No text answer was received. Check Gemini in your browser.')
  }
  if (completion == null) {
    throwLatestFatalProviderError()
    throw protocolError('Could not confirm that the answer finished generating.')
  }
  if (completion !== 2) {
    throwLatestFatalProviderError()
    throw protocolError(
      'The answer was interrupted before completion. Check Gemini before retrying.',
    )
  }
  if (![metadata[0], metadata[1], candidateId].every((id) => typeof id === 'string' && id)) {
    throwLatestFatalProviderError()
    throw protocolError('Missing conversation identifiers.')
  }
  throwLatestFatalProviderError()
  metadata[2] = candidateId
  if (context !== undefined) metadata[9] = context
  return {
    answer,
    conversationObj: { c: metadata[0], r: metadata[1], rc: candidateId, metadata },
    diagnostics: {
      providerStatusCodes,
      servedModelId,
      servedModelLabel,
      servedModelNumber,
      servedModelVariant,
    },
  }
}

export function conversationMetadata(conversation = {}) {
  const metadata = Array.isArray(conversation.metadata)
    ? conversation.metadata.slice()
    : ['', '', '', null, null, null, null, null, null, '']
  for (const [index, key] of ['c', 'r', 'rc'].entries()) {
    metadata[index] = conversation[key] || metadata[index] || ''
  }
  return metadata
}

export function buildRequest(
  prompt,
  conversation,
  language,
  requestId,
  {
    temporary = false,
    modelNumber = undefined,
    extendedThinking = false,
    thinkingMode = undefined,
    turnIndex = 0,
  } = {},
) {
  if (!Number.isSafeInteger(turnIndex) || turnIndex < 0 || !Number.isSafeInteger(turnIndex + 1)) {
    throw protocolError('Invalid conversation state. Start a new conversation.')
  }
  const request = Array(81).fill(null)
  request[0] = [prompt, 0, null, null, null, null, 0]
  request[1] = [language]
  request[2] = conversationMetadata(conversation)
  for (const index of [7, 10, 27, 68]) request[index] = 1
  for (const index of [11, 18, 53]) request[index] = 0
  for (const index of [6, 41]) request[index] = [1]
  request[17] = [[turnIndex]]
  request[30] = [4]
  if (temporary) request[45] = 1
  request[59] = requestId
  request[61] = []
  if (Number.isInteger(modelNumber)) {
    request[79] = modelNumber
    request[80] = thinkingMode === undefined ? (extendedThinking ? 2 : 1) : thinkingMode
  }
  return JSON.stringify([null, JSON.stringify(request)])
}
