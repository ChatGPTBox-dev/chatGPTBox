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

test('handleActionClick opens chat side panel when clickIconAction is popup', async () => {
  const launched = []
  await handleActionClick(
    { id: 12 },
    {
      getUserConfigImpl: async () => ({ clickIconAction: 'popup' }),
      menuConfigImpl: {},
      launchSidePanelChat: (payload) => {
        launched.push(payload)
      },
    },
  )

  assert.deepEqual(launched, [{ tab: { id: 12 }, focusOnly: true }])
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
  await syncActionPanelBehavior('newChat', { sidePanel })

  assert.deepEqual(updates, [
    { openPanelOnActionClick: true },
    { openPanelOnActionClick: true },
    { openPanelOnActionClick: false },
  ])
})

test('registerActionClick wires action.onClicked and storage.onChanged listeners', async () => {
  const clickListeners = []
  const storageListeners = []
  const launched = []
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
    launchSidePanelChat: (payload) => launched.push(payload),
    sidePanel: {
      setPanelBehavior: async (behavior) => {
        panelUpdates.push(behavior)
      },
    },
  })

  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(clickListeners.length, 1)
  assert.equal(storageListeners.length, 1)
  assert.deepEqual(panelUpdates, [{ openPanelOnActionClick: true }])

  clickListeners[0]({ id: 5 })
  storageListeners[0]({ clickIconAction: { newValue: 'openSidePanel' } }, 'local')
  await new Promise((resolve) => setTimeout(resolve, 0))

  assert.deepEqual(popupUpdates, ['', ''])
  assert.deepEqual(launched, [{ tab: { id: 5 }, focusOnly: true }])
  assert.deepEqual(panelUpdates, [
    { openPanelOnActionClick: true },
    { openPanelOnActionClick: true },
  ])
})
