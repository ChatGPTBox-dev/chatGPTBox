// Narrow diagnostic logger for extension entry points.
//
// - Never emit raw user input (selection, prompt, message, URL, session, DOM, error text).
// - debug/info/log are silent by default, including in development.
// - warn/error emit only a fixed event label plus explicitly allowlisted low-risk fields.
// - Never throws, never touches the global console object.

const EVENT_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+){0,7}$/
const MAX_EVENT_LENGTH = 96
const NUMERIC_FIELDS = new Set([
  'status',
  'httpStatus',
  'windowId',
  'attempt',
  'attempts',
  'retry',
  'generation',
  'length',
  'count',
  'durationMs',
  'index',
  'total',
  'chunkIndex',
  'chunkCount',
  'offset',
  'size',
  'bytes',
  'statusCode',
])
const NUMERIC_FIELDS_WITH_TAB = new Set([...NUMERIC_FIELDS, 'tabId'])
const BOOLEAN_FIELDS = new Set([
  'ok',
  'retryable',
  'refreshed',
  'uploaded',
  'enabled',
  'pinned',
  'active',
  'exists',
  'found',
  'success',
  'timeout',
  'aborted',
  'cancelled',
  'stale',
  'superseded',
  'isLatest',
  'hasToken',
  'hasUrl',
  'hasBody',
  'hasSelection',
  'hasMessage',
  'hasError',
  'isPopup',
  'isTrusted',
  'isTrustedSender',
  'isExtensionSender',
  'isPortConnected',
  'isConnected',
  'isOpen',
  'isRunning',
  'isMounted',
  'isInitialized',
])

function safeEvent(value) {
  if (typeof value !== 'string' || value.length > MAX_EVENT_LENGTH) return null
  return EVENT_PATTERN.test(value) ? value : null
}

function safeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Reduce an arbitrary log entry to `{ event, ...allowlisted fields }`.
 * Unknown keys, strings, URLs, errors, DOM nodes and nested objects are dropped.
 */
export function sanitizeDiagnosticEntry(entry, eventOverride, allowedCodes = null) {
  const result = {}
  if (!entry || typeof entry !== 'object') return result
  let event
  try {
    event = safeEvent(eventOverride ?? entry.event)
  } catch {
    return result
  }
  if (!event) return result
  result.event = event
  const read = (key) => {
    try {
      return entry[key]
    } catch {
      return undefined
    }
  }
  for (const key of NUMERIC_FIELDS_WITH_TAB) {
    const value = safeNumber(read(key))
    if (value !== undefined) result[key] = value
  }
  for (const key of BOOLEAN_FIELDS) {
    const value = read(key)
    if (typeof value === 'boolean') result[key] = value
  }
  if (allowedCodes) {
    const code = read('code')
    if (typeof code === 'string' && allowedCodes.has(code)) result.code = code
  }
  return result
}

function emit(level, scope, event, fields, allowedCodes) {
  let entry
  try {
    entry = sanitizeDiagnosticEntry(
      fields && typeof fields === 'object' ? fields : {},
      event,
      allowedCodes,
    )
  } catch {
    return
  }
  if (!entry.event) return
  const line = `[${scope}] ${JSON.stringify(entry)}`
  try {
    if (typeof console[level] === 'function') console[level](line)
  } catch {
    // Logging must never break the caller.
  }
}

/**
 * Create a scoped diagnostic logger.
 *
 * `debug`, `info` and `log` are no-ops. `warn` and `error` accept
 * `(eventLabel, fields?)` and emit a single sanitized JSON line.
 */
export function createDiagnosticLogger(scope = 'extension', { allowedCodes } = {}) {
  const safeScope = safeEvent(scope) ? scope : 'extension'
  const noop = () => {}
  return {
    debug: noop,
    info: noop,
    log: noop,
    warn(event, fields) {
      emit('warn', safeScope, event, fields, allowedCodes)
    },
    error(event, fields) {
      emit('error', safeScope, event, fields, allowedCodes)
    },
  }
}
