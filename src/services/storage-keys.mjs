import {
  CLEARED_TOKEN_SAVED_ON_KEY,
  RECOVERED_TOKEN_KEY,
  TOKEN_ENTRY_ID_KEY,
} from '../config/storage-keys.mjs'

export const GEMINI_CONTINUATION_STORAGE_PREFIX = 'geminiWebContinuation:'
export const LOCAL_SESSION_IMPORT_STORAGE_PREFIX = 'localSessionImport:'
export const STAGED_IMPORT_MAX_AGE = 60 * 60 * 1000

export function getStagedImportTimestamp(key) {
  if (typeof key !== 'string' || !key.startsWith(LOCAL_SESSION_IMPORT_STORAGE_PREFIX)) return null
  const match = /^(\d+):[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(
    key.slice(LOCAL_SESSION_IMPORT_STORAGE_PREFIX.length),
  )
  if (!match) return null
  const createdAt = Number(match[1])
  return Number.isSafeInteger(createdAt) ? createdAt : null
}

export function isInternalStorageKey(key) {
  return (
    key === RECOVERED_TOKEN_KEY ||
    key === TOKEN_ENTRY_ID_KEY ||
    key === CLEARED_TOKEN_SAVED_ON_KEY ||
    key.startsWith(GEMINI_CONTINUATION_STORAGE_PREFIX) ||
    key.startsWith(LOCAL_SESSION_IMPORT_STORAGE_PREFIX)
  )
}
