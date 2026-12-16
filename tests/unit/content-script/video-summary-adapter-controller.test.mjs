import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

register('./tests/setup/video-summary-host-loader-hooks.mjs', pathToFileURL(cwd() + '/').href)

const { createVideoSummaryAdapterController } = await import(
  '../../../src/content-script/video-summary-adapter-controller.mjs'
)

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

async function waitFor(predicate, message) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return
    await nextTask()
  }
  assert.fail(message)
}

function deferred() {
  let resolve
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function identity(platform, videoId, mediaId = videoId) {
  return { platform, videoId, mediaId }
}

function createHarness({ initialIdentity = null, mount: mountOverride } = {}) {
  const state = {
    identity: initialIdentity,
    listeners: new Set(),
    mounts: [],
  }

  const mount =
    mountOverride ||
    (async (options) => {
      const handle = {
        ...options,
        disposeCount: 0,
        dispose() {
          this.disposeCount += 1
        },
      }
      state.mounts.push(handle)
      return handle
    })

  const controller = createVideoSummaryAdapterController({
    getPageIdentity: () => state.identity,
    mount,
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
  })

  const navigate = async ({ pageIdentity }) => {
    state.identity = pageIdentity
    for (const listener of state.listeners) listener()
    await waitFor(
      () =>
        (!pageIdentity && liveHandles(state).length === 0) ||
        state.mounts.some(
          (handle) =>
            handle.pageIdentity?.mediaId === pageIdentity?.mediaId && handle.disposeCount === 0,
        ),
      'navigation did not reconcile',
    )
  }

  return { controller, navigate, state }
}

function liveHandles(state) {
  return state.mounts.filter((handle) => handle.disposeCount === 0)
}

test('owns one host across supported video pages and removes it on navigation away', async () => {
  const watchA = identity('youtube', 'SYNTHVID01A')
  const watchB = identity('youtube', 'SYNTHVID01B')
  const { controller, navigate, state } = createHarness()
  await controller.start()
  assert.equal(state.mounts.length, 0)

  await navigate({ pageIdentity: watchA })
  assert.equal(liveHandles(state).length, 1)
  const first = liveHandles(state)[0]

  for (const listener of state.listeners) listener()
  await nextTask()
  assert.equal(state.mounts.length, 1, 'same identity must not remount')

  await navigate({ pageIdentity: watchB })
  assert.equal(first.disposeCount, 1)
  assert.equal(liveHandles(state).length, 1)

  await navigate({ pageIdentity: null })
  assert.equal(liveHandles(state).length, 0)
  controller.dispose()
})

test('Bilibili BVID plus CID identity replacement disposes exactly once', async () => {
  const { controller, navigate, state } = createHarness({
    initialIdentity: identity('bilibili', 'BV1test', 'BV1test:100'),
  })
  await controller.start()
  const first = state.mounts[0]

  await navigate({
    pageIdentity: identity('bilibili', 'BV1test', 'BV1test:200'),
  })

  assert.equal(first.disposeCount, 1)
  assert.equal(liveHandles(state).length, 1)
  assert.equal(liveHandles(state)[0].pageIdentity.mediaId, 'BV1test:200')
  controller.dispose()
  assert.equal(first.disposeCount, 1)
})

test('page generation rejects a stale async mount after navigation', async () => {
  const watchA = identity('youtube', 'SYNTHVID01A')
  const watchB = identity('youtube', 'SYNTHVID01B')
  const pendingMounts = []
  const { controller, state } = createHarness({
    initialIdentity: watchA,
    mount: () => {
      const pending = deferred()
      pendingMounts.push(pending)
      return pending.promise
    },
  })
  const start = controller.start()
  await waitFor(() => pendingMounts.length === 1, 'first mount did not start')

  state.identity = watchB
  for (const listener of state.listeners) listener()
  const stale = {
    pageIdentity: watchA,
    disposeCount: 0,
    dispose() {
      this.disposeCount += 1
    },
  }
  pendingMounts[0].resolve(stale)

  // Reconciliations are serialized, so the current route mounts only after the
  // stale one settles. The next pass disposes the stale handle.
  await waitFor(() => pendingMounts.length === 2, 'current page did not mount')
  assert.equal(stale.disposeCount, 1, 'stale mount result must be disposed')
  const current = {
    pageIdentity: watchB,
    disposeCount: 0,
    dispose() {
      this.disposeCount += 1
    },
  }
  pendingMounts[1].resolve(current)
  await start
  assert.equal(current.disposeCount, 0)
  controller.dispose()
  assert.equal(current.disposeCount, 1)
})

test('dispose invalidates pending work and releases the subscription', async () => {
  const pendingMounts = []
  const { controller, state } = createHarness({
    initialIdentity: identity('youtube', 'SYNTHVID01A'),
    mount: () => {
      const pending = deferred()
      pendingMounts.push(pending)
      return pending.promise
    },
  })
  const start = controller.start()
  await waitFor(() => pendingMounts.length === 1, 'mount did not start')
  controller.dispose()
  const late = {
    pageIdentity: identity('youtube', 'SYNTHVID01A'),
    disposeCount: 0,
    dispose() {
      this.disposeCount += 1
    },
  }
  pendingMounts[0].resolve(late)
  await start

  assert.equal(late.disposeCount, 1)
  assert.equal(state.listeners.size, 0)
})

// --- Regression: transient identity lookup failures -------------------------

// A lookup that throws PAGE_IDENTITY_PENDING means "this route may be a video,
// but the answer is not known yet" (e.g. the Bilibili HTML fetch returned 503).
// It must never be treated as "not a video page".
const PENDING = Object.assign(new Error('VIDEO_SUMMARY_PAGE_IDENTITY_PENDING'), {
  code: 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING',
})

function createTimers() {
  const timers = {
    list: [],
    nextId: 1,
    setTimeoutFn(callback, delay) {
      const id = timers.nextId++
      timers.list.push({ id, callback, delay, type: 'timeout' })
      return id
    },
    clearTimeoutFn(id) {
      timers.list = timers.list.filter((timer) => timer.id !== id)
    },
    // Advance exactly one scheduled retry timer and let its reconciliation run.
    async tick() {
      const timer = timers.list.shift()
      if (!timer) return null
      timer.callback()
      await nextTask()
      await nextTask()
      return timer
    },
    // Run every scheduled timer once, oldest first, including ones added while
    // flushing (bounded so a runaway loop fails loudly instead of hanging).
    async flush() {
      for (let guard = 0; timers.list.length > 0 && guard < 50; guard += 1) {
        await timers.tick()
      }
    },
  }
  return timers
}

function createPendingState() {
  return { mounts: [], listeners: new Set() }
}

function pendingMount(state) {
  return async (options) => {
    const handle = {
      ...options,
      disposeCount: 0,
      dispose() {
        this.disposeCount += 1
      },
    }
    state.mounts.push(handle)
    return handle
  }
}

test('a transient identity failure on a cold start recovers and mounts once the lookup succeeds', async () => {
  // Deterministic browser repro: the page is a supported video route, the HTML
  // fetch returns 503 for a while, then the network recovers.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const timers = createTimers()
  let lookups = 0
  let recovered = false
  const state = createPendingState()
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (!recovered) throw PENDING
      return watch
    },
    mount: pendingMount(state),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  assert.equal(state.mounts.length, 0, 'nothing is mounted while the identity is unknown')
  assert.equal(lookups, 1)

  // Backoff retries keep asking while the route is still eligible.
  await timers.tick()
  await timers.tick()
  assert.equal(lookups, 3, 'pending identity must be retried')
  assert.equal(state.mounts.length, 0)

  // The network recovers: the next retry mounts exactly once.
  recovered = true
  await timers.tick()
  assert.equal(state.mounts.length, 1, 'host must appear after the lookup recovers')
  assert.equal(state.mounts[0].pageIdentity.mediaId, 'BV1test:100')
  assert.equal(timers.list.length, 0, 'no retry timer is left once mounted')
  controller.dispose()
})

