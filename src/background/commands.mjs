import Browser from 'webextension-polyfill'
import { config as menuConfig } from '../content-script/menu-tools/index.mjs'

export function registerCommands({ launchSidePanelChat } = {}) {
  Browser.commands.onCommand.addListener((command, tab) => {
    console.debug('command triggered', { itemId: command })

    if (!(command in menuConfig)) return

    const entry = menuConfig[command]
    if (entry.genPrompt && typeof launchSidePanelChat === 'function') {
      launchSidePanelChat({ tab, itemId: command })
      return
    }

    if (entry.action) {
      // The action may return a Promise (e.g. openSidePanel returns the
      // chrome.sidePanel.open() Promise). Keep the call synchronous so the
      // user-gesture context is preserved, but observe the Promise so a
      // rejection does not become an unhandled rejection in the background.
      let result
      try {
        result = entry.action(true, tab)
      } catch (error) {
        console.error(`failed to run command action "${command}"`, error)
        return
      }
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          console.error(`failed to run command action "${command}"`, error)
        })
      }
    }
  })
}
