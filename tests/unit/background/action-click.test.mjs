import test from 'node:test'
import assert from 'node:assert/strict'
import {
  handleActionClick,
  openSettingsPage,
  registerActionClick,
  syncActionPanelBehavior,
} from '../../../src/background/action-click.mjs'

test('openSettingsPage prefers runtime.openOptionsPage when available', async () => {
  let openedOptions = 0
  let openedUrl = null
  await openSettingsPage({
    runtime: {
      openOptionsPage: async () => {
        openedOptions += 1
      },
      getURL: (path) => `chrome-extension://test/${path}`,
    },
    openUrlImpl: async (url) => {
      openedUrl = url
    },
  })

  assert.equal(openedOptions, 1)
  assert.equal(openedUrl, null)
})

test('openSettingsPage falls back to opening popup.html tab if openOptionsPage fails', async () => {
  let openedUrl = null
  await openSettingsPage({
    runtime: {
      openOptionsPage: async () => {
        throw new Error('openOptionsPage unavailable')
      },
      getURL: (path) => `chrome-extension://test/${path}`,
    },
    openUrlImpl: async (url) => {
      openedUrl = url
    },
  })

  assert.equal(openedUrl, 'chrome-extension://test/popup.html')
})

test('handleActionClick opens settings page when clickIconAction is popup', async () => {
  let openedOptions = 0
  await handleActionClick(
    { id: 12 },
    {
      getUserConfigImpl: async () => ({ clickIconAction: 'popup' }),
      menuConfigImpl: {},
      runtime: {
        openOptionsPage: async () => {
          openedOptions += 1
        },
        getURL: (path) => `chrome-extension://test/${path}`,
      },
    },
  )

  assert.equal(openedOptions, 1)
})

test('handleActionClick runs background menu action when configured', async () => {
  const calls = []
  await handleActionClick(
    { id: 42, windowId: 7 },
    {
      getUserConfigImpl: async () => ({ clickIconAction: 'openConversationPage' }),
      menuConfigImpl: {
        openConversationPage: {
          action: (fromBackground, tab) => {
            calls.push({ fromBackground, tab })
          },
        },
      },
    },
  )

  assert.deepEqual(calls, [{ fromBackground: true, tab: { id: 42, windowId: 7 } }])
})

test('handleActionClick launches side panel chat for prompt-based icon actions', async () => {
  const launched = []
  await handleActionClick(
    { id: 99, windowId: 4 },
    {
      getUserConfigImpl: async () => ({ clickIconAction: 'newChat' }),
      menuConfigImpl: {
        newChat: {
          genPrompt: async () => '',
        },
      },
      launchSidePanelChat: (payload) => {
        launched.push(payload)
      },
    },
  )

  assert.deepEqual(launched, [
    {
      tab: { id: 99, windowId: 4 },
      itemId: 'newChat',
    },
  ])
})

test('syncActionPanelBehavior toggles openPanelOnActionClick based on clickIconAction', async () => {
  const updates = []
  const sidePanel = {
    setPanelBehavior: async (behavior) => {
      updates.push(behavior)
    },
  }

  await syncActionPanelBehavior('openSidePanel', { sidePanel })
  await syncActionPanelBehavior('popup', { sidePanel })

  assert.deepEqual(updates, [{ openPanelOnActionClick: true }, { openPanelOnActionClick: false }])
})

test('registerActionClick wires action.onClicked and storage.onChanged listeners', async () => {
  const clickListeners = []
  const storageListeners = []
  const clickedTabs = []
  const panelUpdates = []
  const popupUpdates = []

  registerActionClick({
    actionApi: {
      setPopup: async ({ popup }) => popupUpdates.push(popup),
      onClicked: {
        addListener: (fn) => clickListeners.push(fn),
      },
    },
    storageApi: {
      onChanged: {
        addListener: (fn) => storageListeners.push(fn),
      },
    },
    getUserConfigImpl: async () => ({ clickIconAction: 'popup' }),
    sidePanel: {
      setPanelBehavior: async (behavior) => {
        panelUpdates.push(behavior)
      },
    },
    handleClickImpl: async (tab) => {
      clickedTabs.push(tab)
    },
  })

  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(clickListeners.length, 1)
  assert.equal(storageListeners.length, 1)
  assert.deepEqual(panelUpdates, [{ openPanelOnActionClick: false }])

  clickListeners[0]({ id: 5 })
  storageListeners[0]({ clickIconAction: { newValue: 'openSidePanel' } }, 'local')
  await new Promise((resolve) => setTimeout(resolve, 0))

  assert.deepEqual(popupUpdates, ['popup.html?popup=true', ''])
  assert.deepEqual(clickedTabs, [{ id: 5 }])
  assert.deepEqual(panelUpdates, [
    { openPanelOnActionClick: false },
    { openPanelOnActionClick: true },
  ])
})
