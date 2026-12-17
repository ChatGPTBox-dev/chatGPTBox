import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const contentScriptStubs = new Map([
  ['./styles.scss', 'test:styles'],
  ['../components/DecisionCard', 'test:decision-card'],
  ['./site-adapters', 'test:site-adapters'],
  ['../config/index.mjs', 'test:config'],
  ['../utils', 'test:utils'],
  ['../utils/get-core-content-text.mjs', 'test:core-content'],
  ['../components/FloatingToolbar', 'test:floating-toolbar'],
  ['../background/side-panel-chat.mjs', 'test:side-panel-chat'],
  ['webextension-polyfill', 'test:browser'],
  ['../config/language.mjs', 'test:language'],
  ['../_locales/i18n-react', 'test:i18n-react'],
  ['i18next', 'test:i18next'],
  ['../services/init-session.mjs', 'test:init-session'],
  ['../services/wrappers.mjs', 'test:wrappers'],
  ['../services/apis/chatgpt-web.mjs', 'test:chatgpt-api'],
  ['../components/WebJumpBackNotification', 'test:jump-back'],
  ['./port-error.mjs', 'test:port-error'],
])

const floatingToolbarStubs = new Map([
  ['react', 'test:floating-react'],
  ['webextension-polyfill', 'test:floating-browser'],
  ['../../background/side-panel-chat.mjs', 'test:side-panel-chat'],
  ['../../content-script/selection-tools', 'test:floating-selection-tools'],
  ['../../utils', 'test:floating-utils'],
  ['react-i18next', 'test:floating-i18n'],
  ['../../hooks/use-config.mjs', 'test:floating-config'],
])

