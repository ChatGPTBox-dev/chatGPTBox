import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authenticateVideoSummaryOpenSender,
  authenticateVideoSummaryPanelSender,
  createVideoSummarySidePanelController,
  createVideoSummarySidePanelQueue,
} from '../../../src/background/side-panel-video-summary.mjs'
import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE,
  SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  TOOLBAR_POPUP_PATH,
  VIDEO_SUMMARY_SIDE_PANEL_PATH,
} from '../../../src/video-summary/side-panel-contract.mjs'

const runtime = {
  id: 'extension-id',
  getURL: (path) => `chrome-extension://extension-id/${path}`,
}

const bilibiliIdentity = {
  platform: 'bilibili',
  videoId: 'BV1auth',
  mediaId: '101',
}
const youtubeIdentity = {
  platform: 'youtube',
  videoId: 'abcdefghijk',
  mediaId: 'abcdefghijk',
}

function contentSender(overrides = {}) {
  return {
    id: 'extension-id',
    frameId: 0,
    tab: { id: 7, windowId: 3 },
    url: 'https://www.bilibili.com/video/BV1auth?p=1',
    ...overrides,
  }
}

function panelSender(overrides = {}) {
  return {
    id: 'extension-id',
    url: runtime.getURL(VIDEO_SUMMARY_SIDE_PANEL_PATH),
    ...overrides,
  }
}

function createHarness({ open = () => Promise.resolve(), now } = {}) {
  const opened = []
  const sent = []
  const sidePanel = {
    open: (options) => {
      opened.push(options)
      return open(options)
    },
  }
  const controller = createVideoSummarySidePanelController({
    runtime: {
      ...runtime,
      sendMessage: async (message) => {
        sent.push(message)
      },
    },
    sidePanel,
    queue: createVideoSummarySidePanelQueue({ now }),
    generateId: () => 'req-1',
    logger: { warn() {} },
  })
  return { controller, opened, sent }
}

test('open sender authentication derives window and tab from browser metadata only', () => {
  assert.deepEqual(
    authenticateVideoSummaryOpenSender({
      sender: contentSender(),
      runtime,
      pageIdentity: bilibiliIdentity,
    }),
    { tabId: 7, windowId: 3, pageIdentity: bilibiliIdentity },
  )
})

test('open sender authentication rejects forged or non-video contexts', () => {
  const invalid = [
    contentSender({ id: 'other-extension' }),
    contentSender({ tab: undefined }),
    contentSender({ tab: { id: 7 } }),
    contentSender({ frameId: 1 }),
    contentSender({ frameId: undefined }),
    contentSender({ url: 'http://www.bilibili.com/video/BV1auth' }),
    contentSender({ url: 'https://www.bilibili.com/' }),
    contentSender({ url: 'https://evil.example/video/BV1auth' }),
    contentSender({ url: 'https://www.youtube.com/watch?v=abcdefghijk' }),
    contentSender({ url: undefined }),
  ]
  for (const sender of invalid) {
    assert.throws(
      () => authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity: bilibiliIdentity }),
      /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
    )
  }
  assert.throws(
    () =>
      authenticateVideoSummaryOpenSender({
        sender: contentSender(),
        runtime,
        pageIdentity: { platform: 'vimeo', videoId: 'x', mediaId: 'x' },
      }),
    /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
  )
})

test('open sender authentication accepts a normal YouTube watch page', () => {
  assert.deepEqual(
    authenticateVideoSummaryOpenSender({
      sender: contentSender({ url: 'https://www.youtube.com/watch?v=abcdefghijk&t=10' }),
      runtime,
      pageIdentity: youtubeIdentity,
    }),
    { tabId: 7, windowId: 3, pageIdentity: youtubeIdentity },
  )
  for (const url of [
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/clip/abcdefghijk',
  ]) {
    assert.throws(
      () =>
        authenticateVideoSummaryOpenSender({
          sender: contentSender({ url }),
          runtime,
          pageIdentity: youtubeIdentity,
        }),
      /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
    )
  }
})

test('open sender authentication recognizes a YouTube home to watch transition via tab URL', () => {
  // sender.url stays at the initial home document after SPA navigation; tab.url is current.
  const sender = contentSender({
    tab: { id: 7, windowId: 3, url: 'https://www.youtube.com/watch?v=abcdefghijk' },
    url: 'https://www.youtube.com/',
  })

  assert.deepEqual(
    authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity: youtubeIdentity }),
    {
      tabId: 7,
      windowId: 3,
      pageIdentity: youtubeIdentity,
    },
  )
})

test('open sender authentication rejects a tab URL whose video differs from the page identity', () => {
  const sender = contentSender({
    tab: { id: 7, windowId: 3, url: 'https://www.youtube.com/watch?v=OTHERID001' },
    url: 'https://www.youtube.com/',
  })

  assert.throws(
    () => authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity: youtubeIdentity }),
    /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
  )
})

