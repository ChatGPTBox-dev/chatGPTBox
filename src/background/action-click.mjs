import Browser from 'webextension-polyfill'
import { getUserConfig } from '../config/index.mjs'
import { config as menuConfig } from '../content-script/menu-tools/index.mjs'
import { openUrl } from '../utils/open-url.mjs'

export async function syncActionPanelBehavior(
  clickIconAction,
  { sidePanel = globalThis.chrome?.sidePanel } = {},
) {
  if (!sidePanel || typeof sidePanel.setPanelBehavior !== 'function') return
  try {
    await sidePanel.setPanelBehavior({
      openPanelOnActionClick: clickIconAction === 'openSidePanel' || clickIconAction === 'popup',
    })
  } catch (error) {
    console.warn('[background] Failed to sync sidePanel.setPanelBehavior:', error)
  }
}

export async function openSettingsPage({ runtime = Browser.runtime, openUrlImpl = openUrl } = {}) {
  if (typeof runtime?.openOptionsPage === 'function') {
    try {
      await runtime.openOptionsPage()
      return
    } catch (error) {
      console.warn('[background] openOptionsPage failed, falling back to popup.html tab:', error)
    }
  }
  await openUrlImpl(runtime.getURL('popup.html'))
}

export async function handleActionClick(
  tab,
  {
    getUserConfigImpl = getUserConfig,
    menuConfigImpl = menuConfig,
    runtime = Browser.runtime,
    openUrlImpl = openUrl,
    launchSidePanelChat,
  } = {},
) {
  let config
  try {
    config = await getUserConfigImpl()
  } catch (error) {
    console.error('[background] Failed to read config on action click:', error)
    await openSettingsPage({ runtime, openUrlImpl })
    return
  }

  const action = config?.clickIconAction || 'openSidePanel'
  if (action === 'popup') {
    if (typeof launchSidePanelChat === 'function') {
      launchSidePanelChat({ tab, focusOnly: true })
      return
    }
    await openSettingsPage({ runtime, openUrlImpl })
    return
  }
  if (!(action in menuConfigImpl)) {
    await openSettingsPage({ runtime, openUrlImpl })
    return
  }

  const entry = menuConfigImpl[action]
  if (entry.genPrompt && typeof launchSidePanelChat === 'function') {
    launchSidePanelChat({ tab, itemId: action })
    return
  }

  if (entry.action) {
    try {
      const result = entry.action(true, tab)
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          console.error(`[background] Failed to run icon action "${action}":`, error)
        })
      }
    } catch (error) {
      console.error(`[background] Failed to run icon action "${action}":`, error)
    }
  }
}

export function registerActionClick({
  actionApi = Browser.action,
  storageApi = Browser.storage,
  getUserConfigImpl = getUserConfig,
  menuConfigImpl = menuConfig,
  sidePanel = globalThis.chrome?.sidePanel,
  handleClickImpl = handleActionClick,
  launchSidePanelChat,
} = {}) {
  let cachedClickIconAction = null

  async function syncToolbarAction(clickIconAction) {
    try {
      await actionApi?.setPopup?.({ popup: '' })
    } catch (error) {
      console.warn('[background] Failed to update toolbar popup:', error)
    }
    await syncActionPanelBehavior(clickIconAction, { sidePanel })
  }

  if (actionApi?.onClicked?.addListener) {
    actionApi.onClicked.addListener((tab) => {
      if (cachedClickIconAction === 'popup' && typeof launchSidePanelChat === 'function') {
        launchSidePanelChat({ tab, focusOnly: true })
        return
      }
      if (
        cachedClickIconAction &&
        cachedClickIconAction in menuConfigImpl &&
        menuConfigImpl[cachedClickIconAction].genPrompt &&
        typeof launchSidePanelChat === 'function'
      ) {
        launchSidePanelChat({ tab, itemId: cachedClickIconAction })
        return
      }
      handleClickImpl(tab, { launchSidePanelChat }).catch((error) => {
        console.error('[background] Unhandled error in action.onClicked:', error)
      })
    })
  }

  getUserConfigImpl()
    .then((config) => {
      cachedClickIconAction = config?.clickIconAction || 'openSidePanel'
      return syncToolbarAction(cachedClickIconAction)
    })
    .catch((error) => {
      console.warn('[background] Failed to load initial clickIconAction:', error)
    })

  if (storageApi?.onChanged?.addListener) {
    storageApi.onChanged.addListener((changes, areaName) => {
      if (areaName && areaName !== 'local') return
      if (Object.hasOwn(changes, 'clickIconAction')) {
        cachedClickIconAction = changes.clickIconAction?.newValue || 'openSidePanel'
        void syncToolbarAction(cachedClickIconAction)
      }
    })
  }
}