const sources = {
  'test:styles': '',
  'test:decision-card': 'export default function DecisionCard() { return null }',
  'test:site-adapters': 'export const config = {}',
  'test:core-content': `export const getCoreContentText = () => 'core page content'`,
  'test:side-panel-chat': `
    export const OPEN_SIDE_PANEL_CHAT_TYPE = 'OPEN_SIDE_PANEL_CHAT'
    export const EXTRACT_PAGE_CONTENT_TYPE = 'EXTRACT_PAGE_CONTENT'
    export const GET_SIDE_PANEL_VISIBILITY_TYPE = 'GET_SIDE_PANEL_VISIBILITY'
    export const SIDE_PANEL_VISIBILITY_TYPE = 'SIDE_PANEL_VISIBILITY'
  `,
  'test:config': `
    export const chatgptWebModelKeys = []
    export const getPreferredLanguageKey = async () => 'en'
    export const getUserConfig = () => globalThis.__SELECTION_TOOLBAR_TEST__.getUserConfig()
    export const isUsingChatgptWebModel = () => false
    export const setAccessToken = async () => {}
    export const setUserConfig = async () => {}
  `,
  'test:utils': `
    export const createElementAtPosition = () => {
      const element = document.createElement('div')
      document.documentElement.append(element)
      globalThis.__SELECTION_TOOLBAR_TEST__.createdContainers.push(element)
      return element
    }
    export const getApiModesStringArrayFromConfig = () => []
    export const getClientPosition = () => ({ x: 0, y: 0 })
    export const getPossibleElementByQuerySelector = () => null
  `,
  'test:floating-toolbar': `
    export default function FloatingToolbar() {
      globalThis.__SELECTION_TOOLBAR_TEST__.renderCount += 1
      return null
    }
  `,
  'test:browser': `
    const event = { addListener() {}, removeListener() {} }
    export default {
      runtime: {
        onMessage: {
          addListener(listener) {
            globalThis.__SELECTION_TOOLBAR_TEST__.runtimeMessageListeners.push(listener)
          },
          removeListener() {},
        },
        sendMessage: async () => {},
      },
      storage: { onChanged: event },
    }
  `,
  'test:floating-browser': `
    export default {
      runtime: {
        sendMessage(message) {
          const state = globalThis.__FLOATING_TOOLBAR_TEST__
          if (state) {
            state.sentMessages = state.sentMessages || []
            state.sentMessages.push(message)
          }
          return Promise.resolve({ ok: true })
        },
      },
    }
  `,
  'test:language': `export const getPreferredLanguage = async () => 'English'`,
  'test:i18n-react': '',
  'test:i18next': 'export const changeLanguage = async () => {}',
  'test:init-session': 'export const initSession = () => ({})',
  'test:wrappers': `
    export const getChatGptAccessToken = async () => null
    export const registerPortListener = () => {}
  `,
  'test:chatgpt-api': 'export const generateAnswersWithChatgptWebApi = async () => {}',
  'test:jump-back': 'export default function WebJumpBackNotification() { return null }',
  'test:port-error': `
    export const getPortErrorMessage = (error) => String(error)
    export const shouldDelegatePortError = () => false
  `,
  'test:floating-react': `
    import * as React from 'react'
    export const cloneElement = React.cloneElement
    export const useCallback = React.useCallback
    export const useEffect = React.useEffect
    export const useLayoutEffect = React.useLayoutEffect
    export const useId = React.useId
    export const useRef = React.useRef
    export const useState = (initialValue) => {
      const [value, setValue] = React.useState(initialValue)
      return [
        value,
        (nextValue) => {
          const state = globalThis.__FLOATING_TOOLBAR_TEST__
          if (state.observeStateUpdates) state.observedStateUpdates.push(nextValue)
          return setValue(nextValue)
        },
      ]
    }
  `,
  'test:floating-selection-tools': `
    export const config = {
      testTool: {
        icon: globalThis.__FLOATING_TOOLBAR_TEST__?.toolIcon,
        label: 'Test Tool',
      },
    }
  `,
  'test:floating-utils': `
    export const getClientPosition = () => ({ x: 0, y: 0 })
    export const isMobile = () => false
  `,
  'test:floating-i18n': 'export const useTranslation = () => ({ t: (value) => value })',
  'test:floating-config': `
    import { useLayoutEffect } from 'preact/hooks'
    const defaultConfig = {
      themeMode: 'light',
      activeSelectionTools: [],
      customSelectionTools: [],
    }
    export const useConfig = (onLoad) => {
      const state = globalThis.__FLOATING_TOOLBAR_TEST__
      useLayoutEffect(() => {
        if (state?.deferConfigLoad) {
          state.pendingConfigLoad = onLoad
          return
        }
        onLoad()
      }, [])
      return state?.config ?? defaultConfig
    }
  `,
}

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.startsWith('test:') && specifier === 'preact/hooks') {
    return nextResolve(specifier, { ...context, parentURL: import.meta.url })
  }

  if (context.parentURL === 'test:floating-react' && specifier === 'react') {
    return nextResolve(specifier, { ...context, parentURL: import.meta.url })
  }

  if (context.parentURL?.endsWith('/src/content-script/index.jsx')) {
    const stubUrl = contentScriptStubs.get(specifier)
    if (stubUrl) return { url: stubUrl, shortCircuit: true }
  }

  if (context.parentURL?.endsWith('/src/components/FloatingToolbar/index.jsx')) {
    const stubUrl = floatingToolbarStubs.get(specifier)
    if (stubUrl) return { url: stubUrl, shortCircuit: true }
  }

  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('test:')) {
    return {
      shortCircuit: true,
      format: 'module',
      source: sources[url],
    }
  }

  if (url.startsWith('file://') && url.endsWith('.jsx') && !url.includes('node_modules')) {
    const source = await readFile(fileURLToPath(url), 'utf8')
    const esbuild = await import('esbuild')
    const result = await esbuild.transform(source, {
      loader: 'jsx',
      jsx: 'automatic',
      jsxImportSource: 'preact',
    })
    return { shortCircuit: true, format: 'module', source: result.code }
  }

  return nextLoad(url, context)
}
