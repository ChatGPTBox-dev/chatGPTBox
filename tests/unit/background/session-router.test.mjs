import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessionRouter } from '../../../src/background/session-router.mjs'
import { initSession } from '../../../src/services/init-session.mjs'

const EXTENSION_ID = 'test-extension-id'
const trustedSender = { id: EXTENSION_ID }
const defaultSessionFactory = async () => initSession({ sessionName: 'Default' })

function createHarness() {
  const state = {}
  const storage = {
    async get(key) {
      return Object.hasOwn(state, key) ? { [key]: state[key] } : {}
    },
    async set(values) {
      Object.assign(state, values)
    },
  }
  const router = createSessionRouter({
    storage,
    defaultSessionFactory,
    runtimeId: EXTENSION_ID,
  })
  return { router, state }
}

test('router rejects messages from untrusted senders', async () => {
  const { router, state } = createHarness()

  const result = await router.handle(
    { type: 'SESSION_STORE_REQUEST', data: { operation: 'get' } },
    { id: 'other-extension' },
  )

  assert.equal(result.ok, false)
  assert.equal(result.error, 'untrusted_sender')
  assert.equal(state.sessions, undefined)
})

test('router rejects malformed operations', async () => {
  const { router } = createHarness()

  const result = await router.handle(
    { type: 'SESSION_STORE_REQUEST', data: { operation: 'drop-table' } },
    trustedSender,
  )

  assert.equal(result.ok, false)
  assert.equal(result.error, 'invalid_request')
})

test('router rejects senders without the extension id', async () => {
  const { router } = createHarness()

  const result = await router.handle(
    { type: 'SESSION_STORE_REQUEST', data: { operation: 'get' } },
    { url: 'chrome-extension://other-extension/page.html' },
  )

  assert.equal(result.ok, false)
  assert.equal(result.error, 'untrusted_sender')
})

test('router rejects empty sessions, unknown fields and invalid replace items', async () => {
  const { router } = createHarness()
  const send = (data) => router.handle({ type: 'SESSION_STORE_REQUEST', data }, trustedSender)

  assert.equal((await send({ operation: 'create', session: {} })).error, 'invalid_request')
  assert.equal((await send({ operation: 'get', extra: 1 })).error, 'invalid_request')
  assert.equal(
    (await send({ operation: 'replace', sessions: [{ sessionName: 'no id' }] })).error,
    'invalid_request',
  )
})

test('router rejects migrations with empty provider ids or malformed identity', async () => {
  const { router } = createHarness()
  const send = (data) => router.handle({ type: 'SESSION_STORE_REQUEST', data }, trustedSender)

  assert.equal(
    (
      await send({
        operation: 'migrate',
        migration: { identity: {}, fromProviderId: '', toProviderId: 'b' },
      })
    ).error,
    'invalid_request',
  )
  assert.equal(
    (
      await send({
        operation: 'migrate',
        migration: { identity: { isCustom: 'yes' }, fromProviderId: 'a', toProviderId: 'b' },
      })
    ).error,
    'invalid_request',
  )
  assert.equal(
    (
      await send({
        operation: 'migrate',
        migration: { identity: { extra: 1 }, fromProviderId: 'a', toProviderId: 'b' },
      })
    ).error,
    'invalid_request',
  )
})

test('router runs create and update through the serialized store', async () => {
  const { router, state } = createHarness()
  const created = await router.handle(
    {
      type: 'SESSION_STORE_REQUEST',
      data: { operation: 'create', session: { sessionId: 'session-x', sessionName: 'X' } },
    },
    trustedSender,
  )
  const sessionId = created.sessions[0].sessionId

  const updated = await router.handle(
    {
      type: 'SESSION_STORE_REQUEST',
      data: { operation: 'update', session: { sessionId, sessionName: 'Y' } },
    },
    trustedSender,
  )

  assert.equal(updated.ok, true)
  assert.equal(updated.sessions[0].sessionName, 'Y')
  assert.equal(state.sessions[0].sessionName, 'Y')
})

test('router replace keeps explicit replacement semantics', async () => {
  const { router, state } = createHarness()
  await router.handle(
    {
      type: 'SESSION_STORE_REQUEST',
      data: { operation: 'create', session: { sessionId: 'session-x', sessionName: 'X' } },
    },
    trustedSender,
  )
  const imported = [initSession({ sessionName: 'Imported' })]

  const result = await router.handle(
    { type: 'SESSION_STORE_REQUEST', data: { operation: 'replace', sessions: imported } },
    trustedSender,
  )

  assert.equal(result.ok, true)
  assert.deepEqual(state.sessions, imported)
})

test('background store.create feeds side-panel-chat with {session, currentSessions}', async () => {
  const { router } = createHarness()
  const session = initSession({ sessionName: 'From side panel' })

  const saved = await router.store.create(session)

  assert.equal(saved.session.sessionId, session.sessionId)
  assert.equal(saved.currentSessions[0].sessionId, session.sessionId)
})
