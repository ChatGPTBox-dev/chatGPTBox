import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { failCallback, warmConfigCache } from '../helpers/config-cache.mjs'
import {
  clearOldAccessToken,
  getUserConfig as getReaderConfig,
} from '../../../src/config/index.mjs'

const shim = globalThis.__TEST_BROWSER_SHIM__

// Separate module instances share storage but have independent caches.
const { setUserConfig: setWriterConfig } = await import('../../../src/config/index.mjs?writer')
const local = globalThis.chrome.storage.local

beforeEach(async (t) => {
  await warmConfigCache(t, { modelName: 'before-each' })
})

function holdReads(t) {
  const callbacks = []
  const get = local.get
  t.mock.method(local, 'get', (keys, callback) =>
    get.call(local, keys, (result) => callbacks.push(() => callback(result))),
  )
  t.after(() => callbacks.splice(0).forEach((release) => release()))
  return callbacks
}

afterEach(() => {
  shim.flushStorageEvents()
})

test('a fresh read observes a completed cross-context write before its event', async (t) => {
  await getReaderConfig()

  shim.deferStorageEvents()
  await setWriterConfig({ modelName: 'written-in-the-other-context' })

  assert.equal((await getReaderConfig()).modelName, 'before-each')
  const reads = t.mock.method(local, 'get')
  const fresh = await getReaderConfig({ fresh: true })
  assert.equal(fresh.modelName, 'written-in-the-other-context')
  assert.equal(reads.mock.callCount(), 1)

  // Check the hit before delivering the event, which invalidates the fresh cache.
  assert.equal((await getReaderConfig()).modelName, 'written-in-the-other-context')
  assert.equal(reads.mock.callCount(), 1, 'the fresh read must populate the cache')

  shim.flushStorageEvents()
  assert.equal((await getReaderConfig()).modelName, 'written-in-the-other-context')
  assert.equal(reads.mock.callCount(), 2, 'the delivered event must invalidate the cache')
})

test('an older read completing last cannot replace a fresh cached config', async (t) => {
  shim.setStorage({ modelName: 'older-read' })

  const callbacks = holdReads(t)
  const older = getReaderConfig()
  await setImmediate()

  // Hold the change event so both reads have the same invalidation generation.
  shim.deferStorageEvents()
  await setWriterConfig({ modelName: 'newer-read' })
  const fresh = getReaderConfig({ fresh: true })
  await setImmediate()
  assert.equal(callbacks.length, 2, 'the fresh read must not join the older read')

  callbacks.splice(1, 1)[0]()
  assert.equal((await fresh).modelName, 'newer-read')
  callbacks.shift()()
  assert.equal((await older).modelName, 'older-read')

  assert.equal((await getReaderConfig()).modelName, 'newer-read')
  assert.equal(callbacks.length, 0, 'the cached result must not start another read')
})

test('an unpersisted fresh migration retires the previous cache', async (t) => {
  shim.deferStorageEvents()
  await setWriterConfig({ modelName: 'newer-config', claudeApiKey: 'TEST_LEGACY_SECRET' })
  t.mock.method(local, 'set', failCallback('quota exceeded'))
  const reads = t.mock.method(local, 'get')

  assert.equal((await getReaderConfig({ fresh: true })).modelName, 'newer-config')
  assert.equal((await getReaderConfig()).modelName, 'newer-config')
  assert.equal(reads.mock.callCount(), 2, 'the ordinary read must retry the failed migration')
})

test('an unpersisted fresh migration prevents an older read repopulating the cache', async (t) => {
  shim.setStorage({ modelName: 'older-read' })
  const callbacks = holdReads(t)
  const older = getReaderConfig()
  await setImmediate()
  shim.deferStorageEvents()
  await setWriterConfig({ modelName: 'newer-read', claudeApiKey: 'TEST_LEGACY_SECRET' })
  t.mock.method(local, 'set', failCallback('quota exceeded'))

  const fresh = getReaderConfig({ fresh: true })
  await setImmediate()
  callbacks.splice(1, 1)[0]()
  assert.equal((await fresh).modelName, 'newer-read')

  const retry = getReaderConfig()
  await setImmediate()
  assert.equal(callbacks.length, 2, 'retry must not reuse the older pending read')
  callbacks.shift()()
  assert.equal((await older).modelName, 'older-read')
  const concurrentRetry = getReaderConfig()
  await setImmediate()
  assert.equal(callbacks.length, 1, 'the older completion must not clear the shared retry')
  callbacks.shift()()
  assert.equal((await retry).modelName, 'newer-read')
  assert.equal((await concurrentRetry).modelName, 'newer-read')
})

test('token cleanup observes a refreshed token before its storage event', async () => {
  shim.setStorage({ accessToken: 'TEST_EXPIRED_TOKEN', tokenSavedOn: 0 })
  await getReaderConfig()

  shim.deferStorageEvents()
  await setWriterConfig({ accessToken: 'TEST_CURRENT_TOKEN', tokenSavedOn: Date.now() })
  await clearOldAccessToken()

  assert.equal(shim.getStorage().accessToken, 'TEST_CURRENT_TOKEN')
})

test('a browser locale change re-derives the language', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  })
  const setNavigatorLanguage = (language) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { language, userAgent: 'Mozilla/5.0 (test)' },
      configurable: true,
    })
  }

  shim.setStorage({ userLanguage: 'en-US' })
  shim.flushStorageEvents()
  setNavigatorLanguage('en-US')
  await getReaderConfig()

  const before = await getReaderConfig()
  assert.equal(before.userLanguage, 'en', 'derived from the locale at read time')

  // The browser switches to Traditional Chinese while this context stays alive.
  setNavigatorLanguage('zh-TW')
  shim.dispatchGlobalEvent('languagechange')

  const after = await getReaderConfig()
  assert.equal(after.userLanguage, 'zh-Hant', 'the new locale is picked up')
})
