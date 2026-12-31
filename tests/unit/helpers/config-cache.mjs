import assert from 'node:assert/strict'
import { getUserConfig } from '../../../src/config/index.mjs'

const shim = globalThis.__TEST_BROWSER_SHIM__
const local = globalThis.chrome.storage.local

// Migration writes can invalidate the initial read. Verify a cache hit before
// delaying events so a cold read cannot make a freshness regression pass.
export async function warmConfigCache(t, settings) {
  if (settings) shim.replaceStorage(settings)
  const reads = t.mock.method(local, 'get')
  try {
    for (let attempt = 0; attempt < 10; attempt++) {
      const count = reads.mock.callCount()
      await getUserConfig()
      if (reads.mock.callCount() === count) return
    }
    assert.fail('Configuration cache did not settle')
  } finally {
    reads.mock.restore()
  }
}

export function deferChanges(t) {
  shim.deferStorageEvents()
  t.after(() => shim.flushStorageEvents())
}

export function failCallback(message) {
  return (_input, callback) => {
    globalThis.chrome.runtime.lastError = { message }
    try {
      callback()
    } finally {
      delete globalThis.chrome.runtime.lastError
    }
  }
}
