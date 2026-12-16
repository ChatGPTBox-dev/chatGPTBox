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

function createHarness({ initialIdentity = null, target = null } = {}) {
  const state = {
    identity: initialIdentity,
    target,
    listeners: new Set(),
    mounts: [],
    waitResults: [],
    intervals: new Map(),
    nextIntervalId: 1,
  }

  const mount = async (options) => {
    const handle = {
      ...options,
      connected: true,
      disposeCount: 0,
      dispose() {
        this.disposeCount += 1
        this.connected = false
      },
      isConnected() {
        return this.connected
      },
    }
    state.mounts.push(handle)
    return handle
  }

  const controller = createVideoSummaryAdapterController({
    getPageIdentity: () => state.identity,
    mount,
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => state.target,
    waitForTargetElement: async () => {
      const result = deferred()
      state.waitResults.push(result)
      return result.promise
    },
    setIntervalFn(callback, delay) {
      const id = state.nextIntervalId++
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn(id) {
      state.intervals.delete(id)
    },
  })

  const navigate = async ({ pageIdentity, nextTarget = state.target }) => {
    state.identity = pageIdentity
    state.target = nextTarget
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

test('owns one handle across supported video pages and removes it on navigation away', async () => {
  const watchA = identity('youtube', 'SYNTHVID01A')
  const watchB = identity('youtube', 'SYNTHVID01B')
  const { controller, navigate, state } = createHarness()
  await controller.start()
  assert.equal(state.mounts.length, 0)

  await navigate({ pageIdentity: watchA, nextTarget: { id: 'secondary' } })
  assert.equal(liveHandles(state).length, 1)
  const first = liveHandles(state)[0]

  for (const listener of state.listeners) listener()
  await nextTask()
  assert.equal(state.mounts.length, 1)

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
    target: { id: 'danmuku' },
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

test('remounts when only the mounted host child becomes disconnected', async () => {
  const { controller, state } = createHarness({
    initialIdentity: identity('youtube', 'SYNTHVID01A'),
    target: { id: 'secondary' },
  })
  await controller.start()
  const first = state.mounts[0]
  first.connected = false

  state.intervals.values().next().value.callback()
  await waitFor(() => state.mounts.length === 2, 'disconnected child did not remount')

  assert.equal(first.disposeCount, 1)
  assert.equal(liveHandles(state).length, 1)
  assert.equal(state.mounts[1].pageGeneration > first.pageGeneration, true)
})

test('page generation rejects stale target waits and stale async mounts', async () => {
  const watchA = identity('youtube', 'SYNTHVID01A')
  const watchB = identity('youtube', 'SYNTHVID01B')
  const { controller, navigate, state } = createHarness({
    initialIdentity: watchA,
  })
  const start = controller.start()
  await waitFor(() => state.waitResults.length === 1, 'target wait did not start')

  state.identity = watchB
  state.target = { id: 'current' }
  for (const listener of state.listeners) listener()
  await waitFor(() => state.mounts.length === 1, 'current page did not mount')

  state.waitResults[0].resolve({ id: 'stale' })
  await start
  await nextTask()

  assert.equal(state.mounts.length, 1)
  assert.equal(state.mounts[0].pageIdentity.mediaId, watchB.mediaId)
  assert.equal(liveHandles(state).length, 1)
  await navigate({ pageIdentity: watchB })
  assert.equal(state.mounts.length, 1)
})

test('dispose invalidates pending work and releases subscription and monitor', async () => {
  const { controller, state } = createHarness({
    initialIdentity: identity('youtube', 'SYNTHVID01A'),
  })
  const start = controller.start()
  await waitFor(() => state.waitResults.length === 1, 'target wait did not start')
  controller.dispose()
  state.waitResults[0].resolve({ id: 'late' })
  await start

  assert.equal(state.mounts.length, 0)
  assert.equal(state.listeners.size, 0)
  assert.equal(state.intervals.size, 0)
})

test('same-video target replacement retargets the live handle instead of remounting', async () => {
  const watch = identity('youtube', 'SYNTHVID01A')
  const { controller, navigate, state } = createHarness({
    initialIdentity: watch,
    target: { id: 'secondary-a' },
  })
  await controller.start()
  const first = state.mounts[0]
  const retargets = []
  first.retarget = (element) => retargets.push(element)

  // The side panel resize replaced #secondary while the video identity is unchanged.
  const replacement = { id: 'secondary-b' }
  state.target = replacement
  for (const listener of state.listeners) listener()
  await waitFor(() => retargets.length === 1, 'handle was not retargeted')
  await nextTask()

  assert.equal(state.mounts.length, 1, 'no remount for the same video')
  assert.equal(first.disposeCount, 0, 'live handle must not be disposed')
  assert.deepEqual(retargets, [replacement])
  assert.equal(first.pageGeneration, state.mounts[0].pageGeneration)

  // A real navigation to another video still disposes and remounts.
  await navigate({ pageIdentity: identity('youtube', 'SYNTHVID01B') })
  assert.equal(first.disposeCount, 1)
  assert.equal(liveHandles(state).length, 1)
  assert.equal(liveHandles(state)[0].pageIdentity.mediaId, 'SYNTHVID01B')
  controller.dispose()
})

test('a detached handle is remounted even when the identity is unchanged', async () => {
  const watch = identity('youtube', 'SYNTHVID01C')
  const { controller, state } = createHarness({ initialIdentity: watch, target: { id: 'a' } })
  await controller.start()
  const first = state.mounts[0]
  first.connected = false
  state.target = { id: 'b' }

  state.intervals.values().next().value.callback()
  await waitFor(() => state.mounts.length === 2, 'disconnected handle did not remount')

  assert.equal(first.disposeCount, 1)
  assert.equal(state.mounts[1].pageGeneration > first.pageGeneration, true)
  controller.dispose()
})

test('replacing the mount parent retargets a detached handle instead of dropping the task', async () => {
  // Real DOM semantics: replacing #danmukuBox detaches the old launcher button,
  // so the live handle reports isConnected() === false while the video identity
  // is unchanged. The handle must be retargeted, never disposed.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const { controller, state } = createHarness({
    initialIdentity: watch,
    target: { id: 'danmuku-old' },
  })
  await controller.start()
  const first = state.mounts[0]
  const retargets = []
  first.retarget = (element) => {
    retargets.push(element)
    first.connected = true
  }
  first.connected = false

  const replacement = { id: 'danmuku-new' }
  state.target = replacement
  for (const listener of state.listeners) listener()
  await waitFor(() => retargets.length === 1, 'detached handle was not retargeted')
  await nextTask()

  assert.equal(state.mounts.length, 1, 'no remount for the same video')
  assert.equal(first.disposeCount, 0, 'detached handle must not be disposed')
  assert.deepEqual(retargets, [replacement])
  assert.equal(first.connected, true)
  controller.dispose()
})

test('a detached handle without retarget falls back to the default remount', async () => {
  const watch = identity('youtube', 'SYNTHVID01D')
  const { controller, state } = createHarness({ initialIdentity: watch, target: { id: 'a' } })
  await controller.start()
  const first = state.mounts[0]
  delete first.retarget
  first.connected = false
  state.target = { id: 'b' }

  state.intervals.values().next().value.callback()
  await waitFor(() => state.mounts.length === 2, 'handle without retarget did not remount')

  assert.equal(first.disposeCount, 1)
  assert.equal(state.mounts[1].pageGeneration > first.pageGeneration, true)
  controller.dispose()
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

test('a transient identity failure on a cold start recovers and mounts once the lookup succeeds', async () => {
  // Deterministic browser repro: the page is a supported video route, the HTML
  // fetch returns 503 for a while, then the network recovers.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const timers = createTimers()
  let lookups = 0
  let recovered = false
  const state = {
    target: { id: 'danmuku' },
    listeners: new Set(),
    mounts: [],
    intervals: new Map(),
  }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (!recovered) throw PENDING
      return watch
    },
    mount: async (options) => {
      const handle = {
        ...options,
        disposeCount: 0,
        dispose() {
          this.disposeCount += 1
        },
        isConnected: () => true,
      }
      state.mounts.push(handle)
      return handle
    },
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => state.target,
    waitForTargetElement: async () => state.target,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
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
  assert.equal(state.mounts.length, 1, 'launcher must appear after the lookup recovers')
  assert.equal(state.mounts[0].pageIdentity.mediaId, 'BV1test:100')
  assert.equal(timers.list.length, 0, 'no retry timer is left once mounted')
  controller.dispose()
})

test('a transient identity failure after a real navigation keeps the old video unmounted and recovers', async () => {
  // The user navigates to a new video while the HTML fetch is failing. The old
  // host must be disposed (never shown for the wrong video), and the new one
  // must mount once the lookup succeeds.
  const watchA = identity('bilibili', 'BV1test', 'BV1test:100')
  const watchB = identity('bilibili', 'BV1next', 'BV1next:300')
  const timers = createTimers()
  let failing = false
  let current = watchA
  const state = {
    target: { id: 'danmuku' },
    listeners: new Set(),
    mounts: [],
    intervals: new Map(),
  }
  const mount = async (options) => {
    const handle = {
      ...options,
      disposeCount: 0,
      dispose() {
        this.disposeCount += 1
      },
      isConnected: () => true,
    }
    state.mounts.push(handle)
    return handle
  }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      if (failing) throw PENDING
      return current
    },
    mount,
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => state.target,
    waitForTargetElement: async () => state.target,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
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
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const timers = createTimers()
  let lookups = 0
  let leftVideo = false
  const state = { mounts: [], listeners: new Set(), intervals: new Map() }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (leftVideo) return null
      throw PENDING
    },
    mount: async (options) => {
      const handle = { ...options, dispose() {}, isConnected: () => true }
      state.mounts.push(handle)
      return handle
    },
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => ({ id: 'danmuku' }),
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  await timers.flush()
  assert.equal(lookups > 1, true)
  assert.equal(watch.mediaId, 'BV1test:100')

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
  const state = { mounts: [], listeners: new Set(), intervals: new Map() }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      throw PENDING
    },
    mount: async () => assert.fail('must not mount while pending'),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => ({ id: 'danmuku' }),
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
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
  const state = { mounts: [], listeners: new Set(), intervals: new Map() }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      if (!recovered) throw PENDING
      return watch
    },
    mount: async (options) => {
      const handle = { ...options, dispose() {}, isConnected: () => true }
      state.mounts.push(handle)
      return handle
    },
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => ({ id: 'danmuku' }),
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  for (let tick = 0; tick < 12; tick += 1) await timers.flush()
  const exhausted = lookups
  assert.equal(exhausted, 6)

  // A real navigation (SPA route change) re-arms the lookup.
  recovered = true
  for (const listener of state.listeners) listener()
  await waitFor(() => state.mounts.length === 1, 'navigation did not re-arm the lookup')
  assert.equal(state.mounts[0].pageIdentity.mediaId, 'BV1test:100')
  controller.dispose()
})

