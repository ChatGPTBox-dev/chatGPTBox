import assert from 'node:assert/strict'
import { register } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'

const hookSource = `
const stubs = new Map([
  ['../../../utils', 'test:youtube-utils'],
  ['../../video-summary-adapter-controller.mjs', 'test:youtube-controller'],
  ['../../video-summary-host.mjs', 'test:youtube-host'],
  ['./video-page-bridge.mjs', 'test:youtube-bridge'],
  ['webextension-polyfill', 'test:youtube-browser'],
])
const sources = {
  'test:youtube-utils': \`
    export const waitForSiteAdapterElement = async () => globalThis.__YOUTUBE_ADAPTER_TEST__.targetElement
  \`,
  'test:youtube-controller': \`
    export const createVideoSummaryAdapterController = (options) => {
      globalThis.__YOUTUBE_ADAPTER_TEST__.controllerOptions.push(options)
      return { async start() { globalThis.__YOUTUBE_ADAPTER_TEST__.startCount += 1 } }
    }
  \`,
  'test:youtube-host': \`
    export const mountVideoSummaryHost = (options) => {
      let connected = true
      return { ...options, dispose() { connected = false }, isConnected: () => connected }
    }
  \`,
  'test:youtube-bridge': \`
    export const createYouTubeVideoPageBridge = (options) => {
      const bridge = { options }
      globalThis.__YOUTUBE_ADAPTER_TEST__.bridges.push(bridge)
      return bridge
    }
  \`,
  'test:youtube-browser': \`export default { runtime: { sendMessage: async () => ({ ok: true, data: {} }) } }\`,
}
export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.endsWith('/src/content-script/site-adapters/youtube/index.mjs')) {
    const url = stubs.get(specifier)
    if (url) return { url, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
export async function load(url, context, nextLoad) {
  if (url.startsWith('test:youtube-')) return { format: 'module', source: sources[url], shortCircuit: true }
  return nextLoad(url, context)
}
`
register(`data:text/javascript,${encodeURIComponent(hookSource)}`)

const originals = new Map()
const names = ['location', 'document', 'window']
let adapter

function setLocation(href) {
  const url = new URL(href)
  location.href = href
  location.pathname = url.pathname
  location.search = url.search
}

before(async () => {
  for (const name of names) originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperties(globalThis, {
    location: {
      configurable: true,
      value: { href: '', pathname: '', search: '' },
    },
    document: {
      configurable: true,
      value: {
        documentElement: { outerHTML: '<html></html>' },
        querySelector(selector) {
          const state = globalThis.__YOUTUBE_ADAPTER_TEST__
          if (selector === 'ytd-watch-flexy[is-live]') return state.live ? {} : null
          if (selector.includes('#secondary')) return state.targetElement
          if (selector === 'video') return state.videoElement
          return null
        },
      },
    },
    window: {
      configurable: true,
      value: { setInterval: () => 1, clearInterval() {} },
    },
  })
  ;({ default: adapter } = await import(
    '../../../src/content-script/site-adapters/youtube/index.mjs'
  ))
})

beforeEach(() => {
  setLocation('https://www.youtube.com/')
  globalThis.__YOUTUBE_ADAPTER_TEST__ = {
    controllerOptions: [],
    startCount: 0,
    targetElement: { id: 'secondary' },
    videoElement: {},
    live: false,
    bridges: [],
  }
})

after(() => {
  delete globalThis.__YOUTUBE_ADAPTER_TEST__
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('starts one controller from YouTube home and identifies supported watch pages', async () => {
  const mounts = []
  const result = await adapter.init(
    'www.youtube.com',
    { activeSiteAdapters: ['youtube'] },
    () => {},
    (...args) => {
      mounts.push(args)
    },
  )
  const state = globalThis.__YOUTUBE_ADAPTER_TEST__
  assert.equal(result, false)
  assert.equal(state.startCount, 1)
  const options = state.controllerOptions[0]

  assert.equal(options.getPageIdentity(), null)

  setLocation('https://www.youtube.com/watch?v=SYNTHVID01A')
  const watchIdentity = options.getPageIdentity()
  assert.deepEqual(watchIdentity, {
    platform: 'youtube',
    videoId: 'SYNTHVID01A',
    mediaId: 'SYNTHVID01A',
  })
  state.live = true
  assert.equal(options.getPageIdentity(), null)
  state.live = false
  setLocation('https://www.youtube.com/shorts/SYNTHVID01A')
  assert.equal(options.getPageIdentity(), null)
  setLocation('https://www.youtube.com/live/SYNTHVID01A')
  assert.equal(options.getPageIdentity(), null)
  setLocation('https://www.youtube.com/feed/subscriptions')
  assert.equal(options.getPageIdentity(), null)
  assert.equal(mounts.length, 0)
})

test('YouTube mounts the video summary host even when the old switch is off', async () => {
  setLocation('https://www.youtube.com/watch?v=SYNTHVID01A')
  const state = globalThis.__YOUTUBE_ADAPTER_TEST__
  await adapter.init(
    'www.youtube.com',
    { videoTranscriptionEnabled: false },
    () => {},
    async () => assert.fail('generic card mounted'),
  )
  const options = state.controllerOptions[0]
  const pageIdentity = options.getPageIdentity()
  assert.equal(options.findTargetElement(), state.targetElement)
  const handle = await options.mount({
    pageIdentity,
    pageGeneration: 4,
    targetElement: state.targetElement,
  })
  assert.equal(handle.platform, 'youtube')
  assert.equal(handle.isConnected(), true)
  handle.dispose()
  assert.equal(handle.isConnected(), false)
})