test('open sender authentication rejects a cross-site sender URL even with a valid tab URL', () => {
  const sender = contentSender({
    tab: { id: 7, windowId: 3, url: 'https://www.youtube.com/watch?v=abcdefghijk' },
    url: 'https://example.com/',
  })

  assert.throws(
    () => authenticateVideoSummaryOpenSender({ sender, runtime, pageIdentity: youtubeIdentity }),
    /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
  )
})

test('open sender authentication keeps Bilibili working with and without a tab URL', () => {
  const withTabUrl = contentSender({
    tab: { id: 7, windowId: 3, url: 'https://www.bilibili.com/video/BV1auth?p=2' },
    url: 'https://www.bilibili.com/video/BV1auth',
  })
  assert.equal(
    authenticateVideoSummaryOpenSender({
      sender: withTabUrl,
      runtime,
      pageIdentity: bilibiliIdentity,
    }).tabId,
    7,
  )

  // A different BV id in the current tab URL must be refused.
  const mismatchedTabUrl = contentSender({
    tab: { id: 7, windowId: 3, url: 'https://www.bilibili.com/video/BV1other' },
    url: 'https://www.bilibili.com/video/BV1auth',
  })
  assert.throws(
    () =>
      authenticateVideoSummaryOpenSender({
        sender: mismatchedTabUrl,
        runtime,
        pageIdentity: bilibiliIdentity,
      }),
    /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
  )
})

test('panel sender authentication requires the exact SidePanel.html extension URL', () => {
  assert.equal(authenticateVideoSummaryPanelSender({ sender: panelSender(), runtime }), true)
  for (const sender of [
    panelSender({ id: 'other-extension' }),
    panelSender({ tab: { id: 7, windowId: 3 } }),
    panelSender({ url: runtime.getURL('IndependentPanel.html') }),
    panelSender({ url: `${runtime.getURL(VIDEO_SUMMARY_SIDE_PANEL_PATH)}?x=1` }),
    panelSender({ url: 'https://www.bilibili.com/' }),
    undefined,
  ]) {
    assert.throws(
      () => authenticateVideoSummaryPanelSender({ sender, runtime }),
      /VIDEO_SUMMARY_SIDE_PANEL_UNAUTHORIZED/,
    )
  }
})

test('open calls chrome.sidePanel.open synchronously for the sender window and tab', async () => {
  let openedSync = false
  const { controller, opened } = createHarness({
    open: () => {
      openedSync = true
      return Promise.resolve()
    },
  })

  const { openPromise } = controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
  })

  assert.equal(openedSync, true)
  assert.deepEqual(opened, [{ windowId: 3, tabId: 7 }])
  assert.deepEqual(await openPromise, { ok: true })
})

test('open ignores a requested tab/window in the payload and uses the sender instead', async () => {
  const { controller, opened } = createHarness()

  await controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
    tabId: 999,
    windowId: 999,
  })

  assert.deepEqual(opened, [{ windowId: 3, tabId: 7 }])
})

test('open rejects an unauthenticated sender without touching the side panel', async () => {
  const { controller, opened, sent } = createHarness()

  const { openPromise } = controller.open({
    sender: contentSender({ id: 'other-extension' }),
    pageIdentity: bilibiliIdentity,
  })

  assert.deepEqual(await openPromise, { ok: false })
  assert.deepEqual(opened, [])
  assert.deepEqual(sent, [])
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 }), null)
})

test('a cold panel consumes the queued request on boot, scoped to its own window', async () => {
  const { controller } = createHarness()

  await controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })

  // Another window's panel must not receive this request.
  assert.equal(controller.consume({ sender: panelSender(), windowId: 4 }), null)
  const consumed = controller.consume({ sender: panelSender(), windowId: 3 })
  assert.deepEqual(
    { ...consumed, createdAt: typeof consumed.createdAt },
    {
      id: 'req-1',
      tabId: 7,
      windowId: 3,
      pageIdentity: bilibiliIdentity,
      createdAt: 'number',
    },
  )
  // Consuming is destructive: a second boot gets nothing stale.
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 }), null)
})

test('consume rejects a sender that is not the side panel document', async () => {
  const { controller } = createHarness()
  await controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })

  assert.equal(
    controller.consume({ sender: panelSender({ url: runtime.getURL('popup.html') }), windowId: 3 }),
    null,
  )
  assert.equal(controller.consume({ sender: contentSender(), windowId: 3 }), null)
  // The request is still intact for the real panel.
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 })?.id, 'req-1')
})

test('consume honours an id filter so a stale boot cannot take a newer request', async () => {
  const { controller } = createHarness()
  await controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })

  assert.equal(controller.consume({ sender: panelSender(), windowId: 3, id: 'other' }), null)
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3, id: 'req-1' })?.id, 'req-1')
})

