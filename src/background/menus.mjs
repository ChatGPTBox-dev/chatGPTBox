import Browser from 'webextension-polyfill'
import { defaultConfig, getPreferredLanguageKey, getUserConfig } from '../config/index.mjs'
import { changeLanguage, t } from 'i18next'
import { config as menuConfig } from '../content-script/menu-tools/index.mjs'

const menuId = 'ChatGPTBox-Menu'
let currentLaunchSidePanelChat = null

const onClickMenu = (info, tab) => {
  const itemId = info.menuItemId.replace(menuId, '')

  // sidePanel.open() must be called synchronously within the user gesture handler.
  if (itemId === 'openSidePanel' && menuConfig.openSidePanel?.action) {
    let result
    try {
      result = menuConfig.openSidePanel.action(true, tab)
    } catch (error) {
      console.error('failed to open side panel', error)
      return
    }
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        console.error('failed to open side panel', error)
      })
    }
    return
  }

  if (
    typeof currentLaunchSidePanelChat === 'function' &&
    (defaultConfig.selectionTools.includes(itemId) ||
      (itemId in menuConfig && Boolean(menuConfig[itemId].genPrompt)))
  ) {
    currentLaunchSidePanelChat({
      tab,
      itemId,
      selectionText: info.selectionText || '',
    })
    return
  }

  if (itemId in menuConfig && menuConfig[itemId].action) {
    let actionResult
    try {
      actionResult = menuConfig[itemId].action(true, tab)
    } catch (error) {
      console.error(`failed to run menu action "${itemId}"`, error)
      return
    }
    if (actionResult && typeof actionResult.catch === 'function') {
      actionResult.catch((error) => {
        console.error(`failed to run menu action "${itemId}"`, error)
      })
    }
  }
}

let refreshQueue = Promise.resolve()

const runRefresh = async ({
  contextMenus,
  runtime,
  getUserConfigImpl,
  getPreferredLanguageKeyImpl,
  changeLanguageImpl,
}) => {
  await contextMenus.removeAll()
  if ((await getUserConfigImpl()).hideContextMenu) return

  await changeLanguageImpl(await getPreferredLanguageKeyImpl())
  const createMenu = (properties) =>
    new Promise((resolve, reject) => {
      contextMenus.create(properties, () => {
        const error = runtime.lastError
        if (error) reject(new Error(error.message))
        else resolve()
      })
    })

  await createMenu({
    id: menuId,
    title: 'ChatGPTBox',
    contexts: ['all'],
  })
  for (const [key, entry] of Object.entries(menuConfig)) {
    await createMenu({
      id: menuId + key,
      parentId: menuId,
      title: t(entry.label),
      contexts: ['all'],
    })
  }
  await createMenu({
    id: menuId + 'separator1',
    parentId: menuId,
    contexts: ['selection'],
    type: 'separator',
  })
  for (const index in defaultConfig.selectionTools) {
    const key = defaultConfig.selectionTools[index]
    const desc = defaultConfig.selectionToolsDesc[index]
    await createMenu({
      id: menuId + key,
      parentId: menuId,
      title: t(desc),
      contexts: ['selection'],
    })
  }
}

export function refreshMenu({
  contextMenus = Browser.contextMenus,
  runtime = Browser.runtime,
  getUserConfigImpl = getUserConfig,
  getPreferredLanguageKeyImpl = getPreferredLanguageKey,
  changeLanguageImpl = changeLanguage,
  launchSidePanelChat,
} = {}) {
  if (typeof launchSidePanelChat === 'function') {
    currentLaunchSidePanelChat = launchSidePanelChat
  }
  const result = refreshQueue.then(() =>
    runRefresh({
      contextMenus,
      runtime,
      getUserConfigImpl,
      getPreferredLanguageKeyImpl,
      changeLanguageImpl,
    }),
  )
  refreshQueue = result.catch(() => {})
  return result
}

export function registerMenus(dependencies = {}) {
  const {
    contextMenus = Browser.contextMenus,
    runtime = Browser.runtime,
    storage = Browser.storage,
  } = dependencies
  if (typeof dependencies.launchSidePanelChat === 'function') {
    currentLaunchSidePanelChat = dependencies.launchSidePanelChat
  }
  contextMenus.onClicked.addListener(onClickMenu)
  runtime.onInstalled.addListener(() => {
    refreshMenu(dependencies).catch(() => {
      console.error('menu.refresh.failed')
    })
  })
  if (storage?.onChanged?.addListener) {
    storage.onChanged.addListener((changes, areaName) => {
      if (areaName && areaName !== 'local') return
      if (!Object.hasOwn(changes, 'preferredLanguage') && !Object.hasOwn(changes, 'userLanguage'))
        return
      refreshMenu(dependencies).catch(() => {
        console.error('menu.refresh.failed')
      })
    })
  }
}
