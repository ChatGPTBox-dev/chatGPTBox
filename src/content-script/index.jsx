import './styles.scss'
import { unmountComponentAtNode } from 'react-dom'
import { render } from 'preact'
import DecisionCard from '../components/DecisionCard'
import { config as siteConfig } from './site-adapters'
import {
  chatgptWebModelKeys,
  getPreferredLanguageKey,
  getUserConfig,
  isUsingChatgptWebModel,
  setAccessToken,
  setUserConfig,
} from '../config/index.mjs'
import {
  createElementAtPosition,
  getApiModesStringArrayFromConfig,
  getClientPosition,
  getPossibleElementByQuerySelector,
} from '../utils'
import { getCoreContentText } from '../utils/get-core-content-text.mjs'
import FloatingToolbar from '../components/FloatingToolbar'
import { EXTRACT_PAGE_CONTENT_TYPE } from '../background/side-panel-chat.mjs'
import {
  GET_SIDE_PANEL_VISIBILITY_TYPE,
  SIDE_PANEL_VISIBILITY_TYPE,
} from '../background/side-panel-chat.mjs'
import Browser from 'webextension-polyfill'
import { getPreferredLanguage } from '../config/language.mjs'
import '../_locales/i18n-react'
import { changeLanguage } from 'i18next'
import { initSession } from '../services/init-session.mjs'
import { getChatGptAccessToken, registerPortListener } from '../services/wrappers.mjs'
import { generateAnswersWithChatgptWebApi } from '../services/apis/chatgpt-web.mjs'
import WebJumpBackNotification from '../components/WebJumpBackNotification'
import { getPortErrorMessage, shouldDelegatePortError } from './port-error.mjs'
import { createDiagnosticLogger } from '../utils/diagnostic-logger.mjs'
import {
  VIDEO_SUMMARY_CHATGPT_PROXY_PORT_PREFIX,
  registerVideoSummaryChatgptProxyListener,
} from './video-summary-chatgpt-proxy.mjs'
import { ensureVideoSummaryEdgeLauncher } from './video-summary-edge-launcher.mjs'

const logger = createDiagnosticLogger('content')

/**
 * @param {string} siteName
 * @param {SiteConfig} siteConfig
 */
async function mountComponent(siteName, siteConfig) {
  if (siteName === 'github' && location.href.includes('/wiki')) {
    return
  }

  try {
    const userConfig = await getUserConfig()

    const retry = 10
    let oldUrl = location.href
    for (let i = 1; i <= retry; i++) {
      if (location.href !== oldUrl) {
        return
      }
      const e =
        (siteConfig &&
          (getPossibleElementByQuerySelector(siteConfig.sidebarContainerQuery) ||
            getPossibleElementByQuerySelector(siteConfig.appendContainerQuery) ||
            getPossibleElementByQuerySelector(siteConfig.resultsContainerQuery))) ||
        getPossibleElementByQuerySelector([userConfig.prependQuery]) ||
        getPossibleElementByQuerySelector([userConfig.appendQuery])
      if (e) {
        break
      } else {
        if (i === retry) {
          logger.warn('mount.element-not-found')
          return
        }
        await new Promise((r) => setTimeout(r, 500))
      }
    }

    document.querySelectorAll('.chatgptbox-container,#chatgptbox-container').forEach((e) => {
      try {
        unmountComponentAtNode(e)
        e.remove()
      } catch {
        logger.error('mount.container-remove.failed')
      }
    })

    let question
    if (userConfig.inputQuery) {
      question = await getInput([userConfig.inputQuery])
    }
    if (!question && siteConfig) {
      question = await getInput(siteConfig.inputQuery)
    }

    // Ensure cleanup again in case getInput took time and new elements were added
    document.querySelectorAll('.chatgptbox-container,#chatgptbox-container').forEach((e) => {
      try {
        unmountComponentAtNode(e)
        e.remove()
      } catch {
        logger.error('mount.container-remove.failed')
      }
    })

    const container = document.createElement('div')
    container.id = 'chatgptbox-container'
    if (siteName === 'google' || siteName === 'kagi') {
      container.style.width = '350px'
    }
    render(
      <DecisionCard
        session={initSession({
          modelName: userConfig.modelName,
          apiMode: userConfig.apiMode,
          extraCustomModelName: userConfig.customModelName,
        })}
        question={question}
        siteConfig={siteConfig}
        container={container}
      />,
      container,
    )
  } catch {
    logger.error('mount.failed')
  }
}

