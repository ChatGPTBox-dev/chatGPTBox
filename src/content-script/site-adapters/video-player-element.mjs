// Player-scoped selectors only. A generic page <video> (for example an ad or a
// preview card) must never make the page look like a summarizable video page.
const NATIVE_PLAYER_VIDEO_SELECTORS = Object.freeze({
  bilibili: '#bilibili-player video, .bpx-player-video-wrap video, .bilibili-player-video video',
  youtube:
    '#movie_player video.html5-main-video, ytd-player video.html5-main-video, .html5-video-player video.html5-main-video',
})

// Bilibili can play through a bwp-video custom element instead of a native one.
const CUSTOM_PLAYER_SELECTORS = Object.freeze({
  bilibili: '.bpx-player-video-wrap bwp-video',
})

/** The main player's native video element, used for timestamp seeking. */
export function findSeekVideoElement(platform, root = document) {
  const selector = NATIVE_PLAYER_VIDEO_SELECTORS[platform]
  return selector ? root.querySelector(selector) : null
}

/** The main player's native or custom element, if the player is ready. */
export function findMainPlayerElement(platform, root = document) {
  const nativeVideo = findSeekVideoElement(platform, root)
  if (nativeVideo) return nativeVideo
  const customSelector = CUSTOM_PLAYER_SELECTORS[platform]
  return customSelector ? root.querySelector(customSelector) : null
}
