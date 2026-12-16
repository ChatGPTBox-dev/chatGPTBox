import assert from 'node:assert/strict'
import { register } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'

const hookSource = `
const stubs = new Map([
  ['../../../utils', 'test:bilibili-utils'],
  ['../../video-summary-adapter-controller.mjs', 'test:bilibili-controller'],
  ['../../video-summary-host.mjs', 'test:bilibili-host'],
  ['./video-page-bridge.mjs', 'test:bilibili-bridge'],
])
const sources = {
  'test:bilibili-utils': \`
    export const waitForElementToExistAndSelect = async () => globalThis.__BILIBILI_ADAPTER_TEST__.target
  \`,
  'test:bilibili-controller': \`
    export const createVideoSummaryAdapterController = (options) => {
      globalThis.__BILIBILI_ADAPTER_TEST__.options = options
      return { async start() { globalThis.__BILIBILI_ADAPTER_TEST__.starts += 1 } }
    }
  \`,
  'test:bilibili-host': \`
    export const mountVideoSummaryHost = (options) => {
      let connected = true
      return { ...options, dispose() { connected = false }, isConnected: () => connected }
    }
  \`,
  'test:bilibili-bridge': \`
    export const createBilibiliVideoPageBridge = (options) => {
      const state = globalThis.__BILIBILI_ADAPTER_TEST__
      const bridge = {
        options,
        resolveCurrentPageIdentity: async () => {
          if (state.lookupError) throw state.lookupError
          return state.identity
        },
        subscribeToVideoChanges: () => () => {},
      }
      state.bridges.push(bridge)
      return bridge
    }
  \`,
}
export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.endsWith('/src/content-script/site-adapters/bilibili/index.mjs')) {
    const url = stubs.get(specifier)
    if (url) return { url, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
export async function load(url, context, nextLoad) {
  if (url.startsWith('test:bilibili-')) return { format: 'module', source: sources[url], shortCircuit: true }
  return nextLoad(url, context)
}
`
register(`data:text/javascript,${encodeURIComponent(hookSource)}`)

const originals = new Map()
let adapter

before(async () => {
  for (const name of ['location', 'document', 'window']) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  }
  Object.defineProperties(globalThis, {
    location: {
      configurable: true,
      value: { href: 'https://www.bilibili.com/video/BV1test?p=1', pathname: '/video/BV1test' },
    },
    document: {
      configurable: true,
      value: {
        querySelector: (selector) =>
          selector === '#danmukuBox' ? globalThis.__BILIBILI_ADAPTER_TEST__.target : null,
      },
    },
    window: { configurable: true, value: { setInterval: () => 1, clearInterval() {} } },
  })
  ;({ default: adapter } = await import(
    '../../../src/content-script/site-adapters/bilibili/index.mjs'
  ))
})

beforeEach(() => {
  location.pathname = '/video/BV1test'
  globalThis.__BILIBILI_ADAPTER_TEST__ = {
    identity: { platform: 'bilibili', videoId: 'BV1test', mediaId: '100' },
    target: {},
    starts: 0,
    options: null,
    bridges: [],
    lookupError: null,
  }
})

after(() => {
  delete globalThis.__BILIBILI_ADAPTER_TEST__
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('Bilibili uses one controller whose identity includes BVID and CID', async () => {
  assert.equal(
    await adapter.init(
      'www.bilibili.com',
      {},
      () => {},
      async () => {},
    ),
    false,
  )
  const state = globalThis.__BILIBILI_ADAPTER_TEST__
  assert.equal(state.starts, 1)
  assert.deepEqual(await state.options.getPageIdentity(), state.identity)

  state.identity = { platform: 'bilibili', videoId: 'BV1test', mediaId: '200' }
  assert.deepEqual(await state.options.getPageIdentity(), state.identity)
  location.pathname = '/bangumi/play/ep1'
  assert.equal(await state.options.getPageIdentity(), null)
})

test('Bilibili mounts the video summary host even when the old switch is off', async () => {
  await adapter.init(
    'www.bilibili.com',
    { videoTranscriptionEnabled: false },
    () => {},
    async () => assert.fail('generic card mounted'),
  )
  const { options, target } = globalThis.__BILIBILI_ADAPTER_TEST__
  const pageIdentity = await options.getPageIdentity()
  assert.equal(options.findTargetElement(), target)
  const handle = await options.mount({ pageIdentity, pageGeneration: 2, targetElement: target })
  assert.equal(handle.platform, 'bilibili')
  assert.equal(handle.isConnected(), true)
  handle.dispose()
  assert.equal(handle.isConnected(), false)
})

test('Bilibili reports a transient identity lookup failure as pending, not as a non-video page', async () => {
  // Root cause of the disappearing launcher: a failed HTML fetch (e.g. 503) was
  // swallowed into null, which the controller treats as "left the video page".
  await adapter.init(
    'www.bilibili.com',
    {},
    () => {},
    async () => {},
  )
  const state = globalThis.__BILIBILI_ADAPTER_TEST__
  state.lookupError = new Error('BILIBILI_PAGE_LOAD_FAILED')

  await assert.rejects(() => state.options.getPageIdentity(), {
    name: 'Error',
    message: 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING',
    code: 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING',
  })

  // A non-video route is still a definite null, with no lookup at all.
  state.lookupError = new Error('BILIBILI_PAGE_LOAD_FAILED')
  location.pathname = '/bangumi/play/ep1'
  assert.equal(await state.options.getPageIdentity(), null)
})