test('a transient identity failure after a real navigation keeps the old video unmounted and recovers', async () => {
  // The user navigates to a new video while the HTML fetch is failing. The old
  // host must be disposed (never left active for the wrong video), and the new
  // one must mount once the lookup succeeds.
  const watchA = identity('bilibili', 'BV1test', 'BV1test:100')
  const watchB = identity('bilibili', 'BV1next', 'BV1next:300')
  const timers = createTimers()
  let failing = false
  let current = watchA
  const state = createPendingState()
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      if (failing) throw PENDING
      return current
    },
    mount: pendingMount(state),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  const first = state.mounts[0]
  assert.equal(state.mounts.length, 1)

  failing = true
  current = watchB
  for (const listener of state.listeners) listener()
  await waitFor(() => first.disposeCount === 1, 'old video host was not disposed on navigation')
  assert.equal(state.mounts.length, 1, 'nothing new is mounted while the identity is unknown')

  failing = false
  await timers.flush()
  assert.equal(state.mounts.length, 2, 'new video mounts after the lookup recovers')
  assert.equal(state.mounts[1].pageIdentity.mediaId, 'BV1next:300')
  assert.equal(first.disposeCount, 1)
  controller.dispose()
})

test('a pending identity stops retrying once the route is no longer a video page', async () => {
  // Pending must stay distinct from "not a video": once the user leaves the
  // video route, retries stop and nothing is ever mounted.
  const timers = createTimers()
  let lookups = 0
  let leftVideo = false
  const state = createPendingState()
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (leftVideo) return null
      throw PENDING
    },
    mount: pendingMount(state),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  await timers.flush()
  assert.equal(lookups > 1, true)

  leftVideo = true
  for (const listener of state.listeners) listener()
  await nextTask()
  const lookupsWhenLeft = lookups
  await timers.flush()
  assert.equal(lookups, lookupsWhenLeft, 'no retries after leaving the video route')
  assert.equal(state.mounts.length, 0)
  assert.equal(timers.list.length, 0)
  controller.dispose()
})

