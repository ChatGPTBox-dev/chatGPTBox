/**
 * Lightweight message contract shared by every extension context. Keep this
 * module free of storage/router imports so content scripts do not pull the
 * background store into their bundle.
 */
export const SESSION_STORE_REQUEST_TYPE = 'SESSION_STORE_REQUEST'

export const SESSION_STORE_OPERATIONS = Object.freeze([
  'get',
  'create',
  'update',
  'delete',
  'reset',
  'replace',
  'migrate',
  'rollback',
])

export const SESSION_ID_PATTERN = /^[^\s]{1,128}$/

export function isValidSessionId(value) {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}

export function isPlainSession(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