async function getInput(inputQuery) {
  try {
    let input
    if (typeof inputQuery === 'function') {
      input = await inputQuery()
      if (input) {
        const preferredLanguage = await getPreferredLanguage()
        const replyPromptBelow = `Reply in ${preferredLanguage}. Regardless of the language of content I provide below. !!This is very important!!`
        const replyPromptAbove = `Reply in ${preferredLanguage}. Regardless of the language of content I provide above. !!This is very important!!`
        const result = `${replyPromptBelow}\n\n${input}\n\n${replyPromptAbove}`

        return result
      }

      return input
    }

    const searchInput = getPossibleElementByQuerySelector(inputQuery)
    if (searchInput) {
      if (searchInput.value) input = searchInput.value
      else if (searchInput.textContent) input = searchInput.textContent
      if (input) {
        const preferredLanguage = await getPreferredLanguage()
        const result =
          `Reply in ${preferredLanguage}.\nThe following is a search input in a search engine, ` +
          `giving useful content or solutions and as much information as you can related to it, ` +
          `use markdown syntax to make your answer more readable, such as code blocks, bold, list:\n` +
          input

        return result
      }
    }

    return undefined
  } catch {
    logger.error('get-input.failed')
    return undefined
  }
}

let toolbarContainer
let toolbarCreationVersion = 0
const deleteToolbar = () => {
  toolbarCreationVersion += 1
  try {
    if (toolbarContainer && toolbarContainer.className === 'chatgptbox-toolbar-container') {
      unmountComponentAtNode(toolbarContainer)
      toolbarContainer.remove()
      toolbarContainer = null
    }
  } catch {
    logger.error('toolbar.delete.failed')
  }
}

const createSelectionTools = async (toolbarContainerElement, selection, creationVersion) => {
  try {
    toolbarContainerElement.className = 'chatgptbox-toolbar-container'
    await getUserConfig()
    if (
      creationVersion !== toolbarCreationVersion ||
      toolbarContainerElement !== toolbarContainer ||
      !toolbarContainerElement.isConnected
    ) {
      return
    }
    render(
      <FloatingToolbar selection={selection} container={toolbarContainerElement} />,
      toolbarContainerElement,
    )
  } catch {
    logger.error('selection-tools.create.failed')
  }
}

let selectionToolsInitialized = false

async function prepareForSelectionTools() {
  if (selectionToolsInitialized) {
    return
  }
  selectionToolsInitialized = true

  document.addEventListener('mouseup', (e) => {
    try {
      if (toolbarContainer?.contains(e.target)) {
        return
      }
      const selectionElement =
        window.getSelection()?.rangeCount > 0 &&
        window.getSelection()?.getRangeAt(0).endContainer.parentElement
      if (selectionElement && toolbarContainer?.contains(selectionElement)) {
        return
      }

      deleteToolbar()
      const creationVersion = toolbarCreationVersion
      setTimeout(async () => {
        try {
          if (creationVersion !== toolbarCreationVersion) return
          const selection = window
            .getSelection()
            ?.toString()
            .trim()
            .replace(/^-+|-+$/g, '')
          if (selection) {
            let position

            const config = await getUserConfig()
            if (creationVersion !== toolbarCreationVersion) return
            if (!config.selectionToolsNextToInputBox) {
              position = { x: e.pageX + 20, y: e.pageY + 20 }
            } else {
              const activeElement = document.activeElement
              const inputElement =
                selectionElement?.querySelector('input, textarea') ||
                (activeElement?.matches('input, textarea') ? activeElement : null)

              if (inputElement) {
                const clientRect = getClientPosition(inputElement)
                position = {
                  x: clientRect.x + window.scrollX + inputElement.offsetWidth + 50,
                  y: e.pageY + 30,
                }
              } else {
                position = { x: e.pageX + 20, y: e.pageY + 20 }
              }
            }

            const container = createElementAtPosition(position.x, position.y)
            toolbarContainer = container
            await createSelectionTools(container, selection, creationVersion)
          }
        } catch {
          logger.error('selection-tools.mouseup-timeout.failed')
        }
      }, 0)
    } catch {
      logger.error('selection-tools.mouseup.failed')
    }
  })

  document.addEventListener('mousedown', (e) => {
    try {
      if (toolbarContainer?.contains(e.target)) {
        return
      }

      toolbarCreationVersion += 1
      document.querySelectorAll('.chatgptbox-toolbar-container').forEach((el) => {
        unmountComponentAtNode(el)
        el.remove()
      })
      toolbarContainer = null
    } catch {
      logger.error('selection-tools.mousedown.failed')
    }
  })

  document.addEventListener('keydown', (e) => {
    try {
      if (
        toolbarContainer &&
        !toolbarContainer.contains(e.target) &&
        (e.target.nodeName === 'INPUT' || e.target.nodeName === 'TEXTAREA')
      ) {
        setTimeout(() => {
          try {
            if (!window.getSelection()?.toString().trim()) {
              deleteToolbar()
            }
          } catch {
            logger.error('selection-tools.keydown-timeout.failed')
          }
        }, 0)
      }
    } catch {
      logger.error('selection-tools.keydown.failed')
    }
  })
}

