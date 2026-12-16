import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Stubs for the browser-bound modules the video summary host imports. The host
// itself is plain DOM code (no Preact), so only runtime/storage/config edges are
// replaced here. Registered by the host and adapter-controller unit tests.
const hostStubs = new Map([
  ['webextension-polyfill', 'test:video-summary-browser'],
  ['../utils/download-blob.mjs', 'test:video-summary-download-blob'],
  ['../video-summary/markdown-export.mjs', 'test:video-summary-markdown'],
  ['../video-summary/settings.mjs', 'test:video-summary-settings'],
  ['../services/local-session.mjs', 'test:video-summary-session'],
  ['../config/index.mjs', 'test:video-summary-config'],
  ['../background/side-panel-chat.mjs', 'test:video-summary-side-panel-chat'],
])

const sources = {
  'test:video-summary-browser': `
    export default {
      runtime: {
        connect: (...args) => globalThis.__VIDEO_SUMMARY_HOST_TEST__.connect(...args),
        sendMessage: async (message) => {
          globalThis.__VIDEO_SUMMARY_HOST_TEST__.sentMessages =
            globalThis.__VIDEO_SUMMARY_HOST_TEST__.sentMessages || []
          globalThis.__VIDEO_SUMMARY_HOST_TEST__.sentMessages.push(message)
        },
      },
    }
  `,
  'test:video-summary-download-blob': `
    export const downloadBlob = (...args) => globalThis.__VIDEO_SUMMARY_HOST_TEST__.savedFiles.push(args)
  `,
  'test:video-summary-side-panel-chat': `
    export const OPEN_SIDE_PANEL_CHAT_TYPE = 'OPEN_SIDE_PANEL_CHAT'
  `,
  'test:video-summary-markdown': `
    export const buildVideoSummaryMarkdown = (input) => {
      globalThis.__VIDEO_SUMMARY_HOST_TEST__.markdownInputs.push(input)
      return '# Synthetic markdown\\n\\n\\\\<script\\\\>attacker\\\\</script\\\\>'
    }
  `,
  'test:video-summary-settings': `
    export const createVideoSummarySettingsSnapshot = (input) => ({ settings: input })
  `,
  'test:video-summary-session': `
    export const initDefaultSession = async () => ({ conversationRecords: [] })
    export const createSession = async (session) => globalThis.__VIDEO_SUMMARY_HOST_TEST__.sessions.push(session)
  `,
  'test:video-summary-config': `
    export const getPreferredLanguageKey = async () => 'en-US'
    export const getUserConfig = async () => ({ modelName: 'test-model', apiMode: 'test-mode' })
  `,
}

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.endsWith('/src/content-script/video-summary-host.mjs')) {
    const stubUrl = hostStubs.get(specifier)
    if (stubUrl) return { url: stubUrl, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('test:')) {
    return { shortCircuit: true, format: 'module', source: sources[url] }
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