test('monitor ticks during a slow identity lookup never supersede the in-flight reconciliation', async () => {
  // Adjacent race: every 500ms monitor tick used to advance the reconciliation
  // revision, so any lookup slower than 500ms on a changed target was dropped
  // and re-issued forever. Monitor-driven passes must not advance the revision.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  let slow = false
  let releaseLookup = null
  let lookups = 0
  const state = { target: { id: 'a' }, listeners: new Set(), mounts: [], intervals: new Map() }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      // Only the lookup that runs while `slow` is set blocks, until released.
      if (slow) await new Promise((resolve) => (releaseLookup = resolve))
      return watch
    },
    mount: async (options) => {
      const handle = {
        ...options,
        connected: true,
        disposeCount: 0,
        dispose() {
          this.disposeCount += 1
          this.connected = false
        },
        isConnected() {
          return this.connected
        },
      }
      state.mounts.push(handle)
      return handle
    },
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => state.target,
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
  })

  await controller.start()
  const first = state.mounts[0]
  const retargets = []
  first.retarget = (element) => retargets.push(element)

  // The target is replaced and the next lookup is slow.
  state.target = { id: 'b' }
  slow = true
  for (const listener of state.listeners) listener()
  await waitFor(() => releaseLookup !== null, 'slow lookup did not start')

  // Several monitor ticks arrive while the lookup is still pending.
  for (let tick = 0; tick < 3; tick += 1) {
    state.intervals.values().next().value.callback()
    await nextTask()
  }
  assert.equal(lookups, 2, 'monitor ticks must not start a competing lookup')

  slow = false
  releaseLookup()
  await waitFor(() => retargets.length === 1, 'in-flight reconciliation was superseded')
  assert.equal(lookups, 2, 'monitor ticks must not queue a redundant lookup')
  assert.deepEqual(retargets, [{ id: 'b' }])
  assert.equal(state.mounts.length, 1, 'same video must not remount')
  assert.equal(first.disposeCount, 0)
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
  const state = { mounts: [], listeners: new Set(), intervals: new Map() }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      if (failing) throw PENDING
      return current
    },
    mount: async (options) => {
      const handle = {
        ...options,
        disposeCount: 0,
        dispose() {
          this.disposeCount += 1
        },
        isConnected: () => true,
      }
      state.mounts.push(handle)
      return handle
    },
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => ({ id: 'danmuku' }),
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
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

