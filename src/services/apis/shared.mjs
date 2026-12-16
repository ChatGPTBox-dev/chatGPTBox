import { createDiagnosticLogger } from '../../utils/diagnostic-logger.mjs'

const defaultAdapterLogger = createDiagnosticLogger('adapter')

export function createAdapterDiagnostics(adapterOptions) {
  const diagnostics = adapterOptions?.diagnostics
  const createMethod = (level) =>
    diagnostics
      ? (message) =>
          diagnostics[level]?.(typeof message === 'string' ? message : 'adapter diagnostic')
      : // Default: never forward provider payloads or provider-supplied labels.
        // Only a fixed event name is emitted, and only for warn/error.
        () => {
          if (level === 'warn') defaultAdapterLogger.warn('adapter.warning')
          if (level === 'error') defaultAdapterLogger.error('adapter.failure')
        }
  return {
    debug: createMethod('debug'),
    info: createMethod('info'),
    warn: createMethod('warn'),
    error: createMethod('error'),
  }
}

export const getChatSystemPromptBase = async () => {
  return `You are a helpful, creative, clever, and very friendly assistant. You are familiar with various languages in the world.`
}

export const getCompletionPromptBase = async () => {
  return (
    `The following is a conversation with an AI assistant.` +
    `The assistant is helpful, creative, clever, and very friendly. The assistant is familiar with various languages in the world.\n\n` +
    `Human: Hello, who are you?\n` +
    `AI: I am an AI assistant. How can I help you today?\n`
  )
}

export const getCustomApiPromptBase = async () => {
  return `I am a helpful, creative, clever, and very friendly assistant. I am familiar with various languages in the world.`
}

export function acknowledgePortStop(port, message) {
  if (message.stopAcknowledged || port._stopAcknowledged) return false
  try {
    port.postMessage({
      done: true,
      ...(message.stopGenerationId === undefined
        ? {}
        : { stoppedGenerationId: message.stopGenerationId }),
    })
  } catch (e) {
    return false
  }
  port._stopAcknowledged = true
  message.stopAcknowledged = true
  return true
}

export function setAbortController(port, onStop, onDisconnect) {
  const controller = new AbortController()
  const sessionRequestGeneration = port._sessionRequestGeneration
  let stopGenerationId
  const messageListener = (msg) => {
    if (msg.stop) {
      stopGenerationId = msg.stopGenerationId
      port.onMessage.removeListener(messageListener)
      acknowledgePortStop(port, msg)
      controller.abort()
      if (onStop) onStop()
    }
  }
  port.onMessage.addListener(messageListener)

  const disconnectListener = () => {
    port.onDisconnect.removeListener(disconnectListener)
    controller.abort()
    if (onDisconnect) onDisconnect()
  }
  port.onDisconnect.addListener(disconnectListener)

  const cleanController = () => {
    try {
      port.onMessage.removeListener(messageListener)
      port.onDisconnect.removeListener(disconnectListener)
    } catch (e) {
      // ignore
    }
  }

  return {
    controller,
    cleanController,
    messageListener,
    disconnectListener,
    getStopGenerationId: () => stopGenerationId,
    isCurrentSessionRequest: () => port._sessionRequestGeneration === sessionRequestGeneration,
  }
}

export function pushRecord(session, question, answer) {
  const recordLength = session.conversationRecords.length
  let lastRecord
  if (recordLength > 0) lastRecord = session.conversationRecords[recordLength - 1]

  if (session.isRetry && lastRecord && lastRecord.question === question) lastRecord.answer = answer
  else session.conversationRecords.push({ question: question, answer: answer })
}
