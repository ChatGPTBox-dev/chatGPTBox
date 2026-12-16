import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessionStore } from '../../../src/services/session-store.mjs'
import { initSession } from '../../../src/services/init-session.mjs'

function createMemoryStorage(initial = {}) {
  const state = { ...initial }
  const writes = []
  return {
    state,
    writes,
    async get(key) {
      return key === 'sessions' && Object.hasOwn(state, key) ? { sessions: state[key] } : {}
    },
    async set(values) {
      writes.push({ ...values })
      Object.assign(state, values)
    },
  }
}

const defaultSessionFactory = async () => initSession({ sessionName: 'Default' })

test('deleteSession with a missing id leaves the sessions unchanged', async () => {
  const a = initSession({ sessionName: 'A' })
  const b = initSession({ sessionName: 'B' })
  const storage = createMemoryStorage({ sessions: [a, b] })
  const store = createSessionStore({ storage, defaultSessionFactory })

  const remaining = await store.delete('missing-id')

  assert.deepEqual(
    remaining.map((session) => session.sessionId),
    [a.sessionId, b.sessionId],
  )
  assert.equal(storage.writes.length, 0)
})

test('concurrent updates from separate clients both survive', async () => {
  const a = initSession({ sessionName: 'A' })
  const b = initSession({ sessionName: 'B' })
  const storage = createMemoryStorage({ sessions: [a, b] })
  const store = createSessionStore({ storage, defaultSessionFactory })

  await Promise.all([
    store.update({ ...a, sessionName: 'A2' }),
    store.update({ ...b, sessionName: 'B2' }),
  ])

  const sessions = await store.get()
  assert.equal(sessions.find((session) => session.sessionId === a.sessionId).sessionName, 'A2')
  assert.equal(sessions.find((session) => session.sessionId === b.sessionId).sessionName, 'B2')
})

test('a failed transaction does not poison the queue', async () => {
  const a = initSession({ sessionName: 'A' })
  let failNext = true
  const storage = createMemoryStorage({ sessions: [a] })
  const failingStorage = {
    async get(key) {
      return storage.get(key)
    },
    async set(values) {
      if (failNext) {
        failNext = false
        throw new Error('disk full')
      }
      return storage.set(values)
    },
  }
  const store = createSessionStore({ storage: failingStorage, defaultSessionFactory })

  await assert.rejects(store.update({ ...a, sessionName: 'Lost' }), /disk full/)
  const sessions = await store.update({ ...a, sessionName: 'Recovered' })

  assert.equal(sessions[0].sessionName, 'Recovered')
})

test('initialization is serialized with a concurrent write', async () => {
  const storage = createMemoryStorage()
  const store = createSessionStore({ storage, defaultSessionFactory })
  const fresh = initSession({ sessionName: 'Fresh' })

  await Promise.all([store.get(), store.create(fresh)])

  const sessions = await store.get()
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0].sessionId, fresh.sessionId)
  assert.equal(sessions[1].sessionName, 'Default')
})

test('create returns the created session with the full list', async () => {
  const storage = createMemoryStorage()
  const store = createSessionStore({ storage, defaultSessionFactory })

  const { session, currentSessions } = await store.create()

  assert.equal(session.sessionName, 'Default')
  // Empty storage is initialized with a default session first, then the new
  // default session is prepended (same behavior as the previous createSession).
  assert.equal(currentSessions.length, 2)
  assert.equal(currentSessions[0].sessionId, session.sessionId)
})

test('legacy model keys are canonicalized before every operation', async () => {
  const legacy = initSession({
    sessionName: 'Legacy',
    modelName: 'claude2Api',
    apiMode: {
      groupName: 'claudeApiModelKeys',
      itemName: 'claude2Api',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    },
  })
  const storage = createMemoryStorage({ sessions: [legacy] })
  const store = createSessionStore({ storage, defaultSessionFactory })

  const sessions = await store.get()
  const renamed = await store.update({ ...sessions[0], sessionName: 'Renamed' })

  assert.equal(renamed[0].modelName, 'claudeSonnet46Api')
  assert.equal(renamed[0].sessionName, 'Renamed')
  assert.equal(storage.state.sessions[0].apiMode.itemName, 'claudeSonnet46Api')
})

