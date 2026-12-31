import assert from 'node:assert/strict'
import { test } from 'node:test'
import { warmConfigCache } from '../helpers/config-cache.mjs'

const shim = globalThis.__TEST_BROWSER_SHIM__

const { getUserConfig, setUserConfig } = await import('../../../src/config/index.mjs')

// Disable notifications in this isolated test so only the writer can invalidate.
shim.resetStorageEvents()

test('setUserConfig invalidates the cache without any storage event', async (t) => {
  await warmConfigCache(t, { modelName: 'gpt-4o' })
  assert.equal((await getUserConfig()).modelName, 'gpt-4o')

  const reads = t.mock.method(globalThis.chrome.storage.local, 'get')
  await setUserConfig({ modelName: 'gpt-4o-mini' })

  assert.equal((await getUserConfig()).modelName, 'gpt-4o-mini')
  assert.equal(reads.mock.callCount(), 1)
})
