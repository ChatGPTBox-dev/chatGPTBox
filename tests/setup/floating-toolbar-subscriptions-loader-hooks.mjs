import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const floatingToolbarStubs = new Map([
  ['../../content-script/selection-tools', 'test:subscription-selection-tools'],
  ['../../utils', 'test:subscription-utils'],
  ['../../background/side-panel-chat.mjs', 'test:subscription-side-panel-chat'],
  ['webextension-polyfill', 'test:subscription-browser'],
  ['react-i18next', 'test:subscription-i18n'],
])

const useConfigStubs = new Map([
  ['../config/index.mjs', 'test:subscription-config'],
  ['webextension-polyfill', 'test:subscription-browser'],
])

const sources = {
  'test:subscription-side-panel-chat': `
    export const OPEN_SIDE_PANEL_CHAT_TYPE = 'OPEN_SIDE_PANEL_CHAT'
  `,
  'test:subscription-selection-tools': `
    export const config = {
      testTool: {
        icon: globalThis.__FLOATING_SUBSCRIPTION_TEST__?.toolIcon,
        label: 'Test Tool',
      },
    }
  `,
  'test:subscription-utils': `
    export const getClientPosition = () => ({ x: 0, y: 0 })
    export const isMobile = () => true
  `,
  'test:subscription-i18n': 'export const useTranslation = () => ({ t: (value) => value })',
  'test:subscription-config': `
    export const defaultConfig = {
      themeMode: 'light',
      activeSelectionTools: ['testTool'],
      customSelectionTools: [],
    }
    export const getUserConfig = async () => defaultConfig
  `,
  'test:subscription-browser': `
    const state = globalThis.__FLOATING_SUBSCRIPTION_TEST__
    export default {
      runtime: {
        sendMessage: async () => ({ ok: true }),
      },
      storage: {
        local: {
          onChanged: {
            addListener(listener) {
              state.storageListeners.add(listener)
            },
            removeListener(listener) {
              state.storageListeners.delete(listener)
            },
          },
        },
      },
    }
  `,
}

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.endsWith('/src/components/FloatingToolbar/index.jsx')) {
    const stubUrl = floatingToolbarStubs.get(specifier)
    if (stubUrl) return { url: stubUrl, shortCircuit: true }
  }

  if (context.parentURL?.endsWith('/src/hooks/use-config.mjs')) {
    const stubUrl = useConfigStubs.get(specifier)
    if (stubUrl) return { url: stubUrl, shortCircuit: true }
  }

  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('test:subscription-')) {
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
