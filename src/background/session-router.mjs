import { createSessionStore } from '../services/session-store.mjs'
import {
  SESSION_STORE_OPERATIONS,
  SESSION_STORE_REQUEST_TYPE,
  isPlainSession,
  isValidSessionId,
} from '../services/session-store-contract.mjs'

export { SESSION_STORE_REQUEST_TYPE }

const OPERATIONS = new Set(SESSION_STORE_OPERATIONS)
const ALLOWED_FIELDS = {
  get: ['operation'],
  create: ['operation', 'session'],
  update: ['operation', 'session'],
  delete: ['operation', 'sessionId'],
  reset: ['operation'],
  replace: ['operation', 'sessions'],
  migrate: ['operation', 'migration'],
  rollback: ['operation', 'migration', 'originalSessions'],
}

const MIGRATION_IDENTITY_KEYS = ['groupName', 'itemName', 'isCustom', 'customName', 'providerId']
const PROVIDER_ID_PATTERN = /^[^\s]{1,128}$/

function isValidMigration(value) {
  if (!isPlainSession(value)) return false
  if (Object.keys(value).some((k) => !['identity', 'fromProviderId', 'toProviderId'].includes(k))) {
    return false
  }
  if (
    typeof value.fromProviderId !== 'string' ||
    typeof value.toProviderId !== 'string' ||
    !PROVIDER_ID_PATTERN.test(value.fromProviderId) ||
    !PROVIDER_ID_PATTERN.test(value.toProviderId)
  ) {
    return false
  }
  if (!isPlainSession(value.identity)) return false
  return Object.entries(value.identity).every(
    ([key, field]) =>
      MIGRATION_IDENTITY_KEYS.includes(key) &&
      (key === 'isCustom'
        ? typeof field === 'boolean'
        : typeof field === 'string' && field.length <= 256),
  )
}

/**
 * Routes narrow session-store requests from other extension contexts to the
 * single background-owned store. The background itself calls the store
 * directly instead of sending a message to itself.
 */
export function createSessionRouter({
  storage,
  defaultSessionFactory,
  runtimeId,
  migrationAppliers,
}) {
  const store = createSessionStore({ storage, defaultSessionFactory, migrationAppliers })

  function isTrustedSender(sender) {
    // Only extension contexts carry the extension id. Never fall back to a URL
    // prefix, which would trust any extension's origin.
    return sender?.id === runtimeId
  }

  function validate(data) {
    if (!isPlainSession(data)) return null
    const operation = data.operation
    if (typeof operation !== 'string' || !OPERATIONS.has(operation)) return null
    const allowed = ALLOWED_FIELDS[operation]
    if (Object.keys(data).some((key) => !allowed.includes(key))) return null
    if (operation === 'create' || operation === 'update') {
      if (!isPlainSession(data.session) || !isValidSessionId(data.session.sessionId)) return null
    }
    if (operation === 'delete' && !isValidSessionId(data.sessionId)) return null
    if (operation === 'replace') {
      if (!Array.isArray(data.sessions) || data.sessions.length > 10000) return null
      if (!data.sessions.every((s) => isPlainSession(s) && isValidSessionId(s.sessionId)))
        return null
    }
    if (operation === 'migrate' && !isValidMigration(data.migration)) return null
    if (operation === 'rollback') {
      if (!isValidMigration(data.migration)) return null
      if (!Array.isArray(data.originalSessions) || data.originalSessions.length > 10000) return null
      if (!data.originalSessions.every((s) => isPlainSession(s) && isValidSessionId(s.sessionId))) {
        return null
      }
    }
    return operation
  }

  async function handle(message, sender) {
    if (!isTrustedSender(sender)) {
      return { ok: false, error: 'untrusted_sender' }
    }
    if (message?.type !== SESSION_STORE_REQUEST_TYPE) {
      return { ok: false, error: 'invalid_request' }
    }
    const operation = validate(message.data)
    if (!operation) {
      return { ok: false, error: 'invalid_request' }
    }
    try {
      const data = message.data
      let sessions
      if (operation === 'get') sessions = await store.get()
      else if (operation === 'create') sessions = (await store.create(data.session)).currentSessions
      else if (operation === 'update') sessions = await store.update(data.session)
      else if (operation === 'delete') sessions = await store.delete(data.sessionId)
      else if (operation === 'reset') sessions = await store.reset()
      else if (operation === 'replace') sessions = await store.replace(data.sessions)
      else if (operation === 'migrate') sessions = await store.migrate(data.migration)
      else {
        sessions = await store.rollback({
          migration: data.migration,
          originalSessions: data.originalSessions,
        })
      }
      return { ok: true, sessions }
    } catch (error) {
      return { ok: false, error: 'store_error', message: error?.message }
    }
  }

  return { store, handle }
}