let selectionToolsTouchInitialized = false

async function prepareForSelectionToolsTouch() {
  if (selectionToolsTouchInitialized) {
    return
  }
  selectionToolsTouchInitialized = true

  document.addEventListener('touchend', (e) => {
    try {
      if (toolbarContainer?.contains(e.target)) {
        return
      }
      if (
        window.getSelection()?.rangeCount > 0 &&
        toolbarContainer?.contains(window.getSelection()?.getRangeAt(0).endContainer.parentElement)
      ) {
        return
      }

      deleteToolbar()
      const creationVersion = toolbarCreationVersion
      setTimeout(async () => {
        try {
          if (creationVersion !== toolbarCreationVersion) return
          const selection = window
            .getSelection()
            ?.toString()
            .trim()
            .replace(/^-+|-+$/g, '')
          if (selection) {
            const touch = e.changedTouches[0]
            const container = createElementAtPosition(touch.pageX + 20, touch.pageY + 20)
            toolbarContainer = container
            await createSelectionTools(container, selection, creationVersion)
          }
        } catch {
          logger.error('selection-tools.touchend-timeout.failed')
        }
      }, 0)
    } catch {
      logger.error('selection-tools.touchend.failed')
    }
  })

  document.addEventListener('touchstart', (e) => {
    try {
      if (toolbarContainer?.contains(e.target)) {
        return
      }

      toolbarCreationVersion += 1
      document.querySelectorAll('.chatgptbox-toolbar-container').forEach((el) => {
        unmountComponentAtNode(el)
        el.remove()
      })
      toolbarContainer = null
    } catch {
      logger.error('selection-tools.touchstart.failed')
    }
  })
}

let rightClickMenuInitialized = false

async function prepareForRightClickMenu() {
  if (rightClickMenuInitialized) {
    return
  }
  rightClickMenuInitialized = true

  Browser.runtime.onMessage.addListener((message) => {
    if (message?.type === EXTRACT_PAGE_CONTENT_TYPE) {
      try {
        return Promise.resolve({ content: getCoreContentText() || '' })
      } catch {
        logger.error('page-content.extract.failed')
        return Promise.resolve({ content: '' })
      }
    }
  })
}

async function prepareForStaticCard() {
  try {
    const userConfig = await getUserConfig()
    let siteRegexPattern
    if (userConfig.useSiteRegexOnly) {
      siteRegexPattern = userConfig.siteRegex
    } else {
      siteRegexPattern =
        (userConfig.siteRegex ? userConfig.siteRegex + '|' : '') + Object.keys(siteConfig).join('|')
    }

    if (!siteRegexPattern) {
      return
    }
    const siteRegex = new RegExp(siteRegexPattern)

    const matches = location.hostname.match(siteRegex)
    if (matches) {
      const siteName = matches[0]

      if (
        userConfig.siteAdapters.includes(siteName) &&
        !userConfig.activeSiteAdapters.includes(siteName)
      ) {
        return
      }

      let initSuccess = true
      if (siteName in siteConfig) {
        const siteAdapterAction = siteConfig[siteName].action
        if (siteAdapterAction?.init) {
          initSuccess = await siteAdapterAction.init(
            location.hostname,
            userConfig,
            getInput,
            mountComponent,
          )
        }
      }

      if (initSuccess) {
        await mountComponent(siteName, siteConfig[siteName])
      } else {
        logger.warn('static-card.init.failed')
      }
    }
  } catch {
    logger.error('static-card.prepare.failed')
  }
}

