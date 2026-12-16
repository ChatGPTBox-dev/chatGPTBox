import Browser from 'webextension-polyfill'
import { waitForSiteAdapterElement } from '../../../utils'
import { createVideoSummaryAdapterController } from '../../video-summary-adapter-controller.mjs'
import { mountVideoSummaryHost } from '../../video-summary-host.mjs'
import { getYouTubeWatchIdentity } from './media-source.mjs'
import { createYouTubeVideoPageBridge } from './video-page-bridge.mjs'

const SECONDARY_COLUMN_SELECTOR =
  '#secondary:not([style*="display: none"]):not(.ytd-two-column-browse-results-renderer)'

function getPageIdentity() {
  if (location.pathname !== '/watch' || isLiveWatchPage()) return null
  return getYouTubeWatchIdentity(location.href).pageIdentity
}

function isLiveWatchPage() {
  const playerResponse = globalThis.ytInitialPlayerResponse
  return Boolean(
    document.querySelector('ytd-watch-flexy[is-live]') ||
      playerResponse?.videoDetails?.isLiveContent === true ||
      playerResponse?.microformat?.playerMicroformatRenderer?.liveBroadcastDetails?.isLiveNow ===
        true,
  )
}

function unwrapPageDataResponse(response) {
  if (response?.ok === true) return response.data
  if (response?.ok !== false) return response

  const error = new Error(
    /^[A-Z][A-Z0-9_]+$/.test(response.errorCode || '')
      ? response.errorCode
      : 'YOUTUBE_PAGE_SCRIPT_EXECUTION_FAILED',
  )
  if (
    /^(?:Error|EvalError|RangeError|ReferenceError|SyntaxError|TypeError|URIError|UnknownError)$/.test(
      response.causeCode || '',
    )
  ) {
    error.causeCode = response.causeCode
  }
  if (/^[a-z-]+$/.test(response.stage || '')) error.stage = response.stage
  throw error
}

export default {
  async init() {
    const createBridge = () =>
      createYouTubeVideoPageBridge({
        getLocationHref: () => location.href,
        getPlayerResponse: async (expectedVideoId) =>
          unwrapPageDataResponse(
            await Browser.runtime.sendMessage({
              type: 'YOUTUBE_PAGE_PLAYER_RESPONSE',
              data: { expectedVideoId },
            }),
          ),
        getPageHtml: () => document.documentElement?.outerHTML || '',
        captureCaption: async ({ expectedVideoId, language, sourceKind, vssId, mode }) =>
          unwrapPageDataResponse(
            await Browser.runtime.sendMessage({
              type: 'YOUTUBE_PAGE_CAPTURE_CAPTION',
              data: { expectedVideoId, language, sourceKind, vssId, mode },
            }),
          ),
        getVideoElement: () => document.querySelector('video'),
      })
    const controller = createVideoSummaryAdapterController({
      getPageIdentity,
      mount: ({ pageIdentity, pageGeneration, targetElement, isCurrentPage }) =>
        mountVideoSummaryHost({
          platform: 'youtube',
          bridge: createBridge(),
          pageIdentity,
          pageGeneration,
          isPageCurrent: isCurrentPage,
          targetElement,
        }),
      subscribeToPageChanges(listener) {
        let oldUrl = location.href
        const timer = window.setInterval(() => {
          if (location.href === oldUrl) return
          oldUrl = location.href
          listener()
        }, 250)
        return () => window.clearInterval(timer)
      },
      findTargetElement: () => document.querySelector(SECONDARY_COLUMN_SELECTOR),
      waitForTargetElement: () => waitForSiteAdapterElement(SECONDARY_COLUMN_SELECTOR),
    })
    await controller.start()
    return false
  },
}
