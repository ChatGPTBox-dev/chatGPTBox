import { pageIdentitiesEqual } from '../video-summary/protocol.mjs'

export const VIDEO_SUMMARY_PAGE_IDENTITY_PENDING = 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING'

// Bounded backoff for an identity lookup that failed transiently (e.g. the page
// HTML could not be fetched yet). The delays double up to the cap and the
// attempts are limited, so a persistently failing route stops being polled.
const PENDING_RETRY_DELAYS_MS = Object.freeze([500, 1000, 2000, 4000, 8000])
const PENDING_MAX_ATTEMPTS = 6

function isPendingIdentityError(error) {
  return (
    error?.code === VIDEO_SUMMARY_PAGE_IDENTITY_PENDING ||
    error?.message === VIDEO_SUMMARY_PAGE_IDENTITY_PENDING
  )
}

export function createVideoSummaryAdapterController({
  getPageIdentity,
  mount,
  subscribeToPageChanges,
  findTargetElement,
  waitForTargetElement,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  let pageIdentity = null
  let pageGeneration = 0
  let reconciliationRevision = 0
  let handle = null
  let targetElement = null
  let unsubscribe = null
  let monitor = null
  let disposed = false
  let requested = false
  let reconciliation = null
  let pendingRetryTimer = null
  let pendingAttempts = 0
  // Set by every page-change notification and cleared once an identity lookup
  // settles. While the identity of a newly navigated route is still unknown,
  // the previous video's launcher must not stay on the page.
  let pageChangePending = false

  const identitiesEqual = (left, right) =>
    (left === null && right === null) || pageIdentitiesEqual(left, right)

  function isCurrentPage(expectedIdentity, expectedGeneration) {
    return (
      !disposed &&
      pageGeneration === expectedGeneration &&
      identitiesEqual(pageIdentity, expectedIdentity)
    )
  }

  function disposeHandle() {
    handle?.dispose()
    handle = null
    targetElement = null
  }

  function clearPendingRetry() {
    if (pendingRetryTimer !== null) clearTimeoutFn(pendingRetryTimer)
    pendingRetryTimer = null
  }

  async function mountForPage({ expectedIdentity, expectedGeneration, target }) {
    const nextHandle = await mount({
      pageIdentity: expectedIdentity,
      pageGeneration: expectedGeneration,
      targetElement: target,
      isCurrentPage: () => isCurrentPage(expectedIdentity, expectedGeneration),
    })
    if (!isCurrentPage(expectedIdentity, expectedGeneration)) {
      nextHandle?.dispose()
      return
    }
    if (
      !nextHandle ||
      typeof nextHandle.dispose !== 'function' ||
      typeof nextHandle.isConnected !== 'function'
    ) {
      nextHandle?.dispose?.()
      throw new Error('VIDEO_SUMMARY_PAGE_HANDLE_INVALID')
    }
    handle = nextHandle
    targetElement = target
  }

  // The identity lookup has three outcomes: an identity, null (definitely not a
  // supported video page) or a thrown pending error (the route may be a video,
  // but the answer is not known yet). Only the first two change the page.
  async function resolveIdentity() {
    try {
      return { identity: (await getPageIdentity()) || null, pending: false }
    } catch (error) {
      if (isPendingIdentityError(error)) return { identity: null, pending: true }
      throw error
    }
  }

  function schedulePendingRetry(expectedRevision) {
    if (disposed || pendingRetryTimer !== null) return
    // The lookup that just failed counts as the first attempt.
    if (pendingAttempts + 1 >= PENDING_MAX_ATTEMPTS) return
    const delay =
      PENDING_RETRY_DELAYS_MS[Math.min(pendingAttempts, PENDING_RETRY_DELAYS_MS.length - 1)]
    pendingAttempts += 1
    pendingRetryTimer = setTimeoutFn(() => {
      pendingRetryTimer = null
      if (disposed || reconciliationRevision !== expectedRevision) return
      void requestReconciliation({ advanceRevision: false })
    }, delay)
  }

  async function reconcile(expectedRevision) {
    const { identity: nextIdentity, pending } = await resolveIdentity()
    if (disposed || reconciliationRevision !== expectedRevision) return

    if (pending) {
      // Unknown is not "no video". The current page state is kept as is, with
      // one exception: the user navigated and the new route's identity is not
      // known yet, so the previous video's launcher must come off the page
      // rather than linger over a different video. Ask again later, unless the
      // lookup budget for this route is spent.
      if (pageChangePending) {
        pageChangePending = false
        pageGeneration += 1
        pageIdentity = null
        disposeHandle()
      }
      schedulePendingRetry(expectedRevision)
      return
    }

    clearPendingRetry()
    pendingAttempts = 0
    pageChangePending = false
    const identityChanged = !identitiesEqual(pageIdentity, nextIdentity)
    const disconnected = Boolean(handle && !handle.isConnected())
    const nextTarget = nextIdentity ? findTargetElement() : null
    const targetChanged = targetElement !== nextTarget
    if (!identityChanged && !disconnected && !targetChanged) return

    // Same video, only the mount point moved (e.g. the side panel resize replaced
    // the launcher's parent): move the button in place so the task, results and
    // panel subscription stay alive. Replacing the parent detaches the old button,
    // so a detached handle must still be retargeted rather than disposed. The
    // same applies when the site rewrote the children of an unchanged target
    // (the player resetting #danmukuBox): the target is still valid, so the
    // detached button is re-attached to it. The generation is deliberately not
    // advanced, because the page identity did not change. A handle without
    // retarget still falls through to the default remount.
    if (!identityChanged && nextTarget && typeof handle?.retarget === 'function') {
      handle.retarget(nextTarget)
      targetElement = nextTarget
      return
    }

    // Same video but the mount point is momentarily gone (hydration). Keep the
    // host, including its task and results, and re-attach it when the target
    // returns; the monitor keeps checking for it.
    if (!identityChanged && !nextTarget && handle) {
      targetElement = null
      return
    }

    pageGeneration += 1
    const expectedGeneration = pageGeneration
    pageIdentity = nextIdentity
    disposeHandle()
    if (!nextIdentity) return

    if (!nextTarget) {
      void Promise.resolve(waitForTargetElement()).then((resolvedTarget) => {
        if (!resolvedTarget || !isCurrentPage(nextIdentity, expectedGeneration)) return
        return mountForPage({
          expectedIdentity: nextIdentity,
          expectedGeneration,
          target: resolvedTarget,
        })
      })
      return
    }

    await mountForPage({
      expectedIdentity: nextIdentity,
      expectedGeneration,
      target: nextTarget,
    })
  }

  // A page change (navigation) invalidates any in-flight reconciliation by
  // advancing the revision. Monitor ticks and pending retries must not: they
  // only ask for another pass once the current one has settled, otherwise a
  // lookup slower than the 500ms monitor interval would be superseded forever.
  function requestReconciliation({ advanceRevision = true } = {}) {
    if (disposed) return Promise.resolve()
    if (advanceRevision) {
      reconciliationRevision += 1
      pageChangePending = true
      // The previous route no longer matters: drop its pending retry so the new
      // route gets a fresh timer and budget. Otherwise the new route's first
      // failed lookup would see the old timer, skip scheduling, and the stale
      // timer would exit on the revision mismatch, leaving nothing to retry.
      clearPendingRetry()
      pendingAttempts = 0
    }
    requested = true
    if (!reconciliation) {
      reconciliation = Promise.resolve().then(async () => {
        while (requested && !disposed) {
          requested = false
          const expectedRevision = reconciliationRevision
          await reconcile(expectedRevision)
        }
      })
      reconciliation = reconciliation.finally(() => {
        reconciliation = null
      })
    }
    return reconciliation
  }

  return {
    async start() {
      if (disposed) return
      if (!unsubscribe) unsubscribe = subscribeToPageChanges(() => void requestReconciliation())
      if (monitor === null) {
        monitor = setIntervalFn(() => {
          // Wait for the current lookup or its scheduled retry to settle.
          if (reconciliation || pendingRetryTimer !== null) return
          const nextTarget = pageIdentity ? findTargetElement() : null
          if (nextTarget !== targetElement || (handle && !handle.isConnected())) {
            void requestReconciliation({ advanceRevision: false })
          }
        }, 500)
      }
      await requestReconciliation()
    },
    dispose() {
      if (disposed) return
      disposed = true
      pageGeneration += 1
      requested = false
      clearPendingRetry()
      if (monitor !== null) clearIntervalFn(monitor)
      monitor = null
      unsubscribe?.()
      unsubscribe = null
      disposeHandle()
    },
  }
}