async function overwriteAccessToken() {
  try {
    const isKimiHost =
      location.hostname === 'kimi.moonshot.cn' ||
      location.hostname === 'kimi.com' ||
      location.hostname === 'www.kimi.com'
    if (isKimiHost) {
      const refreshToken = window.localStorage.refresh_token
      if (refreshToken) {
        await setUserConfig({ kimiMoonShotRefreshToken: refreshToken })
      } else {
        const config = await getUserConfig()
        if (config.kimiMoonShotRefreshToken) {
          await setUserConfig({ kimiMoonShotRefreshToken: '' })
        }
        logger.warn('kimi.refresh-token.missing')
      }
      return
    }

    if (location.hostname !== 'chatgpt.com') {
      return
    }

    let data
    if (location.pathname === '/api/auth/session') {
      const preElement = document.querySelector('pre')
      if (preElement?.textContent) {
        const response = preElement.textContent
        try {
          data = JSON.parse(response)
        } catch {
          logger.error('chatgpt-token.parse.failed')
        }
      } else {
        logger.warn('chatgpt-token.pre-missing')
      }
    } else {
      try {
        const resp = await fetch('https://chatgpt.com/api/auth/session')
        if (resp.ok) {
          data = await resp.json()
        } else {
          logger.warn('chatgpt-token.fetch.failed')
        }
      } catch {
        logger.error('chatgpt-token.fetch.failed')
      }
    }

    if (data?.accessToken) {
      await setAccessToken(data.accessToken)
    } else {
      logger.warn('chatgpt-token.missing')
    }
  } catch {
    logger.error('access-token.overwrite.failed')
  }
}

async function getClaudeSessionKey() {
  try {
    const sessionKey = await Browser.runtime.sendMessage({
      type: 'GET_COOKIE',
      data: { url: 'https://claude.ai/', name: 'sessionKey' },
    })

    return sessionKey
  } catch {
    logger.error('claude-session-key.send.failed')
    return null
  }
}

