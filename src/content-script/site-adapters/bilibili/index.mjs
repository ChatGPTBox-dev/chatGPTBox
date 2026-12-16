import { waitForElementToExistAndSelect } from '../../../utils'
import { createVideoSummaryAdapterController } from '../../video-summary-adapter-controller.mjs'
import { mountVideoSummaryHost } from '../../video-summary-host.mjs'
import { createBilibiliVideoPageBridge } from './video-page-bridge.mjs'

const SUMMARY_TARGET = '#danmukuBox'

// A failed identity lookup on a video route is "not known yet", not "not a
// video". The controller retries it with backoff; it must never be collapsed
// into null, which would unmount the launcher and stop checking.
const createPendingIdentityError = (cause) =>
  Object.assign(new Error('VIDEO_SUMMARY_PAGE_IDENTITY_PENDING'), {
    code: 'VIDEO_SUMMARY_PAGE_IDENTITY_PENDING',
    cause,
  })

export default {
  async init() {
    const bridge = createBilibiliVideoPageBridge({
      getLocationHref: () => location.href,
      getVideoElement: () => document.querySelector('video'),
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
      mount: ({ pageIdentity, pageGeneration, targetElement, isCurrentPage }) =>
        mountVideoSummaryHost({
          platform: 'bilibili',
          bridge,
          pageIdentity,
          pageGeneration,
          isPageCurrent: isCurrentPage,
          targetElement,
        }),
      subscribeToPageChanges: (listener) => bridge.subscribeToVideoChanges(listener),
      findTargetElement: () => document.querySelector(SUMMARY_TARGET),
      waitForTargetElement: () => waitForElementToExistAndSelect(SUMMARY_TARGET),
    })
    await controller.start()
    return false
  },
}