test('replace stores the given sessions verbatim', async () => {
  const a = initSession({ sessionName: 'A' })
  const storage = createMemoryStorage({ sessions: [a] })
  const store = createSessionStore({ storage, defaultSessionFactory })
  const imported = [initSession({ sessionName: 'Imported' })]

  const sessions = await store.replace(imported)

  assert.deepEqual(sessions, imported)
  assert.deepEqual(storage.state.sessions, imported)
})

const migrationAppliers = {
  migrate: (sessions, migration) =>
    sessions.map((session) =>
      session.apiMode?.providerId === migration.fromProviderId
        ? { ...session, apiMode: { ...session.apiMode, providerId: migration.toProviderId } }
        : session,
    ),
  rollback: (sessions, originalSessions, migration) =>
    sessions.map((session) => {
      const original = originalSessions.find((s) => s.sessionId === session.sessionId)
      return original?.apiMode && session.apiMode?.providerId === migration.toProviderId
        ? { ...session, apiMode: original.apiMode }
        : session
    }),
}

function createMigratingStore(storage) {
  return createSessionStore({ storage, defaultSessionFactory, migrationAppliers })
}

test('migrate applies against the latest sessions inside the queue', async () => {
  const a = initSession({ sessionName: 'A', apiMode: { providerId: 'from' } })
  const storage = createMemoryStorage({ sessions: [a] })
  const store = createMigratingStore(storage)
  const migration = { identity: {}, fromProviderId: 'from', toProviderId: 'to' }

  // migrate is enqueued first, so the update runs after it; both survive.
  const [migrated] = await Promise.all([
    store.migrate(migration),
    store.update({
      ...a,
      sessionName: 'Renamed',
      apiMode: { ...a.apiMode, providerId: 'to' },
    }),
  ])

  assert.equal(migrated[0].apiMode.providerId, 'to')
  assert.equal(migrated[0].sessionName, 'A')
  assert.equal(storage.state.sessions[0].sessionName, 'Renamed')
  assert.equal(storage.state.sessions[0].apiMode.providerId, 'to')
})

test('migrate after a concurrent update still preserves that update', async () => {
  const a = initSession({ sessionName: 'A', apiMode: { providerId: 'from' } })
  const storage = createMemoryStorage({ sessions: [a] })
  const store = createMigratingStore(storage)
  const migration = { identity: {}, fromProviderId: 'from', toProviderId: 'to' }

  await store.update({ ...a, sessionName: 'Renamed' })
  const migrated = await store.migrate(migration)

  assert.equal(migrated[0].sessionName, 'Renamed')
  assert.equal(migrated[0].apiMode.providerId, 'to')
})

test('rollback restores original apiMode for sessions still on the target provider', async () => {
  const a = initSession({ sessionName: 'A', apiMode: { providerId: 'from', apiKey: 'k' } })
  const storage = createMemoryStorage({ sessions: [a] })
  const store = createMigratingStore(storage)
  const migration = { identity: {}, fromProviderId: 'from', toProviderId: 'to' }
  const original = await store.get()
  await store.migrate(migration)

  const rolledBack = await store.rollback({ migration, originalSessions: original })

  assert.equal(rolledBack[0].apiMode.providerId, 'from')
  assert.equal(rolledBack[0].apiMode.apiKey, 'k')
})

test('replace rejects items without a valid sessionId', async () => {
  const storage = createMemoryStorage()
  const store = createSessionStore({ storage, defaultSessionFactory })

  await assert.rejects(store.replace([{ sessionName: 'no id' }]), /sessionId/)
})

test('create upsert replaces the existing session wholesale', async () => {
  const a = initSession({ sessionName: 'A', question: 'old' })
  const storage = createMemoryStorage({ sessions: [a] })
  const store = createSessionStore({ storage, defaultSessionFactory })

  await store.create({ sessionId: a.sessionId, sessionName: 'B' })

  assert.equal(storage.state.sessions.length, 1)
  assert.equal(storage.state.sessions[0].sessionName, 'B')
  assert.equal(storage.state.sessions[0].question, undefined)
})