test('an open panel receives the request live after the side panel opens', async () => {
  const order = []
  const { controller, sent } = createHarness({
    open: async () => {
      order.push('open')
    },
  })

  await controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })

  assert.deepEqual(order, ['open'])
  assert.deepEqual(sent, [
    {
      type: SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
      data: {
        id: 'req-1',
        tabId: 7,
        windowId: 3,
        pageIdentity: bilibiliIdentity,
      },
    },
  ])
})

test('a failed live delivery still leaves the queued request for a cold boot', async () => {
  const controller = createVideoSummarySidePanelController({
    runtime: {
      ...runtime,
      sendMessage: async () => {
        throw new Error('Could not establish connection')
      },
    },
    sidePanel: { open: () => Promise.resolve() },
    generateId: () => 'req-live',
    logger: { warn() {} },
  })

  assert.deepEqual(
    await controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity }).openPromise,
    { ok: true },
  )
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 })?.id, 'req-live')
})

test('a failed open reports ok:false and drops the queued request', async () => {
  const { controller } = createHarness({ open: () => Promise.reject(new Error('no user gesture')) })

  const { openPromise } = controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
  })

  assert.deepEqual(await openPromise, { ok: false })
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 }), null)
})

test('a synchronous throw from chrome.sidePanel.open reports ok:false', async () => {
  const { controller } = createHarness({
    open: () => {
      throw new Error('sidePanel API is not available')
    },
  })

  const { openPromise } = controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
  })

  assert.deepEqual(await openPromise, { ok: false })
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 }), null)
})

test('bursts keep only the latest request per window and windows stay independent', async () => {
  let counter = 0
  const { controller } = createHarness()
  const queue = createVideoSummarySidePanelQueue()
  const multi = createVideoSummarySidePanelController({
    runtime: { ...runtime, sendMessage: async () => {} },
    sidePanel: { open: () => Promise.resolve() },
    queue,
    generateId: () => `req-${++counter}`,
    logger: { warn() {} },
  })

  await multi.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })
  await multi.open({
    sender: contentSender({ tab: { id: 8, windowId: 3 } }),
    pageIdentity: bilibiliIdentity,
  })
  await multi.open({
    sender: contentSender({ tab: { id: 9, windowId: 5 } }),
    pageIdentity: bilibiliIdentity,
  })

  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 }), null)
  assert.equal(queue.size(), 2)
  assert.equal(multi.consume({ sender: panelSender(), windowId: 3 }).id, 'req-2')
  assert.equal(multi.consume({ sender: panelSender(), windowId: 5 }).id, 'req-3')
  assert.equal(queue.size(), 0)
})

test('queued requests expire after the bounded lifetime', () => {
  let time = 1_000
  const queue = createVideoSummarySidePanelQueue({ now: () => time, ttlMs: 1_000 })
  queue.set({ id: 'a', windowId: 3, createdAt: time })

  time += 999
  assert.equal(queue.take(3)?.id, 'a')

  queue.set({ id: 'b', windowId: 3, createdAt: time })
  time += 1_000
  assert.equal(queue.take(3), null)
})

test('the queue is bounded and evicts the oldest window when full', () => {
  let time = 1_000
  const queue = createVideoSummarySidePanelQueue({ now: () => time, maxQueuedWindows: 2 })
  queue.set({ id: 'w1', windowId: 1, createdAt: time })
  time += 1
  queue.set({ id: 'w2', windowId: 2, createdAt: time })
  time += 1
  queue.set({ id: 'w3', windowId: 3, createdAt: time })

  assert.equal(queue.size(), 2)
  assert.equal(queue.take(1), null)
  assert.equal(queue.take(2)?.id, 'w2')
  assert.equal(queue.take(3)?.id, 'w3')
})

test('the queue rejects requests without a usable window id', () => {
  const queue = createVideoSummarySidePanelQueue()
  assert.throws(() => queue.set({ id: 'x' }), /VIDEO_SUMMARY_SIDE_PANEL_INVALID/)
  assert.throws(() => queue.set({ id: 'x', windowId: '3' }), /VIDEO_SUMMARY_SIDE_PANEL_INVALID/)
})

test('drop and isLatest are scoped to (windowId, id) so an older request cannot remove a newer one', () => {
  // Inject a fixed clock so the TTL prune cannot expire these entries.
  const queue = createVideoSummarySidePanelQueue({ now: () => 1_000 })
  queue.set({ id: 'a', windowId: 3, createdAt: 1_000 })
  queue.set({ id: 'b', windowId: 3, createdAt: 1_000 })

  assert.equal(queue.isLatest(3, 'a'), false)
  assert.equal(queue.isLatest(3, 'b'), true)
  // Dropping the superseded request is a no-op and leaves the newer one intact.
  assert.equal(queue.drop(3, 'a'), false)
  assert.equal(queue.take(3)?.id, 'b')
})

