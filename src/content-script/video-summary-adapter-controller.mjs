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
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  let pageIdentity = null
  let pageGeneration = 0
  let reconciliationRevision = 0
  let handle = null
  let unsubscribe = null
  let disposed = false
  let requested = false
  let reconciliation = null
  let pendingRetryTimer = null
  let pendingAttempts = 0
  // Set by every page-change notification and cleared once an identity lookup
  // settles. While the identity of a newly navigated route is still unknown,
  // the previous video's host must not stay active.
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
  }

  function clearPendingRetry() {
    if (pendingRetryTimer !== null) clearTimeoutFn(pendingRetryTimer)
    pendingRetryTimer = null
  }

  async function mountForPage({ expectedIdentity, expectedGeneration }) {
    const nextHandle = await mount({
      pageIdentity: expectedIdentity,
      pageGeneration: expectedGeneration,
      isCurrentPage: () => isCurrentPage(expectedIdentity, expectedGeneration),
    })
    if (!isCurrentPage(expectedIdentity, expectedGeneration)) {
      nextHandle?.dispose()
      return
    }
    if (!nextHandle || typeof nextHandle.dispose !== 'function') {
      nextHandle?.dispose?.()
      throw new Error('VIDEO_SUMMARY_PAGE_HANDLE_INVALID')
    }
    handle = nextHandle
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
      // known yet, so the previous video's host must be released rather than
      // answer for a different video. Ask again later, unless the lookup budget
      // for this route is spent.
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
    if (identitiesEqual(pageIdentity, nextIdentity)) return

    pageGeneration += 1
    const expectedGeneration = pageGeneration
    pageIdentity = nextIdentity
    disposeHandle()
    if (!nextIdentity) return

    await mountForPage({ expectedIdentity: nextIdentity, expectedGeneration })
  }

  // A page change (navigation) invalidates any in-flight reconciliation by
  // advancing the revision. Pending retries must not: they only ask for another
  // pass once the current one has settled.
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
      await requestReconciliation()
    },
    dispose() {
      if (disposed) return
      disposed = true
      pageGeneration += 1
      requested = false
      clearPendingRetry()
      unsubscribe?.()
      unsubscribe = null
      disposeHandle()
    },
  }
}