async function prepareForJumpBackNotification() {
  try {
    if (
      location.hostname === 'chatgpt.com' &&
      document.querySelector('button[data-testid=login-button]')
    ) {
      return
    }

    const url = new URL(window.location.href)
    if (url.searchParams.has('chatgptbox_notification')) {
      if (location.hostname === 'claude.ai') {
        let claudeSession = await getClaudeSessionKey()
        if (!claudeSession) {
          let promiseSettled = false
          let timerId = null
          let timeoutId = null
          const cleanup = () => {
            if (timerId) clearTimeout(timerId)
            if (timeoutId) clearTimeout(timeoutId)
          }

          try {
            await new Promise((resolve, reject) => {
              const poll = async () => {
                if (promiseSettled) return
                try {
                  claudeSession = await getClaudeSessionKey()
                  if (claudeSession && !promiseSettled) {
                    promiseSettled = true
                    cleanup()

                    resolve()
                    return
                  }
                } catch (err) {
                  logger.error('claude-session-key.poll.failed')
                  const rawMessage =
                    typeof err?.message === 'string' ? err.message : String(err ?? '')
                  const errMsg = rawMessage.toLowerCase()
                  const isNetworkError = /\bnetwork\b/.test(errMsg)
                  const isPermissionError = /\bpermission\b/.test(errMsg)
                  if ((isNetworkError || isPermissionError) && !promiseSettled) {
                    promiseSettled = true
                    cleanup()
                    reject(
                      new Error(`Failed to get Claude session key due to: ${rawMessage}`, {
                        cause: err,
                      }),
                    )
                    return
                  }
                }
                if (!promiseSettled) {
                  timerId = setTimeout(poll, 500)
                }
              }

              poll()

              timeoutId = setTimeout(() => {
                if (!promiseSettled) {
                  promiseSettled = true
                  cleanup()
                  logger.warn('claude-session-key.timeout')
                  reject(new Error('Timed out waiting for Claude session key.'))
                }
              }, 30000)
            })
          } catch {
            logger.error('claude-session-key.get.failed')
            return
          }
        }
      }

      const isKimiHost =
        location.hostname === 'kimi.moonshot.cn' ||
        location.hostname === 'kimi.com' ||
        location.hostname === 'www.kimi.com'
      if (isKimiHost) {
        if (!window.localStorage.refresh_token) {
          setTimeout(() => {
            try {
              const loginContainer = document.querySelector('.user-info-container')
              if (!loginContainer) {
                logger.warn('kimi.login-container.missing')
                return
              }

              loginContainer.click()
            } catch {
              logger.error('kimi.login-click.failed')
            }
          }, 1000)

          let promiseSettled = false
          let timerId = null
          let timeoutId = null
          const cleanup = () => {
            if (timerId) clearTimeout(timerId)
            if (timeoutId) clearTimeout(timeoutId)
          }

          try {
            await new Promise((resolve, reject) => {
              const poll = async () => {
                if (promiseSettled) return
                try {
                  const token = window.localStorage.refresh_token
                  if (token) {
                    promiseSettled = true
                    cleanup()

                    await setUserConfig({ kimiMoonShotRefreshToken: token })

                    resolve()
                    return
                  }
                } catch {
                  logger.error('kimi.refresh-token.save.failed')
                  // Do not reject on polling error, let timeout handle failure.
                }
                if (!promiseSettled) {
                  timerId = setTimeout(poll, 500)
                }
              }

              poll()

              timeoutId = setTimeout(() => {
                if (!promiseSettled) {
                  promiseSettled = true
                  cleanup()
                  logger.warn('kimi.refresh-token.timeout')
                  reject(new Error('Timed out waiting for Kimi refresh token.'))
                }
              }, 30000)
            })
          } catch {
            logger.error('kimi.refresh-token.get.failed')
            return
          }
        } else {
          await setUserConfig({ kimiMoonShotRefreshToken: window.localStorage.refresh_token })
        }
      }

      const div = document.createElement('div')
      document.body.append(div)
      render(
        <WebJumpBackNotification
          container={div}
          chatgptMode={location.hostname === 'chatgpt.com'}
        />,
        div,
      )
    }
  } catch {
    logger.error('jump-back.prepare.failed')
  }
}

let manageChatGptTabStatePromise = null
let chatGPTBoxPortListenerRegistered = false
let videoSummaryChatgptProxyListenerRegistered = false

function ensureVideoSummaryChatgptProxyListenerRegistered() {
  if (
    videoSummaryChatgptProxyListenerRegistered ||
    location.hostname !== 'chatgpt.com' ||
    location.pathname === '/auth/login'
  ) {
    return
  }

  registerVideoSummaryChatgptProxyListener({
    runtime: Browser.runtime,
    getAccessToken: getChatGptAccessToken,
    generateAnswers: generateAnswersWithChatgptWebApi,
    // The proxy only logs a fixed event label; drop requestId/errorCode.
    logger: {
      error(entry) {
        logger.error(typeof entry?.event === 'string' ? entry.event : 'video-summary.proxy.failed')
      },
    },
  })
  videoSummaryChatgptProxyListenerRegistered = true
}

