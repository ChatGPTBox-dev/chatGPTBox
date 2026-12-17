import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshMenu, registerMenus } from '../../../src/background/menus.mjs'

const createEvent = () => {
  const listeners = new Set()
  return {
    addListener(listener) {
      listeners.add(listener)
    },
    removeListener(listener) {
      listeners.delete(listener)
    },
    hasListener(listener) {
      return listeners.has(listener)
    },
    trigger(...args) {
      for (const listener of [...listeners]) listener(...args)
    },
    get size() {
      return listeners.size
    },
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function createBrowserHooks({ hideContextMenu = false } = {}) {
  const pendingCreates = []
  const calls = { removeAll: 0, language: [], launch: [], opened: [] }
  const contextMenus = {
    onClicked: createEvent(),
    removeAll() {
      calls.removeAll += 1
      return Promise.resolve()
    },
    create(properties, callback) {
      pendingCreates.push({ properties, callback })
    },
  }
  const runtime = { onInstalled: createEvent(), lastError: null }
  const storage = { onChanged: createEvent() }
  const dependencies = {
    contextMenus,
    runtime,
    storage,
    getUserConfigImpl: async () => ({ hideContextMenu }),
    getPreferredLanguageKeyImpl: async () => 'fr',
    changeLanguageImpl: async (language) => {
      calls.language.push(language)
    },
    launchSidePanelChat: (payload) => calls.launch.push(payload),
  }
  return { pendingCreates, calls, dependencies }
}

async function finishCreates(pendingCreates) {
  while (pendingCreates.length > 0) {
    const { callback } = pendingCreates.shift()
    callback()
    await flush()
  }
}

test('menu handlers register synchronously without rebuilding on module boot', async () => {
  const originalOpen = globalThis.chrome.sidePanel?.open
  const opened = []
  globalThis.chrome.sidePanel = {
    open(options) {
      opened.push(options)
      return Promise.resolve()
    },
  }
  const hooks = createBrowserHooks()
  try {
    registerMenus(hooks.dependencies)

    assert.equal(hooks.dependencies.contextMenus.onClicked.size, 1)
    assert.equal(hooks.dependencies.runtime.onInstalled.size, 1)
    assert.equal(hooks.dependencies.storage.onChanged.size, 1)
    assert.equal(hooks.calls.removeAll, 0)
    assert.equal(hooks.pendingCreates.length, 0)

    hooks.dependencies.contextMenus.onClicked.trigger(
      { menuItemId: 'ChatGPTBox-MenuopenSidePanel' },
      { id: 7, windowId: 4 },
    )
    assert.deepEqual(opened, [{ windowId: 4, tabId: 7 }])

    hooks.dependencies.contextMenus.onClicked.trigger(
      { menuItemId: 'ChatGPTBox-MenunewChat', selectionText: 'selected text' },
      { id: 8, windowId: 5 },
    )
    assert.deepEqual(hooks.calls.launch, [
      { tab: { id: 8, windowId: 5 }, itemId: 'newChat', selectionText: 'selected text' },
    ])
  } finally {
    if (originalOpen) globalThis.chrome.sidePanel.open = originalOpen
    else delete globalThis.chrome.sidePanel
  }
})

test('installation rebuild waits for language and every menu creation callback', async () => {
  const hooks = createBrowserHooks()
  let refresh
  registerMenus({
    ...hooks.dependencies,
    runtime: {
      ...hooks.dependencies.runtime,
      onInstalled: {
        addListener() {
          hooks.dependencies.runtime.onInstalled.addListener(() => {
            refresh = refreshMenu(hooks.dependencies)
          })
        },
      },
    },
  })

  hooks.dependencies.runtime.onInstalled.trigger()
  await flush()
  assert.ok(refresh)
  let settled = false
  refresh.then(() => {
    settled = true
  })

  assert.equal(hooks.calls.removeAll, 1)
  assert.deepEqual(hooks.calls.language, ['fr'])
  assert.equal(hooks.pendingCreates.length, 1)
  assert.deepEqual(hooks.pendingCreates[0].properties, {
    id: 'ChatGPTBox-Menu',
    title: 'LumoPage',
    contexts: ['all'],
  })
  assert.equal(settled, false)

  await finishCreates(hooks.pendingCreates)
  await refresh
  assert.equal(hooks.dependencies.contextMenus.onClicked.size, 1)
})

test('refreshes are serialized and a hidden menu remains removed', async () => {
  const hooks = createBrowserHooks({ hideContextMenu: true })
  let releaseFirstRemoval
  hooks.dependencies.contextMenus.removeAll = () => {
    hooks.calls.removeAll += 1
    if (hooks.calls.removeAll === 1) {
      return new Promise((resolve) => {
        releaseFirstRemoval = resolve
      })
    }
    return Promise.resolve()
  }
  const first = refreshMenu(hooks.dependencies)
  const second = refreshMenu(hooks.dependencies)

  await flush()
  assert.equal(hooks.calls.removeAll, 1)
  releaseFirstRemoval()

  await Promise.all([first, second])
  assert.equal(hooks.calls.removeAll, 2)
  assert.equal(hooks.pendingCreates.length, 0)
  assert.deepEqual(hooks.calls.language, [])
})

test('only local language changes trigger a menu refresh', async () => {
  const hooks = createBrowserHooks()
  const refreshes = []
  registerMenus({
    ...hooks.dependencies,
    storage: {
      onChanged: {
        addListener() {
          hooks.dependencies.storage.onChanged.addListener((changes, areaName) => {
            if (areaName && areaName !== 'local') return
            if (
              !Object.hasOwn(changes, 'preferredLanguage') &&
              !Object.hasOwn(changes, 'userLanguage')
            )
              return
            refreshes.push(refreshMenu(hooks.dependencies))
          })
        },
      },
    },
  })
  const { storage } = hooks.dependencies

  storage.onChanged.trigger({ hideContextMenu: { newValue: true } }, 'local')
  storage.onChanged.trigger({ preferredLanguage: { newValue: 'fr' } }, 'sync')
  await flush()
  assert.equal(hooks.calls.removeAll, 0)

  storage.onChanged.trigger({ preferredLanguage: { newValue: 'fr' } }, 'local')
  storage.onChanged.trigger({ userLanguage: { newValue: 'de' } }, 'local')
  assert.equal(refreshes.length, 2)
  await flush()
  assert.equal(hooks.calls.removeAll, 1)

  await finishCreates(hooks.pendingCreates)
  await Promise.all(refreshes)
  assert.equal(hooks.calls.removeAll, 2)
  assert.equal(hooks.dependencies.contextMenus.onClicked.size, 1)
})

test('a contextMenus.create error rejects the refresh promise and does not poison the queue', async () => {
  const hooks = createBrowserHooks()
  const originalCreate = hooks.dependencies.contextMenus.create
  hooks.dependencies.contextMenus.create = (_properties, callback) => {
    hooks.dependencies.runtime.lastError = { message: 'cannot create menu' }
    callback()
  }

  await assert.rejects(refreshMenu(hooks.dependencies), /cannot create menu/)

  hooks.dependencies.runtime.lastError = null
  hooks.dependencies.contextMenus.create = originalCreate
  const nextRefresh = refreshMenu(hooks.dependencies)
  await flush()
  await finishCreates(hooks.pendingCreates)
  await nextRefresh
  assert.equal(hooks.calls.removeAll, 2)
})