test('a failed open for an older request does not erase a newer request in the same window', async () => {
  const deferred = {}
  let calls = 0
  const controller = createVideoSummarySidePanelController({
    runtime: { ...runtime, sendMessage: async () => {} },
    sidePanel: {
      // Only the first open is held pending; the second resolves immediately.
      open: () => {
        calls += 1
        return calls === 1
          ? new Promise((_, reject) => (deferred.reject = reject))
          : Promise.resolve()
      },
    },
    generateId: (() => {
      let counter = 0
      return () => `req-${++counter}`
    })(),
    logger: { warn() {} },
  })

  // First request's open is still pending when a second request arrives.
  const first = controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })
  const second = await controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
  }).openPromise
  assert.deepEqual(second, { ok: true })

  // The first open now fails; it must only drop its own request.
  deferred.reject(new Error('no user gesture'))
  assert.deepEqual(await first.openPromise, { ok: false })

  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 })?.id, 'req-2')
})

test('a live message is skipped once a fast cold boot already consumed the request', async () => {
  const sent = []
  let resolveOpen
  const controller = createVideoSummarySidePanelController({
    runtime: {
      ...runtime,
      sendMessage: async (message) => {
        sent.push(message)
      },
    },
    sidePanel: {
      open: () => new Promise((resolve) => (resolveOpen = resolve)),
    },
    generateId: () => 'req-cold',
    logger: { warn() {} },
  })

  const { openPromise } = controller.open({
    sender: contentSender(),
    pageIdentity: bilibiliIdentity,
  })
  // The panel boots and pulls the request before `open` settles.
  assert.equal(controller.consume({ sender: panelSender(), windowId: 3 })?.id, 'req-cold')
  resolveOpen()

  assert.deepEqual(await openPromise, { ok: true })
  assert.deepEqual(sent, [])
})

test('a live message is skipped when a newer request has replaced it', async () => {
  const sent = []
  const resolvers = []
  const controller = createVideoSummarySidePanelController({
    runtime: {
      ...runtime,
      sendMessage: async (message) => {
        sent.push(message)
      },
    },
    sidePanel: {
      open: () => new Promise((resolve) => resolvers.push(resolve)),
    },
    generateId: (() => {
      let counter = 0
      return () => `req-${++counter}`
    })(),
    logger: { warn() {} },
  })

  const first = controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })
  const second = controller.open({ sender: contentSender(), pageIdentity: bilibiliIdentity })
  resolvers[0]()
  resolvers[1]()
  await Promise.all([first.openPromise, second.openPromise])

  // Only the still-latest request is announced live.
  assert.deepEqual(
    sent.map((message) => message.data.id),
    ['req-2'],
  )
})

test('public message types match the shared side-panel contract', () => {
  assert.equal(OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE, 'OPEN_SIDE_PANEL_VIDEO_SUMMARY')
  assert.equal(SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE, 'SIDE_PANEL_VIDEO_SUMMARY_REQUEST')
  assert.equal(
    CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
    'CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST',
  )
  assert.equal(VIDEO_SUMMARY_SIDE_PANEL_PATH, 'SidePanel.html')
})

test('the toolbar popup can select either workspace without a video task identity', async () => {
  const sender = { id: runtime.id, url: runtime.getURL(TOOLBAR_POPUP_PATH) }
  for (const workspace of ['chat', 'summary']) {
    const { controller, opened } = createHarness()
    const { openPromise } = controller.openToolbarWorkspace({
      sender,
      tabId: 7,
      windowId: 3,
      workspace,
    })
    assert.deepEqual(opened, [{ tabId: 7, windowId: 3 }])
    assert.deepEqual(await openPromise, { ok: true })
    assert.equal(controller.consume({ sender: panelSender(), windowId: 4 }), null)
    const request = controller.consume({ sender: panelSender(), windowId: 3 })
    assert.equal(request.workspace, workspace)
    assert.equal(request.tabId, 7)
    assert.equal(request.pageIdentity, undefined)
  }
})

test('workspace launch rejects messages from content scripts and ordinary settings tabs', async () => {
  const { controller, opened } = createHarness()
  const popupUrl = runtime.getURL(TOOLBAR_POPUP_PATH)
  for (const sender of [
    contentSender(),
    panelSender(),
    { id: runtime.id, url: runtime.getURL('popup.html') },
    { id: runtime.id, url: popupUrl, tab: { id: 27 } },
    { id: 'different-extension', url: popupUrl },
  ]) {
    const { openPromise } = controller.openToolbarWorkspace({
      sender,
      tabId: 7,
      windowId: 3,
      workspace: 'chat',
    })
    assert.deepEqual(await openPromise, { ok: false })
  }
  assert.deepEqual(opened, [])
})