function ensureChatGptPortListenerRegistered() {
  if (chatGPTBoxPortListenerRegistered) {
    return
  }

  if (location.hostname !== 'chatgpt.com' || location.pathname === '/auth/login') {
    return
  }

  try {
    registerPortListener(
      async (session, port, _config, isLatestSessionRequest) => {
        try {
          if (isUsingChatgptWebModel(session)) {
            const accessToken = await getChatGptAccessToken()
            if (!isLatestSessionRequest()) {
              return
            }
            if (!accessToken) {
              logger.warn('chatgpt-web.token-missing')
              port.postMessage({ error: 'Missing ChatGPT access token.' })
              return
            }
            await generateAnswersWithChatgptWebApi(port, session.question, session, accessToken)
          }
        } catch (e) {
          if (!isLatestSessionRequest()) {
            return
          }
          if (shouldDelegatePortError(e)) throw e
          logger.error('port-listener.callback.failed')
          try {
            port.postMessage({
              error: getPortErrorMessage(e),
            })
          } catch {
            logger.error('port-listener.error-post.failed')
          }
        }
      },
      (port) => !port?.name?.startsWith(VIDEO_SUMMARY_CHATGPT_PROXY_PORT_PREFIX),
    )

    chatGPTBoxPortListenerRegistered = true
  } catch {
    logger.error('port-listener.register.failed')
  }
}

async function run() {
  try {
    ensureVideoSummaryChatgptProxyListenerRegistered()
    ensureChatGptPortListenerRegistered()

    await getPreferredLanguageKey()
      .then((lang) => {
        changeLanguage(lang)
      })
      .catch(() => logger.error('preferred-language.set.failed'))

    let edgeLauncher = null
    try {
      edgeLauncher = ensureVideoSummaryEdgeLauncher({
        sendMessage: (message) => Browser.runtime.sendMessage(message),
      })
    } catch {
      logger.error('edge-launcher.mount.failed')
    }

    // The launcher is redundant next to an open side panel. The background
    // answers for this window on load and pushes later changes.
    const applySidePanelVisibility = (visible) => edgeLauncher?.setVisible(visible)
    Browser.runtime
      .sendMessage({ type: GET_SIDE_PANEL_VISIBILITY_TYPE })
      .then((response) => applySidePanelVisibility(response?.visible !== true))
      .catch(() => {})

    Browser.runtime.onMessage.addListener(async (message) => {
      try {
        if (message.type === 'CHANGE_LANG') {
          changeLanguage(message.data.lang)
        } else if (message.type === SIDE_PANEL_VISIBILITY_TYPE) {
          applySidePanelVisibility(message.data?.visible !== true)
        }
      } catch {
        logger.error('runtime-message.handle.failed')
      }
    })

    await overwriteAccessToken()
    const isChatGptHost = location.hostname === 'chatgpt.com'
    if (isChatGptHost) {
      await manageChatGptTabState()

      Browser.storage.onChanged.addListener(async (changes, areaName) => {
        try {
          const chatGptTabKeys = new Set([
            'activeApiModes',
            'customApiModes',
            'modelName',
            'apiMode',
            'customChatGptWebApiUrl',
            'azureDeploymentName',
            'ollamaModelName',
          ])
          if (areaName === 'local' && Object.keys(changes).some((key) => chatGptTabKeys.has(key))) {
            await manageChatGptTabState()
          }
        } catch {
          logger.error('storage-changed.handle.failed')
        }
      })
    }

    await prepareForSelectionTools()
    await prepareForSelectionToolsTouch()
    prepareForStaticCard().catch(() => {
      logger.error('static-card.prepare.unhandled')
    })
    await prepareForRightClickMenu()
    prepareForJumpBackNotification().catch(() => {
      logger.error('jump-back.prepare.unhandled')
    })
  } catch {
    logger.error('content.run.failed')
  }
}

async function manageChatGptTabState() {
  if (manageChatGptTabStatePromise) {
    return manageChatGptTabStatePromise
  }

  manageChatGptTabStatePromise = (async () => {
    try {
      if (location.hostname !== 'chatgpt.com' || location.pathname === '/auth/login') {
        return
      }

      const userConfig = await getUserConfig()
      const isThisTabDesignatedForChatGptWeb = chatgptWebModelKeys.some((model) =>
        getApiModesStringArrayFromConfig(userConfig, true).includes(model),
      )

      if (isThisTabDesignatedForChatGptWeb) {
        await Browser.runtime.sendMessage({
          type: 'SET_CHATGPT_TAB',
          data: {},
        })
      }
    } catch {
      logger.error('chatgpt-tab-state.manage.failed')
    }
  })()

  try {
    await manageChatGptTabStatePromise
  } finally {
    manageChatGptTabStatePromise = null
  }
}

run()