test('pending retries are bounded and back off instead of hammering the server', async () => {
  const timers = createTimers()
  let lookups = 0
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      throw PENDING
    },
    mount: async () => assert.fail('must not mount while pending'),
    subscribeToPageChanges() {
      return () => {}
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  const delays = []
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const timer = await timers.tick()
    if (!timer) break
    delays.push(timer.delay)
  }

  assert.equal(lookups, 6, 'retries stop after the bounded attempt budget')
  assert.deepEqual(delays, [500, 1000, 2000, 4000, 8000], 'delays double up to a cap')
  assert.equal(timers.list.length, 0, 'no timer is left after the budget is spent')
  controller.dispose()
})

test('a page change resets the pending retry budget so a later navigation can recover', async () => {
  const timers = createTimers()
  let lookups = 0
  let recovered = false
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const state = createPendingState()
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (!recovered) throw PENDING
      return watch
    },
    mount: pendingMount(state),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  await timers.flush()
  assert.equal(lookups, 6)

  // A real navigation (SPA route change) re-arms the lookup.
  recovered = true
  for (const listener of state.listeners) listener()
  await waitFor(() => state.mounts.length === 1, 'navigation did not re-arm the lookup')
  assert.equal(state.mounts[0].pageIdentity.mediaId, 'BV1test:100')
  controller.dispose()
})

test('two navigations during a pending retry still leave a live retry for the newest route', async () => {
  // Cancellation race: route A's retry timer used to survive the navigation to
  // route B. B's first failed lookup then saw A's timer, skipped scheduling, and
  // A's stale timer exited on the revision mismatch, so nothing ever retried B.
  const watchA = identity('bilibili', 'BV1aaa', 'BV1aaa:100')
  const watchB = identity('bilibili', 'BV1bbb', 'BV1bbb:200')
  const watchC = identity('bilibili', 'BV1ccc', 'BV1ccc:300')
  const timers = createTimers()
  let current = watchA
  let failing = false
  const state = createPendingState()
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      if (failing) throw PENDING
      return current
    },
    mount: pendingMount(state),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  const first = state.mounts[0]
  assert.equal(state.mounts.length, 1)

  // Navigate to B while lookups fail: A's host comes off and a retry is armed.
  failing = true
  current = watchB
  for (const listener of state.listeners) listener()
  await waitFor(() => first.disposeCount === 1, 'old video host was not disposed on navigation')
  await nextTask()
  assert.equal(timers.list.length, 1, 'a retry is armed for route B')

  // Navigate again to C before B's retry fires. The old timer must be replaced
  // by one that belongs to C, not left as a stale timer that exits on mismatch.
  current = watchC
  for (const listener of state.listeners) listener()
  await nextTask()
  await nextTask()
  assert.equal(timers.list.length, 1, 'exactly one retry timer is armed for route C')

  failing = false
  await timers.tick()
  assert.equal(state.mounts.length, 2, 'newest route mounts after its own retry fires')
  assert.equal(state.mounts[1].pageIdentity.mediaId, 'BV1ccc:300')
  assert.equal(first.disposeCount, 1)
  controller.dispose()
})
