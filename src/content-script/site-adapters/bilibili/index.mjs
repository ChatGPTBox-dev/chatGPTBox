import { waitForElementToExistAndSelect } from '../../../utils'
import { createVideoSummaryAdapterController } from '../../video-summary-adapter-controller.mjs'
import { mountVideoSummaryHost } from '../../video-summary-host.mjs'
import { createBilibiliVideoPageBridge } from './video-page-bridge.mjs'

const SUMMARY_TARGET = '#danmukuBox'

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
        } catch {
          return null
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
