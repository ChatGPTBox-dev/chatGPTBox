import { canonicalizeSessionModelFields } from '../config/model-key-migrations.mjs'
import { isPlainSession, isValidSessionId } from './session-store-contract.mjs'

/**
 * Browser-neutral session store. Every read and mutation runs through one
 * serialized queue, so concurrent callers (separate extension contexts sharing
 * the same storage, or the background router) cannot interleave
 * read-modify-write cycles. Each transaction canonicalizes the stored value
 * before applying the requested operation.
 *
 * @param {object} options
 * @param {object} options storage Storage area exposing `get(key)` / `set(values)`.
 * @param {() => Promise<object>} options.defaultSessionFactory Creates the default session.
 * @param {object} [options.migrationAppliers] `{ migrate, rollback }` pure functions applied
 *   inside the queue for provider override flows.
 */
export function createSessionStore({ storage, defaultSessionFactory, migrationAppliers = {} }) {
  if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') {
    throw new TypeError('createSessionStore requires a storage area with get/set')
  }
  if (typeof defaultSessionFactory !== 'function') {
    throw new TypeError('createSessionStore requires a defaultSessionFactory')
  }

  let queue = Promise.resolve()

  function enqueue(operation) {
    const result = queue.then(operation)
    // Keep the chain alive when an operation rejects; the caller still sees the error.
    queue = result.catch(() => {})
    return result
  }

  async function readSessions() {
    const { sessions } = await storage.get('sessions')
    if (Array.isArray(sessions) && sessions.length > 0) {
      return sessions.map(canonicalizeSessionModelFields)
    }
    return [await defaultSessionFactory()]
  }

  async function writeSessions(sessions) {
    await storage.set({ sessions })
    return sessions
  }

  async function load() {
    const sessions = await readSessions()
    const stored = (await storage.get('sessions')).sessions
    if (JSON.stringify(stored) !== JSON.stringify(sessions)) {
      await writeSessions(sessions)
    }
    return sessions
  }

  function findIndex(sessions, sessionId) {
    return sessions.findIndex((session) => session?.sessionId === sessionId)
  }

  function assertValidSessions(sessions) {
    if (
      !Array.isArray(sessions) ||
      !sessions.every((s) => isPlainSession(s) && isValidSessionId(s.sessionId))
    ) {
      throw new TypeError('sessions must be objects with a valid sessionId')
    }
  }

  return {
    get: () => enqueue(load),

    create(session) {
      return enqueue(async () => {
        const sessions = await load()
        const created = session || (await defaultSessionFactory())
        const index = findIndex(sessions, created.sessionId)
        if (index >= 0) sessions[index] = created
        else sessions.unshift(created)
        const currentSessions = await writeSessions(sessions)
        return { session: created, currentSessions }
      })
    },

    update(session) {
      return enqueue(async () => {
        const sessions = await load()
        const index = findIndex(sessions, session.sessionId)
        const next = { ...session, updatedAt: new Date().toISOString() }
        if (index >= 0) sessions[index] = next
        else sessions.unshift(next)
        return writeSessions(sessions)
      })
    },

    delete(sessionId) {
      return enqueue(async () => {
        const sessions = await load()
        const index = findIndex(sessions, sessionId)
        if (index < 0) return sessions
        sessions.splice(index, 1)
        if (sessions.length === 0) return writeSessions([await defaultSessionFactory()])
        return writeSessions(sessions)
      })
    },

    reset() {
      return enqueue(async () => writeSessions([await defaultSessionFactory()]))
    },

    /**
     * Explicit replacement used by import and provider override flows, which
     * intentionally replace history rather than merge it.
     */
    replace(sessions) {
      return enqueue(async () => {
        assertValidSessions(sessions)
        return writeSessions(sessions.map(canonicalizeSessionModelFields))
      })
    },

    migrate(migration) {
      return enqueue(async () => {
        if (typeof migrationAppliers.migrate !== 'function') {
          throw new Error('migrate is not supported')
        }
        const sessions = await load()
        return writeSessions(migrationAppliers.migrate(sessions, migration))
      })
    },

    rollback({ migration, originalSessions }) {
      return enqueue(async () => {
        if (typeof migrationAppliers.rollback !== 'function') {
          throw new Error('rollback is not supported')
        }
        assertValidSessions(originalSessions)
        const sessions = await load()
        return writeSessions(migrationAppliers.rollback(sessions, originalSessions, migration))
      })
    },
  }
}
