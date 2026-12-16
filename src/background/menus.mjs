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

export function refreshMenu({ launchSidePanelChat } = {}) {
  if (typeof launchSidePanelChat === 'function') {
    currentLaunchSidePanelChat = launchSidePanelChat
  }
  if (Browser.contextMenus.onClicked.hasListener(onClickMenu))
    Browser.contextMenus.onClicked.removeListener(onClickMenu)
  Browser.contextMenus.removeAll().then(async () => {
    if ((await getUserConfig()).hideContextMenu) return

    await getPreferredLanguageKey().then((lang) => {
      changeLanguage(lang)
    })
    Browser.contextMenus.create({
      id: menuId,
      title: 'ChatGPTBox',
      contexts: ['all'],
    })

    for (const [k, v] of Object.entries(menuConfig)) {
      Browser.contextMenus.create({
        id: menuId + k,
        parentId: menuId,
        title: t(v.label),
        contexts: ['all'],
      })
    }
    Browser.contextMenus.create({
      id: menuId + 'separator1',
      parentId: menuId,
      contexts: ['selection'],
      type: 'separator',
    })
    for (const index in defaultConfig.selectionTools) {
      const key = defaultConfig.selectionTools[index]
      const desc = defaultConfig.selectionToolsDesc[index]
      Browser.contextMenus.create({
        id: menuId + key,
        parentId: menuId,
        title: t(desc),
        contexts: ['selection'],
      })
    }

    Browser.contextMenus.onClicked.addListener(onClickMenu)
  })
}
