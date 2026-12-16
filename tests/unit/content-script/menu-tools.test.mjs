import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { config } from '../../../src/content-script/menu-tools/index.mjs'

describe('openSidePanel', () => {
  test('opens the side panel synchronously with the active tab identifiers', async (t) => {
    const originalSidePanel = globalThis.chrome.sidePanel
    let called = false
    const open = t.mock.fn(() => {
      called = true
      return Promise.resolve()
    })
    globalThis.chrome.sidePanel = { open }
    t.after(() => {
      globalThis.chrome.sidePanel = originalSidePanel
    })

    const result = config.openSidePanel.action(true, { id: 7, windowId: 9 })

    assert.equal(called, true)
    assert.deepEqual(open.mock.calls[0].arguments, [{ windowId: 9, tabId: 7 }])
    await result
  })

  test('rejects when the side-panel API is unavailable', async (t) => {
    const originalSidePanel = globalThis.chrome.sidePanel
    globalThis.chrome.sidePanel = undefined
    t.after(() => {
      globalThis.chrome.sidePanel = originalSidePanel
    })

    await assert.rejects(config.openSidePanel.action(true, { id: 7, windowId: 9 }), {
      message: 'chrome.sidePanel API is not available',
    })
  })

  for (const [name, tab] of [
    ['tab', undefined],
    ['tab id', { windowId: 9 }],
    ['window id', { id: 7 }],
  ]) {
    test(`rejects when the ${name} is missing`, async (t) => {
      const originalSidePanel = globalThis.chrome.sidePanel
      const open = t.mock.fn(() => Promise.resolve())
      globalThis.chrome.sidePanel = { open }
      t.after(() => {
        globalThis.chrome.sidePanel = originalSidePanel
      })

      await assert.rejects(config.openSidePanel.action(true, tab), {
        message: 'chrome.sidePanel.open requires a tab with windowId and id',
      })
      assert.equal(open.mock.callCount(), 0)
    })
  }
})
