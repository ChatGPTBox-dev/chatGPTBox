import { createVideoSummaryAdapterController } from '../../video-summary-adapter-controller.mjs'
import { mountVideoSummaryHost } from '../../video-summary-host.mjs'
import { findMainPlayerElement, findSeekVideoElement } from '../video-player-element.mjs'
import { createBilibiliVideoPageBridge } from './video-page-bridge.mjs'

// A failed identity lookup on a video route is "not known yet", not "not a
// video". The controller retries it with backoff; it must never be collapsed
// into null, which would dispose the host and stop checking.
const createPendingIdentityError = (cause) =>
  Object.assign(new Error('VIDEO_SUMMARY_PAGE_IDENTITY_PENDING'), {
    code: 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING',
    cause,
  })

export default {
  async init() {
    const bridge = createBilibiliVideoPageBridge({
      getLocationHref: () => location.href,
      getVideoElement: () => findSeekVideoElement('bilibili'),
    })
    const controller = createVideoSummaryAdapterController({
      getPageIdentity: async () => {
        if (!location.pathname.startsWith('/video/')) return null
        try {
          return await bridge.resolveCurrentPageIdentity()
        } catch (error) {
          throw createPendingIdentityError(error)
        }
      },
      mount: ({ pageIdentity, pageGeneration, isCurrentPage }) =>
        mountVideoSummaryHost({
          platform: 'bilibili',
          bridge,
          pageIdentity,
          pageGeneration,
          isPageCurrent: isCurrentPage,
          canOpenSummary: () => Boolean(findMainPlayerElement('bilibili')),
        }),
      subscribeToPageChanges: (listener) => bridge.subscribeToVideoChanges(listener),
    })
    await controller.start()
    return false
  },
}
