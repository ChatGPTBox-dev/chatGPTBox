import { pageIdentitiesEqual } from '../video-summary/protocol.mjs'

export function createVideoSummaryAdapterController({
  getPageIdentity,
  mount,
  subscribeToPageChanges,
  findTargetElement,
  waitForTargetElement,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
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

  async function reconcile(expectedRevision) {
    const nextIdentity = (await getPageIdentity()) || null
    if (disposed || reconciliationRevision !== expectedRevision) return
    const identityChanged = !identitiesEqual(pageIdentity, nextIdentity)
    const disconnected = Boolean(handle && !handle.isConnected())
    const nextTarget = nextIdentity ? findTargetElement() : null
    const targetChanged = targetElement !== nextTarget
    if (!identityChanged && !disconnected && !targetChanged) return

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

  function requestReconciliation() {
    if (disposed) return Promise.resolve()
    reconciliationRevision += 1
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
          const nextTarget = pageIdentity ? findTargetElement() : null
          if (nextTarget !== targetElement || (handle && !handle.isConnected())) {
            void requestReconciliation()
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
      if (monitor !== null) clearIntervalFn(monitor)
      monitor = null
      unsubscribe?.()
      unsubscribe = null
      disposeHandle()
    },
  }
}
