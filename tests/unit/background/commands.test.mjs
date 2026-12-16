import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { registerCommands } from '../../../src/background/commands.mjs'
import { config as menuConfig } from '../../../src/content-script/menu-tools/index.mjs'

let launched = []

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.resetEvents()
  launched = []
  registerCommands({
    launchSidePanelChat: (payload) => {
      launched.push(payload)
    },
  })
})

test('invokes command actions synchronously', (t) => {
  let called = false
  const originalAction = menuConfig.openSidePanel.action
  menuConfig.openSidePanel.action = () => {
    called = true
    return Promise.resolve()
  }
  t.after(() => {
    menuConfig.openSidePanel.action = originalAction
  })

  globalThis.chrome.commands.onCommand._trigger('openSidePanel', { id: 7, windowId: 9 })

  assert.equal(called, true)
})

test('launches side panel synchronously for prompt commands', () => {
  const tab = { id: 7, windowId: 9 }

  globalThis.chrome.commands.onCommand._trigger('newChat', tab)
  globalThis.chrome.commands.onCommand._trigger('summarizePage', tab)

  assert.deepEqual(launched, [
    { tab, itemId: 'newChat' },
    { tab, itemId: 'summarizePage' },
  ])
})

test('ignores unknown commands', () => {
  globalThis.chrome.commands.onCommand._trigger('unknownCommand', { id: 7 })
  assert.equal(launched.length, 0)
})