test('monitor ticks do not bypass the pending backoff timer', async () => {
  // While a retry is scheduled with backoff, a monitor tick (e.g. the target
  // changed) must not trigger an immediate lookup that defeats the backoff.
  const timers = createTimers()
  let lookups = 0
  const state = { mounts: [], listeners: new Set(), intervals: new Map(), target: { id: 'a' } }
  const controller = createVideoSummaryAdapterController({
    getPageIdentity: async () => {
      lookups += 1
      throw PENDING
    },
    mount: async () => assert.fail('must not mount while pending'),
    subscribeToPageChanges(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    findTargetElement: () => state.target,
    waitForTargetElement: async () => null,
    setIntervalFn: (callback, delay) => {
      const id = state.intervals.size + 1
      state.intervals.set(id, { callback, delay })
      return id
    },
    clearIntervalFn: (id) => state.intervals.delete(id),
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  })

  await controller.start()
  assert.equal(lookups, 1)
  assert.equal(timers.list.length, 1, 'backoff timer is armed')

  // The target changes and the monitor fires several times during the wait.
  state.target = { id: 'b' }
  for (let tick = 0; tick < 3; tick += 1) {
    state.intervals.values().next().value.callback()
    await nextTask()
  }
  assert.equal(lookups, 1, 'monitor ticks must not look up while the backoff timer is armed')

  // The backoff timer itself still performs the retry.
  await timers.tick()
  assert.equal(lookups, 2)
  controller.dispose()
})

test('same-video child reset on an unchanged target retargets the detached handle instead of remounting', async () => {
  // The player rewrites the children of #danmukuBox (the element itself stays).
  // The launcher button is removed, but the mount point is still valid: the
  // same handle must be re-attached so the running task and results survive.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const { controller, state } = createHarness({ initialIdentity: watch, target: { id: 'danmuku' } })
  await controller.start()
  const first = state.mounts[0]
  const retargets = []
  first.retarget = (element) => {
    retargets.push(element)
    first.connected = true
  }
  first.connected = false

  state.intervals.values().next().value.callback()
  await waitFor(
    () => retargets.length === 1,
    'detached handle on the same target was not retargeted',
  )
  await nextTask()

  assert.equal(state.mounts.length, 1, 'no remount for the same video')
  assert.equal(first.disposeCount, 0, 'live handle must not be disposed')
  assert.deepEqual(retargets, [{ id: 'danmuku' }])
  assert.equal(first.connected, true)
  controller.dispose()
})

test('a detached handle on an unchanged target without retarget still remounts', async () => {
  const watch = identity('youtube', 'SYNTHVID01E')
  const { controller, state } = createHarness({ initialIdentity: watch, target: { id: 'a' } })
  await controller.start()
  const first = state.mounts[0]
  delete first.retarget
  first.connected = false

  state.intervals.values().next().value.callback()
  await waitFor(() => state.mounts.length === 2, 'handle without retarget did not remount')

  assert.equal(first.disposeCount, 1)
  controller.dispose()
})

test('a temporarily absent target on the same video keeps the host until the target returns', async () => {
  // During hydration the mount point can vanish for a moment. The handle must
  // not be disposed; it is re-attached when the same video's target returns.
  const watch = identity('bilibili', 'BV1test', 'BV1test:100')
  const { controller, state } = createHarness({ initialIdentity: watch, target: { id: 'danmuku' } })
  await controller.start()
  const first = state.mounts[0]
  const retargets = []
  first.retarget = (element) => {
    retargets.push(element)
    first.connected = true
  }

  state.target = null
  first.connected = false
  state.intervals.values().next().value.callback()
  await nextTask()
  await nextTask()
  assert.equal(first.disposeCount, 0, 'host must survive a temporarily absent target')
  assert.equal(state.mounts.length, 1)

  state.target = { id: 'danmuku-again' }
  state.intervals.values().next().value.callback()
  await waitFor(() => retargets.length === 1, 'handle was not re-attached when the target returned')
  assert.equal(state.mounts.length, 1)
  assert.equal(first.disposeCount, 0)
  controller.dispose()
})
