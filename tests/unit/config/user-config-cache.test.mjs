import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { failCallback, warmConfigCache } from '../helpers/config-cache.mjs'
import { getUserConfig } from '../../../src/config/index.mjs'

const shim = globalThis.__TEST_BROWSER_SHIM__
const local = globalThis.chrome.storage.local

beforeEach(() => shim.replaceStorage({ modelName: 'initial' }))

test('concurrent and subsequent reads share one storage read but not nested values', async (t) => {
  await warmConfigCache(t, {
    providerSecrets: { openai: 'original' },
    customApiModes: [
      {
        id: 'custom-mode',
        name: 'Custom',
        apiMode: 'customModel',
        active: false,
        customUrl: 'https://example.com/v1/chat/completions',
        customProvider: 'openai',
      },
    ],
  })
  const reads = t.mock.method(local, 'get')
  shim.setStorage({ modelName: 'changed' })
  const [first, second] = await Promise.all([getUserConfig(), getUserConfig()])
  assert.deepEqual(first, second)
  first.modelName = 'mutated'
  first.providerSecrets.openai = 'mutated'
  first.customApiModes[0].active = true
  for (const config of [second, await getUserConfig()]) {
    assert.equal(config.modelName, 'changed')
    assert.equal(config.providerSecrets.openai, 'original')
    assert.equal(config.customApiModes[0].active, false)
  }
  assert.equal(reads.mock.callCount(), 1)
})

test('only local settings changes invalidate the cache', async (t) => {
  await warmConfigCache(t)
  const reads = t.mock.method(local, 'get')
  shim.setStorage({ sessions: [{}] })
  shim.setStorage({ 'geminiWebContinuation:1': {}, 'localSessionImport:2': {} })
  globalThis.chrome.storage.onChanged._trigger({ modelName: { newValue: 'sync' } }, 'sync')
  assert.equal((await getUserConfig()).modelName, 'initial')
  assert.equal(reads.mock.callCount(), 0)

  // Firefox can report unchanged settings written alongside history.
  shim.setStorage(
    { sessions: [], 'geminiWebContinuation:1': null, modelName: 'initial' },
    { fireUnchangedKeys: true },
  )
  await getUserConfig()
  assert.equal(reads.mock.callCount(), 1)
  shim.clearStorage()
  assert.notEqual((await getUserConfig()).modelName, 'initial')
  assert.equal(reads.mock.callCount(), 2)
})

test('a change during a read prevents caching its result', async (t) => {
  await warmConfigCache(t)
  const reads = t.mock.method(local, 'get')
  shim.setStorage({ modelName: 'before' })
  const pending = getUserConfig()
  shim.setStorage({ modelName: 'after' })
  assert.equal((await pending).modelName, 'before')
  assert.equal((await getUserConfig()).modelName, 'after')
  assert.equal(reads.mock.callCount(), 2)
})

test('concurrent callers share a failed read and the next call retries', async (t) => {
  const reads = t.mock.method(local, 'get')
  reads.mock.mockImplementationOnce(failCallback('storage unavailable'))
  await Promise.all(
    [getUserConfig(), getUserConfig()].map((read) => assert.rejects(read, /storage unavailable/)),
  )
  assert.equal(reads.mock.callCount(), 1)
  assert.equal((await getUserConfig()).modelName, 'initial')
  assert.equal(reads.mock.callCount(), 2)
})

test('a failed migration write is retried and its persisted result is cached', async (t) => {
  await warmConfigCache(t)
  shim.setStorage({ claudeApiKey: 'legacy' })
  const reads = t.mock.method(local, 'get')
  const writes = t.mock.method(local, 'set', failCallback('quota exceeded'))
  assert.equal((await getUserConfig()).anthropicApiKey, 'legacy')
  assert.equal(shim.getStorage().claudeApiKey, 'legacy')
  writes.mock.restore()
  assert.equal((await getUserConfig()).anthropicApiKey, 'legacy')
  assert.equal(Object.hasOwn(shim.getStorage(), 'claudeApiKey'), false)
  // The successful migration emits changes, so only the next read misses.
  await getUserConfig()
  assert.equal((await getUserConfig()).anthropicApiKey, 'legacy')
  assert.equal(reads.mock.callCount(), 3)
})

test('failed removal of an obsolete key is retried without other migration writes', async (t) => {
  await warmConfigCache(t, { anthropicApiKey: 'current' })
  shim.setStorage({ claudeApiKey: 'legacy' })
  const writes = t.mock.method(local, 'set')
  const removals = t.mock.method(local, 'remove', failCallback('removal failed'), { times: 1 })
  assert.equal((await getUserConfig()).anthropicApiKey, 'current')
  assert.equal(removals.mock.calls[0].arguments[0], 'claudeApiKey')
  assert.equal(writes.mock.callCount(), 0)
  assert.equal(shim.getStorage().claudeApiKey, 'legacy')
  await getUserConfig()
  assert.equal(Object.hasOwn(shim.getStorage(), 'claudeApiKey'), false)
})
